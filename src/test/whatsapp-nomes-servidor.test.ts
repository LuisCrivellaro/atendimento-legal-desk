// Sincronização dos nomes da agenda do WhatsApp no servidor (10/12/2026): só leitura no UltraMsg, grava só
// office_workspace.dados.agendaWhatsApp e nunca muda caso, conversa, mensagem, vínculo nem nome jurídico.
import { describe, expect, it, vi, afterEach, beforeEach } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';
import {
  INTERVALO_MINIMO_MS, INTERVALO_SINCRONIZACAO_MS, lerChavesConversas, nomeSalvoDaConversa, sincronizacaoDevida, sincronizarNomesWhatsApp,
} from '@/lib/atendimento/nomes-contatos.server';
import { atualizarNomesWhatsApp } from '@/lib/atendimento/nomes-contatos.functions';
import { chaveNomeContato, type AgendaWhatsApp } from '@/lib/atendimento/nomes-contatos';
vi.mock('@tanstack/react-start', () => ({ createServerFn: () => { const b = { middleware: () => b, inputValidator: () => b, handler: (fn: unknown) => fn }; return b; } }));
vi.mock('@/integrations/supabase/auth-middleware', () => ({ requireSupabaseAuth: {} }));

const TEL = '5511999990001';
const K = chaveNomeContato(`${TEL}@c.us`);
type Caso = { id: string; telefone: string | null; origem: string | null };

/** Banco falso: office_workspace com conferência de versão e casos lidos em páginas. */
function banco(opcoes: { dados?: Record<string, unknown>; casos?: Caso[]; conflitos?: number; papeis?: string[] } = {}) {
  let dados: Record<string, unknown> = opcoes.dados ?? { training: { instrucoes: 'Preservar' }, casos: { legal: { peticao: 'Original' } } };
  let versao = 'v0';
  let conflitos = opcoes.conflitos ?? 0;
  const casos = opcoes.casos ?? [{ id: 'c1', telefone: TEL, origem: 'whatsapp' }];
  const registro = { gravacoes: 0, escritasEmCasos: 0, paginas: [] as [number, number][], owners: [] as string[] };
  const db = {
    rpc: async () => ({ data: 'owner', error: null }),
    from(table: string) {
      let patch: Record<string, unknown> | undefined;
      let faixa: [number, number] | undefined;
      const filtros: Record<string, unknown> = {};
      const resultado = () => {
        if (table === 'user_roles') return { error: null, data: (opcoes.papeis ?? []).map(role => ({ role })) };
        if (table === 'casos') {
          if (patch) { registro.escritasEmCasos++; return { error: null, data: [] }; }
          const [de, ate] = faixa ?? [0, casos.length];
          registro.paginas.push([de, ate]);
          return { error: null, data: casos.slice(de, ate + 1) };
        }
        if (patch) {
          if (conflitos > 0) { conflitos--; versao = `${versao}x`; return { error: null, data: [] }; }
          if (filtros['updated_at'] !== versao) return { error: null, data: [] };
          registro.gravacoes++; dados = patch['dados'] as Record<string, unknown>; versao = String(patch['updated_at']);
          return { error: null, data: [{ owner_id: 'owner' }] };
        }
        const agenda = dados['agendaWhatsApp'] as AgendaWhatsApp | undefined;
        return { error: null, data: { dados, updated_at: versao, contatos: agenda?.contatos ?? null } };
      };
      const q = {
        select: () => q,
        eq: (f: string, v: unknown) => { filtros[f] = v; if (f === 'owner_id') registro.owners.push(String(v)); return q; },
        order: () => q,
        range: (de: number, ate: number) => { faixa = [de, ate]; return q; },
        update: (p: Record<string, unknown>) => { patch = p; return q; },
        maybeSingle: async () => resultado(),
        then: (f: (r: ReturnType<typeof resultado>) => unknown, r?: (e: unknown) => unknown) => Promise.resolve(resultado()).then(f, r),
      };
      return q;
    },
  } as unknown as SupabaseClient<Database>;
  return { db, registro, get dados() { return dados; }, get agenda() { return dados['agendaWhatsApp'] as AgendaWhatsApp | undefined; } };
}

