// Horários reais mais próximos e pedido de reenvio (11/12/2026, regra inegociável da Dra. Carolina): "A Anne deve sempre
// oferecer os horários reais mais próximos disponíveis e nunca prometer consultar ou reenviar horários sem efetivamente
// fazê-lo." Cobre a ordem da oferta, o reenvio ("Não apareceu a hora."), o pedido imediato ("Pode ser agora"), as
// respostas proibidas, a falha do ProJuris e a reserva. Fluxo completo do servidor (processarAna) com a agenda, o modelo
// e o envio substituídos; dados fictícios, sem rede.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';
import { processarAna } from '@/lib/atendimento/ana.server';
import { type Conversa } from '@/lib/mock-data';
import { conversas } from '@/test/dados-ficticios';
import { defaultState } from '@/lib/office';
import {
  ofertaHorariosAna, perguntaOpcoesAbertasAna, primeiraMensagemAna, respostaPedidoHorariosAna, linhaDoisHorariosAna,
  TEXTO_ENCAMINHAMENTO_AGENDA_ANA, PEDIDO_NOME_AGENDA_ANA, type AnaResult,
} from '@/lib/atendimento/ana-rules';
import {
  selecionarOpcoesAna, selecionarOpcoesAmpliadasAna, horariosMaisProximosAna, pedidoHorariosAgoraAna, pedidoReenvioHorariosAna,
  pedidoAtendimentoImediatoAna, bloqueiaAgenda, candidatosEscolhaAna, escolherHorarioAna, opcoesDaPreferenciaAna, QUANTIDADE_OPCOES_ANA,
} from '@/lib/atendimento/ana-scheduling';
import { opcoesDaPreferenciaDoTurno } from '@/lib/atendimento/fluxo-agendamento';
import { violacaoOfertaAna, semPromessaAgendaAna } from '@/lib/atendimento/oferta-horarios';
import { ANTECEDENCIA_MINIMA_MS } from '@/lib/atendimento/schedule-rules';
import { lerRespostaCompromissos } from '@/lib/projuris/agenda';
import { iniciarReagendamento, passoReagendamento, MAX_CONSULTAS_AGENDA } from '@/lib/atendimento/secretaria/reagendamento';
import { textoComOpcoes } from '@/lib/atendimento/canais/ultramsg';

const mocks = vi.hoisted(() => ({ gerar: vi.fn(), reservar: vi.fn(), ocupados: vi.fn(), enviar: vi.fn(), rel: vi.fn() }));
vi.mock('@/lib/atendimento/ana-relacionamento.server', () => ({ reconhecerRelacionamentoAna: (...a: unknown[]) => mocks.rel(...a) }));
vi.mock('@/lib/atendimento/ana.functions', () => ({ gerarRespostaAna: mocks.gerar }));
vi.mock('@/lib/atendimento/google-calendar.server', () => ({ cancelarGoogleCalendar: vi.fn(), remarcarGoogleCalendar: vi.fn(), reservarGoogleCalendar: vi.fn(), ocupadosGoogleCalendar: vi.fn() }));
vi.mock('@/lib/atendimento/projuris-agenda.server', () => ({
  cancelarAgenda: vi.fn(), remarcarAgenda: vi.fn(),
  reservarAgenda: (_d: unknown, _o: unknown, ...a: unknown[]) => (mocks.reservar as (...x: unknown[]) => unknown)(...a),
  ocupadosAgenda: (_d: unknown, _o: unknown, ...a: unknown[]) => (mocks.ocupados as (...x: unknown[]) => unknown)(...a),
}));
vi.mock('@/lib/atendimento/envio.functions', () => ({ enviarMensagemSistema: mocks.enviar }));
afterEach(() => vi.useRealTimers());

