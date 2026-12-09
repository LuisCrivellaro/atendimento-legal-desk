import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BASE_VAZIA, baseDesatualizada, decidirVersaoBase, ErroBase, limparConteudo, pendentesBase, pontoDePartidaCivil, registrarVersaoBase, type BaseJuridica, type ConteudoArea } from '@/lib/base-juridica';

/**
 * A27 (09/12/2026): base de teses, provas e conferência por área, gravada só pelo servidor, com versão, autor e
 * aprovação. O único ponto de partida é o prompt de Civil / alimentos que já existe; nenhuma tese vem pronta.
 */

const mocks = vi.hoisted(() => ({ dados: {} as Record<string, unknown>, papeis: [] as string[], gravacoes: 0, auditoria: [] as unknown[], salvoNoNavegador: [] as unknown[] }));

vi.mock('@tanstack/react-start', () => ({
  createServerFn: () => {
    const b = { middleware: () => b, inputValidator: () => b, handler: (fn: unknown) => fn };
    return b;
  },
}));
vi.mock('@tanstack/react-start/server', () => ({ getRequest: () => new Request('http://teste.local') }));
vi.mock('@/integrations/supabase/auth-middleware', () => ({ requireSupabaseAuth: {} }));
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

import { decidirBaseJuridica, pontoDePartidaArea, salvarBaseJuridica } from '@/lib/base-juridica.functions';
import { saveOffice } from '@/lib/office-store';
import { defaultState } from '@/lib/office';

const CIVIL = 'Civil / alimentos' as const;
const conteudo = (extra: Partial<ConteudoArea> = {}): ConteudoArea => ({ teses: [{ id: 't1', titulo: 'Tese de teste', quando: 'Quando X', fundamento: 'Norma Y' }], provas: ['Holerites'], conferencia: ['Provas: Holerite do pai'], ...extra });
const nova = (extra: Partial<Parameters<typeof registrarVersaoBase>[1]> = {}) => ({ id: 'v1', area: CIVIL, em: '2026-12-09T12:00:00.000Z', autorId: 'u-fernando', autorNome: 'Fernando', base: '', aprovar: false, conteudo: conteudo(), ...extra });

describe('base por área (regra pura)', () => {
  it('proposta não muda o que a IA lê; aprovação aplica só na área dela', () => {
    let b = registrarVersaoBase(BASE_VAZIA, nova());
    expect(b.areas[CIVIL]).toBeUndefined();
    expect(pendentesBase(b, CIVIL)).toHaveLength(1);
    expect(pendentesBase(b, 'Trabalhista')).toHaveLength(0);
    b = decidirVersaoBase(b, { versaoId: 'v1', decisao: 'aprovar', porId: 'u-dra', porNome: 'Dra. Carolina', em: '2026-12-09T13:00:00.000Z' });
    expect(b.areas[CIVIL]).toEqual(conteudo());
    expect(b.emVigor).toEqual({ [CIVIL]: 'v1' });
    expect(b.versoes[0]).toMatchObject({ situacao: 'aprovada', decididaPorNome: 'Dra. Carolina' });
  });
  it('sênior salva já aprovada; proposta sobre versão antiga não é aprovada; recusa guarda o motivo', () => {
    let b = registrarVersaoBase(BASE_VAZIA, nova());
    b = registrarVersaoBase(b, nova({ id: 'v2', aprovar: true, autorId: 'u-dra', autorNome: 'Dra.', conteudo: conteudo({ provas: ['Outra'] }) }));
    expect(b.areas[CIVIL]?.provas).toEqual(['Outra']);
    const antiga = b.versoes.find((v) => v.id === 'v1')!;
    expect(baseDesatualizada(b, antiga)).toBe(true);
    expect(() => decidirVersaoBase(b, { versaoId: 'v1', decisao: 'aprovar', porId: 'u-dra', porNome: 'Dra.', em: 'x' })).toThrow(ErroBase);
    b = decidirVersaoBase(b, { versaoId: 'v1', decisao: 'recusar', porId: 'u-dra', porNome: 'Dra.', em: 'x', motivo: 'Repetida' });
    expect(b.versoes.find((v) => v.id === 'v1')).toMatchObject({ situacao: 'recusada', motivo: 'Repetida' });
    expect(() => registrarVersaoBase(b, nova({ id: 'v3', aprovar: true, base: 'v1' }))).toThrow('mudou enquanto você editava');
  });
  it('limpa linhas vazias e repetidas; tese sem título é recusada', () => {
    expect(limparConteudo({ teses: [{ id: 'a', titulo: ' ', quando: '', fundamento: '' }], provas: [' Holerites ', '', 'Holerites'], conferencia: [] })).toEqual({ teses: [], provas: ['Holerites'], conferencia: [] });
    expect(() => registrarVersaoBase(BASE_VAZIA, nova({ conteudo: conteudo({ teses: [{ id: 'a', titulo: '', quando: 'Só o quando', fundamento: '' }] }) }))).toThrow('sem título');
  });
});

