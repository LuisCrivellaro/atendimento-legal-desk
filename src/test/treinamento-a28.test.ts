import { beforeEach, describe, expect, it, vi } from 'vitest';
import { codigoVersao, decidirVersao, desatualizada, ErroTreinamento, idEmVigor, pendentes, registrarVersao, semAutor, situacaoVersao, versaoEmVigor, type Treinamento } from '@/lib/treinamento';

/**
 * A28 (09/12/2026): o Treinamento de IA muda só pelo servidor, com autor; a versão proposta vale depois da aprovação da
 * sênior ou da administração; o teste roda a Anne de verdade sem salvar; cada resposta da Anne registra modelo e versão.
 */

const mocks = vi.hoisted(() => ({
  dados: {} as Record<string, unknown>,
  papeis: [] as string[],
  gravacoes: 0,
  auditoria: [] as unknown[],
  gerar: vi.fn(),
  salvoNoNavegador: [] as unknown[],
}));

vi.mock('@tanstack/react-start', () => ({
  createServerFn: () => {
    const b = { middleware: () => b, inputValidator: () => b, handler: (fn: unknown) => fn };
    return b;
  },
}));
vi.mock('@tanstack/react-start/server', () => ({ getRequest: () => new Request('http://teste.local') }));
vi.mock('@/integrations/supabase/auth-middleware', () => ({ requireSupabaseAuth: {} }));
vi.mock('@/lib/atendimento/ana.functions', () => ({ gerarRespostaAna: mocks.gerar }));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { dados: mocks.dados, updated_at: 'rev' }, error: null }) }) }),
      update: (v: unknown) => {
        mocks.salvoNoNavegador.push(v);
        return { eq: () => ({ eq: () => ({ select: async () => ({ data: [{ owner_id: 'escritorio' }], error: null }) }) }) };
      },
    }),
  },
}));

import { decidirTreinamento, salvarTreinamento, testarAnne } from '@/lib/treinamento.functions';
import { saveOffice } from '@/lib/office-store';
import { defaultState } from '@/lib/office';

const base = (): Treinamento => ({ instrucoes: 'Seja cordial.', proibidos: ['ganhar'], exemplos: [], versoes: [] });
const nova = (extra: Partial<Parameters<typeof registrarVersao>[1]> = {}) => ({
  id: '11111111-aaaa-4aaa-8aaa-111111111111',
  em: '2026-12-09T12:00:00.000Z',
  autorId: 'u-fernando',
  autorNome: 'Fernando',
  instrucoes: 'Seja cordial e objetiva.',
  proibidos: ['ganhar', 'honorários'],
  exemplos: [],
  base: '',
  aprovar: false,
  ...extra,
});