type Ocupado = { start: string; end: string };
const sp = (dia: string, hora: string) => new Date(`${dia}T${hora}:00-03:00`).toISOString();
const oc = (dia: string, de: string, ate: string): Ocupado => ({ start: sp(dia, de), end: sp(dia, ate) });
// Quinta-feira, 10/12/2026: às 10h e às 15h em São Paulo.
const QUI_10H = new Date('2026-12-10T13:00:00Z');
const QUI_15H = new Date('2026-12-10T18:00:00Z');
// Exemplo do pedido: livres mais próximos sexta (11/12) às 17h30 e segunda (14/12) às 11h30 e às 17h. No pedido era às
// 10h30, horário que deixou de existir para cliente novo em 15/12/2026.
const AGENDA_EXEMPLO = [oc('2026-12-11', '09:00', '17:30'), oc('2026-12-14', '09:00', '11:30'), oc('2026-12-14', '12:00', '17:00')];
const EXEMPLO = [sp('2026-12-11', '17:30'), sp('2026-12-14', '11:30'), sp('2026-12-14', '17:00')];
const LINHA_EXEMPLO = 'Temos horários amanhã (sexta-feira, 11/12) às 17h30 ou segunda-feira (14/12) às 11h30 ou às 17h';
// Na quinta às 10h, agenda vazia: hoje às 13h30, 14h e 14h30 (nada começa entre 12h00 e 13h30).
const HOJE_3 = [sp('2026-12-10', '13:30'), sp('2026-12-10', '14:00'), sp('2026-12-10', '14:30')];

const LEAD = { identidade: { tipo: 'nao_encontrado' }, rel: { situacao: 'novo_lead', consultaInicial: true, quantidadeProcessos: 0 }, nome: '' };
const resultado = (extra: Partial<AnaResult> = {}): AnaResult => ({ acao: 'enviar', mensagem: 'Vou enviar novamente.', intencao: 'duvida_geral', encaminhar_humano: false, motivo_aprovacao: '', urgente: false, dados_coletados: { nome: '', cpf: '', email: '', assunto: '' }, proximo_passo: '', ...extra });

function setup(o: { agora?: Date; patch?: (c: Conversa) => Conversa } = {}) {
  vi.clearAllMocks(); vi.useFakeTimers(); vi.setSystemTime(o.agora ?? QUI_10H);
  const canal = 'ultramsg' as const;
  const fixture = conversas[0]; if (!fixture) throw new Error('Fixture missing');
  const telefone = '5511999600306', contato = telefone;
  let saved: Conversa = { ...fixture, modoIA: 'Automática', etapa: 'inicial', tipoClienteAgenda: 'novo', consultaAgendada: undefined, horariosOfertados: [], avisosEquipe: [], mensagens: [], timeline: [], agenteAna: { apresentado: false, dados: { nome: '', email: '', cpf: '', assunto: '' } } };
  if (o.patch) saved = o.patch(saved);
  const db = { from(table: string) { let patch: { dados: Conversa } | undefined; let updating = false;
    const result = () => { if (table === 'casos') { if (patch) saved = patch.dados; return { error: null, data: updating ? [{ id: fixture.id }] : { owner_id: 'owner', dados: saved, updated_at: 'revision' } }; } return { error: null, data: table === 'checklist_itens' ? [] : table === 'office_workspace' ? { dados: defaultState } : table === 'atendimento_canal_config' ? { agente_ativo: true, canal_ativo: canal, modo_teste: true } : { contato_externo: contato, telefone_ficticio: telefone, status: 'liberado' } }; };
    const query = { select: () => query, eq: () => query, update: (value: { dados: Conversa }) => { patch = value; updating = true; return query; }, single: async () => result(), maybeSingle: async () => result(), then: (resolve: (value: ReturnType<typeof result>) => unknown) => Promise.resolve(result()).then(resolve) }; return query; }, rpc: vi.fn().mockResolvedValue({ error: null }) };
  mocks.rel.mockResolvedValue(LEAD);
  mocks.gerar.mockResolvedValue(resultado());
  mocks.ocupados.mockResolvedValue([]); mocks.enviar.mockResolvedValue({ simulado: false, idExterno: 'envio' });
  let n = 0;
  return {
    get saved() { return saved; },
    enviados: () => mocks.enviar.mock.calls.map(c => String((c[0] as { texto: string }).texto)),
    async message(texto: string) { const messageId = `${canal}:${contato}:${++n}`; saved = { ...saved, mensagens: [...saved.mensagens, { id: messageId, de: 'cliente', canal, texto, hora: '10:00', dataHora: new Date().toISOString() }] }; await processarAna(db as unknown as SupabaseClient<Database>, fixture.id, messageId, new Request('http://localhost:8080')); },
    /** Nova tentativa da recuperação do monitor (14/12/2026): turno adiado por falta de leitura da agenda. */
    async recuperar() { vi.setSystemTime(new Date(Date.now() + 11000)); const ultima = [...saved.mensagens].reverse().find(x => x.de === 'cliente'); if (ultima) await processarAna(db as unknown as SupabaseClient<Database>, fixture.id, ultima.id, new Request('http://localhost:8080'), { origem: 'recuperacao' }); },
    /** As 3 tentativas do turno com a agenda sem leitura: só a última passa o atendimento para a equipe. */
    async esgotarAgenda() { await this.recuperar(); await this.recuperar(); },
  };
}

