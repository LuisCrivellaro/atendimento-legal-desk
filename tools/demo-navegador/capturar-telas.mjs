// Captura de telas da demonstração local (http://localhost:8090, dados fictícios) com o Chrome ou o Edge instalados,
// sem modo visível e com perfil temporário próprio (Chrome DevTools Protocol; nenhuma dependência nova).
// Antes: abrir a demonstração (configuração "demo-navegador" de .claude/launch.json).
// Uso: node tools/demo-navegador/capturar-telas.mjs <pastaSaida> <LxA[,LxA..]> <rota[,rota..]> [--full] [--acao=<js>] [--sufixo=<txt>] [--toque]
//   --full   aumenta a altura da janela até caber a página inteira (até 6000px)
//   --acao   JavaScript rodado na página depois de abrir a rota (ex.: clicar numa conversa)
//   --toque  abaixo de 1024px emula tela de toque (pointer: coarse, hover: none), como num celular ou tablet
// Grava um PNG por rota e tamanho e um JSON com medidas (rolagem horizontal, altura do documento, h1).
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [, , saida, tamanhosArg, rotasArg, ...resto] = process.argv;
const full = resto.includes("--full");
const toque = resto.includes("--toque");
const acaoArg = resto.find((a) => a.startsWith("--acao="));
const acao = acaoArg ? acaoArg.slice(7) : null;
const sufixoArg = resto.find((a) => a.startsWith("--sufixo="));
const sufixo = sufixoArg ? sufixoArg.slice(9) : "";
mkdirSync(saida, { recursive: true });
const tamanhos = tamanhosArg.split(",").map((t) => t.split("x").map(Number));
const rotas = rotasArg.split(",");
// DEMO_URL aponta para outra cópia da demonstração (ex.: a branch do redesenho em http://localhost:8091); só localhost.
const BASE = /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(process.env.DEMO_URL ?? "") ? process.env.DEMO_URL : "http://localhost:8090";
const PORTA = 9333 + Math.floor(Math.random() * 200);
// Perfil próprio por execução (várias capturas podem rodar ao mesmo tempo).
const perfil = join(process.env.TEMP || ".", `manager-adv-captura-perfil-${PORTA}`);

const NAVEGADORES = [
  process.env.CHROME_PATH,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "/usr/bin/google-chrome",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
].filter(Boolean);
const navegador = NAVEGADORES.find((p) => existsSync(p));
if (!navegador) { console.error("Chrome/Edge não encontrado; defina CHROME_PATH."); process.exit(1); }
const chrome = spawn(navegador, [
  "--headless=new",
  `--remote-debugging-port=${PORTA}`,
  `--user-data-dir=${perfil}`,
  "--no-first-run",
  "--no-default-browser-check",
  "--disable-extensions",
  "--hide-scrollbars=false",
  "about:blank",
], { stdio: "ignore" });

const espera = (ms) => new Promise((r) => setTimeout(r, ms));
let versao;
for (let i = 0; i < 50; i++) {
  try { versao = await (await fetch(`http://127.0.0.1:${PORTA}/json/version`)).json(); break; } catch { await espera(200); }
}
const ws = new WebSocket(versao.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener("open", r));
let id = 0;
const pend = new Map();
ws.addEventListener("message", (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pend.has(m.id)) { const { r, j } = pend.get(m.id); pend.delete(m.id); m.error ? j(new Error(JSON.stringify(m.error))) : r(m.result); }
});
const env = (method, params = {}, sessionId) => new Promise((r, j) => { const i = ++id; pend.set(i, { r, j }); ws.send(JSON.stringify({ id: i, method, params, sessionId })); });