describe('versões do treinamento (regra pura)', () => {
  it('proposta não muda o que a Anne lê; aprovação aplica e registra quem decidiu', () => {
    let t = registrarVersao(base(), nova());
    expect(t.instrucoes).toBe('Seja cordial.');
    expect(pendentes(t)).toHaveLength(1);
    expect(t.versoes[0]).toMatchObject({ situacao: 'proposta', autorNome: 'Fernando', base: '' });
    t = decidirVersao(t, { versaoId: t.versoes[0]!.id, decisao: 'aprovar', porId: 'u-dra', porNome: 'Dra. Carolina', em: '2026-12-09T13:00:00.000Z' });
    expect(t).toMatchObject({ instrucoes: 'Seja cordial e objetiva.', proibidos: ['ganhar', 'honorários'], versaoAtual: '11111111-aaaa-4aaa-8aaa-111111111111' });
    expect(t.versoes[0]).toMatchObject({ situacao: 'aprovada', decididaPorNome: 'Dra. Carolina', decididaEm: '2026-12-09T13:00:00.000Z' });
    expect(versaoEmVigor(t)?.id).toBe(t.versaoAtual);
  });
  it('sênior/admin salva já aprovada, em nome dela', () => {
    const t = registrarVersao(base(), nova({ aprovar: true, autorId: 'u-dra', autorNome: 'Dra. Carolina' }));
    expect(t.instrucoes).toBe('Seja cordial e objetiva.');
    expect(t.versoes[0]).toMatchObject({ situacao: 'aprovada', decididaPorId: 'u-dra' });
  });
  it('proposta que partiu de versão antiga não é aprovada; recusa guarda o motivo', () => {
    let t = registrarVersao(base(), nova());
    t = registrarVersao(t, nova({ id: '22222222-bbbb-4bbb-8bbb-222222222222', aprovar: true, autorId: 'u-dra', autorNome: 'Dra. Carolina', instrucoes: 'Outra.' }));
    const antiga = t.versoes.find((v) => v.id.startsWith('1111'))!;
    expect(desatualizada(t, antiga)).toBe(true);
    expect(() => decidirVersao(t, { versaoId: antiga.id, decisao: 'aprovar', porId: 'u-dra', porNome: 'Dra.', em: 'x' })).toThrow(ErroTreinamento);
    t = decidirVersao(t, { versaoId: antiga.id, decisao: 'recusar', porId: 'u-dra', porNome: 'Dra.', em: '2026-12-09T14:00:00.000Z', motivo: 'Texto duplicado' });
    expect(t.versoes.find((v) => v.id === antiga.id)).toMatchObject({ situacao: 'recusada', motivo: 'Texto duplicado' });
    expect(t.instrucoes).toBe('Outra.');
    expect(() => decidirVersao(t, { versaoId: antiga.id, decisao: 'recusar', porId: 'u', porNome: 'X', em: 'x' })).toThrow('já foi decidida');
  });
  it('gestora salvando por cima de versão que não viu é recusado; instruções vazias também', () => {
    const t = registrarVersao(base(), nova({ aprovar: true, autorId: 'u-dra', autorNome: 'Dra.' }));
    expect(() => registrarVersao(t, nova({ id: 'x', aprovar: true, base: '' }))).toThrow('mudaram enquanto você editava');
    expect(() => registrarVersao(base(), nova({ instrucoes: '   ' }))).toThrow('não podem ficar vazias');
  });
  it('versões antigas (antes da A28) contam como aprovadas e sem autor; código curto igual ao da resposta', () => {
    const t: Treinamento = { ...base(), versoes: [{ id: 'antiga', data: '2026-11-01T10:00:00.000Z', instrucoes: 'Seja cordial.', proibidos: ['ganhar'] }] };
    expect(situacaoVersao(t.versoes[0]!)).toBe('aprovada');
    expect(semAutor(t.versoes[0]!)).toBe(true);
    expect(versaoEmVigor(t)?.id).toBe('antiga');
    expect(idEmVigor(t)).toBe('');
    expect(codigoVersao('11111111-aaaa-4aaa-8aaa-111111111111')).toBe('11111111');
  });
});

type Handler = (a: { data: Record<string, unknown>; context: { supabase: unknown; userId: string } }) => Promise<Record<string, unknown>>;
const db = () => ({
  from: (tabela: string) => {
    if (tabela === 'user_roles') {
      const q = { select: () => q, eq: () => Promise.resolve({ data: mocks.papeis.map((role) => ({ role })), error: null }) };
      return q;
    }
    if (tabela === 'profiles') return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { nome: mocks.papeis.includes('advogada_senior') ? 'Dra. Carolina' : 'Fernando' }, error: null }) }) }) };
    if (tabela === 'office_workspace') {
      return {
        select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { dados: mocks.dados, updated_at: 'rev' }, error: null }) }) }),
        update: (v: { dados: Record<string, unknown> }) => ({
          eq: () => ({
            eq: () => ({
              select: async () => {
                mocks.gravacoes++;
                mocks.dados = v.dados;
                return { data: [{ owner_id: 'escritorio' }], error: null };
              },
            }),
          }),
        }),
      };
    }
    throw new Error(`tabela inesperada ${tabela}`);
  },
  rpc: (nome: string, args: unknown) => {
    if (nome === 'conta_escritorio') return Promise.resolve({ data: null, error: null });
    mocks.auditoria.push(args);
    return Promise.resolve({ error: null });
  },
});
const chamar = (fn: unknown, data: Record<string, unknown>) => (fn as Handler)({ data, context: { supabase: db(), userId: mocks.papeis.includes('advogada_senior') ? 'u-dra' : 'u-fernando' } });
const rascunho = { instrucoes: 'Seja cordial e objetiva.', proibidos: ['ganhar'], exemplos: [] };

