// Token do ProJuris compartilhado entre as instâncias do servidor e diagnóstico das recusas (14/12/2026). Caso real: o
// pedido de token feito dentro do webhook do WhatsApp era recusado (403) e a Anne passava o cliente para a equipe; o
// monitor de 5 min, com a mesma credencial, lia a agenda. ProJuris simulado; nenhuma chamada real.
import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';
import { criarClienteProjuris, URL_AUTENTICACAO_PROJURIS, ErroProjuris, type TokenProjuris } from '@/lib/projuris/cliente.server';
import { ID_TOKEN_PROJURIS, portaTokenBanco, tokenDoRegistro } from '@/lib/projuris/token-compartilhado.server';
import { conferirAcessoProjuris } from '@/lib/projuris/acesso.server';

const CRED = { clientId: 'id-ficticio', clientSecret: 'segredo-ficticio' };
type Resposta = { status: number; corpo?: unknown; texto?: string; headers?: Record<string, string> };

function simulado(rotas: (url: string) => Resposta) {
  const chamadas: { url: string; init: RequestInit }[] = [];
  const f = (async (url: string | URL | Request, init: RequestInit = {}) => {
    const u = String(url);
    chamadas.push({ url: u, init });
    const r = rotas(u);
    return new Response(r.texto ?? (r.corpo === undefined ? null : JSON.stringify(r.corpo)), { status: r.status, headers: r.headers ?? {} });
  }) as typeof fetch;
  return { f, chamadas, auth: () => chamadas.filter(c => c.url === URL_AUTENTICACAO_PROJURIS).length };
}

function relogio(t0 = 1_000_000) {
  let t = t0;
  return { agora: () => t, esperar: async (ms: number) => { t += ms; }, avancar: (ms: number) => { t += ms; } };
}

/** Porta em memória, como o registro `projuris-token` do banco. */
function porta(inicial: TokenProjuris | null = null) {
  let guardado = inicial;
  const gravados: TokenProjuris[] = [];
  return { porta: { ler: vi.fn(async () => guardado), gravar: vi.fn(async (t: TokenProjuris) => { guardado = t; gravados.push(t); }) }, gravados, definir: (t: TokenProjuris | null) => { guardado = t; } };
}

const token = (valor: string, expires_in = 900) => ({ status: 200, corpo: { access_token: valor, expires_in, token_type: 'Bearer' } });
const PAGINA_BLOQUEIO = '<!DOCTYPE html><html><head><title>Attention Required! | Cloudflare</title></head><body>bloqueado</body></html>';
const auth = (c: { init: RequestInit }) => (c.init.headers as Record<string, string>)['Authorization'];

