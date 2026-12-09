import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clienteNoProcesso, cnjValido, conferirCpf, processosPorCnj, textoConferenciaCadastro } from '@/lib/projuris/conferencia';
import type { BaseProjuris } from '@/lib/projuris/base';

/**
 * A23 e A24 (09/12/2026), com a D02 decidida como "só leitura": o MANAGER ADV confere no ProJuris (CPF ao vivo, número
 * do processo na cópia) e nunca grava nada lá.
 */

const CPF = '529.982.247-25';
const CNJ = '0001234-56.2024.5.03.0001';
const CASO = '0d6f4f1e-8a2b-4c6d-9e1f-2a3b4c5d6e7f';

const processo = (codigo: number, numero: string, clientes: number[]) => ({
  codigoProcesso: codigo,
  processoNumeroWs: [{ principal: true, numeroDoProcesso: numero }],
  processoEnvolvidoSimplificadoWs: clientes.map(c => ({ codigoPessoa: c, flagCliente: true })),
});
const base = (processos: Record<string, Record<string, unknown>[]>): BaseProjuris => ({ lista: [], processos, nomes: {}, semData: 0, em: '2026-12-09T10:00:00.000Z' });

describe('regras puras', () => {
  it('CPF: nenhum cadastro, um igual, dois iguais, nenhum igual', () => {
    expect(conferirCpf(CPF, [])).toEqual({ situacao: 'nao_encontrado' });
    expect(conferirCpf(CPF, [{ codigo: 7, nome: 'Maria', cpf: '52998224725' }, { codigo: 8, nome: 'Outra', cpf: '11144477735' }])).toEqual({ situacao: 'cadastrado', pessoa: { codigo: 7, nome: 'Maria' } });
    expect(conferirCpf(CPF, [{ codigo: 7, nome: 'Maria', cpf: CPF }, { codigo: 9, nome: 'Maria 2', cpf: '52998224725' }]).situacao).toBe('varios');
    // A busca devolveu cadastros, mas nenhum com o CPF igual (ou sem o CPF na resposta): pede conferência, não "não encontrado".
    expect(conferirCpf(CPF, [{ codigo: 8, nome: 'Outra' }]).situacao).toBe('conferir');
    expect(() => conferirCpf('123', [])).toThrow('CPF inválido');
  });
  it('texto da conferência usa só o CPF mascarado', () => {
    expect(textoConferenciaCadastro({ situacao: 'cadastrado', cpfMascarado: '***.982.247-**', codigo: 7, nome: 'Maria' })).toBe('Já cadastrado no ProJuris: Maria (código 7), CPF ***.982.247-**. Não cadastre de novo.');
  });
  it('processo pelo número: compara os dígitos e não repete o mesmo código', () => {
    const p77 = processo(77, CNJ, [10, 11]);
    const b = base({ '10': [p77], '11': [p77, processo(78, '0009999-11.2023.5.03.0002', [11])] });
    expect(cnjValido(CNJ)).toBe(true);
    expect(cnjValido('0001234562024')).toBe(false);
    expect(processosPorCnj(b, '00012345620245030001').map(p => p.codigo)).toEqual([77]);
    expect(processosPorCnj(b, '0000000-00.0000.0.00.0000')).toEqual([]);
    const p = processosPorCnj(b, CNJ)[0]!;
    expect(clienteNoProcesso(p, undefined)).toBe('sem_vinculo');
    expect(clienteNoProcesso(p, { codigoPessoa: 10, nome: 'M', status: 'confirmado', origem: 'telefone', desde: 'x' })).toBe('sim');
    expect(clienteNoProcesso(p, { codigoPessoa: 99, nome: 'M', status: 'confirmado', origem: 'telefone', desde: 'x' })).toBe('nao');
    expect(clienteNoProcesso(p, { codigoPessoa: 10, nome: 'M', status: 'pendente', origem: 'cpf', desde: 'x' })).toBe('sem_vinculo');
  });
});