/** Saudação de primeiro contato com os 3 horários de hoje (agenda vazia, quinta às 10h). */
async function saudado() {
  const h = setup();
  await h.message('Olá Dra. Carolina, gostaria de agendar uma consulta gratuita.');
  expect(h.enviados()).toEqual([primeiraMensagemAna(HOJE_3, QUI_10H)]);
  return h;
}

const PROMESSAS = /vou (?:enviar|reenviar|mandar|verificar|consultar|ver)|j[aá] (?:envio|mando)|anteriores|j[aá] apresentad|enviados|n[aã]o temos hor/i;

describe('ordem: os horários reais mais próximos (exemplo do pedido de 11/12/2026)', () => {
  it('quinta às 15h: sexta às 17h30 e segunda às 11h30 e às 17h, nessa ordem', () => {
    expect(selecionarOpcoesAmpliadasAna(AGENDA_EXEMPLO, QUI_15H, 'novo').slots).toEqual(EXEMPLO);
    expect(ofertaHorariosAna(EXEMPLO, QUI_15H)).toBe(`${LINHA_EXEMPLO}.\n\nO que fica melhor para você?`);
    expect(respostaPedidoHorariosAna(EXEMPLO, QUI_15H)).toBe(`Claro! 😊 ${LINHA_EXEMPLO}.\n\nO que fica melhor para você?`);
  });
  it('primeira mensagem do cliente novo com o exemplo, lida antes do envio', async () => {
    const h = setup({ agora: QUI_15H });
    mocks.ocupados.mockResolvedValue(AGENDA_EXEMPLO);
    await h.message('Olá Dra. Carolina, gostaria de agendar uma consulta gratuita.');
    expect(h.enviados()).toEqual([primeiraMensagemAna(EXEMPLO, QUI_15H)]);
    expect(h.enviados()[0]).toContain(`${LINHA_EXEMPLO}.\n\nO que fica melhor para você?`);
    expect(h.saved.agenteAna?.horariosTeste).toEqual(EXEMPLO);
    expect(mocks.ocupados.mock.invocationCallOrder[0]).toBeLessThan(mocks.enviar.mock.invocationCallOrder[0] ?? 0);
  });
  it('o mesmo dia vem primeiro e as opções não são espalhadas entre dias', () => {
    expect(QUANTIDADE_OPCOES_ANA).toBe(3);
    expect(selecionarOpcoesAna([], QUI_10H, 'novo').slots).toEqual(HOJE_3);
    // Antes: um horário de hoje e um de amanhã, deixando 14h e 14h30 de hoje de fora.
    expect(selecionarOpcoesAna([], new Date(sp('2026-12-10', '08:00')), 'novo').slots).toEqual([sp('2026-12-10', '11:00'), sp('2026-12-10', '11:30'), sp('2026-12-10', '13:30')]);
  });
  it('nenhum dia com horário livre é pulado: o único livre de hoje vem antes dos de amanhã', () => {
    const busy = [oc('2026-12-10', '09:00', '17:00')];
    expect(selecionarOpcoesAna(busy, QUI_10H, 'novo').slots).toEqual([sp('2026-12-10', '17:00'), sp('2026-12-10', '17:30'), sp('2026-12-11', '11:00')]);
  });
  it('horariosMaisProximosAna: tira repetidos e datas inválidas e ordena', () => {
    expect(horariosMaisProximosAna([EXEMPLO[2]!, 'x', EXEMPLO[0]!, EXEMPLO[0]!, EXEMPLO[1]!, sp('2026-12-15', '11:00')])).toEqual(EXEMPLO);
  });
  it('antecedência mínima de 3 horas', () => {
    expect(ANTECEDENCIA_MINIMA_MS).toBe(3 * 3600000);
    // 14h30: o último horário de hoje (17h30) ainda cabe; 14h31, não.
    expect(selecionarOpcoesAna([], new Date(sp('2026-12-10', '14:30')), 'novo').slots[0]).toBe(sp('2026-12-10', '17:30'));
    expect(selecionarOpcoesAna([], new Date('2026-12-10T17:31:00Z'), 'novo').slots[0]).toBe(sp('2026-12-11', '11:00'));
  });
  it('fuso de Brasília: às 22h30 de quinta (já sexta em UTC), sexta 11h é "amanhã"', () => {
    const noite = new Date('2026-12-11T01:30:00Z');
    const slots = selecionarOpcoesAna([], noite, 'novo').slots;
    expect(slots[0]).toBe(sp('2026-12-11', '11:00'));
    expect(linhaDoisHorariosAna(slots, noite)).toBe('Temos horários amanhã (sexta-feira, 11/12) às 11h, às 11h30 ou às 13h30');
  });
  it('limite de busca: amplia até 45 dias úteis; sem horário nenhum, lista vazia (nunca inventa)', () => {
    const quase = [{ start: QUI_10H.toISOString(), end: sp('2027-01-18', '17:00') }];
    const r = selecionarOpcoesAmpliadasAna(quase, QUI_10H, 'novo');
    expect(r.slots[0]).toBe(sp('2027-01-18', '17:00'));
    expect(r.diasUteis).toBeGreaterThan(15);
    expect(selecionarOpcoesAmpliadasAna([{ start: QUI_10H.toISOString(), end: sp('2027-06-30', '00:00') }], QUI_10H, 'novo').slots).toEqual([]);
  });
});