const resposta = (corpo: unknown, status = 200) => ({ ok: status < 400, status, json: async () => corpo });
const listaBoa = [
  { id: `${TEL}@c.us`, isMyContact: true, name: '439 – Tinia Regina', pushname: 'Tinia' },
  { id: '5521999990001@c.us', isMyContact: true, name: 'Contato sem conversa' },
];

beforeEach(() => { vi.stubEnv('ULTRAMSG_INSTANCE_ID', 'instancia-teste'); vi.stubEnv('ULTRAMSG_TOKEN', 'token-secreto'); });
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe('sincronização manual', () => {
  it('grava só a agenda do escritório, só para números com conversa, sem tocar em casos nem no resto da área de trabalho', async () => {
    const f = vi.fn().mockImplementation(async (url: string) => (url.includes('/contacts/image') ? resposta({ success: 'https://cdn.exemplo/foto.jpg' }) : resposta(listaBoa)));
    vi.stubGlobal('fetch', f);
    const h = banco();
    const r = await sincronizarNomesWhatsApp(h.db, 'owner');
    expect(r.resumo).toMatchObject({ status: 'ok', origem: 'manual', sincronizados: 1, salvos: 1, novos: 1, erros: [] });
    expect(Object.keys(h.agenda!.contatos)).toEqual([K]);
    expect(h.agenda!.contatos[K]).toMatchObject({ agenda: '439 – Tinia Regina', salvo: true, perfil: 'Tinia', chatId: `${TEL}@c.us`, foto: 'https://cdn.exemplo/foto.jpg' });
    expect(h.dados['training']).toEqual({ instrucoes: 'Preservar' });
    expect(h.dados['casos']).toEqual({ legal: { peticao: 'Original' } });
    expect(h.registro.escritasEmCasos).toBe(0);
    expect(h.registro.owners.every(o => o === 'owner')).toBe(true);
    // Só leitura: /contacts e /contacts/image, sempre GET (sem corpo nem método de escrita).
    for (const [url, init] of f.mock.calls as [string, RequestInit | undefined][]) {
      expect(url).toMatch(/^https:\/\/api\.ultramsg\.com\/instancia-teste\/contacts(\/image)?\?/);
      expect(init?.method ?? 'GET').toBe('GET');
      expect(init?.body).toBeUndefined();
    }
  });

  it.each([
    ['HTTP 503', () => Promise.resolve(resposta({}, 503)), 'HTTP 503'],
    ['tempo esgotado', () => Promise.reject(new Error('timeout')), 'não respondeu a tempo'],
    ['lista vazia', () => Promise.resolve(resposta([])), 'agenda vazia'],
    ['formato inesperado', () => Promise.resolve(resposta({ error: 'x' })), 'formato não confirmado'],
  ])('falha (%s) preserva os nomes e registra o erro sem expor o token', async (_nome, fetchFalho, trecho) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(resposta(listaBoa)));
    const h = banco();
    await sincronizarNomesWhatsApp(h.db, 'owner');
    const antes = structuredClone(h.agenda!.contatos);
    vi.stubGlobal('fetch', vi.fn().mockImplementation(fetchFalho));
    const r = await sincronizarNomesWhatsApp(h.db, 'owner');
    expect(r.resumo?.status).toBe('erro');
    expect(r.resumo?.motivo).toContain(trecho);
    expect(JSON.stringify(r.resumo)).not.toContain('token-secreto');
    expect(h.agenda!.contatos).toEqual(antes);
    expect(h.agenda!.contatos[K]?.agenda).toBe('439 – Tinia Regina');
  });

  it('sem configuração do WhatsApp, nada é lido e nenhum nome muda', async () => {
    vi.stubEnv('ULTRAMSG_TOKEN', '');
    const f = vi.fn();
    vi.stubGlobal('fetch', f);
    const h = banco();
    const r = await sincronizarNomesWhatsApp(h.db, 'owner');
    expect(r.resumo).toMatchObject({ status: 'erro', motivo: 'WhatsApp não configurado.' });
    expect(f).not.toHaveBeenCalled();
  });

  it('grava com conferência de versão: escrita concorrente faz reler e tentar de novo', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async (url: string) => (url.includes('/image') ? resposta({}) : resposta(listaBoa))));
    const h = banco({ conflitos: 2 });
    const r = await sincronizarNomesWhatsApp(h.db, 'owner');
    expect(r.resumo?.status).toBe('ok');
    expect(h.registro.gravacoes).toBe(1);
    expect(h.agenda!.contatos[K]?.agenda).toBe('439 – Tinia Regina');
  });

  it('remoção em massa retida só é aplicada com confirmação', async () => {
    const casos = Array.from({ length: 10 }, (_, i) => ({ id: `c${i}`, telefone: `55119888800${i}0`, origem: 'whatsapp' }));
    const salvos = casos.map(c => ({ id: `${c.telefone}@c.us`, isMyContact: true, name: `Cliente ${c.id}` }));
    const h = banco({ casos });
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async (url: string) => (url.includes('/image') ? resposta({}) : resposta(salvos))));
    await sincronizarNomesWhatsApp(h.db, 'owner');
    const apagados = salvos.map((s, i) => (i < 7 ? { id: s.id, isMyContact: false } : s));
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async (url: string) => (url.includes('/image') ? resposta({}) : resposta(apagados))));
    const retida = await sincronizarNomesWhatsApp(h.db, 'owner');
    expect(retida.resumo).toMatchObject({ status: 'parcial', removidosRetidos: 7 });
    expect(Object.values(h.agenda!.contatos).filter(c => c.agenda)).toHaveLength(10);
    const confirmada = await sincronizarNomesWhatsApp(h.db, 'owner', { confirmarRemocoes: true });
    expect(confirmada.resumo).toMatchObject({ status: 'ok', removidos: 7 });
    expect(Object.values(h.agenda!.contatos).filter(c => c.agenda)).toHaveLength(3);
    expect(Object.keys(h.agenda!.copiaAnterior?.contatos ?? {})).toHaveLength(7);
  });
});