describe('token compartilhado entre as instâncias', () => {
  it('usa o token válido gravado por outra instância, sem pedir token novo', async () => {
    const r = relogio();
    const p = porta({ valor: 'do-monitor', esquema: 'Bearer', expiraEm: r.agora() + 300_000 });
    const { f, chamadas, auth: nAuth } = simulado(() => ({ status: 200, corpo: { ok: true } }));
    const c = criarClienteProjuris({ credenciais: () => CRED, fetch: f, agora: r.agora, esperar: r.esperar, tokenCompartilhado: p.porta });
    await c.chamar('pessoa.obter', { parametros: { codigo: 1 } });
    expect(nAuth()).toBe(0);
    expect(auth(chamadas[0]!)).toBe('Bearer do-monitor');
  });

  it('sem token gravado: pede um novo e grava para as outras instâncias', async () => {
    const r = relogio();
    const p = porta();
    const { f, auth: nAuth } = simulado(u => u === URL_AUTENTICACAO_PROJURIS ? token('novo-1') : { status: 200, corpo: {} });
    const c = criarClienteProjuris({ credenciais: () => CRED, fetch: f, agora: r.agora, esperar: r.esperar, tokenCompartilhado: p.porta });
    await c.chamar('pessoa.obter', { parametros: { codigo: 1 } });
    expect(nAuth()).toBe(1);
    expect(p.gravados).toEqual([{ valor: 'novo-1', esquema: 'Bearer', expiraEm: r.agora() + 840_000 }]);
  });

  it('token gravado vencido não é usado', async () => {
    const r = relogio();
    const p = porta({ valor: 'velho', esquema: 'Bearer', expiraEm: r.agora() - 1 });
    const { f, chamadas } = simulado(u => u === URL_AUTENTICACAO_PROJURIS ? token('novo-2') : { status: 200, corpo: {} });
    const c = criarClienteProjuris({ credenciais: () => CRED, fetch: f, agora: r.agora, esperar: r.esperar, tokenCompartilhado: p.porta });
    await c.chamar('pessoa.obter', { parametros: { codigo: 1 } });
    expect(auth(chamadas.at(-1)!)).toBe('Bearer novo-2');
  });

  it('pedido de token recusado aqui (403): relê o compartilhado e segue com o token que o monitor acabou de gravar', async () => {
    const r = relogio();
    const p = porta();
    const registros: Record<string, unknown>[] = [];
    let recusas = 0;
    const { f, chamadas } = simulado(u => {
      if (u === URL_AUTENTICACAO_PROJURIS) { recusas++; p.definir({ valor: 'do-monitor', esquema: 'Bearer', expiraEm: r.agora() + 300_000 }); return { status: 403, texto: PAGINA_BLOQUEIO, headers: { 'content-type': 'text/html', server: 'cloudflare', 'cf-ray': 'abc123-FRA', 'cf-mitigated': 'challenge' } }; }
      return { status: 200, corpo: { ok: true } };
    });
    const c = criarClienteProjuris({ credenciais: () => CRED, fetch: f, agora: r.agora, esperar: r.esperar, tokenCompartilhado: p.porta, registrar: e => registros.push(e) });
    await expect(c.chamar('pessoa.obter', { parametros: { codigo: 1 } })).resolves.toEqual({ ok: true });
    expect(recusas).toBe(1);
    expect(auth(chamadas.at(-1)!)).toBe('Bearer do-monitor');
    // Diagnóstico da recusa: quem recusou, sem corpo, credencial nem token.
    expect(registros).toEqual([{ evento: 'projuris_token_recusado', status: 403, servidor: 'cloudflare', cf_ray: 'abc123-FRA', cf_mitigated: 'challenge', tipo_conteudo: 'text/html', titulo: 'Attention Required! | Cloudflare', erro: null }]);
    expect(JSON.stringify(registros)).not.toMatch(/segredo-ficticio|id-ficticio|bloqueado/);
  });

  it('pedido de token recusado e nenhum compartilhado: erro de autenticação (sem segredo na mensagem)', async () => {
    const p = porta();
    const { f } = simulado(() => ({ status: 403, texto: PAGINA_BLOQUEIO, headers: { 'content-type': 'text/html' } }));
    const c = criarClienteProjuris({ credenciais: () => CRED, fetch: f, esperar: async () => {}, tokenCompartilhado: p.porta, registrar: () => undefined });
    const erro = (await c.chamar('pessoa.obter', { parametros: { codigo: 1 } }).catch((e: unknown) => e)) as ErroProjuris;
    expect(erro).toBeInstanceOf(ErroProjuris);
    expect(erro).toMatchObject({ tipo: 'autenticacao', status: 403 });
    expect(JSON.stringify({ m: erro.message, s: erro.stack })).not.toMatch(/segredo-ficticio|id-ficticio/);
  });

  it('API recusa o token compartilhado (401): não o reaproveita; pede outro e grava', async () => {
    const r = relogio();
    const p = porta({ valor: 'revogado', esquema: 'Bearer', expiraEm: r.agora() + 300_000 });
    const { f, chamadas } = simulado(u => u === URL_AUTENTICACAO_PROJURIS ? token('novo-3') : { status: 200, corpo: { ok: true } });
    const respostas = [401];
    const f2 = (async (url: string | URL | Request, init: RequestInit = {}) => {
      if (String(url) !== URL_AUTENTICACAO_PROJURIS && respostas.length) { chamadas.push({ url: String(url), init }); return new Response(null, { status: respostas.shift() ?? 500 }); }
      return f(url, init);
    }) as typeof fetch;
    const c = criarClienteProjuris({ credenciais: () => CRED, fetch: f2, agora: r.agora, esperar: r.esperar, tokenCompartilhado: p.porta });
    await expect(c.chamar('pessoa.obter', { parametros: { codigo: 1 } })).resolves.toEqual({ ok: true });
    expect(chamadas.filter(x => x.url !== URL_AUTENTICACAO_PROJURIS).map(auth)).toEqual(['Bearer revogado', 'Bearer novo-3']);
    expect(p.gravados.map(t => t.valor)).toEqual(['novo-3']);
  });

  it('falha da porta (banco fora) não para a chamada: pede o próprio token, como antes', async () => {
    const { f } = simulado(u => u === URL_AUTENTICACAO_PROJURIS ? token('proprio') : { status: 200, corpo: { ok: true } });
    const c = criarClienteProjuris({ credenciais: () => CRED, fetch: f, esperar: async () => {}, tokenCompartilhado: { ler: async () => { throw new Error('banco fora'); }, gravar: async () => { throw new Error('banco fora'); } } });
    await expect(c.chamar('pessoa.obter', { parametros: { codigo: 1 } })).resolves.toEqual({ ok: true });
  });

  it('sem credencial configurada: não lê o compartilhado nem chama o ProJuris', async () => {
    const p = porta({ valor: 'x', esquema: 'Bearer', expiraEm: Date.now() + 300_000 });
    const { f, chamadas } = simulado(() => token('x'));
    const c = criarClienteProjuris({ credenciais: () => ({ clientId: '', clientSecret: '' }), fetch: f, tokenCompartilhado: p.porta });
    await expect(c.garantirToken()).rejects.toMatchObject({ tipo: 'configuracao' });
    expect(p.porta.ler).not.toHaveBeenCalled();
    expect(chamadas).toHaveLength(0);
  });
});