const REENVIO = ['Não apareceu a hora.', 'Não recebi os horários.', 'Quais são os horários?', 'Pode mandar novamente?', 'Não consegui visualizar.', 'Qual horário tem disponível?'];
const IMEDIATO = ['Pode ser agora', 'Quero agora', 'Qualquer horário serve'];

describe('pedido de horários reconhecido pelo servidor', () => {
  it.each(REENVIO)('reenvio ou lista: %s', texto => {
    expect(pedidoHorariosAgoraAna(texto, { ofertaAnterior: true })).toBeDefined();
    expect(pedidoReenvioHorariosAna(texto, { ofertaAnterior: true }) || pedidoAtendimentoImediatoAna(texto, { ofertaAnterior: true })).toBe(true);
    // Nem a leitura do modelo como reclamação ou documento trava a agenda.
    expect(bloqueiaAgenda(texto, 'reclamacao', { ofertaAnterior: true })).toBe(false);
    expect(bloqueiaAgenda(texto, 'documento', { ofertaAnterior: true })).toBe(false);
  });
  it.each(IMEDIATO)('imediato: %s', texto => {
    expect(pedidoHorariosAgoraAna(texto, { ofertaAnterior: true })).toBe('imediato');
  });
  it.each([
    'Pode mandar o documento novamente?', 'Não recebi o link da reunião.', 'Que horas vocês abrem?', 'Qual o horário de funcionamento?',
    'Agora não posso', 'Qualquer dúvida te chamo', 'Não apareceu o PDF', 'Pode reenviar o contrato?', 'Obrigada!',
  ])('não confunde: %s', texto => {
    expect(pedidoHorariosAgoraAna(texto, { ofertaAnterior: true })).toBeUndefined();
  });
});

