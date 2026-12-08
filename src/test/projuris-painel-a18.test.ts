import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BaseProjuris } from '@/lib/projuris/base';
import { montarPainelProjuris, sugestaoDeVinculo, vinculoConfirmadoDaSugestao } from '@/lib/projuris/painel-conversa';
import type { VinculoProjuris } from '@/lib/projuris/vinculo';

/**
 * A18 (plano de 08/12/2026): a aba ProJuris do Atendimento mostra o que a cópia do ProJuris tem de verdade (cadastro,
 * processos, andamentos e a hora de cada leitura), só para sênior/admin, e o vínculo sugerido só é gravado depois que
 * o servidor refaz a conta.
 */
const mocks = vi.hoisted(() => ({ atualizar: vi.fn(), auditar: vi.fn(), admin: {} as unknown }));
vi.mock('@tanstack/react-start', () => ({
  createServerFn: () => {
    const builder = { middleware: () => builder, inputValidator: () => builder, handler: (fn: unknown) => fn };
    return builder;
  },
}));
vi.mock('@/integrations/supabase/auth-middleware', () => ({ requireSupabaseAuth: {} }));
vi.mock('@/integrations/supabase/client.server', () => ({ supabaseAdmin: mocks.admin }));
vi.mock('@/lib/atendimento/ana.server', () => ({ atualizarConversa: mocks.atualizar }));
vi.mock('@/lib/atendimento/consulta-processo.server', () => ({ auditarProcesso: mocks.auditar }));

import { lerProjurisDaConversa, vincularProjurisConversa } from '@/lib/projuris-conversa.functions';

const CPF_ANA = '529.982.247-25';
const CPF_BIA = '111.444.777-35';
const pessoa = (codigo: number, nome: string, cpf: string | null, telefone: string | null, extra: Partial<BaseProjuris['lista'][number]> = {}) => ({
  codigo, nome, tipo: 'FISICA', cpfCnpj: cpf, telefone, email: null, endereco: null, cidade: 'Belo Horizonte', estado: 'MG',
  nascimento: null, classificacoes: null, habilitado: true, incluidoEm: null, ...extra,
});
const processo = (codigo: number, codigoPessoa: number, cliente: boolean, extra: Record<string, unknown> = {}) => ({
  codigoProcesso: codigo,
  processoNumeroWs: [{ numeroDoProcesso: `500${codigo}-37.2026.4.03.6183`, principal: true }],
  situacaoProcesso: { chave: 1, valor: 'Ativo' },
  processoEnvolvidoSimplificadoWs: [{ codigoPessoaEnvolvido: codigoPessoa, flagCliente: cliente }],
  orgaoJudicial: 'TRF3', vara: '3ª Vara Previdenciária', assunto: 'Auxílio por incapacidade', segredoJustica: false, ...extra,
});
function base(): BaseProjuris {
  return {
    lista: [
      pessoa(7, 'Ana Souza', CPF_ANA, '(31) 98455-2290', { email: 'ana@exemplo.com' }),
      pessoa(8, 'Bia Lima', CPF_BIA, '(11) 97644-1308'),
      pessoa(9, 'Bia Lima Duplicada', CPF_BIA, null, { habilitado: false }),
    ],
    processos: { '7': [processo(10, 7, true), processo(11, 7, false), processo(10, 7, true)], '8': [processo(20, 8, true)] },
    nomes: {}, semData: 0, em: '2026-12-08T13:00:00.000Z',
  };
}
const confirmado: VinculoProjuris = { codigoPessoa: 7, nome: 'Ana Souza', status: 'confirmado', origem: 'telefone', desde: '2026-12-01T10:00:00.000Z' };
const linhas = [{
  codigo_processo: 10, ultimo_sucesso: '2026-12-08T12:55:00.000Z', erro: null,
  atuais: [
    { codigo: 1, data: '2026-12-01', descricao: 'Designada perícia médica para 15/01/2027.', privado: false },
    { codigo: 2, data: '2026-12-05', descricao: 'Petição interna da equipe.', privado: true },
    { codigo: 3, data: '2026-11-20', descricao: 'Juntada de documento.', privado: false },
  ],
}];

