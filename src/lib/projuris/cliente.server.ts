// Cliente HTTP do ProJuris ADV. Só no servidor: a Ana e o navegador nunca chamam a API.
// Credenciais (PROJURIS_CLIENT_ID e PROJURIS_CLIENT_SECRET) vêm do ambiente e nunca aparecem em logs, erros ou
// respostas. Só executa operações da lista fechada em operacoes.ts; não aceita caminho livre.
import { OPERACOES_PROJURIS, caminhoOperacao, type IdOperacaoProjuris } from './operacoes';
import { ErroProjuris } from './erros';
import { portaTokenBanco } from './token-compartilhado.server';

export const URL_AUTENTICACAO_PROJURIS = 'https://apigw.projurisadv.com.br/auth/token';
export const URL_SERVICOS_PROJURIS = 'https://api.projurisadv.com.br/adv-service/';

export { ErroProjuris, type TipoErroProjuris } from './erros';

export interface OpcoesClienteProjuris {
  credenciais?: () => { clientId: string; clientSecret: string };
  fetch?: typeof fetch;
  agora?: () => number;
  esperar?: (ms: number) => Promise<void>;
  /** Limite da API: 480 requisições por minuto. */
  limitePorMinuto?: number;
  timeoutMs?: number;
  /** Tentativas por chamada em 429, 5xx, falha de rede ou tempo esgotado. */
  tentativas?: number;
  /**
   * Token compartilhado entre as instâncias do servidor (14/12/2026). Sem ele, cada instância pede o próprio token; com
   * ele, a instância lê o token válido gravado por outra antes de pedir um novo e grava o que obtiver. Ver
   * `token-compartilhado.server.ts`.
   */
  tokenCompartilhado?: PortaTokenCompartilhado;
  /** Registro estruturado das recusas (padrão: console.error com JSON, sem credencial nem token). */
  registrar?: (evento: Record<string, unknown>) => void;
}

/** Token de acesso do ProJuris: valor, esquema ("Bearer") e o instante (ms) a partir do qual ele é renovado. */
export interface TokenProjuris { valor: string; esquema: string | undefined; expiraEm: number }

/** Onde o token compartilhado fica guardado (só no servidor). Falhas de leitura/gravação nunca param a chamada. */
export interface PortaTokenCompartilhado {
  ler: () => Promise<TokenProjuris | null>;
  gravar: (t: TokenProjuris) => Promise<void>;
}

/** De onde veio o token usado: memória da instância, registro compartilhado ou pedido novo ao ProJuris. */
export type OrigemTokenProjuris = 'memoria' | 'compartilhado' | 'novo';

export interface ChamadaProjuris {
  parametros?: Record<string, number>;
  consulta?: Record<string, string | number>;
  corpo?: unknown;
  /** Espera pela resposta nesta chamada (padrão do cliente: 15 s). A agenda, que devolve tudo sem paginação, usa mais. */
  timeoutMs?: number;
  /** Tentativas desta chamada, só para leitura (padrão do cliente: 3). Escrita é sempre uma. */
  tentativas?: number;
}

type Token = TokenProjuris;

/** Diagnóstico de uma resposta recusada, sem corpo, token nem credencial: só cabeçalhos técnicos e o título da página. */
function diagnosticoResposta(r: Response, texto: string): Record<string, unknown> {
  const h = (k: string) => r.headers.get(k)?.slice(0, 80) ?? null;
  const titulo = /<title[^>]*>([^<]{0,120})<\/title>/i.exec(texto)?.[1]?.trim() ?? null;
  let erro: string | null = null;
  try { const j = JSON.parse(texto) as { error?: unknown }; if (typeof j.error === 'string') erro = j.error.slice(0, 40); } catch { /* não é JSON */ }
  return { status: r.status, servidor: h('server'), cf_ray: h('cf-ray'), cf_mitigated: h('cf-mitigated'), tipo_conteudo: h('content-type'), titulo, erro };
}

/**
 * O mesmo diagnóstico em uma linha, para o Log de auditoria (15/12/2026: o painel da hospedagem não mostra os logs do
 * servidor). O fim do `cf-ray` é o ponto da Cloudflare que atendeu a chamada (ex.: GRU, FRA).
 */