describe('reenvio e pedido imediato de ponta a ponta: a agenda é relida e os horários vão na resposta', () => {
  it.each([...REENVIO, ...IMEDIATO])('%s', async texto => {
    const h = await saudado();
    // O modelo lê como reclamação, pede a equipe e escreve uma promessa; nada disso sai.
    mocks.gerar.mockResolvedValue(resultado({ intencao: 'reclamacao', encaminhar_humano: true, mensagem: 'Vou enviar novamente.' }));
    await h.message(texto);
    expect(mocks.ocupados).toHaveBeenCalledTimes(2);
    expect(mocks.ocupados).toHaveBeenLastCalledWith(expect.any(Date), expect.any(Number), expect.objectContaining({ aoVivo: true }));
    // A releitura vem antes do envio da resposta.
    expect(mocks.ocupados.mock.invocationCallOrder[1]).toBeLessThan(mocks.enviar.mock.invocationCallOrder[1] ?? 0);
    expect(h.enviados()[1]).toBe(respostaPedidoHorariosAna(HOJE_3, QUI_10H));
    expect(h.enviados()[1]).not.toMatch(PROMESSAS);
    expect(h.saved.agenteAna?.humano).not.toBe(true);
    expect(h.saved.agenteAna?.horariosTeste).toEqual(HOJE_3);
  });
  it('a resposta usa a leitura nova: horário ocupado depois da saudação não volta', async () => {
    const h = await saudado();
    mocks.ocupados.mockResolvedValue([oc('2026-12-10', '13:30', '14:30')]);
    await h.message('Não apareceu a hora.');
    const novos = [sp('2026-12-10', '14:30'), sp('2026-12-10', '15:00'), sp('2026-12-10', '15:30')];
    expect(h.enviados()[1]).toBe(respostaPedidoHorariosAna(novos, QUI_10H));
    expect(h.saved.agenteAna?.horariosTeste).toEqual(novos);
  });
  it('"Pode ser agora": a antecedência de 3 h não permite agora, então saem os mais próximos (nunca "não temos horário")', async () => {
    const h = await saudado();
    mocks.gerar.mockResolvedValue(resultado({ intencao: 'duvida_geral', mensagem: 'No momento não temos horários disponíveis.' }));
    await h.message('Pode ser agora');
    expect(h.enviados()[1]).toBe(respostaPedidoHorariosAna(HOJE_3, QUI_10H));
  });
  it('a escolha depois do reenvio segue o fluxo normal: pede o nome e reserva com releitura, sem reserva provisória', async () => {
    const h = await saudado();
    await h.message('Não apareceu a hora.');
    mocks.gerar.mockResolvedValue(resultado({ intencao: 'agendamento', mensagem: 'Perfeito!' }));
    await h.message('14h');
    expect(h.enviados()[2]).toBe(PEDIDO_NOME_AGENDA_ANA);
    mocks.reservar.mockResolvedValue({ id: 'pj:1', inicio: HOJE_3[1], fim: sp('2026-12-10', '14:30'), meetUrl: 'https://meet.google.com/abc-defg-hij' });
    mocks.gerar.mockResolvedValue(resultado({ intencao: 'duvida_geral', mensagem: 'Obrigada!' }));
    await h.message('Maria Fictícia Souza');
    expect(mocks.reservar).toHaveBeenCalledWith(expect.any(String), HOJE_3[1], expect.any(Date), expect.objectContaining({ nome: 'Maria Fictícia Souza', tipo: 'novo' }), { revalidar: expect.any(Function), semProvisoria: true });
    expect(h.saved.consultaAgendada).toBe(HOJE_3[1]);
  });
});