describe('A18: painel ProJuris (regras puras)', () => {
  it('vínculo confirmado: cadastro com CPF mascarado, só processos em que a pessoa é cliente, andamentos públicos e hora da leitura', () => {
    const p = montarPainelProjuris(base(), { cpf: '', telefone: '', vinculo: confirmado }, linhas);
    if (p.situacao !== 'ok') throw new Error('esperava ok');
    expect(p.copiaEm).toBe('2026-12-08T13:00:00.000Z');
    expect(p.pessoa).toMatchObject({ codigo: 7, nome: 'Ana Souza', cpfMascarado: '***.982.247-**', telefone: '(31) 98455-2290', email: 'ana@exemplo.com', cidade: 'Belo Horizonte/MG', habilitado: true });
    expect(JSON.stringify(p)).not.toContain('529.982.247-25');
    expect(p.processos.map(x => x.codigo)).toEqual([10]);
    const [proc] = p.processos;
    expect(proc).toMatchObject({ numero: '50010-37.2026.4.03.6183', situacao: 'Ativo', segredoJustica: false, lidoEm: '2026-12-08T12:55:00.000Z', falhaLeitura: false });
    expect(proc!.andamentos.map(a => a.data)).toEqual(['01/12/2026', '20/11/2026']);
    expect(JSON.stringify(proc)).not.toContain('Petição interna');
  });

  it('processo nunca lido aparece sem hora de leitura; falha registrada aparece', () => {
    const semLeitura = montarPainelProjuris(base(), { vinculo: confirmado }, []);
    if (semLeitura.situacao !== 'ok') throw new Error('esperava ok');
    expect(semLeitura.processos[0]).toMatchObject({ lidoEm: null, falhaLeitura: false, andamentos: [] });
    const comFalha = montarPainelProjuris(base(), { vinculo: confirmado }, [{ codigo_processo: 10, ultimo_sucesso: null, erro: 'Consulta ProJuris indisponível (rede).', atuais: [] }]);
    if (comFalha.situacao !== 'ok') throw new Error('esperava ok');
    expect(comFalha.processos[0]!.falhaLeitura).toBe(true);
  });

  it('vínculo pendente mostra o cadastro e não os processos; código que sumiu da cópia é avisado', () => {
    const pendente = montarPainelProjuris(base(), { vinculo: { ...confirmado, status: 'pendente', origem: 'cpf', cpfMascarado: '***.982.247-**' } }, linhas);
    if (pendente.situacao !== 'ok') throw new Error('esperava ok');
    expect(pendente.pessoa?.codigo).toBe(7);
    expect(pendente.processos).toEqual([]);
    const ausente = montarPainelProjuris(base(), { vinculo: { ...confirmado, codigoPessoa: 999 } }, linhas);
    if (ausente.situacao !== 'ok') throw new Error('esperava ok');
    expect(ausente.pessoaAusente).toBe(true);
    expect(ausente.pessoa).toBeUndefined();
  });

  it('sem vínculo: sugere pelo CPF único da conversa, depois pelo telefone principal único; nunca adivinha', () => {
    expect(sugestaoDeVinculo(base(), { cpf: CPF_ANA, telefone: '' })).toEqual({ codigo: 7, nome: 'Ana Souza', origem: 'cpf', cpfMascarado: '***.982.247-**' });
    // CPF em dois cadastros não escolhe ninguém; o telefone principal único decide.
    expect(sugestaoDeVinculo(base(), { cpf: CPF_BIA, telefone: '(11) 97644-1308' })).toEqual({ codigo: 8, nome: 'Bia Lima', origem: 'telefone' });
    expect(sugestaoDeVinculo(base(), { cpf: CPF_BIA, telefone: '' })).toBeUndefined();
    expect(sugestaoDeVinculo(base(), { cpf: '123.456.789-00', telefone: '(21) 99731-0582' })).toBeUndefined();
    const p = montarPainelProjuris(base(), { cpf: '', telefone: '(31) 98455-2290' }, []);
    expect(p).toMatchObject({ situacao: 'ok', processos: [], sugestao: { codigo: 7, origem: 'telefone' } });
  });

  it('o vínculo gravado registra quem confirmou e quando', () => {
    const v = vinculoConfirmadoDaSugestao({ codigo: 7, nome: 'Ana Souza', origem: 'cpf', cpfMascarado: '***.982.247-**' }, 'u-senior', new Date('2026-12-08T14:00:00.000Z'));
    expect(v).toEqual({ codigoPessoa: 7, nome: 'Ana Souza', status: 'confirmado', origem: 'cpf', cpfMascarado: '***.982.247-**', desde: '2026-12-08T14:00:00.000Z', confirmadoPor: 'u-senior', confirmadoEm: '2026-12-08T14:00:00.000Z' });
  });
});

