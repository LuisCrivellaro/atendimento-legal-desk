// Caso real de 08/12/2026, reproduzido com a identificação de verdade (só o ProJuris, o modelo, a agenda e o envio
// substituídos): cliente com número de Portugal (+351) escreveu "Olá Dra. Carolina, gostaria de agendar uma consulta
// gratuita." e recebeu "Sua solicitação fica com a equipe responsável pelo atendimento, que responde por aqui.". A
// identificação só aceitava telefone brasileiro: o número virou "telefone_invalido", a conversa caiu em "vínculo em
// conferência" e foi para a equipe. Registro em docs/ANNE_ATENDIMENTO_INICIAL_2026-12-08.md.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';
import type { Conversa } from '@/lib/mock-data';
import { conversas } from '@/test/dados-ficticios';
import { defaultState } from '@/lib/office';
import { processarAna } from '@/lib/atendimento/ana.server';
import { primeiraMensagemAna, TEXTO_ENCAMINHAMENTO_AGENDA_ANA } from '@/lib/atendimento/ana-rules';
import { relacionamentoAna } from '@/lib/atendimento/ana-relacionamento';
import { identificarPorTelefone, type PessoaComTelefones } from '@/lib/projuris/identificacao';
import { chaveIdentificacao, chaveTelefone, mesmoContatoTelefone } from '@/lib/projuris/telefone';

const mocks = vi.hoisted(() => ({ indice: vi.fn(), ativos: vi.fn(), gerar: vi.fn(), enviar: vi.fn(), agenda: vi.fn(), fluxo: vi.fn(), base: vi.fn() }));
vi.mock('@/lib/projuris/indice.server', () => ({ identificarClienteProjuris: mocks.indice }));
vi.mock('@/lib/projuris/consultas.server', () => ({ criarConsultasProjuris: () => ({ processosAtivos: mocks.ativos }) }));
vi.mock('@/lib/projuris/base.server', () => ({ lerBase: mocks.base }));
vi.mock('@/lib/atendimento/ana.functions', () => ({ gerarRespostaAna: mocks.gerar }));
vi.mock('@/lib/atendimento/envio.functions', () => ({ enviarMensagemSistema: mocks.enviar }));
vi.mock('@/lib/atendimento/projuris-agenda.server', () => ({ ocupadosAgenda: mocks.agenda, reservarAgenda: mocks.agenda }));
vi.mock('@/lib/atendimento/consulta-processo.server', () => ({ fluxoProcessoReal: mocks.fluxo }));
afterEach(() => vi.useRealTimers());

const PORTUGAL = '351914823654';
const TEXTO_CASO = 'Olá Dra. Carolina, gostaria de agendar uma consulta gratuita.';
const PASSAGEM = 'Sua solicitação fica com a equipe responsável pelo atendimento, que responde por aqui.';
// Segunda-feira, 07/12/2026, 10h em São Paulo.
const AGORA = new Date('2026-12-07T13:00:00Z');

function setup(telefone: string, pessoas: PessoaComTelefones[], ativos: number[] = []) {
  vi.clearAllMocks(); vi.useFakeTimers(); vi.setSystemTime(AGORA);
  const fixture = conversas[0]; if (!fixture) throw new Error('Fixture ausente');
  const { contrato: _contrato, tipoClienteAgenda: _tipo, consultaAgendada: _consulta, ...limpa } = fixture;
  let saved: Conversa = { ...limpa, telefone, etapa: 'inicial', processos: [], modoIA: 'Automática', mensagens: [], timeline: [], avisosEquipe: [], agenteAna: {} };
  mocks.base.mockResolvedValue({ base: undefined });
  // Identificação real (índice de telefones principais) sobre uma lista de pessoas fictícias.
  mocks.indice.mockImplementation(async (t: string) => identificarPorTelefone(t, pessoas));
  mocks.ativos.mockResolvedValue(ativos.map(codigo => ({ codigo })));
  mocks.fluxo.mockResolvedValue(false);
  mocks.enviar.mockResolvedValue({ simulado: false, idExterno: 'enviado' });
  mocks.agenda.mockResolvedValue([]);
  // O modelo responderia com a passagem para a equipe; no atendimento inicial ele nem é chamado.
  mocks.gerar.mockResolvedValue({ acao: 'enviar', mensagem: PASSAGEM, motivo_aprovacao: '', intencao: 'outro', urgente: false, encaminhar_humano: true, dados_coletados: { nome: '', cpf: '', email: '', assunto: '' }, proximo_passo: '' });
  const db = { from(table: string) {
    let patch: { dados: Conversa } | undefined; let update = false;
    const result = () => {
      if (table === 'casos') { if (patch) saved = patch.dados; return { error: null, data: update ? [{ id: saved.id }] : { owner_id: 'owner', dados: saved, updated_at: 'rev' } }; }
      return { error: null, data: table === 'office_workspace' ? { dados: defaultState } : table === 'checklist_itens' ? [] : table === 'atendimento_canal_config' ? { agente_ativo: true, canal_ativo: 'ultramsg', modo_teste: true } : { contato_externo: telefone, status: 'liberado' } };
    };
    const query = { select: () => query, eq: () => query, update: (value: { dados: Conversa }) => { patch = value; update = true; return query; }, single: async () => result(), maybeSingle: async () => result(), then: (resolve: (v: ReturnType<typeof result>) => unknown) => Promise.resolve(result()).then(resolve) }; return query;
  }, rpc: async () => ({ error: null }) } as unknown as SupabaseClient<Database>;
  let n = 0;
  return {
    get saved() { return saved; },
    enviados: () => mocks.enviar.mock.calls.map(c => String((c[0] as { texto: string }).texto)),
    async receber(texto: string) {
      const id = `ultramsg:${telefone}:${++n}`;
      saved = { ...saved, mensagens: [...saved.mensagens, { id, de: 'cliente', canal: 'ultramsg', texto, hora: '', dataHora: new Date().toISOString() }] };
      await processarAna(db, saved.id, id, new Request('http://localhost:8080'));
    },
  };
}