const mocks = vi.hoisted(() => ({
  tabelas: {} as Record<string, unknown[]>,
  conversa: {} as Record<string, unknown>,
  rpc: [] as { nome: string; args: Record<string, unknown> }[],
  pessoasPorCpf: vi.fn(),
  chamar: vi.fn(),
  base: undefined as unknown,
}));

vi.mock('@tanstack/react-start', () => ({
  createServerFn: () => {
    const b = { middleware: () => b, inputValidator: () => b, handler: (fn: unknown) => fn };
    return b;
  },
}));
vi.mock('@/integrations/supabase/auth-middleware', () => ({ requireSupabaseAuth: {} }));
vi.mock('@/lib/atendimento/ana.server', () => ({
  atualizarConversa: vi.fn(async (_db: unknown, _id: string, fn: (c: Record<string, unknown>) => Record<string, unknown>) => (mocks.conversa = fn(mocks.conversa))),
}));
vi.mock('@/lib/projuris/consultas.server', () => ({ criarConsultasProjuris: () => ({ pessoasPorCpf: mocks.pessoasPorCpf }) }));
// Qualquer chamada direta ao cliente do ProJuris quebra o teste: as conferências só leem.
vi.mock('@/lib/projuris/cliente.server', () => ({ projuris: { chamar: mocks.chamar } }));
vi.mock('@/lib/projuris/base.server', () => ({ lerBase: async () => ({ base: mocks.base }) }));

import { conferirCadastroProjuris, conferirProcessoProjuris } from '@/lib/projuris-conversa.functions';
import { ErroProjuris } from '@/lib/projuris/erros';

function db() {
  const consulta = (tabela: string) => {
    const filtros: [string, unknown][] = [];
    const linhas = () => (mocks.tabelas[tabela] ?? []).filter(l => filtros.every(([k, v]) => (l as Record<string, unknown>)[k] === v));
    const q = {
      select: () => q,
      eq: (k: string, v: unknown) => (filtros.push([k, v]), q),
      maybeSingle: async () => ({ data: linhas()[0] ?? null, error: null }),
      single: async () => ({ data: linhas()[0] ?? null, error: null }),
      then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: linhas(), error: null }).then(ok),
    };
    return q;
  };
  return { from: consulta, rpc: async (nome: string, args: Record<string, unknown>) => (mocks.rpc.push({ nome, args }), { data: null, error: null }) };
}
type Fn = (a: { data: Record<string, unknown>; context: { supabase: unknown; userId: string } }) => Promise<Record<string, unknown>>;
const chamar = (fn: unknown, data: Record<string, unknown>) => (fn as Fn)({ data, context: { supabase: db(), userId: 'u-1' } });

beforeEach(() => {
  mocks.rpc = [];
  mocks.chamar.mockReset();
  mocks.pessoasPorCpf.mockReset();
  mocks.conversa = { id: CASO, cpf: CPF, timeline: [], agenteAna: { vinculoProjuris: { codigoPessoa: 10, nome: 'Maria', status: 'confirmado', origem: 'telefone', desde: 'x' } } };
  mocks.tabelas = {
    casos: [{ id: CASO, owner_id: 'escritorio', dados: mocks.conversa }],
    user_roles: [{ user_id: 'u-1', role: 'advogado_junior' }],
    profiles: [{ id: 'u-1', nome: 'Fernando' }],
  };
  mocks.base = base({ '10': [processo(77, CNJ, [10])] });
});