function resumoDiagnostico(d: Record<string, unknown>): string {
  const s = (k: string) => typeof d[k] === 'string' ? String(d[k]) : '';
  const ponto = /-([A-Z]{3})$/.exec(s('cf_ray'))?.[1] ?? '';
  return [[s('servidor'), ponto].filter(Boolean).join(' '), s('cf_mitigated'), s('titulo') || s('erro')].filter(Boolean).join(', ').slice(0, 120);
}

export function criarClienteProjuris(o: OpcoesClienteProjuris = {}) {
  const credenciais = o.credenciais ?? (() => ({
    clientId: process.env['PROJURIS_CLIENT_ID']?.trim() ?? '',
    clientSecret: process.env['PROJURIS_CLIENT_SECRET']?.trim() ?? '',
  }));
  const executar: typeof fetch = o.fetch ?? ((...a) => fetch(...a));
  const agora = o.agora ?? Date.now;
  const esperar = o.esperar ?? (ms => new Promise<void>(r => setTimeout(r, ms)));
  const limite = Math.max(1, o.limitePorMinuto ?? 480);
  const timeoutMs = o.timeoutMs ?? 15000;
  const tentativas = Math.max(1, o.tentativas ?? 3);
  const porta = o.tokenCompartilhado;
  const registrar = o.registrar ?? (e => console.error(JSON.stringify(e)));

  let token: Token | undefined;
  let pedidoToken: Promise<Token> | undefined;
  const janela: number[] = [];

  /** Fila: no máximo `limite` requisições em qualquer janela de 60 segundos (por instância do servidor). */
  async function vaga() {
    for (;;) {
      const t = agora();
      while (janela[0] !== undefined && t - janela[0] >= 60000) janela.shift();
      if (janela.length < limite) { janela.push(t); return; }
      const primeiro = janela[0];
      if (primeiro !== undefined) await esperar(Math.max(1, 60000 - (t - primeiro)));
    }
  }

  function espera(tentativa: number, retryAfter?: string | null) {
    const s = Number(retryAfter);
    if (retryAfter && Number.isFinite(s) && s >= 0) return Math.min(30000, s * 1000);
    return Math.min(8000, 500 * 2 ** (tentativa - 1));
  }

  async function requisitar(url: string, init: RequestInit, limiteMs = timeoutMs): Promise<Response> {
    const ctrl = new AbortController();
    const relogio = setTimeout(() => ctrl.abort(), limiteMs);
    try {
      // O servidor publicado não aceita redirect 'error'; 'manual' + recusa de 3xx mantém o mesmo efeito.
      const r = await executar(url, { ...init, signal: ctrl.signal, redirect: 'manual' });
      if (r.status >= 300 && r.status < 400) { await r.body?.cancel().catch(() => undefined); throw new Error('redirecionamento'); }
      return r;
    } catch (e) {
      console.error('ProJuris fetch:', e instanceof Error ? e.message : 'erro');
      throw ctrl.signal.aborted
        ? new ErroProjuris('tempo', 'O ProJuris não respondeu a tempo.')
        : new ErroProjuris('indisponivel', 'Falha de comunicação com o ProJuris.');
    } finally {
      clearTimeout(relogio);
    }
  }

  async function novoToken(): Promise<Token> {
    const { clientId, clientSecret } = credenciais();
    if (!clientId || !clientSecret) throw new ErroProjuris('configuracao', 'Credenciais do ProJuris não configuradas.');
    for (let tentativa = 1; ; tentativa++) {
      await vaga();
      let r: Response;
      try {
        r = await requisitar(URL_AUTENTICACAO_PROJURIS, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
          body: new URLSearchParams({ grant_type: 'client_credentials', client_id: clientId, client_secret: clientSecret }).toString(),
        });
      } catch (e) {
        if (tentativa < tentativas) { await esperar(espera(tentativa)); continue; }
        throw e;
      }
      if ((r.status === 429 || r.status >= 500) && tentativa < tentativas) {
        await r.body?.cancel().catch(() => undefined);
        await esperar(espera(tentativa, r.headers.get('Retry-After')));
        continue;
      }
      if (r.status === 429 || r.status >= 500) {
        await r.body?.cancel().catch(() => undefined);
        throw new ErroProjuris(r.status === 429 ? 'limite' : 'indisponivel', 'ProJuris indisponível para autenticação.', r.status);
      }
      const texto = await r.text().catch(() => '');
      let corpo: { access_token?: unknown; expires_in?: unknown; token_type?: unknown } | undefined;
      try { corpo = JSON.parse(texto) as typeof corpo; } catch { corpo = undefined; }
      if (!r.ok || typeof corpo?.access_token !== 'string' || !corpo.access_token) {
        // 14/12/2026: o pedido de token era recusado (403) só em parte das chamadas; o registro diz quem recusou
        // (cabeçalhos do servidor e da Cloudflare, título da página) para a causa poder ser confirmada.
        const diagnostico = diagnosticoResposta(r, texto);
        registrar({ evento: 'projuris_token_recusado', ...diagnostico });
        throw new ErroProjuris('autenticacao', 'Credencial recusada pelo ProJuris.', r.status, resumoDiagnostico(diagnostico));
      }
      const segundos = typeof corpo.expires_in === 'number' && corpo.expires_in > 0 ? corpo.expires_in : 300;
      const esquema = typeof corpo.token_type === 'string' && corpo.token_type.trim() ? corpo.token_type.trim() : undefined;
      // Renova 60 s antes do vencimento informado em expires_in.
      return { valor: corpo.access_token, esquema, expiraEm: agora() + Math.max(10, segundos - 60) * 1000 };
    }
  }

  let origemUltimo: OrigemTokenProjuris = 'memoria';

  async function lerCompartilhado(recusado?: string): Promise<Token | null> {
    if (!porta) return null;
    const t = await porta.ler().catch(() => null);
    return t && t.valor && t.valor !== recusado && agora() < t.expiraEm ? t : null;
  }

  /**
   * Token para esta instância: o compartilhado (gravado por outra instância) se ainda valer; senão um novo, que passa
   * a ser o compartilhado. Se o ProJuris recusar o pedido de token aqui, relê o compartilhado (outra instância pode ter
   * acabado de gravar um) antes de desistir. `recusado`: token que a API acabou de recusar (401), nunca reaproveitado.
   */
  async function obterToken(recusado?: string): Promise<Token> {
    const { clientId, clientSecret } = credenciais();
    if (!clientId || !clientSecret) throw new ErroProjuris('configuracao', 'Credenciais do ProJuris não configuradas.');
    const guardado = await lerCompartilhado(recusado);
    if (guardado) { origemUltimo = 'compartilhado'; return guardado; }
    try {
      const t = await novoToken();
      origemUltimo = 'novo';
      if (porta) await porta.gravar(t).catch(() => undefined);
      return t;
    } catch (e) {
      const outro = e instanceof ErroProjuris && e.tipo !== 'configuracao' ? await lerCompartilhado(recusado) : null;
      if (outro) { origemUltimo = 'compartilhado'; return outro; }
      throw e;
    }
  }

  /** Token em cache até perto do vencimento; pedidos simultâneos compartilham a mesma autenticação. */
  async function tokenValido(renovar = false, recusado?: string): Promise<Token> {
    if (renovar) token = undefined;
    if (token && agora() < token.expiraEm) { origemUltimo = 'memoria'; return token; }
    pedidoToken ??= obterToken(recusado).then(t => (token = t)).finally(() => { pedidoToken = undefined; });
    return pedidoToken;
  }

  /** Executa uma operação da lista fechada e devolve o JSON da resposta (null quando vazia). */
  async function chamar<T = unknown>(id: IdOperacaoProjuris, c: ChamadaProjuris = {}): Promise<T> {
    const op = OPERACOES_PROJURIS[id];
    const maxTentativas = op.somenteLeitura ? Math.max(1, c.tentativas ?? tentativas) : 1;
    if (op.metodo === 'GET' && c.corpo !== undefined) throw new ErroProjuris('resposta', 'Consulta inválida para o ProJuris.');
    const url = new URL(caminhoOperacao(id, c.parametros), URL_SERVICOS_PROJURIS);
    for (const [k, v] of Object.entries(c.consulta ?? {})) url.searchParams.set(k, String(v));
    let renovado = false;
    let tentativa = 1;
    for (;;) {
      const t = await tokenValido();
      await vaga();
      let r: Response;
      try {
        r = await requisitar(url.toString(), {
          method: op.metodo,
          headers: { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: t.esquema ? `${t.esquema} ${t.valor}` : t.valor },
          // PUT sem corpo existe (concluir compromisso); só envia body quando a chamada trouxer um.
          ...(op.metodo !== 'GET' && c.corpo !== undefined ? { body: JSON.stringify(c.corpo) } : {}),
        }, c.timeoutMs ?? timeoutMs);
      } catch (e) {
        if (tentativa < maxTentativas) { await esperar(espera(tentativa)); tentativa++; continue; }
        throw e;
      }
      if (r.ok) {
        const texto = await r.text();
        if (!texto.trim()) return null as T;
        try { return JSON.parse(texto) as T; } catch { throw new ErroProjuris('resposta', 'Resposta inválida do ProJuris.', r.status); }
      }
      let negado: string | undefined;
      if (r.status === 403) {
        const texto = await r.text().catch(() => '');
        const diagnostico = diagnosticoResposta(r, texto);
        registrar({ evento: 'projuris_acesso_negado', operacao: id, ...diagnostico });
        negado = resumoDiagnostico(diagnostico);
      } else await r.body?.cancel().catch(() => undefined);
      // Token vencido ou revogado: renova uma única vez, sem contar como tentativa.
      if (r.status === 401 && !renovado) { renovado = true; await tokenValido(true, t.valor); continue; }
      if (r.status === 401) throw new ErroProjuris('autenticacao', 'Credencial recusada pelo ProJuris.', 401);
      if (r.status === 403) throw new ErroProjuris('sem_permissao', 'O usuário da integração não tem permissão para esta consulta no ProJuris.', 403, negado);
      if ((r.status === 429 || r.status >= 500) && tentativa < maxTentativas) {
        await esperar(espera(tentativa, r.headers.get('Retry-After')));
        tentativa++;
        continue;
      }
      if (r.status === 429) throw new ErroProjuris('limite', 'Limite de requisições do ProJuris atingido.', 429);
      if (r.status >= 500) throw new ErroProjuris('indisponivel', 'ProJuris indisponível no momento.', r.status);
      throw new ErroProjuris('resposta', 'O ProJuris recusou a consulta.', r.status);
    }
  }

  /**
   * Verificação de prontidão: só obtém um token novo (nunca o compartilhado, para conferir as credenciais de verdade);
   * não consulta nenhum dado.
   */
  async function verificarAutenticacao(): Promise<true> {
    token = undefined;
    const t = await novoToken();
    token = t;
    if (porta) await porta.gravar(t).catch(() => undefined);
    return true;
  }

  /**
   * Garante um token válido por pelo menos `margemMs` (sem consultar dado nenhum). Com margem, o token que venceria
   * antes disso é trocado por um novo, gravado como compartilhado: o monitor de 5 min chama assim para o webhook
   * sempre achar um token válido. Devolve de onde veio o token.
   */
  async function garantirToken(margemMs = 0): Promise<OrigemTokenProjuris> {
    // Sem credencial a integração não está configurada: nenhum token (nem o compartilhado) vale.
    const { clientId, clientSecret } = credenciais();
    if (!clientId || !clientSecret) throw new ErroProjuris('configuracao', 'Credenciais do ProJuris não configuradas.');
    const guardado = await lerCompartilhado();
    if (token && agora() + margemMs < token.expiraEm) {
      // O token desta instância pode não ter chegado ao registro (15/12/2026: obtido com o banco fora do ar). Sem isto o
      // monitor respondia "memoria" e o webhook, em outra instância, continuava sem token nenhum para usar.
      if (porta && !(guardado && agora() + margemMs < guardado.expiraEm)) await porta.gravar(token).catch(() => undefined);
      return 'memoria';
    }
    if (guardado && agora() + margemMs < guardado.expiraEm) { token = guardado; return 'compartilhado'; }
    if (margemMs <= 0) { await tokenValido(); return origemUltimo; }
    const t = await novoToken();
    token = t;
    if (porta) await porta.gravar(t).catch(() => undefined);
    return 'novo';
  }

  return { chamar, verificarAutenticacao, garantirToken };
}

export type ClienteProjuris = ReturnType<typeof criarClienteProjuris>;

/**
 * Instância do servidor; a fila vale por instância. O token é compartilhado entre as instâncias pelo registro interno
 * `projuris-token` (só o servidor lê; 14/12/2026): o webhook do WhatsApp usa o token obtido pelo monitor.
 */
export const projuris = criarClienteProjuris({ tokenCompartilhado: portaTokenBanco() });
