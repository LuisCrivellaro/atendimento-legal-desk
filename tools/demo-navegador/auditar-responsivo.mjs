// Auditoria de layout responsivo na demonstração local (http://localhost:8090, dados fictícios), com o Chrome ou o
// Edge instalados, sem janela e com perfil temporário próprio (Chrome DevTools Protocol; nenhuma dependência nova).
// Para cada rota e tamanho, emulando um aparelho de toque abaixo de 1024px (pointer: coarse, hover: none), lista:
//   - rolagem horizontal da página;
//   - elementos visíveis que passam da borda da tela sem estar dentro de algo que rola de lado (cortados);
//   - texto visível com menos de 12px;
//   - controles (botões, links, campos) com menos de 44px de altura ou de largura no toque (só a contagem e exemplos).
// Uso: node tools/demo-navegador/auditar-responsivo.mjs <LxA[,LxA..]> <rota[,rota..]> [--acao=<js>] [--saida=<arquivo.json>]
// Mesma navegação do capturar-telas.mjs: abre a raiz e chega à rota pelo link do menu. DEMO_URL aponta outra porta.
import { spawn } from "node:child_process";
import { existsSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [, , tamanhosArg, rotasArg, ...resto] = process.argv;
const acaoArg = resto.find((a) => a.startsWith("--acao="));
const acao = acaoArg ? acaoArg.slice(7) : null;
const saidaArg = resto.find((a) => a.startsWith("--saida="));
const tamanhos = tamanhosArg.split(",").map((t) => t.split("x").map(Number));
const rotas = rotasArg.split(",");
const BASE = /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(process.env.DEMO_URL ?? "") ? process.env.DEMO_URL : "http://localhost:8090";
const PORTA = 9533 + Math.floor(Math.random() * 200);
const perfil = join(process.env.TEMP || ".", `manager-adv-auditoria-perfil-${PORTA}`);
const NAVEGADORES = [
  process.env.CHROME_PATH,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "/usr/bin/google-chrome",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
].filter(Boolean);
const navegador = NAVEGADORES.find((p) => existsSync(p));
if (!navegador) { console.error("Chrome/Edge não encontrado; defina CHROME_PATH."); process.exit(1); }
const chrome = spawn(navegador, ["--headless=new", `--remote-debugging-port=${PORTA}`, `--user-data-dir=${perfil}`, "--no-first-run", "--no-default-browser-check", "--disable-extensions", "about:blank"], { stdio: "ignore" });
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
let versao;
for (let i = 0; i < 50; i++) { try { versao = await (await fetch(`http://127.0.0.1:${PORTA}/json/version`)).json(); break; } catch { await espera(200); } }
const ws = new WebSocket(versao.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener("open", r));
let id = 0;
const pend = new Map();
ws.addEventListener("message", (ev) => { const m = JSON.parse(ev.data); if (m.id && pend.has(m.id)) { const { r, j } = pend.get(m.id); pend.delete(m.id); m.error ? j(new Error(JSON.stringify(m.error))) : r(m.result); } });
// Cada chamada desiste em 45 s (a demo recarrega sozinha quando outro arquivo muda e a página pode não responder).
const env = (method, params = {}, sessionId) => new Promise((r, j) => { const i = ++id; const t = setTimeout(() => { pend.delete(i); j(new Error(`${method}: sem resposta em 45 s`)); }, 45000); pend.set(i, { r: (v) => { clearTimeout(t); r(v); }, j: (e) => { clearTimeout(t); j(e); } }); ws.send(JSON.stringify({ id: i, method, params, sessionId })); });
const { targetId } = await env("Target.createTarget", { url: "about:blank" });
const { sessionId } = await env("Target.attachToTarget", { targetId, flatten: true });
const s = (m, p) => env(m, p, sessionId);
await s("Page.enable");
await s("Runtime.enable");
const avaliar = async (expr) => (await s("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true })).result.value;
async function ir(url, ms = 2500) { await s("Page.navigate", { url }); await espera(ms); }

await s("Emulation.setDeviceMetricsOverride", { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false });
await ir(`${BASE}/auth`, 1500);
for (let tentativa = 0; tentativa < 3; tentativa++) {
  const entrou = await avaliar(`(async () => {
    const ate = async (f, ms) => { const fim = Date.now() + ms; while (Date.now() < fim) { const v = f(); if (v) return v; await new Promise(r => setTimeout(r, 200)); } return null; };
    const email = await ate(() => document.querySelector('input[type=email]') || (document.querySelector('main#conteudo') && 'dentro'), 15000);
    if (email === 'dentro') return true;
    if (!email) return false;
    const set = (el, v) => { const d = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value'); d.set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); };
    set(email, 'demo@exemplo.test');
    set(document.querySelector('input[type=password]'), 'demo1234');
    document.querySelector('button[type=submit]').click();
    return !!(await ate(() => document.querySelector('main#conteudo'), 10000));
  })()`);
  if (entrou) break;
  await ir(`${BASE}/auth`, 2500);
}

// Medidas feitas dentro da página: só o que está visível na tela (sem display:none, visibility:hidden ou sr-only).
const MEDIR = `(() => {
  const vw = innerWidth;
  const visivel = (el) => { const r = el.getBoundingClientRect(); if (r.width < 1 || r.height < 1) return false; const cs = getComputedStyle(el); if (cs.visibility === 'hidden' || cs.opacity === '0') return false; if (el.closest('.sr-only,[aria-hidden="true"] .sr-only')) return false; if (cs.clip === 'rect(0px, 0px, 0px, 0px)') return false; return true; };
  const caminho = (el) => { const p = []; let n = el; for (let i = 0; n && n !== document.body && i < 4; i++, n = n.parentElement) { let t = n.tagName.toLowerCase(); if (n.id) t += '#' + n.id; const c = [...n.classList].filter(x => !x.includes(':') && !x.includes('[')).slice(0, 3).join('.'); if (c) t += '.' + c; p.unshift(t); } return p.join(' > '); };
  const texto = (el) => (el.getAttribute('aria-label') || el.textContent || '').trim().replace(/\\s+/g, ' ').slice(0, 60);
  // Ancestral que rola de lado (o conteúdo que passa da borda dentro dele é alcançável).
  const rolaDeLado = (el) => { for (let n = el.parentElement; n && n !== document.documentElement; n = n.parentElement) { const ox = getComputedStyle(n).overflowX; if ((ox === 'auto' || ox === 'scroll') && n.scrollWidth > n.clientWidth + 1) return true; } return false; };
  const recortado = (el) => { for (let n = el.parentElement; n && n !== document.documentElement; n = n.parentElement) { const ox = getComputedStyle(n).overflowX; if (ox === 'hidden' || ox === 'clip') { const r = n.getBoundingClientRect(); return r.left >= -1 && r.right <= vw + 1; } } return false; };
  const fora = [];
  const todos = [...document.querySelectorAll('body *')].filter(el => !el.closest('#demo-bar, svg'));
  for (const el of todos) {
    if (!visivel(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.right > vw + 1 || r.left < -1) {
      if (rolaDeLado(el)) continue;
      // Enfeite sem texto nem controle recortado pelo próprio bloco (overflow hidden/clip), como as bolhas de luz do Painel.
      if (!texto(el) && !el.querySelector('button, a[href], input, select, textarea') && recortado(el)) continue;
      // Só o mais externo de cada caso (os filhos de um elemento que já passou não contam de novo).
      if (fora.some(f => f.el.contains(el))) continue;
      fora.push({ el, de: Math.round(r.left), ate: Math.round(r.right) });
    }
  }
  const pequenos = [];
  for (const el of todos) {
    if (!el.childNodes.length || ![...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) continue;
    if (!visivel(el)) continue;
    const fs = parseFloat(getComputedStyle(el).fontSize);
    if (fs < 11.95) pequenos.push({ fs, onde: caminho(el), texto: texto(el) });
  }
  const controles = [...document.querySelectorAll('button, a[href], input:not([type=hidden]), select, textarea, [role=button], [role=tab], [role=menuitem], [role=checkbox], [role=switch], [role=combobox]')].filter(el => !el.closest('#demo-bar') && visivel(el));
  const alvoPequeno = controles.filter(el => { const r = el.getBoundingClientRect(); return r.height < 43.5 || r.width < 43.5; });
  return {
    largura: vw,
    rolagemHorizontal: document.documentElement.scrollWidth > vw + 1,
    scrollWidth: document.documentElement.scrollWidth,
    alturaDocumento: document.documentElement.scrollHeight,
    h1: document.querySelector('h1')?.textContent?.trim(),
    toque: matchMedia('(pointer: coarse)').matches,
    cortados: fora.slice(0, 25).map(f => ({ onde: caminho(f.el), texto: texto(f.el), de: f.de, ate: f.ate })),
    textoPequeno: pequenos.slice(0, 15),
    controles: controles.length,
    alvosMenoresQue44: alvoPequeno.length,
    exemplosAlvos: alvoPequeno.slice(0, 12).map(el => { const r = el.getBoundingClientRect(); return Math.round(r.width) + 'x' + Math.round(r.height) + ' ' + texto(el); }),
  };
})()`;

const relatorio = [];
for (const [w, h] of tamanhos) {
  const toque = w < 1024;
  await s("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: w < 768 });
  await s("Emulation.setTouchEmulationEnabled", { enabled: toque, maxTouchPoints: toque ? 5 : 1 });
  await s("Emulation.setEmulatedMedia", { features: [{ name: "pointer", value: toque ? "coarse" : "fine" }, { name: "hover", value: toque ? "none" : "hover" }] });
  for (const rota of rotas) {
   // Uma rota que falha (recarga no meio, página sem resposta) fica registrada e a auditoria segue para a próxima.
   try {
    await ir(`${BASE}/`, 800);
    await avaliar(`(async () => { const fim = Date.now() + 15000; while (Date.now() < fim && !(document.querySelector('main#conteudo') && document.querySelector('[data-sidebar="sidebar"], [data-sidebar="trigger"]'))) await new Promise(r => setTimeout(r, 200)); await new Promise(r => setTimeout(r, 1200)); return 1; })()`);
    if (rota !== "/") {
      const ok = await avaliar(`(async () => {
        const noMenu = () => document.querySelector('[data-sidebar="sidebar"] a[href="${rota}"], [data-mobile="true"] a[href="${rota}"]');
        let a = noMenu();
        if (!a) { document.querySelector('[data-sidebar="trigger"]')?.click(); await new Promise(r => setTimeout(r, 700)); a = noMenu(); }
        if (!a) return false; a.click(); return true; })()`);
      if (!ok) console.error("sem link para", rota);
      await espera(2500);
    }
    await avaliar(`(() => { document.startViewTransition = undefined; const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='Ocultar'); b && b.click(); return 1; })()`);
    if (acao) { await avaliar(`(async () => { ${acao} })()`); await espera(1200); }
    await espera(400);
    const m = await avaliar(MEDIR);
    m.rota = rota;
    m.altura = h;
    relatorio.push(m);
    const marca = m.rolagemHorizontal || m.cortados.length || m.textoPequeno.length ? "!!" : "ok";
    console.log(`${marca} ${w}x${h} ${rota} · rolagem ${m.rolagemHorizontal ? m.scrollWidth : "não"} · cortados ${m.cortados.length} · texto<12px ${m.textoPequeno.length} · alvos<44 ${m.alvosMenoresQue44}/${m.controles}`);
    for (const c of m.cortados) console.log(`     cortado ${c.de}→${c.ate}: ${c.onde} "${c.texto}"`);
    for (const t of m.textoPequeno) console.log(`     ${t.fs}px: ${t.onde} "${t.texto}"`);
   } catch (e) {
    console.log(`?? ${w}x${h} ${rota} · falhou: ${e.message}`);
    relatorio.push({ rota, largura: w, altura: h, falhou: e.message });
   }
  }
}
if (saidaArg) writeFileSync(saidaArg.slice(8), JSON.stringify(relatorio, null, 2));
ws.close();
chrome.kill();
await espera(800);
try { rmSync(perfil, { recursive: true, force: true }); } catch { /* fica na pasta temporária do sistema */ }
process.exit(0);