describe('preferência que aponta mais de uma opção oferecida', () => {
  const OFERTA = [sp('2026-12-10', '17:30'), sp('2026-12-11', '11:00'), sp('2026-12-11', '11:30')];
  it('candidatos e escolha: uma opção é escolha; duas ou mais, pergunta entre elas', () => {
    expect(candidatosEscolhaAna(OFERTA, 'Sexta de manhã', QUI_10H)).toEqual(OFERTA.slice(1));
    expect(escolherHorarioAna(OFERTA, 'Sexta de manhã', QUI_10H)).toBeUndefined();
    expect(escolherHorarioAna(OFERTA, 'Quinta à tarde', QUI_10H)).toBe(OFERTA[0]);
    expect(opcoesDaPreferenciaAna(OFERTA, 'Amanhã', QUI_10H)).toEqual(OFERTA.slice(1));
    expect(opcoesDaPreferenciaAna(OFERTA, 'Pode ser sexta', QUI_10H)).toEqual(OFERTA.slice(1));
    expect(opcoesDaPreferenciaDoTurno(OFERTA, ['Sexta', 'De manhã'], QUI_10H)).toEqual(OFERTA.slice(1));
    // Outra palavra, pergunta, recusa ou pedido de outras opções não é preferência entre as oferecidas.
    for (const t of ['sexta eu trabalho', 'Sexta de manhã?', 'sexta não posso', 'tem outro horário na sexta?', 'mais tarde']) expect(opcoesDaPreferenciaAna(OFERTA, t, QUI_10H)).toEqual([]);
  });
  it('de ponta a ponta: "Sexta" + "De manhã" pergunta só entre sexta às 11h e às 11h30, sem reler a agenda', async () => {
    const h = setup({ agora: new Date(sp('2026-12-10', '14:00')) });
    mocks.ocupados.mockResolvedValue([oc('2026-12-10', '17:00', '17:30'), oc('2026-12-11', '09:00', '11:00')]);
    await h.message('Olá Dra. Carolina, gostaria de agendar uma consulta gratuita.');
    expect(h.saved.agenteAna?.horariosTeste).toEqual(OFERTA);
    mocks.gerar.mockResolvedValue(resultado({ intencao: 'agendamento', mensagem: 'Vou verificar outros horários de sexta de manhã.' }));
    await h.message('Sexta de manhã');
    expect(mocks.ocupados).toHaveBeenCalledTimes(1);
    expect(h.enviados()[1]).toBe(`Perfeito! 😊 ${perguntaOpcoesAbertasAna(OFERTA.slice(1), new Date(sp('2026-12-10', '14:00')))}`);
    expect(h.enviados()[1]).toBe('Perfeito! 😊 Qual horário fica melhor para você: amanhã (sexta-feira, 11/12) às 11h ou às 11h30?');
    expect(h.saved.agenteAna?.horariosTeste).toEqual(OFERTA);
  });
});

describe('respostas proibidas: a trava final não deixa sair promessa nem referência às opções anteriores', () => {
  const pedido = { lead: true, opcoesAbertas: 3, pediuHorarios: true } as const;
  // "Vou verificar/consultar…" já era barrado como consulta da agenda narrada (07/12/2026); o resto, desde 11/12/2026.
  it.each([
    ['Vou enviar novamente.', 'pedido_sem_horarios'], ['Vou verificar os horários.', 'consulta_narrada'], ['Vou consultar a disponibilidade.', 'consulta_narrada'],
    ['Qual dos horários anteriores fica melhor?', 'pedido_sem_horarios'], ['Claro, já envio!', 'pedido_sem_horarios'], ['Qual das opções já apresentadas fica melhor para você?', 'pedido_sem_horarios'],
  ])('%s', (texto, violacao) => {
    expect(violacaoOfertaAna(texto, pedido)).toBe(violacao);
    expect(semPromessaAgendaAna(texto, true, false, { pediuHorarios: true })).toBe('');
  });
  it('resposta com os horários lidos agora passa', () => {
    expect(violacaoOfertaAna(respostaPedidoHorariosAna(HOJE_3, QUI_10H), pedido)).toBeUndefined();
  });
  it('"não temos horários" sem leitura da agenda neste turno é barrado; com leitura, não é essa violação', () => {
    expect(violacaoOfertaAna('No momento não temos horários disponíveis.', { lead: true, opcoesAbertas: 0, agendaLida: false })).toBe('indisponibilidade_sem_leitura');
    expect(violacaoOfertaAna('No momento não temos horários disponíveis.', { lead: true, opcoesAbertas: 0, agendaLida: true })).not.toBe('indisponibilidade_sem_leitura');
  });
});