const { targetId } = await env("Target.createTarget", { url: "about:blank" });
const { sessionId } = await env("Target.attachToTarget", { targetId, flatten: true });
const s = (m, p) => env(m, p, sessionId);
await s("Page.enable");
await s("Runtime.enable");
const avaliar = async (expr) => (await s("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true })).result.value;

async function ir(url, ms = 2500) { await s("Page.navigate", { url }); await espera(ms); }

// login
await s("Emulation.setDeviceMetricsOverride", { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false });
// A demo carrega devagar na primeira vez (o Vite compila os módulos): espera o formulário aparecer, entra e espera ele
// sumir; tenta de novo se a primeira vez falhar.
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
  console.error("login não concluído, tentando de novo");
  await ir(`${BASE}/auth`, 2500);
}

const relatorio = [];
for (const [w, h] of tamanhos) {
  const mobile = w < 768;
  await s("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile });
  const tocar = toque && w < 1024;
  await s("Emulation.setTouchEmulationEnabled", { enabled: tocar, maxTouchPoints: tocar ? 5 : 1 });
  await s("Emulation.setEmulatedMedia", { features: [{ name: "pointer", value: tocar ? "coarse" : "fine" }, { name: "hover", value: tocar ? "none" : "hover" }] });
  for (const rota of rotas) {
    // A demo usa histórico em memória: abre na raiz e navega pelo link do menu.
    await ir(`${BASE}/`, 800);
    // Espera o app montar (menu e conteúdo) em vez de um tempo fixo.
    await avaliar(`(async () => { const fim = Date.now() + 15000; while (Date.now() < fim && !(document.querySelector('main#conteudo') && document.querySelector('[data-sidebar="sidebar"], [data-sidebar="trigger"]'))) await new Promise(r => setTimeout(r, 200)); await new Promise(r => setTimeout(r, 1200)); return 1; })()`);
    if (rota !== "/") {
      // No celular o menu fica fechado (gaveta): abre antes de procurar o link.
      const ok = await avaliar(`(async () => {
        let a = document.querySelector('a[href="${rota}"]');
        if (!a) { document.querySelector('[data-sidebar="trigger"]')?.click(); await new Promise(r => setTimeout(r, 600)); a = document.querySelector('a[href="${rota}"]'); }
        if (!a) return false; a.click(); return true; })()`);
      if (!ok) { console.error("sem link para", rota); }
      await espera(2500);
    }
    await avaliar(`(() => { document.startViewTransition = undefined; const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='Ocultar'); b && b.click(); return 1; })()`);
    if (acao) { await avaliar(`(async () => { ${acao} })()`); await espera(1200); }
    await espera(400);
    const medidas = await avaliar(`(() => {
      const main = document.querySelector('main') || document.body;
      const sc = [...document.querySelectorAll('*')].filter(e => { const cs = getComputedStyle(e); return /(auto|scroll)/.test(cs.overflowY) && e.scrollHeight > e.clientHeight + 4; });
      return { rota: location.pathname, largura: innerWidth, altura: innerHeight,
        rolagemHorizontal: document.documentElement.scrollWidth > innerWidth + 1,
        scrollWidth: document.documentElement.scrollWidth,
        alturaDocumento: document.documentElement.scrollHeight,
        alturaMain: main.scrollHeight,
        h1: document.querySelector('h1')?.textContent?.trim() };
    })()`);
    // A demo usa histórico em memória (location.pathname fica "/"): registra a rota pedida.
    medidas.rota = rota;
    relatorio.push(medidas);
    let clip;
    if (full) {
      const alt = Math.max(h, medidas.alturaDocumento, medidas.alturaMain + 56);
      await s("Emulation.setDeviceMetricsOverride", { width: w, height: Math.min(alt, 6000), deviceScaleFactor: 1, mobile });
      await espera(800);
    }
    const { data } = await s("Page.captureScreenshot", { format: "png", ...(clip ? { clip } : {}) });
    const nome = `${rota === "/" ? "painel" : rota.replace(/^\//, "").replace(/[\/$?=&]/g, "-")}${sufixo}-${w}x${h}${full ? "-inteira" : ""}.png`;
    writeFileSync(join(saida, nome), Buffer.from(data, "base64"));
    if (full) await s("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile });
  }
}
writeFileSync(join(saida, `medidas${sufixo}-${Date.now()}.json`), JSON.stringify(relatorio, null, 2));
console.log(JSON.stringify(relatorio, null, 1));
ws.close();
chrome.kill();
// Apaga o perfil temporário desta execução (o navegador pode levar um instante para soltar os arquivos).
await espera(800);
try { rmSync(perfil, { recursive: true, force: true }); } catch { /* fica na pasta temporária do sistema */ }
process.exit(0);