describe('renovação pelo monitor e verificação de prontidão', () => {
  // 15/12/2026: o banco ficou fora do ar; o token obtido nesse período nunca chegou ao registro, o monitor respondia
  // "memoria" a cada ciclo e o webhook, em outra instância, continuou sem token (recusa às 15:01, com o banco de volta).
  it('token só na memória desta instância: é gravado para as outras assim que o banco volta', async () => {
    const r = relogio();
    let guardado: TokenProjuris | null = null, bancoFora = true;
    const p = { ler: async () => { if (bancoFora) throw new Error('banco fora'); return guardado; }, gravar: vi.fn(async (t: TokenProjuris) => { if (bancoFora) throw new Error('banco fora'); guardado = t; }) };
    const { f, auth: nAuth } = simulado(() => token('do-monitor', 3600));
    const c = criarClienteProjuris({ credenciais: () => CRED, fetch: f, agora: r.agora, esperar: r.esperar, tokenCompartilhado: p });
    await expect(c.garantirToken(360_000)).resolves.toBe('novo');
    expect(guardado).toBeNull();
    bancoFora = false;
    await expect(c.garantirToken(360_000)).resolves.toBe('memoria');
    expect(guardado).toMatchObject({ valor: 'do-monitor' });
    expect(nAuth()).toBe(1);
    // Já gravado: não grava de novo a cada ciclo.
    p.gravar.mockClear();
    await c.garantirToken(360_000);
    expect(p.gravar).not.toHaveBeenCalled();
  });

  it('garantirToken com margem: renova o token que venceria antes da próxima verificação e grava', async () => {
    const r = relogio();
    const p = porta({ valor: 'quase-vencido', esquema: 'Bearer', expiraEm: r.agora() + 120_000 });
    const { f, auth: nAuth } = simulado(() => token('renovado', 3600));
    const c = criarClienteProjuris({ credenciais: () => CRED, fetch: f, agora: r.agora, esperar: r.esperar, tokenCompartilhado: p.porta });
    await expect(c.garantirToken(360_000)).resolves.toBe('novo');
    expect(nAuth()).toBe(1);
    expect(p.gravados.map(t => t.valor)).toEqual(['renovado']);
    // Válido além da margem: nada é pedido.
    await expect(c.garantirToken(360_000)).resolves.toBe('memoria');
    expect(nAuth()).toBe(1);
  });

  it('garantirToken sem margem usa o compartilhado válido', async () => {
    const r = relogio();
    const p = porta({ valor: 'do-monitor', esquema: 'Bearer', expiraEm: r.agora() + 200_000 });
    const { f, auth: nAuth } = simulado(() => token('x'));
    const c = criarClienteProjuris({ credenciais: () => CRED, fetch: f, agora: r.agora, tokenCompartilhado: p.porta });
    await expect(c.garantirToken()).resolves.toBe('compartilhado');
    expect(nAuth()).toBe(0);
  });

  it('verificarAutenticacao sempre confere a credencial com um token novo (nunca só o compartilhado)', async () => {
    const r = relogio();
    const p = porta({ valor: 'do-monitor', esquema: 'Bearer', expiraEm: r.agora() + 300_000 });
    const { f, auth: nAuth } = simulado(() => token('conferido'));
    const c = criarClienteProjuris({ credenciais: () => CRED, fetch: f, agora: r.agora, tokenCompartilhado: p.porta });
    await expect(c.verificarAutenticacao()).resolves.toBe(true);
    expect(nAuth()).toBe(1);
    expect(p.gravados.map(t => t.valor)).toEqual(['conferido']);
  });
});