const pessoa = (codigo: number, numero: string, nome = `Pessoa ${codigo}`): PessoaComTelefones => ({ codigo, nome, telefones: [{ numero, principal: true }] });
const OUTRAS = [pessoa(1, '(11) 99999-0001'), pessoa(2, '+55 21 98888-0002')];

describe('caso real: número de Portugal pedindo consulta gratuita', () => {
  it('recebe a mensagem institucional com os 3 horários reais mais próximos (antes: passagem para a equipe)', async () => {
    const h = setup(PORTUGAL, OUTRAS);
    await h.receber(TEXTO_CASO);
    expect(mocks.indice).toHaveBeenCalledWith(PORTUGAL, undefined, expect.objectContaining({ prazoLeituraMs: 20000 }));
    expect(mocks.gerar).not.toHaveBeenCalled();
    const oferecidos = h.saved.agenteAna?.horariosTeste ?? [];
    expect(oferecidos).toHaveLength(3);
    expect(h.enviados()).toEqual([primeiraMensagemAna(oferecidos, AGORA)]);
    expect(h.enviados()[0]).not.toContain(PASSAGEM);
    expect(h.saved.agenteAna?.humano).not.toBe(true);
    expect(h.saved.agenteAna?.tipoCliente).toBe('novo');
  });

  it('a segunda mensagem do caso ("Para me divorciar o q fazer") não fica sem resposta nem repete a saudação', async () => {
    const h = setup(PORTUGAL, OUTRAS);
    await h.receber(TEXTO_CASO);
    mocks.gerar.mockResolvedValue({ acao: 'enviar', mensagem: 'A Dra. Carolina explica tudo na consulta. Qual dos horários fica melhor para você?', motivo_aprovacao: '', intencao: 'duvida_geral', urgente: false, encaminhar_humano: false, dados_coletados: { nome: '', cpf: '', email: '', assunto: '' }, proximo_passo: '' });
    await h.receber('Para me divorciar o q fazer');
    expect(h.enviados()).toHaveLength(2);
    expect(h.enviados()[1]).not.toMatch(/Seja bem vindo|fica com a equipe respons/);
    expect(h.saved.agenteAna?.humano).not.toBe(true);
  });

  it('cliente da casa com o mesmo número completo (+351) cadastrado: é reconhecido, sem oferta de primeira consulta', async () => {
    const h = setup(PORTUGAL, [...OUTRAS, pessoa(9, '+351 914 823 654', 'Cliente Portugal')], [501]);
    mocks.gerar.mockResolvedValue({ acao: 'enviar', mensagem: 'Posso verificar a agenda de retorno com a Dra. Carolina.', motivo_aprovacao: '', intencao: 'agendamento', urgente: false, encaminhar_humano: false, dados_coletados: { nome: '', cpf: '', email: '', assunto: '' }, proximo_passo: '' });
    await h.receber('Quero marcar uma consulta');
    expect(mocks.ativos).toHaveBeenCalledWith(9);
    for (const t of h.enviados()) expect(t).not.toMatch(/Seja bem vindo|primeira consulta é on-line e gratuita/);
  });

  it('número só provável (cadastro sem DDI): equipe confere, com o encaminhamento aprovado e sem a frase proibida', async () => {
    const h = setup(PORTUGAL, [...OUTRAS, pessoa(9, '914 823 654', 'Cliente Sem DDI')]);
    await h.receber(TEXTO_CASO);
    expect(h.enviados()).toEqual([TEXTO_ENCAMINHAMENTO_AGENDA_ANA]);
    expect(h.saved.agenteAna?.humano).toBe(true);
  });

  it('número brasileiro novo continua igual: mensagem institucional', async () => {
    const h = setup('5511990000001', OUTRAS);
    await h.receber(TEXTO_CASO);
    const oferecidos = h.saved.agenteAna?.horariosTeste ?? [];
    expect(h.enviados()).toEqual([primeiraMensagemAna(oferecidos, AGORA)]);
  });

  it('telefone brasileiro em dois cadastros (vínculo em conferência): equipe confirma, sem a frase proibida', async () => {
    const h = setup('5511999990001', [pessoa(1, '(11) 99999-0001'), pessoa(3, '11 99999-0001')]);
    await h.receber('quero marcar uma consulta');
    expect(h.enviados()).toEqual([TEXTO_ENCAMINHAMENTO_AGENDA_ANA]);
    expect(h.saved.agenteAna?.humano).toBe(true);
  });
});

