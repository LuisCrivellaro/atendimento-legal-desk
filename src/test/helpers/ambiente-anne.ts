/* eslint-disable @typescript-eslint/no-explicit-any -- dublês do Supabase e do UltraMsg, como nos demais testes de servidor. */
// Ambiente controlado dos testes de ponta a ponta da Anne (15/12/2026): banco em memória com os filtros que o código
// usa e o UltraMsg simulado no nível do HTTP (o pedido que sairia de verdade é o que o teste confere). Qualquer outra
// chamada externa faz o teste falhar. Números e textos fictícios.
import { vi } from 'vitest';

export type Linha = Record<string, any>;
const copia = <T,>(x: T): T => (x === undefined ? x : JSON.parse(JSON.stringify(x)) as T);
let sequencia = 0;

/** Valor de `coluna`, `dados->a->>b` ou `coluna->a`. `->>` devolve texto, como no Postgres. */
function valorDe(l: Linha, caminho: string): unknown {
  const partes = caminho.split(/(->>|->)/);
  let v: any = l[partes[0]!];
  for (let i = 1; i < partes.length; i += 2) {
    v = v?.[partes[i + 1]!];
    if (partes[i] === '->>') v = v === undefined || v === null ? null : typeof v === 'object' ? JSON.stringify(v) : String(v);
  }
  return v ?? null;
}
const projetar = (l: Linha, colunas: string | undefined): Linha => {
  if (!colunas || colunas.trim() === '*') return copia(l);
  return Object.fromEntries(colunas.split(',').map(c => c.trim()).filter(Boolean).map(c => {
    const m = /^([\w]+):(.+)$/.exec(c);
    return m ? [m[1]!, copia(valorDe(l, m[2]!))] : [c.includes('->') ? c.split(/->>|->/).at(-1)! : c, copia(valorDe(l, c))];
  }));
};
/** Gatilho do banco (migração 0012): `casos.last_message_at` é a data da última mensagem da conversa. */
const comGatilhos = (tabela: string, l: Linha): Linha => {
  if (tabela !== 'casos') return l;
  const datas = ((l['dados']?.mensagens ?? []) as { dataHora?: string }[]).map(m => m.dataHora).filter((d): d is string => !!d).sort();
  return Object.assign(l, { last_message_at: datas.at(-1) ?? l['last_message_at'] ?? new Date().toISOString() });
};
const comoPadrao = (padrao: string) => new RegExp(`^${padrao.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*')}$`, 's');

