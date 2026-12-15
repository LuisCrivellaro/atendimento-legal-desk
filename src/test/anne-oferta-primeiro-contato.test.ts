// Oferta automática de horários na primeira mensagem (07/12/2026). Caso real: "Olá Dra. Carolina! Gostaria de mais
// informações." recebeu a saudação oficial seguida de "Vou confirmar os horários livres na agenda e te retorno por
// aqui." e ninguém retornou. Regra da Dra. Carolina: a agenda é lida antes da resposta e os horários reais saem na
// primeira mensagem; sem leitura (ou sem horário livre), o atendimento vai de fato para a equipe.
// Fluxo completo do servidor (processarAna) com a agenda, o modelo e o envio substituídos.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';
import { processarAna } from '@/lib/atendimento/ana.server';
import { type Conversa } from '@/lib/mock-data';
import { conversas } from '@/test/dados-ficticios';
import { defaultState } from '@/lib/office';
import { PEDIDO_NOME_AGENDA_ANA, PERGUNTA_HORARIO_UNICO_ANA, primeiraMensagemAna, SAUDACAO_CLIENTE_NOVO, TEXTO_ENCAMINHAMENTO_AGENDA_ANA, type AnaResult } from '@/lib/atendimento/ana-rules';
import { violacaoOfertaAna } from '@/lib/atendimento/oferta-horarios';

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

const LEAD = { identidade: { tipo: 'nao_encontrado' }, rel: { situacao: 'novo_lead', consultaInicial: true, quantidadeProcessos: 0 }, nome: '' };
const ATIVO = { identidade: { tipo: 'nao_encontrado' }, rel: { situacao: 'ativo', consultaInicial: false, quantidadeProcessos: 1 }, nome: '' };
// Segunda-feira, 07/12/2026, 10h em São Paulo.
const SEG_10H = new Date('2026-12-07T13:00:00Z');
const sp = (dia: string, hora: string) => new Date(`${dia}T${hora}:00-03:00`).toISOString();
const resultado = (extra: Partial<AnaResult> = {}): AnaResult => ({ acao: 'enviar', mensagem: 'Vou confirmar os horários livres na agenda e te retorno por aqui.', intencao: 'duvida_geral', encaminhar_humano: false, motivo_aprovacao: '', urgente: false, dados_coletados: { nome: '', cpf: '', email: '', assunto: '' }, proximo_passo: '', ...extra });