describe('falha da integração: nunca horário antigo, nunca "sem horário"; a equipe assume', () => {
  it('reenvio com o ProJuris fora: encaminhamento aprovado, conversa com a equipe e aviso prioritário', async () => {
    const h = await saudado();
    mocks.ocupados.mockResolvedValue(null);
    mocks.gerar.mockResolvedValue(resultado({ intencao: 'agendamento', mensagem: 'Os horários continuam: hoje às 13h30, 14h ou 14h30.' }));
    await h.message('Não apareceu a hora.');
    expect(mocks.ocupados).toHaveBeenLastCalledWith(expect.any(Date), expect.any(Number), expect.objectContaining({ aoVivo: true }));
    // 14/12/2026: falha da leitura adia o turno; a equipe assume só depois da terceira tentativa.
    expect(h.enviados()).toHaveLength(1);
    await h.esgotarAgenda();
    expect(h.enviados()[1]).toBe(TEXTO_ENCAMINHAMENTO_AGENDA_ANA);
    expect(h.enviados()[1]).not.toMatch(/\d{1,2}h|n[aã]o temos/);
    expect(h.saved.agenteAna?.humano).toBe(true);
    expect(h.saved.avisosEquipe?.filter(a => a.id.startsWith('agenda-indisponivel:'))).toEqual([expect.objectContaining({ prioridade: true })]);
  });
  it('erro lançado na leitura vale como falha (não como agenda vazia)', async () => {
    const h = await saudado();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mocks.ocupados.mockRejectedValue(new Error('tempo esgotado'));
    await h.message('Pode mandar novamente?');
    await h.esgotarAgenda();
    expect(h.enviados()[1]).toBe(TEXTO_ENCAMINHAMENTO_AGENDA_ANA);
    expect(h.saved.agenteAna?.humano).toBe(true);
  });
  it('resposta do ProJuris em formato desconhecido não vira agenda vazia', () => {
    expect(lerRespostaCompromissos(null)).toMatchObject({ formato: true, compromissos: [] });
    expect(lerRespostaCompromissos({})).toMatchObject({ formato: true, compromissos: [] });
    expect(lerRespostaCompromissos({ tarefasAgrupadasDataTipoWs: null })).toMatchObject({ formato: true, compromissos: [] });
    expect(lerRespostaCompromissos({ tarefasAgrupadasDataTipoWs: [] })).toMatchObject({ formato: true, compromissos: [] });
    for (const raw of [[], 'erro', { mensagem: 'Serviço indisponível' }, { tarefasAgrupadasDataTipoWs: 'x' }]) expect(lerRespostaCompromissos(raw).formato).toBe(false);
    const ilegivel = lerRespostaCompromissos({ tarefasAgrupadasDataTipoWs: [{ tarefaConsultaWs: [{ titulo: 'sem datas' }] }] });
    expect(ilegivel).toMatchObject({ formato: true, itens: 1, ilegiveis: 1, compromissos: [] });
  });
});

describe('lembrete do dia: "NÃO" cancela e nunca promete horários sem enviá-los', () => {
  // Caminho da Anne sem a secretaria (com ela ligada, o "NÃO" vira o reagendamento automático, que não mudou).
  beforeEach(() => { vi.stubEnv('ANNE_SECRETARIA_DESLIGADA', '1'); });
  afterEach(() => { vi.unstubAllEnvs(); });
  // Consulta hoje às 16h, lembrete enviado às 8h, consentimento de cancelamento gravado com o lembrete.
  const CONSULTA = sp('2026-12-10', '16:00');
  const comLembrete = (c: Conversa): Conversa => ({ ...c, consultaAgendada: CONSULTA, agenteAna: { ...c.agenteAna, apresentado: true, dados: { nome: 'Maria Fictícia Souza', email: '', cpf: '', assunto: '' }, reservaCalendar: { id: 'pj:10', inicio: CONSULTA, fim: sp('2026-12-10', '16:30') }, lembreteConsulta: { inicio: CONSULTA, enviadoEm: sp('2026-12-10', '08:00') }, confirmacaoCancelamento: { eventoId: 'pj:10', inicio: CONSULTA, contato: '5511999600306', expira: sp('2026-12-10', '15:00') } } });
  it('agenda lida: cancela e manda os horários mais próximos', async () => {
    const h = setup({ patch: comLembrete });
    mocks.ocupados.mockResolvedValue([]);
    await h.message('Não');
    expect(h.enviados()[0]).toMatch(/^Tudo bem, cancelei sua consulta de hoje\. Para reagendar:\n\n/);
    expect(h.enviados()[0]).toMatch(/13h30[\s\S]*14h[\s\S]*14h30/);
    expect(h.saved.consultaAgendada).toBeUndefined();
    expect(h.saved.agenteAna?.humano).not.toBe(true);
  });
  it('ProJuris fora: cancela e passa de fato para a equipe (antes: "Vou pedir para a equipe te passar novos horários." sem passar)', async () => {
    const h = setup({ patch: comLembrete });
    mocks.ocupados.mockResolvedValue(null);
    await h.message('Não');
    expect(h.enviados()[0]).toBe(`Tudo bem, cancelei sua consulta de hoje. ${TEXTO_ENCAMINHAMENTO_AGENDA_ANA}`);
    expect(h.enviados()[0]).not.toMatch(/vou pedir/i);
    expect(h.saved.consultaAgendada).toBeUndefined();
    expect(h.saved.agenteAna?.humano).toBe(true);
    expect(h.saved.avisosEquipe?.filter(a => a.id.startsWith('agenda-indisponivel:'))).toEqual([expect.objectContaining({ prioridade: true, texto: expect.stringContaining('não pôde ser lida') })]);
  });
});