describe('diagnóstico do acesso negado na API (403)', () => {
  it('registra operação e cabeçalhos técnicos, sem o corpo da resposta', async () => {
    const registros: Record<string, unknown>[] = [];
    const { f } = simulado(u => u === URL_AUTENTICACAO_PROJURIS ? token('t') : { status: 403, corpo: { mensagem: 'dado interno do cliente' }, headers: { 'content-type': 'application/json', 'cf-ray': 'r1-GRU' } });
    const c = criarClienteProjuris({ credenciais: () => CRED, fetch: f, esperar: async () => {}, registrar: e => registros.push(e) });
    await expect(c.chamar('tarefa.calendario', { corpo: {} })).rejects.toMatchObject({ tipo: 'sem_permissao', status: 403 });
    expect(registros).toEqual([expect.objectContaining({ evento: 'projuris_acesso_negado', operacao: 'tarefa.calendario', status: 403, cf_ray: 'r1-GRU' })]);
    expect(JSON.stringify(registros)).not.toContain('dado interno');
  });
});

describe('registro do token no banco (só servidor)', () => {
  it('formato inválido vale como "sem token"', () => {
    expect(tokenDoRegistro(null)).toBeNull();
    expect(tokenDoRegistro({ valor: '', expiraEm: 1 })).toBeNull();
    expect(tokenDoRegistro({ valor: 'a', expiraEm: 'amanhã' })).toBeNull();
    expect(tokenDoRegistro({ valor: 'a', esquema: 'Bearer', expiraEm: 5 })).toEqual({ valor: 'a', esquema: 'Bearer', expiraEm: 5 });
  });

  it('lê e grava só o registro projuris-token da tabela interna', async () => {
    const usados: { tabela: string; id?: unknown; upsert?: unknown }[] = [];
    const db = { from(tabela: string) {
      const q = {
        select: () => q,
        eq: (_c: string, id: unknown) => { usados.push({ tabela, id }); return q; },
        maybeSingle: async () => ({ error: null, data: { estado: { valor: 'gravado', esquema: 'Bearer', expiraEm: 99 } } }),
        upsert: async (v: unknown) => { usados.push({ tabela, upsert: v }); return { error: null }; },
      };
      return q;
    } } as unknown as SupabaseClient<Database>;
    const p = portaTokenBanco(async () => db);
    await expect(p.ler()).resolves.toEqual({ valor: 'gravado', esquema: 'Bearer', expiraEm: 99 });
    await p.gravar({ valor: 'novo', esquema: 'Bearer', expiraEm: 123 });
    expect(usados[0]).toEqual({ tabela: 'ana_monitoramento', id: ID_TOKEN_PROJURIS });
    expect(usados[1]).toMatchObject({ tabela: 'ana_monitoramento', upsert: { id: 'projuris-token', estado: { valor: 'novo', esquema: 'Bearer', expiraEm: 123 } } });
  });
});

describe('conferência de acesso antes de reservar', () => {
  it('devolve só o tipo da falha', async () => {
    await expect(conferirAcessoProjuris(async () => 'memoria')).resolves.toBeUndefined();
    await expect(conferirAcessoProjuris(async () => { throw new ErroProjuris('autenticacao', 'Credencial recusada pelo ProJuris.', 403); })).resolves.toEqual({ tipo: 'autenticacao', status: 403 });
    await expect(conferirAcessoProjuris(async () => { throw new Error('rede'); })).resolves.toEqual({ tipo: 'erro', status: null });
  });
});