describe('servidor do treinamento', () => {
  beforeEach(() => {
    mocks.dados = { training: base() };
    mocks.gravacoes = 0;
    mocks.auditoria = [];
    vi.clearAllMocks();
  });
  it('júnior propõe; a Anne continua lendo a versão anterior; júnior não aprova', async () => {
    mocks.papeis = ['advogado_junior'];
    const r = await chamar(salvarTreinamento, { ...rascunho, base: '' });
    expect(r).toMatchObject({ ok: true, aprovada: false });
    const t = mocks.dados['training'] as Treinamento;
    expect(t.instrucoes).toBe('Seja cordial.');
    expect(t.versoes[0]).toMatchObject({ situacao: 'proposta', autorId: 'u-fernando', autorNome: 'Fernando' });
    await expect(chamar(decidirTreinamento, { versaoId: t.versoes[0]!.id, decisao: 'aprovar' })).rejects.toThrow('Somente a advogada sênior');
    expect(mocks.auditoria[0]).toMatchObject({ p_acao: 'treinamento.versao_proposta', p_ator: 'Fernando' });
  });
  it('sênior aprova a proposta e passa a valer; quem decidiu fica registrado', async () => {
    mocks.papeis = ['advogado_junior'];
    await chamar(salvarTreinamento, { ...rascunho, base: '' });
    const id = (mocks.dados['training'] as Treinamento).versoes[0]!.id;
    mocks.papeis = ['advogada_senior'];
    expect(await chamar(decidirTreinamento, { versaoId: id, decisao: 'aprovar' })).toMatchObject({ ok: true });
    const t = mocks.dados['training'] as Treinamento;
    expect(t).toMatchObject({ instrucoes: 'Seja cordial e objetiva.', versaoAtual: id });
    expect(t.versoes[0]).toMatchObject({ decididaPorId: 'u-dra', decididaPorNome: 'Dra. Carolina' });
  });
  it('regra quebrada volta como resposta, sem gravar', async () => {
    mocks.papeis = ['advogada_senior'];
    expect(await chamar(salvarTreinamento, { ...rascunho, instrucoes: ' ', base: '' })).toMatchObject({ ok: false, codigo: 'invalida' });
    expect(mocks.gravacoes).toBe(0);
  });
  it('atendente (fora da equipe dos casos) não propõe', async () => {
    mocks.papeis = ['atendente'];
    await expect(chamar(salvarTreinamento, { ...rascunho, base: '' })).rejects.toThrow('reservada à equipe');
  });
  it('teste com a Anne usa o rascunho e não grava nada', async () => {
    mocks.papeis = ['advogado_junior'];
    mocks.gerar.mockResolvedValue({ acao: 'enviar', mensagem: 'Olá! Posso ajudar a ganhar tempo.', encaminhar_humano: false });
    const r = await chamar(testarAnne, { ...rascunho, mensagem: 'Quanto tempo demora?' });
    const [, contexto, instrucoes] = mocks.gerar.mock.calls[0]!;
    expect(instrucoes).toBe('Seja cordial e objetiva.');
    expect(contexto).toMatchObject({ ultima_mensagem: { texto: 'Quanto tempo demora?' }, temas_proibidos_extra: ['ganhar'], historico: [] });
    expect(r).toMatchObject({ mensagem: 'Olá! Posso ajudar a ganhar tempo.', proibidos: ['ganhar'] });
    expect(mocks.gravacoes).toBe(0);
  });
});

describe('a tela não grava o treinamento', () => {
  it('saveOffice mantém o treinamento do banco, com ou sem a leitura de origem', async () => {
    const doBanco = { ...base(), versaoAtual: 'v1' };
    mocks.dados = { training: doBanco };
    await saveOffice('escritorio', { ...defaultState, training: { ...base(), instrucoes: 'Forjada pela tela', versoes: [] } });
    expect((mocks.salvoNoNavegador.at(-1) as { dados: Record<string, unknown> }).dados['training']).toEqual(doBanco);
    await saveOffice('escritorio', { ...defaultState, training: { ...base(), instrucoes: 'Forjada' } }, { ...defaultState, training: doBanco } as never);
    expect((mocks.salvoNoNavegador.at(-1) as { dados: Record<string, unknown> }).dados['training']).toEqual(doBanco);
  });
});
