import { beforeEach, describe, expect, it, vi } from 'vitest';
import { comAvisoGravacao, nomeArquivoExportacao, temAvisoGravacao, TEXTO_AVISO_GRAVACAO, ultimoAvisoGravacao, type AvisoGravacao } from '@/lib/lgpd';

/**
 * A07 (09/12/2026), parte do sistema: o aviso de gravação que sai com o link da videochamada é registrado pelo servidor
 * (só com recibo do WhatsApp) e a sênior/admin exporta os dados de um cliente. Nada é apagado.
 */

const mocks = vi.hoisted(() => ({
  tabelas: {} as Record<string, unknown[]>,
  conversa: {} as Record<string, unknown>,
  rpc: [] as { nome: string; args: Record<string, unknown> }[],
  enviarTexto: vi.fn(),
  papeis: [] as string[],
}));

vi.mock('@tanstack/react-start', () => ({
  createServerFn: () => {
    const b = { middleware: () => b, inputValidator: () => b, handler: (fn: unknown) => fn };
    return b;
  },
}));
vi.mock('@/integrations/supabase/auth-middleware', () => ({ requireSupabaseAuth: {} }));
vi.mock('@/lib/atendimento/ana.server', () => ({
  atualizarConversa: vi.fn(async (_db: unknown, _id: string, fn: (c: Record<string, unknown>) => Record<string, unknown>) => {
    mocks.conversa = fn(mocks.conversa);
    return mocks.conversa;
  }),
}));
vi.mock('@/lib/atendimento/canais/ultramsg', () => ({ ultramsgAdapter: { enviarTexto: mocks.enviarTexto }, enviarVozUltramsg: vi.fn() }));

import { enviarMensagemCanal } from '@/lib/atendimento/envio.functions';
import { exportarDadosCliente } from '@/lib/lgpd.functions';

/** Banco falso encadeável: cada tabela devolve as linhas de `mocks.tabelas`, filtradas por eq/in. */
function db() {
  const consulta = (tabela: string) => {
    const filtros: [string, unknown][] = [];
    const linhas = () => (mocks.tabelas[tabela] ?? []).filter((l) => filtros.every(([k, v]) => (Array.isArray(v) ? v.includes((l as Record<string, unknown>)[k]) : (l as Record<string, unknown>)[k] === v)));
    const q = {
      select: () => q,
      eq: (k: string, v: unknown) => (filtros.push([k, v]), q),
      in: (k: string, v: unknown[]) => (filtros.push([k, v]), q),
      maybeSingle: async () => ({ data: linhas()[0] ?? null, error: null }),
      single: async () => ({ data: linhas()[0] ?? null, error: null }),
      then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: linhas(), error: null }).then(ok),
    };
    return q;
  };
  return {
    from: consulta,
    rpc: async (nome: string, args: Record<string, unknown>) => {
      if (nome === 'conta_escritorio') return { data: 'aaaaaaaa-0000-4000-8000-00000000000a', error: null };
      mocks.rpc.push({ nome, args });
      return { data: null, error: null };
    },
  };
}

const CASO = '0d6f4f1e-8a2b-4c6d-9e1f-2a3b4c5d6e7f';
const ESCRITORIO = 'aaaaaaaa-0000-4000-8000-00000000000a';
type Fn = (a: { data: Record<string, unknown>; context: { supabase: unknown; userId: string } }) => Promise<Record<string, unknown>>;
const chamar = (fn: unknown, data: Record<string, unknown>) => (fn as Fn)({ data, context: { supabase: db(), userId: 'u-fernando' } });

describe('aviso de gravação (regra pura)', () => {
  it('reconhece a frase e guarda no máximo 20 avisos', () => {
    expect(temAvisoGravacao(`Link: https://meet.google.com/x\n${TEXTO_AVISO_GRAVACAO}`)).toBe(true);
    expect(temAvisoGravacao('Link: https://meet.google.com/x')).toBe(false);
    let c: { avisosGravacao?: AvisoGravacao[] } = {};
    for (let i = 0; i < 25; i++) c = comAvisoGravacao(c, { em: `2026-12-09T10:${String(i).padStart(2, '0')}:00.000Z`, porId: 'u', porNome: 'Fernando', canal: 'ultramsg' });
    expect(c.avisosGravacao).toHaveLength(20);
    expect(ultimoAvisoGravacao(c)?.em).toBe('2026-12-09T10:24:00.000Z');
  });
  it('nome do arquivo sem acento nem símbolo', () => {
    expect(nomeArquivoExportacao('Maria José da Conceição', new Date('2026-12-09T12:00:00Z'))).toBe('dados-maria-jose-da-conceicao-2026-12-09.json');
  });
});