describe('secretaria (reagendamento): reenvio consulta a agenda de novo', () => {
  const consulta = { inicio: sp('2026-12-10', '16:00'), eventoId: 'ev1' };
  const livres = [sp('2026-12-11', '11:00'), sp('2026-12-11', '11:30'), sp('2026-12-11', '13:30')];
  it.each(['Não apareceu a hora.', 'Pode mandar novamente?', 'Quais são os horários?'])('%s', texto => {
    const inicio = iniciarReagendamento(consulta);
    const oferta = passoReagendamento(inicio.estado, { tipo: 'agenda', livres });
    const passo = passoReagendamento(oferta.estado, { tipo: 'mensagem', texto, agora: QUI_10H });
    expect(passo.estado.etapa).toBe('consultar_agenda');
    expect(passo.acoes).toEqual([{ tipo: 'consultar_agenda', evitar: [consulta.inicio] }]);
  });
  it('depois do limite de consultas, a equipe assume com o texto aprovado (nunca promessa)', () => {
    let estado = passoReagendamento(iniciarReagendamento(consulta).estado, { tipo: 'agenda', livres }).estado;
    estado = { ...estado, consultasAgenda: MAX_CONSULTAS_AGENDA };
    const passo = passoReagendamento(estado, { tipo: 'mensagem', texto: 'Não apareceu a hora.', agora: QUI_10H });
    expect(passo.acoes).toEqual([expect.objectContaining({ tipo: 'encaminhar', texto: TEXTO_ENCAMINHAMENTO_AGENDA_ANA })]);
  });
  it('resposta não reconhecida repete as opções escritas na mensagem, não "Qual dos horários enviados…"', () => {
    const oferta = passoReagendamento(iniciarReagendamento(consulta).estado, { tipo: 'agenda', livres });
    const passo = passoReagendamento(oferta.estado, { tipo: 'mensagem', texto: 'hmm', agora: QUI_10H });
    expect(passo.acoes).toEqual([{ tipo: 'enviar', texto: perguntaOpcoesAbertasAna(livres) }]);
  });
});

describe('envio em texto simples (UltraMsg não tem lista interativa)', () => {
  it('a oferta oficial sai como está: os horários já vão no texto', () => {
    const texto = respostaPedidoHorariosAna(HOJE_3, QUI_10H);
    const botoes = HOJE_3.map(s => ({ texto: s, dados: `slot:${s}` }));
    expect(textoComOpcoes(texto, botoes)).toBe(texto);
  });
  it('o envio da Anne leva só texto', async () => {
    const h = await saudado();
    await h.message('Não apareceu a hora.');
    const arg = mocks.enviar.mock.calls[1]?.[0] as { texto?: unknown };
    expect(typeof arg.texto).toBe('string');
    expect(arg.texto).toContain('às 13h30, às 14h ou às 14h30');
  });
});