export function bancoEmMemoria(inicial: Record<string, Linha[]>) {
  const tabelas: Record<string, Linha[]> = Object.fromEntries(Object.entries(inicial).map(([k, v]) => [k, v.map(l => comGatilhos(k, copia(l)))]));
  const audit: Linha[] = [];
  let foraDoAr = false;
  /** Falhas de leitura pontuais: quantas leituras da tabela falham antes de voltar. */
  const falhas: Record<string, number> = {};
  const ERRO = { message: 'error code: 530', code: '' };
  const from = (tabela: string) => {
    let op: 'select' | 'insert' | 'update' | 'upsert' | 'delete' = 'select';
    let valor: Linha | Linha[] = {};
    let colunas: string | undefined, devolver = false, limite = Infinity, inicio = 0, contar = false, cabeca = false;
    let ordem: { col: string; asc: boolean } | undefined;
    const filtros: ((l: Linha) => boolean)[] = [];
    const exec = () => {
      if (foraDoAr) return { data: null, error: ERRO, count: null };
      if (op === 'select' && (falhas[tabela] ?? 0) > 0) { falhas[tabela]!--; return { data: null, error: ERRO, count: null }; }
      const linhas = (tabelas[tabela] ??= []);
      if (op === 'insert' || op === 'upsert') {
        const novas = (Array.isArray(valor) ? valor : [valor]).map(v => ({ id: `gerado-${++sequencia}`, criado_em: new Date().toISOString(), updated_at: new Date().toISOString(), ...copia(v) })).map(l => comGatilhos(tabela, l));
        for (const n of novas) {
          const i = linhas.findIndex(l => l['id'] === n['id']);
          if (i >= 0 && op === 'insert') return { data: null, error: { message: 'duplicate key value violates unique constraint', code: '23505' }, count: null };
          if (i >= 0) linhas[i] = { ...linhas[i], ...n }; else linhas.push(n);
        }
        return { data: devolver ? novas.map(n => projetar(n, colunas)) : null, error: null, count: null };
      }
      let alvo = linhas.filter(l => filtros.every(f => f(l)));
      if (op === 'update') { for (const l of alvo) comGatilhos(tabela, Object.assign(l, copia(valor))); return { data: devolver ? alvo.map(l => projetar(l, colunas)) : null, error: null, count: null }; }
      if (op === 'delete') { tabelas[tabela] = linhas.filter(l => !alvo.includes(l)); return { data: null, error: null, count: null }; }
      if (ordem) { const o = ordem; alvo = [...alvo].sort((a, b) => String(valorDe(a, o.col) ?? '').localeCompare(String(valorDe(b, o.col) ?? '')) * (o.asc ? 1 : -1)); }
      const total = alvo.length;
      return { data: cabeca ? null : alvo.slice(inicio, inicio + limite).map(l => projetar(l, colunas)), error: null, count: contar ? total : null };
    };
    const uma = (obrigatoria: boolean) => {
      const r = exec();
      if (r.error) return { data: null, error: r.error };
      const l = (r.data as Linha[] | null)?.[0] ?? null;
      return obrigatoria && !l ? { data: null, error: { message: 'nenhuma linha', code: 'PGRST116' } } : { data: l, error: null };
    };
    const comparar = (f: (a: string, b: string) => boolean) => (c: string, v: unknown) => { filtros.push(l => { const x = valorDe(l, c); return x !== null && f(String(x), String(v)); }); return q; };
    const q: any = {
      select: (c?: string, o?: { count?: string; head?: boolean }) => { colunas = c; if (op !== 'select') devolver = true; contar = !!o?.count; cabeca = !!o?.head; return q; },
      insert: (v: Linha) => { op = 'insert'; valor = v; return q; },
      update: (v: Linha) => { op = 'update'; valor = v; return q; },
      upsert: (v: Linha) => { op = 'upsert'; valor = v; return q; },
      delete: () => { op = 'delete'; return q; },
      eq: (c: string, v: unknown) => { filtros.push(l => { const x = valorDe(l, c); return c.includes('->>') ? x === String(v) : x === v; }); return q; },
      neq: (c: string, v: unknown) => { filtros.push(l => valorDe(l, c) !== v); return q; },
      in: (c: string, vs: unknown[]) => { filtros.push(l => vs.includes(valorDe(l, c))); return q; },
      is: (c: string, v: unknown) => { filtros.push(l => valorDe(l, c) === v); return q; },
      not: (c: string, o: string, v: unknown) => { filtros.push(l => (o === 'is' ? valorDe(l, c) !== v : true)); return q; },
      or: () => q, contains: () => q, abortSignal: () => q, returns: () => q,
      like: (c: string, p: string) => { const r = comoPadrao(p); filtros.push(l => r.test(String(valorDe(l, c) ?? ''))); return q; },
      ilike: (c: string, p: string) => { const r = comoPadrao(p.toLowerCase()); filtros.push(l => r.test(String(valorDe(l, c) ?? '').toLowerCase())); return q; },
      gte: comparar((a, b) => a >= b), gt: comparar((a, b) => a > b), lte: comparar((a, b) => a <= b), lt: comparar((a, b) => a < b),
      order: (col: string, o?: { ascending?: boolean }) => { ordem = { col, asc: o?.ascending !== false }; return q; },
      limit: (n: number) => { limite = n; return q; },
      range: (a: number, b: number) => { inicio = a; limite = b - a + 1; return q; },
      maybeSingle: async () => uma(false),
      single: async () => uma(true),
      then: (ok: (v: unknown) => unknown, erro?: (e: unknown) => unknown) => Promise.resolve(exec()).then(ok, erro),
    };
    return q;
  };
  const rpc = (nome: string, args: Linha = {}) => {
    const r = (() => {
      if (foraDoAr) return { data: null, error: ERRO };
      if (nome === 'registrar_audit_log') audit.push(args);
      return { data: nome === 'has_role' ? (tabelas['user_roles'] ?? []).some(x => x['user_id'] === args['_user_id'] && x['role'] === args['_role']) : null, error: null };
    })();
    return Promise.resolve(r);
  };
  const storage = { from: () => ({ upload: async () => ({ data: { path: 'x' }, error: foraDoAr ? ERRO : null }), createSignedUrl: async () => ({ data: { signedUrl: 'https://armazenamento.test/x' }, error: null }), download: async () => ({ data: null, error: ERRO }), remove: async () => ({ data: null, error: null }) }) };
  return {
    cliente: { from, rpc, storage } as any,
    tabelas,
    audit,
    falhas,
    derrubar: () => { foraDoAr = true; },
    religar: () => { foraDoAr = false; },
  };
}