describe('sincronização automática (monitor de 5 min)', () => {
  const agora = new Date('2026-12-10T15:00:00Z');
  const ha = (ms: number) => new Date(agora.getTime() - ms).toISOString();
  const agenda = (sincronizadoEm: string, ultima: string, contatos: Record<string, { telefone: string }> = { [K]: { telefone: TEL } }) =>
    ({ contatos, sincronizadoEm, ambiguos: 0, ultimaSincronizacao: { em: ultima } }) as unknown as AgendaWhatsApp;

  it('é devida sem leitura boa há 15 min ou com conversa nova fora da agenda; nunca duas tentativas em menos de 4 min', () => {
    expect(sincronizacaoDevida(undefined, {}, agora)).toBe(true);
    expect(sincronizacaoDevida(agenda(ha(INTERVALO_SINCRONIZACAO_MS), ha(INTERVALO_SINCRONIZACAO_MS)), { [K]: TEL }, agora)).toBe(true);
    expect(sincronizacaoDevida(agenda(ha(60000 * 5), ha(60000 * 5)), { [K]: TEL }, agora)).toBe(false);
    expect(sincronizacaoDevida(agenda(ha(60000 * 5), ha(60000 * 5)), { [K]: TEL, '5511988887777': '5511988887777' }, agora)).toBe(true);
    expect(sincronizacaoDevida(agenda(ha(INTERVALO_SINCRONIZACAO_MS * 4), ha(INTERVALO_MINIMO_MS - 1000)), { novo: 'x' }, agora)).toBe(false);
  });

  it('não devida: nada é lido no UltraMsg nem gravado', async () => {
    const f = vi.fn();
    vi.stubGlobal('fetch', f);
    const h = banco({ dados: { agendaWhatsApp: agenda(ha(60000), ha(60000)) } });
    const r = await sincronizarNomesWhatsApp(h.db, 'owner', { origem: 'automatica', agora });
    expect(r.reutilizada).toBe(true);
    expect(f).not.toHaveBeenCalled();
    expect(h.registro.gravacoes).toBe(0);
  });

  it('falha repetida com o mesmo motivo não regrava a área de trabalho a cada rodada', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(resposta({}, 503)));
    const h = banco();
    await sincronizarNomesWhatsApp(h.db, 'owner', { origem: 'automatica', agora });
    expect(h.registro.gravacoes).toBe(1);
    await sincronizarNomesWhatsApp(h.db, 'owner', { origem: 'automatica', agora: new Date(agora.getTime() + INTERVALO_MINIMO_MS + 1000) });
    expect(h.registro.gravacoes).toBe(1);
  });

  it('sem tempo na rodada: não lê, não grava e deixa para a próxima', async () => {
    const f = vi.fn();
    vi.stubGlobal('fetch', f);
    const h = banco();
    const r = await sincronizarNomesWhatsApp(h.db, 'owner', { origem: 'automatica', prazo: Date.now() + 2000 });
    expect(r.reutilizada).toBe(true);
    expect(f).not.toHaveBeenCalled();
    expect(h.registro.gravacoes).toBe(0);
  });
});