// Banco de mentira com o formato que as funções leem (casos, user_roles, projuris_base, projuris_sync_processos).
type Linha = Record<string, unknown>;
function banco(tabelas: Record<string, Linha[]>, consultas: string[]) {
  return {
    from(tabela: string) {
      const filtros: ((r: Linha) => boolean)[] = [];
      const q = {
        select: () => q,
        eq: (c: string, v: unknown) => { filtros.push(r => r[c] === v); return q; },
        in: (c: string, v: unknown[]) => { consultas.push(`${tabela}.in(${c}:${v.join(',')})`); filtros.push(r => v.includes(r[c])); return q; },
        maybeSingle: async () => ({ data: (tabelas[tabela] ?? []).find(r => filtros.every(f => f(r))) ?? null, error: null }),
        then: (ok: (v: { data: Linha[]; error: null }) => unknown) => ok({ data: (tabelas[tabela] ?? []).filter(r => filtros.every(f => f(r))), error: null }),
      };
      return q;
    },
  };
}
const CASO = '11111111-1111-4111-8111-111111111111';

describe('A18: funções do servidor', () => {
  let tabelas: Record<string, Linha[]>;
  let consultas: string[];
  beforeEach(() => {
    mocks.atualizar.mockReset(); mocks.auditar.mockReset(); mocks.auditar.mockResolvedValue(undefined);
    consultas = [];
    tabelas = {
      casos: [{ id: CASO, owner_id: 'dona', dados: { id: CASO, nome: 'Ana', cpf: CPF_ANA, telefone: '', timeline: [], agenteAna: {} } }],
      user_roles: [{ user_id: 'dona', role: 'advogada_senior' }, { user_id: 'atendente', role: 'atendente' }],
      projuris_base: [{ owner_id: 'dona', carteira: base(), sincronizado_em: '2026-12-08T13:00:00.000Z' }],
      projuris_sync_processos: [{ owner_id: 'dona', ...linhas[0] }],
    };
  });
  const ler = lerProjurisDaConversa as unknown as (o: { data: { casoId: string }; context: unknown }) => Promise<unknown>;
  const vincular = vincularProjurisConversa as unknown as (o: { data: { casoId: string; codigoPessoa: number }; context: unknown }) => Promise<unknown>;

  it('quem não é sênior/admin recebe só o aviso de permissão, sem ler a cópia', async () => {
    const p = await ler({ data: { casoId: CASO }, context: { supabase: banco(tabelas, consultas), userId: 'atendente' } });
    expect(p).toEqual({ situacao: 'sem_permissao' });
  });

  it('caso que a conta não vê é recusado', async () => {
    await expect(ler({ data: { casoId: '22222222-2222-4222-8222-222222222222' }, context: { supabase: banco(tabelas, consultas), userId: 'dona' } })).rejects.toThrow('Caso indisponível');
  });

  it('sem cópia gravada, diz isso; com vínculo confirmado, lê só os andamentos dos processos do cliente', async () => {
    const vazio = await ler({ data: { casoId: CASO }, context: { supabase: banco({ ...tabelas, projuris_base: [] }, consultas), userId: 'dona' } });
    expect(vazio).toEqual({ situacao: 'sem_copia' });
    tabelas['casos']![0]!['dados'] = { ...(tabelas['casos']![0]!['dados'] as Linha), agenteAna: { vinculoProjuris: confirmado } };
    const p = await ler({ data: { casoId: CASO }, context: { supabase: banco(tabelas, consultas), userId: 'dona' } }) as { processos: { codigo: number; lidoEm: string }[] };
    expect(consultas).toEqual(['projuris_sync_processos.in(codigo_processo:10)']);
    expect(p.processos).toMatchObject([{ codigo: 10, lidoEm: '2026-12-08T12:55:00.000Z' }]);
  });

  it('vincular grava o vínculo confirmado só quando o código é o da sugestão refeita no servidor', async () => {
    const ctx = { supabase: banco(tabelas, consultas), userId: 'dona' };
    await expect(vincular({ data: { casoId: CASO, codigoPessoa: 8 }, context: ctx })).rejects.toThrow('O cadastro sugerido mudou');
    expect(mocks.atualizar).not.toHaveBeenCalled();
    let gravada: Linha | undefined;
    mocks.atualizar.mockImplementation(async (_db: unknown, id: string, fn: (c: Linha) => Linha) => { expect(id).toBe(CASO); gravada = fn({ id: CASO, timeline: [], agenteAna: { humano: false } }); return gravada; });
    await expect(vincular({ data: { casoId: CASO, codigoPessoa: 7 }, context: ctx })).resolves.toEqual({ codigoPessoa: 7, nome: 'Ana Souza' });
    const v = (gravada!['agenteAna'] as { vinculoProjuris: VinculoProjuris; humano: boolean });
    expect(v.humano).toBe(false);
    expect(v.vinculoProjuris).toMatchObject({ codigoPessoa: 7, status: 'confirmado', origem: 'cpf', cpfMascarado: '***.982.247-**', confirmadoPor: 'dona' });
    expect((gravada!['timeline'] as { evento: string }[])[0]!.evento).toContain('Vínculo com o ProJuris confirmado pela equipe: Ana Souza (código 7)');
    expect(mocks.auditar).toHaveBeenCalledWith(mocks.admin, 'vinculo_cpf_confirmado_painel');
  });

  it('vincular é recusado para outros papéis, com vínculo já existente ou quando outro vínculo entrou no meio', async () => {
    await expect(vincular({ data: { casoId: CASO, codigoPessoa: 7 }, context: { supabase: banco(tabelas, consultas), userId: 'atendente' } })).rejects.toThrow('reservado à advogada sênior');
    mocks.atualizar.mockImplementation(async (_db: unknown, _id: string, fn: (c: Linha) => Linha) => fn({ id: CASO, timeline: [], agenteAna: { vinculoProjuris: confirmado } }));
    await expect(vincular({ data: { casoId: CASO, codigoPessoa: 7 }, context: { supabase: banco(tabelas, consultas), userId: 'dona' } })).rejects.toThrow('já tem vínculo');
    tabelas['casos']![0]!['dados'] = { ...(tabelas['casos']![0]!['dados'] as Linha), agenteAna: { vinculoProjuris: confirmado } };
    mocks.atualizar.mockReset();
    await expect(vincular({ data: { casoId: CASO, codigoPessoa: 7 }, context: { supabase: banco(tabelas, consultas), userId: 'dona' } })).rejects.toThrow('já tem vínculo');
    expect(mocks.atualizar).not.toHaveBeenCalled();
  });
});