describe('ponto de partida de Civil / alimentos (prompt atual)', () => {
  const civil = readFileSync('src/lib/legal/prompts/civil.txt', 'utf8');
  const p = pontoDePartidaCivil(civil);
  it('copia as provas da seção 17 e a auditoria da seção 29, sem inventar teses', () => {
    expect(p.teses).toEqual([]);
    expect(p.provas).toEqual(['sentença e acordo de divórcio', 'certidões de nascimento', 'holerites', 'documentos do plano de saúde', 'comprovantes de gastos escolares', 'documentos de imóvel e veículo', 'comprovantes de despesas', 'conversas e demais provas']);
    expect(p.conferencia).toContain('Qualificação: Nome completo da filha');
    expect(p.conferencia).toContain('Valores: Valor da causa');
    expect(p.conferencia.at(-1)).toBe('Visual: Ausência de informações copiadas de outros casos');
  });
  it('cada item existe, palavra por palavra, no prompt', () => {
    for (const i of [...p.provas, ...p.conferencia.map((c) => c.split(': ').slice(1).join(': '))]) expect(civil).toContain(i);
  });
});

type Handler = (a: { data: Record<string, unknown>; context: { supabase: unknown; userId: string } }) => Promise<unknown>;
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
const base = () => mocks.dados['baseJuridica'] as BaseJuridica;

describe('servidor da base jurídica', () => {
  beforeEach(() => {
    mocks.dados = { training: defaultState.training };
    mocks.gravacoes = 0;
    mocks.auditoria = [];
  });
  it('júnior propõe; sênior aprova; o treinamento da Anne fica intacto', async () => {
    mocks.papeis = ['advogado_junior'];
    expect(await chamar(salvarBaseJuridica, { area: CIVIL, conteudo: conteudo(), base: '' })).toMatchObject({ ok: true, aprovada: false });
    expect(base().areas[CIVIL]).toBeUndefined();
    await expect(chamar(decidirBaseJuridica, { versaoId: base().versoes[0]!.id, decisao: 'aprovar' })).rejects.toThrow('Somente a advogada sênior');
    mocks.papeis = ['advogada_senior'];
    expect(await chamar(decidirBaseJuridica, { versaoId: base().versoes[0]!.id, decisao: 'aprovar' })).toMatchObject({ ok: true });
    expect(base().areas[CIVIL]).toEqual(conteudo());
    expect(mocks.dados['training']).toEqual(defaultState.training);
    expect(mocks.auditoria).toEqual([expect.objectContaining({ p_acao: 'base_juridica.versao_proposta' }), expect.objectContaining({ p_acao: 'base_juridica.versao_aprovada', p_ator: 'Dra. Carolina' })]);
  });
  it('regra quebrada volta como resposta, sem gravar; atendente não propõe', async () => {
    mocks.papeis = ['advogada_senior'];
    expect(await chamar(salvarBaseJuridica, { area: CIVIL, conteudo: conteudo({ teses: [{ id: 'a', titulo: '', quando: 'x', fundamento: '' }] }), base: '' })).toMatchObject({ ok: false, codigo: 'invalida' });
    expect(mocks.gravacoes).toBe(0);
    mocks.papeis = ['atendente'];
    await expect(chamar(salvarBaseJuridica, { area: CIVIL, conteudo: conteudo(), base: '' })).rejects.toThrow('reservada à equipe');
  });
  it('ponto de partida só existe para Civil / alimentos e não grava nada', async () => {
    mocks.papeis = ['advogado_junior'];
    expect(await chamar(pontoDePartidaArea, { area: 'Trabalhista' })).toBeNull();
    const r = (await chamar(pontoDePartidaArea, { area: CIVIL })) as { conteudo: ConteudoArea };
    expect(r.conteudo.provas).toHaveLength(8);
    expect(r.conteudo.teses).toEqual([]);
    expect(mocks.gravacoes).toBe(0);
  });
});

describe('a tela não grava a base jurídica', () => {
  it('saveOffice mantém a base do banco', async () => {
    const doBanco = registrarVersaoBase(BASE_VAZIA, nova({ aprovar: true }));
    mocks.dados = { baseJuridica: doBanco };
    await saveOffice('escritorio', { ...defaultState, baseJuridica: BASE_VAZIA });
    expect((mocks.salvoNoNavegador.at(-1) as { dados: Record<string, unknown> }).dados['baseJuridica']).toEqual(doBanco);
  });
});