describe('leituras auxiliares', () => {
  it('números das conversas em páginas, sem o 55 no número estrangeiro e sem repetir número', async () => {
    const casos: Caso[] = Array.from({ length: 1500 }, (_, i) => ({ id: `c${i}`, telefone: `5511${String(900000000 + i)}`, origem: 'whatsapp' }));
    casos.push({ id: 'pt', telefone: '351912345678', origem: 'whatsapp' }, { id: 'fr', telefone: '33612345678', origem: 'whatsapp' }, { id: 'dup', telefone: '(11) 90000-0000', origem: null });
    const h = banco({ casos });
    const chaves = await lerChavesConversas(h.db, 'owner');
    expect(h.registro.paginas).toEqual([[0, 999], [1000, 1999]]);
    expect(Object.keys(chaves)).toHaveLength(1502);
    expect(chaves[chaveNomeContato('33612345678@c.us')]).toBe('33612345678');
    expect(chaves[chaveNomeContato('351912345678@c.us')]).toBe('351912345678');
  });

  it('nome salvo da conversa para a Anne: devolve o nome salvo, vazio sem nome e nunca lança', async () => {
    const h = banco({ dados: { agendaWhatsApp: { contatos: { [K]: { telefone: TEL, agenda: 'Carlos – Trabalhista', salvo: true }, '5511988887777': { telefone: '5511988887777', salvo: false } }, sincronizadoEm: '', ambiguos: 0 } } });
    expect(await nomeSalvoDaConversa(h.db, 'owner', { telefone: TEL, origem: 'whatsapp' })).toBe('Carlos – Trabalhista');
    expect(await nomeSalvoDaConversa(h.db, 'owner', { telefone: '5511988887777', origem: 'whatsapp' })).toBe('');
    expect(await nomeSalvoDaConversa(h.db, 'owner', { telefone: '' })).toBe('');
    const quebrado = { from: () => { throw new Error('rede'); } } as unknown as SupabaseClient<Database>;
    expect(await nomeSalvoDaConversa(quebrado, 'owner', { telefone: TEL })).toBe('');
  });
});

describe('botão "Sincronizar contatos do WhatsApp"', () => {
  const chamar = atualizarNomesWhatsApp as unknown as (v: { context: { supabase: unknown; userId: string }; data?: { confirmarRemocoes?: boolean } }) => Promise<{ resumo: { status: string }; retidas: number }>;

  it('atendente não pode sincronizar', async () => {
    const f = vi.fn();
    vi.stubGlobal('fetch', f);
    const h = banco({ papeis: ['atendente'] });
    await expect(chamar({ context: { supabase: h.db, userId: 'pessoa' } })).rejects.toThrow('Somente');
    expect(f).not.toHaveBeenCalled();
  });

  it('sênior sincroniza e recebe o resumo (falha vira resumo com erro, não exceção)', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async (url: string) => (url.includes('/image') ? resposta({}) : resposta(listaBoa))));
    const h = banco({ papeis: ['advogada_senior'] });
    const ok = await chamar({ context: { supabase: h.db, userId: 'pessoa' } });
    expect(ok.resumo.status).toBe('ok');
    expect(ok.retidas).toBe(0);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(resposta({}, 500)));
    const falha = await chamar({ context: { supabase: h.db, userId: 'pessoa' } });
    expect(falha.resumo.status).toBe('erro');
    expect(h.agenda!.contatos[K]?.agenda).toBe('439 – Tinia Regina');
  });
});