describe('conferirCadastroProjuris (A23)', () => {
  it('não encontrado: grava o resultado com o CPF mascarado, na linha do tempo e na auditoria, sem o CPF inteiro', async () => {
    mocks.pessoasPorCpf.mockResolvedValue([]);
    const r = await chamar(conferirCadastroProjuris, { casoId: CASO });
    expect(r).toMatchObject({ situacao: 'ok', conferencia: { situacao: 'nao_encontrado', cpfMascarado: '***.982.247-**', porNome: 'Fernando' } });
    expect(mocks.pessoasPorCpf).toHaveBeenCalledWith('52998224725');
    expect(mocks.conversa['cadastroProjuris']).toMatchObject({ situacao: 'nao_encontrado' });
    expect(JSON.stringify(mocks.conversa['timeline'])).toContain('Nenhum cadastro com o CPF ***.982.247-**');
    const log = mocks.rpc.find(x => x.args['p_acao'] === 'projuris.cadastro_conferido');
    expect(log?.args['p_resumo']).not.toContain('52998224725');
    expect(mocks.chamar).not.toHaveBeenCalled();
  });
  it('sem papel de leitura, sem CPF ou com falha do ProJuris: nada é gravado', async () => {
    mocks.tabelas['user_roles'] = [{ user_id: 'u-1', role: 'atendente' }];
    expect(await chamar(conferirCadastroProjuris, { casoId: CASO })).toEqual({ situacao: 'sem_permissao' });
    mocks.tabelas['user_roles'] = [{ user_id: 'u-1', role: 'advogada_senior' }];
    (mocks.tabelas['casos']![0] as { dados: Record<string, unknown> }).dados = { ...mocks.conversa, cpf: '111.111.111-11' };
    expect(await chamar(conferirCadastroProjuris, { casoId: CASO })).toEqual({ situacao: 'sem_cpf' });
    (mocks.tabelas['casos']![0] as { dados: Record<string, unknown> }).dados = mocks.conversa;
    mocks.pessoasPorCpf.mockRejectedValue(new ErroProjuris('tempo', 'demorou'));
    expect(await chamar(conferirCadastroProjuris, { casoId: CASO })).toEqual({ situacao: 'falha', motivo: 'O ProJuris demorou demais para responder. Tente de novo.' });
    expect(mocks.pessoasPorCpf).toHaveBeenCalledTimes(1);
    expect(mocks.conversa['cadastroProjuris']).toBeUndefined();
    expect(mocks.rpc).toHaveLength(0);
  });
});

describe('conferirProcessoProjuris (A24)', () => {
  it('achado na cópia: liga o caso ao processo e confere o cliente do vínculo, sem chamar o ProJuris', async () => {
    const r = await chamar(conferirProcessoProjuris, { casoId: CASO, cnj: CNJ });
    expect(r).toMatchObject({ situacao: 'ok', processo: { codigoProcesso: 77, numero: CNJ, cliente: 'sim', copiaEm: '2026-12-09T10:00:00.000Z' } });
    expect(mocks.conversa['processoProjuris']).toMatchObject({ codigoProcesso: 77 });
    expect(mocks.rpc.some(x => x.args['p_acao'] === 'projuris.processo_conferido')).toBe(true);
    expect(mocks.chamar).not.toHaveBeenCalled();
  });
  it('não achado, sem cópia, CNJ incompleto ou sem papel: nada é ligado', async () => {
    expect(await chamar(conferirProcessoProjuris, { casoId: CASO, cnj: '0009999-11.2023.5.03.0002' })).toEqual({ situacao: 'nao_encontrado', copiaEm: '2026-12-09T10:00:00.000Z' });
    mocks.base = undefined;
    expect(await chamar(conferirProcessoProjuris, { casoId: CASO, cnj: CNJ })).toEqual({ situacao: 'sem_copia' });
    await expect(chamar(conferirProcessoProjuris, { casoId: CASO, cnj: '123' })).rejects.toThrow('formato');
    mocks.tabelas['user_roles'] = [{ user_id: 'u-1', role: 'atendente' }];
    await expect(chamar(conferirProcessoProjuris, { casoId: CASO, cnj: CNJ })).rejects.toThrow('advogada sênior');
    expect(mocks.conversa['processoProjuris']).toBeUndefined();
  });
});