function setup(o: { agora?: Date; canal?: 'ultramsg' | 'telegram'; rel?: typeof LEAD; patch?: (c: Conversa) => Conversa } = {}) {
  vi.clearAllMocks(); vi.useFakeTimers(); vi.setSystemTime(o.agora ?? SEG_10H);
  const canal = o.canal ?? 'ultramsg';
  const fixture = conversas[0]; if (!fixture) throw new Error('Fixture missing');
  const telefone = '5511999600306', contato = canal === 'telegram' ? '839854097' : telefone;
  let saved: Conversa = { ...fixture, modoIA: 'Automática', etapa: 'inicial', tipoClienteAgenda: 'novo', consultaAgendada: undefined, horariosOfertados: [], avisosEquipe: [], mensagens: [], timeline: [], agenteAna: { apresentado: false, dados: { nome: '', email: '', cpf: '', assunto: '' } } };
  if (o.patch) saved = o.patch(saved);
  const db = { from(table: string) { let patch: { dados: Conversa } | undefined; let updating = false;
    const result = () => { if (table === 'casos') { if (patch) saved = patch.dados; return { error: null, data: updating ? [{ id: fixture.id }] : { owner_id: 'owner', dados: saved, updated_at: 'revision' } }; } return { error: null, data: table === 'checklist_itens' ? [] : table === 'office_workspace' ? { dados: defaultState } : table === 'atendimento_canal_config' ? { agente_ativo: true, canal_ativo: canal, modo_teste: true } : { contato_externo: contato, telefone_ficticio: telefone, status: 'liberado' } }; };
    const query = { select: () => query, eq: () => query, update: (value: { dados: Conversa }) => { patch = value; updating = true; return query; }, single: async () => result(), maybeSingle: async () => result(), then: (resolve: (value: ReturnType<typeof result>) => unknown) => Promise.resolve(result()).then(resolve) }; return query; }, rpc: vi.fn().mockResolvedValue({ error: null }) };
  mocks.rel.mockResolvedValue(o.rel ?? LEAD);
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

/** Primeira mensagem: saudação oficial + horários reais lidos antes do envio + pergunta; nada de promessa. */
function conferirPrimeiraMensagem(h: ReturnType<typeof setup>, agora = SEG_10H) {
  expect(mocks.enviar).toHaveBeenCalledTimes(1);
  const oferecidos = h.saved.agenteAna?.horariosTeste ?? [];
  // Os 3 horários livres mais próximos (11/12/2026; antes sempre 2, pedido da equipe de 07/12/2026).
  expect(oferecidos).toHaveLength(3);
  expect(h.saved.agenteAna?.agendaReal).toBe(true);
  const texto = h.enviados()[0] ?? '';
  expect(texto).toBe(primeiraMensagemAna(oferecidos, agora));
  expect(texto.startsWith(SAUDACAO_CLIENTE_NOVO)).toBe(true);
  expect(violacaoOfertaAna(texto, { lead: true, opcoesAbertas: 0 })).toBeUndefined();
  expect(texto).not.toMatch(/te retorno|vou confirmar|vou verificar|vou consultar|aguarde/i);
  // A agenda foi lida antes do envio.
  expect(mocks.ocupados.mock.invocationCallOrder[0]).toBeLessThan(mocks.enviar.mock.invocationCallOrder[0] ?? 0);
  expect(h.saved.agenteAna?.humano).not.toBe(true);
  return { texto, oferecidos };
}

describe('primeira mensagem de cliente novo já com os horários reais', () => {
  const casos: [string, Partial<AnaResult>][] = [
    ['Olá Dra. Carolina! Gostaria de mais informações.', { intencao: 'duvida_geral' }],
    ['Oi, tudo bem?', { intencao: 'duvida_geral', mensagem: 'Oi! Tudo bem, e você? Qual horário seria melhor para você?' }],
    ['Gostaria de agendar uma consulta.', { intencao: 'agendamento', mensagem: 'Vou consultar a agenda.' }],
    ['Preciso falar com uma advogada.', { intencao: 'outro', encaminhar_humano: true, mensagem: 'Vou verificar com a Dra. Carolina.' }],
    ['Gostaria de saber mais sobre meus direitos.', { intencao: 'duvida_geral', mensagem: 'Aguarde enquanto verifico a disponibilidade.' }],
    ['Vim pelo site.', { intencao: 'duvida_geral', mensagem: 'Assim que tiver os horários, aviso você.' }],
    ['Como funciona a consulta?', { intencao: 'duvida_geral', mensagem: 'Claro! Nossa consulta inicial com a Dra. Carolina é online e gratuita. Posso verificar os horários disponíveis para você?' }],
    ['Preciso de ajuda com uma questão trabalhista.', { intencao: 'novo_caso', mensagem: 'Vou verificar a disponibilidade e te retorno.' }],
  ];
  it.each(casos)('"%s"', async (texto, modelo) => {
    const h = setup();
    mocks.gerar.mockResolvedValue(resultado(modelo));
    await h.message(texto);
    const { texto: enviado, oferecidos } = conferirPrimeiraMensagem(h);
    // Hoje primeiro (com 3 h de antecedência), no modelo "hoje (segunda-feira, 07/12) às 13h ..., ou amanhã (...)".
    expect(enviado).toContain('Temos horários hoje (segunda-feira, 07/12) às 13h');
    expect(oferecidos[0]?.slice(0, 10)).toBe('2026-12-07');
    expect(Date.parse(oferecidos[0] ?? '')).toBeGreaterThanOrEqual(SEG_10H.getTime() + 3 * 3600000);
    expect(enviado.endsWith('O que fica melhor para você?')).toBe(true);
    expect(mocks.ocupados).toHaveBeenCalledOnce();
  });

  it('cliente que já se apresenta ("sou a Maria Souza") também recebe os horários; o nome fica guardado', async () => {
    const h = setup();
    mocks.gerar.mockResolvedValue(resultado({ intencao: 'agendamento' }));
    await h.message('Oi, sou a Maria Souza, quero agendar uma consulta');
    expect(mocks.enviar).toHaveBeenCalledTimes(1);
    expect(h.saved.agenteAna?.horariosTeste?.length).toBeGreaterThan(0);
    expect(h.enviados()[0]).toMatch(/\d{1,2}h/);
    expect(h.enviados()[0]).not.toMatch(/te retorno|vou confirmar/i);
    expect(h.saved.agenteAna?.dados?.nome).toBe('Maria Souza');
  });
});

describe('agenda: cenários pedidos', () => {
  it('agenda totalmente ocupada: saudação, atendimento com a equipe e aviso; nenhum horário inventado', async () => {
    const h = setup();
    mocks.ocupados.mockResolvedValue([{ start: SEG_10H.toISOString(), end: new Date(SEG_10H.getTime() + 200 * 86400000).toISOString() }]);
    await h.message('Olá Dra. Carolina! Gostaria de mais informações.');
    expect(h.enviados()).toEqual([`${SAUDACAO_CLIENTE_NOVO}\n\n${TEXTO_ENCAMINHAMENTO_AGENDA_ANA}`]);
    expect(h.saved.agenteAna?.humano).toBe(true);
    expect(h.saved.agenteAna?.horariosTeste ?? []).toEqual([]);
    expect(h.saved.avisosEquipe?.filter(a => a.id.startsWith('agenda-sem-horario:'))).toEqual([expect.objectContaining({ tipo: 'projuris', prioridade: true })]);
  });

  it('um horário livre só: oferece esse; "Sim" pede o nome; o nome reserva exatamente ele', async () => {
    const unico = sp('2026-12-08', '11:00');
    const h = setup();
    mocks.ocupados.mockResolvedValue([{ start: SEG_10H.toISOString(), end: unico }, { start: new Date(Date.parse(unico) + 1800000).toISOString(), end: new Date(SEG_10H.getTime() + 200 * 86400000).toISOString() }]);
    await h.message('Gostaria de agendar uma consulta.');
    expect(h.enviados()[0]).toBe(`${SAUDACAO_CLIENTE_NOVO}\nTemos horário amanhã (terça-feira, 08/12) às 11h.\n\n${PERGUNTA_HORARIO_UNICO_ANA}`);
    expect(h.saved.agenteAna?.horariosTeste).toEqual([unico]);
    mocks.gerar.mockResolvedValue(resultado({ intencao: 'outro', encaminhar_humano: true, mensagem: 'Certo.' }));
    await h.message('Sim');
    expect(h.enviados().at(-1)).toBe(PEDIDO_NOME_AGENDA_ANA);
    expect(h.saved.agenteAna?.horarioPendente).toBe(unico);
    expect(h.saved.agenteAna?.humano).not.toBe(true);
    mocks.reservar.mockResolvedValueOnce({ id: 'pj:1', inicio: unico, fim: new Date(Date.parse(unico) + 1800000).toISOString() });
    mocks.gerar.mockResolvedValue(resultado({ intencao: 'agendamento', mensagem: 'Obrigada!' }));
    await h.message('Mariana Souza Lima');
    expect(mocks.reservar).toHaveBeenCalledOnce();
    expect(mocks.reservar.mock.calls[0]?.[1]).toBe(unico);
    expect(h.saved.consultaAgendada).toBe(unico);
  });

  it('hoje e amanhã lotados: oferece o próximo dia livre, sem "hoje" nem "amanhã"', async () => {
    const h = setup();
    mocks.ocupados.mockResolvedValue([{ start: SEG_10H.toISOString(), end: sp('2026-12-09', '00:00') }]);
    await h.message('Gostaria de agendar uma consulta.');
    const { texto, oferecidos } = conferirPrimeiraMensagem(h);
    expect(texto).toContain('Temos horários quarta-feira (09/12) às 11h');
    expect(texto).not.toMatch(/hoje|amanhã/);
    expect(oferecidos.every(s => s >= sp('2026-12-09', '11:00'))).toBe(true);
  });

  it('fora do expediente (sexta, 20h): oferece a segunda-feira seguinte', async () => {
    const sexta20h = new Date('2026-12-11T23:00:00Z');
    const h = setup({ agora: sexta20h });
    await h.message('Oi, tudo bem?');
    const { texto } = conferirPrimeiraMensagem(h, sexta20h);
    expect(texto).toContain('Temos horários segunda-feira (14/12) às 11h');
  });

  it('leitura só ao vivo (11/12/2026): a Anne pede a agenda sem cópia nem agenda de reserva; sem leitura, nenhum horário antigo', async () => {
    const h = setup();
    mocks.ocupados.mockResolvedValue(null);
    await h.message('Olá Dra. Carolina! Gostaria de mais informações.');
    expect(mocks.ocupados).toHaveBeenCalledWith(expect.any(Date), expect.any(Number), expect.objectContaining({ aoVivo: true }));
    // 14/12/2026: a primeira falha adia o turno (nada sai); a equipe só assume depois da terceira tentativa.
    expect(h.enviados()).toEqual([]);
    await h.esgotarAgenda();
    expect(h.enviados()).toEqual([`${SAUDACAO_CLIENTE_NOVO}\n\n${TEXTO_ENCAMINHAMENTO_AGENDA_ANA}`]);
    expect(h.saved.agenteAna?.horariosTeste ?? []).toEqual([]);
    expect(h.saved.agenteAna?.humano).toBe(true);
    expect(h.saved.avisosEquipe?.some(a => a.id.startsWith('agenda-fonte-reserva:'))).toBe(false);
  });

  it('ProJuris fora sem cópia recente: saudação + atendimento com a equipe, aviso prioritário, nada de "te retorno"', async () => {
    const h = setup();
    mocks.ocupados.mockResolvedValue(null);
    await h.message('Olá Dra. Carolina! Gostaria de mais informações.');
    await h.esgotarAgenda();
    expect(h.enviados()).toEqual([`${SAUDACAO_CLIENTE_NOVO}\n\n${TEXTO_ENCAMINHAMENTO_AGENDA_ANA}`]);
    expect(h.saved.agenteAna?.humano).toBe(true);
    expect(h.saved.avisosEquipe?.filter(a => a.id.startsWith('agenda-indisponivel:'))).toEqual([expect.objectContaining({ prioridade: true })]);
  });

  it('horário ocupado depois de oferecido e agenda sem releitura: avisa, passa para a equipe e não reserva', async () => {
    const h = setup();
    await h.message('Gostaria de agendar uma consulta.');
    mocks.gerar.mockResolvedValue(resultado({ intencao: 'agendamento', mensagem: 'Certo.' }));
    await h.message('o primeiro');
    expect(h.enviados().at(-1)).toBe(PEDIDO_NOME_AGENDA_ANA);
    mocks.reservar.mockRejectedValueOnce(new Error('Esse horário acabou de ficar ocupado. Escolha outro horário.'));
    mocks.ocupados.mockResolvedValueOnce(null);
    await h.message('Mariana Souza Lima');
    expect(mocks.reservar).toHaveBeenCalledOnce();
    expect(h.enviados().at(-1)).toBe(`Esse horário acabou de ser ocupado.\n\n${TEXTO_ENCAMINHAMENTO_AGENDA_ANA}`);
    expect(h.saved.consultaAgendada).toBeUndefined();
    expect(h.saved.agenteAna?.humano).toBe(true);
    expect(h.saved.avisosEquipe?.some(a => a.id.startsWith('agenda-indisponivel:') && a.prioridade)).toBe(true);
  });

  it('cliente ativo perguntando do processo: nenhuma leitura de agenda nem oferta de consulta', async () => {
    const h = setup({ canal: 'telegram', rel: ATIVO, patch: c => ({ ...c, tipoClienteAgenda: 'cadastrado', etapa: 'ativo' as Conversa['etapa'] }) });
    mocks.gerar.mockResolvedValue(resultado({ intencao: 'consulta_processo', mensagem: 'Vou verificar o andamento e te retorno.' }));
    await h.message('Como está meu processo?');
    expect(mocks.ocupados).not.toHaveBeenCalled();
    expect(h.saved.agenteAna?.horariosTeste ?? []).toEqual([]);
    for (const t of h.enviados()) expect(t).not.toMatch(/Temos horário|consulta é on-line/);
  });

  it('cliente com consulta já marcada: nenhuma nova oferta', async () => {
    const marcada = sp('2026-12-09', '10:00');
    const h = setup({ patch: c => ({ ...c, consultaAgendada: marcada, agenteAna: { ...c.agenteAna, apresentado: true, reservaCalendar: { id: 'pj:9', inicio: marcada, fim: sp('2026-12-09', '10:30') } } }) });
    mocks.gerar.mockResolvedValue(resultado({ mensagem: 'Claro! Sua consulta está confirmada. Posso ajudar em algo mais?' }));
    await h.message('Gostaria de mais informações.');
    expect(mocks.ocupados).not.toHaveBeenCalled();
    // 10/12/2026: pedido de informação de quem tem consulta marcada vai para a equipe pelo servidor, com o texto fixo
    // (intencao-consulta-agendada.ts); antes, o modelo respondia.
    expect(mocks.gerar).not.toHaveBeenCalled();
    expect(h.enviados()).toHaveLength(1);
    expect(h.enviados()[0]).toMatch(/^Claro(?:, \p{L}+)?! 😊\n\nVou encaminhar seu atendimento para a equipe da Dra\. Carolina, que dará continuidade por aqui\.\n\nEquipe CS LAWYERS\nwww\.carolinasantos\.com\.br$/u);
    for (const t of h.enviados()) expect(t).not.toMatch(/Temos horário|remarcar ou cancelar/i);
    expect(h.saved.consultaAgendada).toBe(marcada);
  });
});

describe('trava da oferta antes do envio', () => {
  it('cliente novo já saudado: promessa do modelo vira os horários reais lidos agora', async () => {
    const h = setup({ patch: c => ({ ...c, agenteAna: { ...c.agenteAna, apresentado: true }, mensagens: [{ id: 'antiga', de: 'escritorio', canal: 'ultramsg', texto: 'Olá! Como posso ajudar?', hora: '09:00', dataHora: '2026-12-07T12:00:00Z' }] }) });
    mocks.gerar.mockResolvedValue(resultado({ mensagem: 'Claro! A consulta é on-line e gratuita, com a Dra. Carolina. Vou confirmar os horários livres na agenda e te retorno por aqui.' }));
    await h.message('Como funciona a consulta?');
    const texto = h.enviados()[0] ?? '';
    expect(texto).not.toMatch(/te retorno|vou confirmar/i);
    // O atalho do pedido de informações troca o texto do modelo; a trava tira só a licença ("Posso verificar...?").
    expect(texto).toMatch(/^Claro!\nNossa consulta inicial com a Dra\. Carolina é online e gratuita\.\n\nTemos horários hoje \(segunda-feira, 07\/12\) às 13h/);
    expect(texto.endsWith('O que fica melhor para você?')).toBe(true);
    expect(h.saved.agenteAna?.horariosTeste?.length).toBeGreaterThan(0);
    expect(h.saved.agenteAna?.agendaReal).toBe(true);
  });

  it('cliente novo já saudado e agenda sem leitura: passa para a equipe em vez de prometer retorno', async () => {
    const h = setup({ patch: c => ({ ...c, agenteAna: { ...c.agenteAna, apresentado: true }, mensagens: [{ id: 'antiga', de: 'escritorio', canal: 'ultramsg', texto: 'Olá! Como posso ajudar?', hora: '09:00', dataHora: '2026-12-07T12:00:00Z' }] }) });
    mocks.ocupados.mockResolvedValue(null);
    mocks.gerar.mockResolvedValue(resultado({ mensagem: 'Vou verificar a disponibilidade e te retorno.' }));
    await h.message('Vocês atendem trabalhista?');
    expect(h.enviados()).toEqual([]);
    await h.esgotarAgenda();
    expect(h.enviados()).toEqual([TEXTO_ENCAMINHAMENTO_AGENDA_ANA]);
    expect(h.saved.agenteAna?.humano).toBe(true);
  });

  it('fora do fluxo de cliente novo (consulta já marcada): promessa fica retida, com aviso prioritário', async () => {
    const marcada = sp('2026-12-09', '10:00');
    const h = setup({ patch: c => ({ ...c, consultaAgendada: marcada, agenteAna: { ...c.agenteAna, apresentado: true, reservaCalendar: { id: 'pj:9', inicio: marcada, fim: sp('2026-12-09', '10:30') } } }) });
    mocks.gerar.mockResolvedValue(resultado({ mensagem: 'Vou verificar com a Dra. Carolina e te retorno.' }));
    // Mensagem que só o modelo responde: desde 10/12/2026 a dúvida de quem tem consulta marcada vai para a equipe pelo
    // servidor, sem modelo (intencao-consulta-agendada.ts).
    await h.message('Meu marido vai participar também.');
    expect(mocks.enviar).not.toHaveBeenCalled();
    expect(h.saved.iaRetida).toBe('Vou verificar com a Dra. Carolina e te retorno.');
    expect(h.saved.avisosEquipe?.some(a => a.id.startsWith('promessa-agenda:') && a.prioridade)).toBe(true);
  });
});