describe('enviarMensagemCanal com aviso de gravação', () => {
  const texto = `Olá! Segue o link da consulta: https://meet.google.com/abc\n${TEXTO_AVISO_GRAVACAO}`;
  beforeEach(() => {
    vi.stubEnv('ULTRAMSG_TOKEN', 't');
    vi.stubEnv('ULTRAMSG_INSTANCE_ID', 'i');
    mocks.rpc = [];
    mocks.conversa = { id: CASO, consultaAgendada: '2026-12-10T13:00:00.000Z', agenteAna: {} };
    mocks.tabelas = {
      casos: [{ id: CASO, owner_id: ESCRITORIO }],
      atendimento_canal_config: [{ id: true, canal_ativo: 'ultramsg', modo_teste: false, agente_ativo: true }],
      atendimento_contatos_teste: [{ conversa_id: CASO, canal: 'ultramsg', status: 'liberado', contato_externo: '5511999990000@c.us', telefone_ficticio: '5511999990000' }],
      profiles: [{ id: 'u-fernando', nome: 'Fernando' }],
      user_roles: [{ user_id: 'u-fernando', role: 'advogado_junior' }],
    };
    mocks.enviarTexto.mockResolvedValue({ ok: true, idExterno: 'wamid-1' });
  });
  it('registra quem, quando e a consulta, só depois do recibo do WhatsApp', async () => {
    const r = await chamar(enviarMensagemCanal, { conversaId: CASO, acao: 'enviarMensagem', texto, avisoGravacao: true });
    expect(r).toMatchObject({ simulado: false, avisoGravacaoRegistrado: true });
    expect(mocks.conversa['avisosGravacao']).toEqual([expect.objectContaining({ porId: 'u-fernando', porNome: 'Fernando', canal: 'ultramsg', idExterno: 'wamid-1', consulta: '2026-12-10T13:00:00.000Z' })]);
    expect(mocks.rpc.some((x) => x.args['p_acao'] === 'lgpd.aviso_gravacao')).toBe(true);
  });
  it('envio que falha ou canal desligado não registra aviso', async () => {
    mocks.enviarTexto.mockResolvedValue({ ok: false, erro: 'recusado' });
    await expect(chamar(enviarMensagemCanal, { conversaId: CASO, acao: 'enviarMensagem', texto, avisoGravacao: true })).rejects.toThrow('não foi concluído');
    expect(mocks.conversa['avisosGravacao']).toBeUndefined();
    mocks.tabelas['atendimento_canal_config'] = [{ id: true, canal_ativo: 'desligado', modo_teste: false, agente_ativo: true }];
    expect(await chamar(enviarMensagemCanal, { conversaId: CASO, acao: 'enviarMensagem', texto, avisoGravacao: true })).toMatchObject({ simulado: true, avisoGravacaoRegistrado: false });
    expect(mocks.conversa['avisosGravacao']).toBeUndefined();
  });
  it('texto sem a frase não vira aviso; envio comum segue igual', async () => {
    expect(await chamar(enviarMensagemCanal, { conversaId: CASO, acao: 'enviarMensagem', texto: 'Link: https://meet.google.com/abc', avisoGravacao: true })).toMatchObject({ avisoGravacaoRegistrado: false });
    const comum = await chamar(enviarMensagemCanal, { conversaId: CASO, acao: 'enviarMensagem', texto });
    expect(comum).not.toHaveProperty('avisoGravacaoRegistrado');
    expect(mocks.conversa['avisosGravacao']).toBeUndefined();
  });
});

describe('exportarDadosCliente', () => {
  beforeEach(() => {
    mocks.rpc = [];
    mocks.tabelas = {
      casos: [{ id: CASO, owner_id: ESCRITORIO, nome: 'Maria Teste', etapa: 'documentos', dados: { mensagens: [{ texto: 'Oi' }] }, ana_estado: null, created_at: 'c', updated_at: 'u' }],
      checklist_itens: [{ caso_id: CASO, nome: 'RG', recebido: true, ordem: 1, updated_at: 'x' }],
      legal_approvals: [{ caso_id: CASO, kind: 'checklist', revision: '*', approved_by: 'u-dra', created_at: 'y' }],
      office_workspace: [{ owner_id: ESCRITORIO, dados: { casos: { [CASO]: { peticao: 'Minuta' } } } }],
      profiles: [{ id: 'u-fernando', nome: 'Dra. Carolina' }],
      user_roles: [{ user_id: 'u-fernando', role: 'advogada_senior' }],
    };
  });
  it('sênior exporta conversa, checklist, aprovações e trabalho jurídico; fica registrado; nada é apagado', async () => {
    const r = (await chamar(exportarDadosCliente, { casoIds: [CASO] })) as { formato: string; casos: Record<string, unknown>[] };
    expect(r.formato).toBe('manager-adv-exportacao-cliente/1');
    expect(r.casos[0]).toMatchObject({ nome: 'Maria Teste', atendimento: { mensagens: [{ texto: 'Oi' }] }, checklist: [{ nome: 'RG', recebido: true }], aprovacoesJuridicas: [{ kind: 'checklist' }], trabalhoJuridico: { peticao: 'Minuta' } });
    expect(mocks.rpc.find((x) => x.nome === 'registrar_audit_log')?.args).toMatchObject({ p_acao: 'lgpd.exportacao', p_ator: 'Dra. Carolina' });
    expect(mocks.tabelas['casos']).toHaveLength(1);
  });
  it('júnior não exporta; caso de outra conta derruba a exportação', async () => {
    mocks.tabelas['user_roles'] = [{ user_id: 'u-fernando', role: 'advogado_junior' }];
    await expect(chamar(exportarDadosCliente, { casoIds: [CASO] })).rejects.toThrow('Somente a advogada sênior');
    mocks.tabelas['user_roles'] = [{ user_id: 'u-fernando', role: 'admin' }];
    mocks.tabelas['casos'] = [{ ...(mocks.tabelas['casos']![0] as object), owner_id: 'outra-conta' }];
    await expect(chamar(exportarDadosCliente, { casoIds: [CASO] })).rejects.toThrow('Caso indisponível');
    expect(mocks.rpc.some((x) => x.args['p_acao'] === 'lgpd.exportacao')).toBe(false);
  });
});