describe('telefone estrangeiro na identificação', () => {
  it('chave: brasileiro igual a antes; estrangeiro com DDI pelo número completo; sem DDI, nenhuma', () => {
    for (const n of ['5511999990001', '11 99999-0001', '(11) 9999-0001', '+55 11 99999-0001', '011999990001']) expect(chaveIdentificacao(n)).toBe(chaveTelefone(n));
    expect(chaveTelefone(PORTUGAL)).toBeUndefined();
    expect(chaveIdentificacao(PORTUGAL)).toBe('+351914823654');
    expect(chaveIdentificacao('+351 914 823 654')).toBe('+351914823654');
    expect(chaveIdentificacao('00351914823654')).toBe('+351914823654');
    expect(chaveIdentificacao('914 823 654')).toBeUndefined();
    expect(mesmoContatoTelefone(PORTUGAL, '+351 914-823-654')).toBe(true);
    expect(mesmoContatoTelefone(PORTUGAL, '351914823655')).toBe(false);
  });

  it('identificação: ausente vira "nao_encontrado"; mesmo número completo identifica; só provável continua sem identificação', () => {
    expect(identificarPorTelefone(PORTUGAL, OUTRAS)).toEqual({ tipo: 'nao_encontrado' });
    expect(identificarPorTelefone(PORTUGAL, [...OUTRAS, pessoa(9, '+351 914 823 654', 'Cliente Portugal')])).toEqual({ tipo: 'unico', pessoa: { codigo: 9, nome: 'Cliente Portugal' } });
    expect(identificarPorTelefone(PORTUGAL, [pessoa(9, '+351914823654'), pessoa(10, '351 914 823 654')])).toEqual({ tipo: 'duplicado', codigos: [9, 10] });
    expect(identificarPorTelefone(PORTUGAL, [...OUTRAS, pessoa(9, '914 823 654')])).toEqual({ tipo: 'telefone_invalido' });
    // Brasileiro sem mudança.
    expect(identificarPorTelefone('5511999990001', OUTRAS)).toEqual({ tipo: 'unico', pessoa: { codigo: 1, nome: 'Pessoa 1' } });
    expect(identificarPorTelefone('123', OUTRAS)).toEqual({ tipo: 'telefone_invalido' });
  });

  it('relacionamento: o histórico da conversa com número estrangeiro é lido (antes era ignorado)', () => {
    const { contrato: _contrato, tipoClienteAgenda: _tipo, ...fixture } = conversas[0]!;
    const c: Conversa = { ...fixture, telefone: PORTUGAL, etapa: 'inicial', processos: [], agenteAna: {},
      mensagens: [{ id: 'e1', de: 'escritorio', canal: 'ultramsg', texto: 'Seu contrato foi enviado para assinatura.', hora: '', dataHora: '2026-12-01T12:00:00Z' }, { id: 'c1', de: 'cliente', canal: 'ultramsg', texto: 'Oi', hora: '', dataHora: '2026-12-07T12:00:00Z' }] };
    expect(relacionamentoAna(c, PORTUGAL, 'ultramsg', { tipo: 'nao_encontrado' }, 0).situacao).toBe('em_atendimento');
    expect(relacionamentoAna({ ...c, mensagens: [c.mensagens[1]!] }, PORTUGAL, 'ultramsg', { tipo: 'nao_encontrado' }, 0)).toMatchObject({ situacao: 'novo_lead', consultaInicial: true });
  });
});