export interface MensagemDoChat { id: string; fromMe?: boolean; type?: string; body?: string; timestamp: number; from?: string; to?: string; media?: string; revoked?: boolean }
export interface EnvioUltramsg { to: string; body: string; em: number; id: string }

/** UltraMsg no nível do HTTP: o que o sistema manda de verdade para `api.ultramsg.com` fica em `enviados`. */
export function ultramsgSimulado() {
  const enviados: EnvioUltramsg[] = [];
  const chats = new Map<string, MensagemDoChat[]>();
  /** Respostas das próximas tentativas de envio. `recusa`: HTTP 500; `queda`: rede caiu e nada saiu; `queda_enviada`: saiu, mas a resposta se perdeu. */
  const proximas: ('recusa' | 'queda' | 'queda_enviada' | 'recusa_definitiva')[] = [];
  let listaFora = false, chatsFora = false, tentativas = 0;
  const json = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status, headers: { 'content-type': 'application/json' } });
  const registrar = (p: URLSearchParams) => {
    const to = (p.get('to') ?? '').replace(/\D/g, ''), body = p.get('body') ?? '', em = Date.now(), id = String(1000 + enviados.length + 1);
    enviados.push({ to, body, em, id });
    chats.set(to, [...(chats.get(to) ?? []), { id: `true_${to}@c.us_ENV${id}`, fromMe: true, type: 'chat', body, timestamp: Math.floor(em / 1000) }]);
    return id;
  };
  const fetchSimulado = vi.fn(async (entrada: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = new URL(typeof entrada === 'string' ? entrada : entrada instanceof URL ? entrada.href : entrada.url);
    if (url.hostname !== 'api.ultramsg.com') throw new Error(`chamada externa não prevista no teste: ${url.hostname}${url.pathname}`);
    const rota = url.pathname.split('/').slice(2).join('/');
    if (rota === 'messages/chat') {
      tentativas++;
      const p = new URLSearchParams(String(init?.body ?? ''));
      const r = proximas.shift();
      if (r === 'recusa') return json({ error: 'temporariamente indisponível' }, 500);
      if (r === 'recusa_definitiva') return json({ error: 'parâmetro inválido' }, 400);
      if (r === 'queda') throw new TypeError('fetch failed');
      if (r === 'queda_enviada') { registrar(p); throw new TypeError('fetch failed'); }
      return json({ sent: 'true', message: 'ok', id: registrar(p) });
    }
    if (rota === 'messages') return listaFora ? json({}, 503) : json({ messages: [...enviados].reverse().map(e => ({ id: Number(e.id), to: `${e.to}@c.us`, body: e.body, status: 'sent', created_at: Math.floor(e.em / 1000), sent_at: Math.floor(e.em / 1000) })) });
    if (rota === 'chats') return chatsFora ? json({}, 503) : json([...chats].map(([n, m]) => ({ id: `${n}@c.us`, name: n, isGroup: false, last_time: m.at(-1)?.timestamp })));
    if (rota === 'chats/messages') {
      if (chatsFora) return json({}, 503);
      return json(chats.get((url.searchParams.get('chatId') ?? '').replace('@c.us', '')) ?? []);
    }
    if (rota === 'instance/status') return json({ status: { accountStatus: { status: 'authenticated' } } });
    return json([]);
  });
  return {
    fetch: fetchSimulado,
    enviados,
    chats,
    proximas,
    tentativas: () => tentativas,
    listaForaDoAr: (v: boolean) => { listaFora = v; },
    chatsForaDoAr: (v: boolean) => { chatsFora = v; },
    /** Mensagem que o WhatsApp tem (o webhook pode ou não ter gravado). */
    noChat: (numero: string, m: Omit<MensagemDoChat, 'timestamp'> & { em?: Date }) => {
      const { em, ...resto } = m;
      chats.set(numero, [...(chats.get(numero) ?? []), { type: 'chat', fromMe: false, ...resto, timestamp: Math.floor((em ?? new Date()).getTime() / 1000) }]);
    },
    textosPara: (numero: string) => enviados.filter(e => e.to === numero).map(e => e.body),
  };
}
