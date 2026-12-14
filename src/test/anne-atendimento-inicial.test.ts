// Atendimento inicial determinístico da Anne (08/12/2026). Caso real: "Olá Dra. Carolina, gostaria de agendar uma
// consulta gratuita." recebeu "Sua solicitação fica com a equipe responsável pelo atendimento, que responde por aqui."
// Regra: cliente novo com intenção de agendamento ou de atendimento inicial recebe a mensagem institucional com os
// horários reais lidos na agenda; o modelo não escreve nem decide essa resposta. Registro em
// docs/ANNE_ATENDIMENTO_INICIAL_2026-12-08.md. Fluxo completo do servidor (processarAna) com o modelo, a agenda e o
// envio substituídos: nenhuma mensagem real sai daqui.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';
import { processarAna } from '@/lib/atendimento/ana.server';
import { type Conversa } from '@/lib/mock-data';
import { conversas } from '@/test/dados-ficticios';
import { defaultState, type OfficeState } from '@/lib/office';
import { PEDIDO_NOME_AGENDA_ANA, primeiraMensagemAna, SAUDACAO_CLIENTE_NOVO, TEXTO_ENCAMINHAMENTO_AGENDA_ANA, type AnaResult } from '@/lib/atendimento/ana-rules';
import { decidirAtendimentoInicialAna, type EntradaAtendimentoInicial } from '@/lib/atendimento/atendimento-inicial';
import { recusaOpcoesAna } from '@/lib/atendimento/ana-scheduling';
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
const ATIVO = { identidade: { tipo: 'unico', pessoa: { codigo: 7, nome: 'Cliente Ativo' } }, rel: { situacao: 'ativo', consultaInicial: false, quantidadeProcessos: 1 }, nome: 'Cliente Ativo' };
// Segunda-feira, 07/12/2026, 10h em São Paulo.
const SEG_10H = new Date('2026-12-07T13:00:00Z');
// Resposta do modelo que nunca pode sair no primeiro contato: o modelo nem é chamado.
const RUIM: AnaResult = { acao: 'enviar', mensagem: 'Sua solicitação fica com a equipe responsável pelo atendimento, que responde por aqui.', intencao: 'outro', encaminhar_humano: true, motivo_aprovacao: '', urgente: false, dados_coletados: { nome: '', cpf: '', email: '', assunto: '' }, proximo_passo: '' };
const resultado = (extra: Partial<AnaResult> = {}): AnaResult => ({ ...RUIM, encaminhar_humano: false, intencao: 'duvida_geral', mensagem: 'Certo.', ...extra });
const PROIBIDAS = /fica com a equipe respons[aá]vel|equipe respons[aá]vel responder[aá]|gostaria que eu verificasse|quer que eu consulte|posso verificar os hor[aá]rios|vou verificar a disponibilidade|aguarde o retorno|gostaria de agendar uma consulta\?|como posso te ajudar\?/i;

function setup(o: { agora?: Date; canal?: 'ultramsg' | 'telegram'; rel?: unknown; estado?: Partial<OfficeState>; patch?: (c: Conversa) => Conversa } = {}) {
  vi.clearAllMocks(); vi.useFakeTimers(); vi.setSystemTime(o.agora ?? SEG_10H);
  const canal = o.canal ?? 'ultramsg';
  const original = conversas[0]; if (!original) throw new Error('Fixture missing');
  const { tipoClienteAgenda: _tipo, consultaAgendada: _consulta, ...fixture } = original;
  const telefone = '5511999600306', contato = canal === 'telegram' ? '839854097' : telefone;
  let saved: Conversa = { ...fixture, modoIA: 'Automática', etapa: 'inicial', horariosOfertados: [], avisosEquipe: [], mensagens: [], timeline: [], agenteAna: { apresentado: false, dados: { nome: '', email: '', cpf: '', assunto: '' } } };
  if (o.patch) saved = o.patch(saved);
  const estado = { ...defaultState, ...o.estado };
  const db = { from(table: string) { let patch: { dados: Conversa } | undefined; let updating = false;
    const result = () => { if (table === 'casos') { if (patch) saved = patch.dados; return { error: null, data: updating ? [{ id: fixture.id }] : { owner_id: 'owner', dados: saved, updated_at: 'revision' } }; } return { error: null, data: table === 'checklist_itens' ? [] : table === 'office_workspace' ? { dados: estado } : table === 'atendimento_canal_config' ? { agente_ativo: true, canal_ativo: canal, modo_teste: true } : { contato_externo: contato, telefone_ficticio: telefone, status: 'liberado' } }; };
    const query = { select: () => query, eq: () => query, update: (value: { dados: Conversa }) => { patch = value; updating = true; return query; }, single: async () => result(), maybeSingle: async () => result(), then: (resolve: (value: ReturnType<typeof result>) => unknown) => Promise.resolve(result()).then(resolve) }; return query; }, rpc: vi.fn().mockResolvedValue({ error: null }) };
  mocks.rel.mockResolvedValue(o.rel ?? LEAD);
  mocks.gerar.mockResolvedValue(RUIM);
  mocks.ocupados.mockResolvedValue([]); mocks.enviar.mockResolvedValue({ simulado: false, idExterno: 'envio' });
  let n = 0;
  const id = () => `${canal}:${contato}:${++n}`;
  const processar = (messageId: string) => processarAna(db as unknown as SupabaseClient<Database>, fixture.id, messageId, new Request('http://localhost:8080'));
  return {
    get saved() { return saved; },
    enviados: () => mocks.enviar.mock.calls.map(c => String((c[0] as { texto: string }).texto)),
    /** Mensagem do cliente que chega e ainda não foi processada (outra do mesmo turno vem logo depois). */
    chegar(texto: string) { const messageId = id(); saved = { ...saved, mensagens: [...saved.mensagens, { id: messageId, de: 'cliente', canal, texto, hora: '10:00', dataHora: new Date().toISOString() }] }; return messageId; },
    processar,
    async message(texto: string) { await processar(this.chegar(texto)); },
    /** Nova tentativa da recuperação do monitor (14/12/2026): turno adiado por falta de leitura da agenda. */
    async recuperar() { vi.setSystemTime(new Date(Date.now() + 11000)); const ultima = [...saved.mensagens].reverse().find(x => x.de === 'cliente'); if (ultima) await processarAna(db as unknown as SupabaseClient<Database>, fixture.id, ultima.id, new Request('http://localhost:8080'), { origem: 'recuperacao' }); },
    async esgotarAgenda() { await this.recuperar(); await this.recuperar(); },
  };
}

/** Mensagem institucional com os 3 horários reais mais próximos (11/12/2026; antes 2) lidos antes do envio; sem modelo, sem frase proibida. */
function conferirInstitucional(h: ReturnType<typeof setup>, agora = SEG_10H, quantidade = 3) {
  expect(mocks.enviar).toHaveBeenCalledTimes(1);
  expect(mocks.gerar).not.toHaveBeenCalled();
  const oferecidos = h.saved.agenteAna?.horariosTeste ?? [];
  expect(oferecidos).toHaveLength(quantidade);
  expect(h.saved.agenteAna?.agendaReal).toBe(true);
  const texto = h.enviados()[0] ?? '';
  expect(texto).toBe(primeiraMensagemAna(oferecidos, agora));
  expect(texto.startsWith(SAUDACAO_CLIENTE_NOVO)).toBe(true);
  expect(texto.endsWith('\n\nO que fica melhor para você?')).toBe(true);
  expect(texto).not.toMatch(PROIBIDAS);
  expect(mocks.ocupados).toHaveBeenCalledOnce();
  expect(mocks.ocupados.mock.invocationCallOrder[0]).toBeLessThan(mocks.enviar.mock.invocationCallOrder[0] ?? 0);
  expect(h.saved.agenteAna?.humano).not.toBe(true);
  return { texto, oferecidos };
}

describe('mensagem institucional no formato pedido', () => {
  it('texto exato do modelo da equipe (só datas, dias e horários mudam), no fuso de São Paulo', async () => {
    // Terça, 08/12/2026, 20h em São Paulo; livres só quarta 14h30 e quinta 15h30.
    const agora = new Date('2026-12-08T23:00:00Z');
    const h = setup({ agora });
    mocks.ocupados.mockResolvedValue([
      { start: agora.toISOString(), end: '2026-12-09T17:30:00.000Z' },
      { start: '2026-12-09T18:00:00.000Z', end: '2026-12-10T18:30:00.000Z' },
      { start: '2026-12-10T19:00:00.000Z', end: '2027-07-01T00:00:00.000Z' },
    ]);
    await h.message('Olá Dra. Carolina, gostaria de agendar uma consulta gratuita.');
    const { texto } = conferirInstitucional(h, agora, 2);
    // O texto aprovado em 04/11/2026 tem um espaço invisível depois de "Equipe CS Advocacia"; fora isso, é idêntico.
    // 10/12/2026: "Seja bem vindo 😊" e "À Equipe CS Advocacia" (pedido da equipe).
    expect(texto.replace(/ +\n/g, '\n')).toBe('Olá!\n\nSeja bem vindo 😊\nÀ Equipe CS Advocacia\nwww.carolinasantos.com.br\n\nVou te ajudar!\nNossa primeira consulta é on-line e gratuita.\nTemos horários amanhã (quarta-feira, 09/12) às 14h30 ou quinta-feira (10/12) às 15h30.\n\nO que fica melhor para você?');
    expect(h.saved.agenteAna?.horariosTeste).toEqual(['2026-12-09T17:30:00.000Z', '2026-12-10T18:30:00.000Z']);
  });
});

describe('tabela de testes pedida (cliente novo)', () => {
  it.each([
    'Olá Dra. Carolina, gostaria de agendar uma consulta gratuita.',
    'Olá! Gostaria de Agendar uma Consulta. Venho pelo site!',
    'Preciso de um advogado.',
    'Gostaria de mais informações.',
    'Quero me divorciar.',
    'Quero marcar uma consulta.',
  ])('"%s": mensagem institucional com horários reais, sem passar pelo modelo', async texto => {
    const h = setup();
    await h.message(texto);
    conferirInstitucional(h);
    expect(h.saved.agenteAna?.resultado?.intencao).toBe('agendamento');
  });

  it('"Pode ser o primeiro horário." depois da oferta: segue o agendamento (pede o nome), sem recomeçar', async () => {
    const h = setup();
    await h.message('Olá Dra. Carolina, gostaria de agendar uma consulta gratuita.');
    const primeiro = h.saved.agenteAna?.horariosTeste?.[0];
    mocks.gerar.mockResolvedValue(resultado({ intencao: 'agendamento' }));
    await h.message('Pode ser o primeiro horário.');
    expect(h.enviados().at(-1)).toBe(PEDIDO_NOME_AGENDA_ANA);
    expect(h.saved.agenteAna?.horarioPendente).toBe(primeiro);
    expect(h.enviados().at(-1)).not.toMatch(/Seja bem vindo/);
  });

  it('"Sim, está ótimo." depois da oferta: pergunta qual dos dois horários, sem recomeçar nem ler como nome', async () => {
    const h = setup();
    await h.message('Gostaria de mais informações.');
    mocks.gerar.mockResolvedValue(resultado({ mensagem: 'Obrigada, Sim está ótimo.' }));
    await h.message('Sim, está ótimo.');
    const ultima = h.enviados().at(-1) ?? '';
    expect(ultima).toMatch(/^Perfeito! 😊 Qual horário fica melhor para você/);
    expect(ultima).not.toMatch(/Seja bem vindo|Sim, está ótimo/);
    expect(h.saved.agenteAna?.dados?.nome ?? '').toBe('');
    expect(mocks.ocupados).toHaveBeenCalledOnce();
  });

  it.each(['Nenhum desses horários funciona.', 'Nenhum desses funciona pra mim'])('"%s": lê a agenda de novo e oferece horários diferentes', async recusa => {
    const h = setup();
    await h.message('Quero marcar uma consulta.');
    const antes = [...(h.saved.agenteAna?.horariosTeste ?? [])];
    mocks.gerar.mockResolvedValue(resultado({ intencao: 'duvida_geral', mensagem: 'Entendo.' }));
    await h.message(recusa);
    expect(mocks.ocupados).toHaveBeenCalledTimes(2);
    const novos = h.saved.agenteAna?.horariosTeste ?? [];
    expect(novos.length).toBeGreaterThan(0);
    for (const s of novos) expect(antes).not.toContain(s);
    const ultima = h.enviados().at(-1) ?? '';
    expect(ultima).not.toMatch(/Seja bem vindo/);
    expect(ultima).toMatch(/\d{1,2}h/);
    expect(ultima).not.toMatch(PROIBIDAS);
  });

  it('"Como está meu processo?": fica com o fluxo de processo, sem saudação nem leitura da agenda', async () => {
    const h = setup({ canal: 'telegram' });
    mocks.gerar.mockResolvedValue(resultado({ intencao: 'consulta_processo', mensagem: 'Vou verificar.' }));
    await h.message('Como está meu processo?');
    expect(mocks.ocupados).not.toHaveBeenCalled();
    for (const t of h.enviados()) expect(t).not.toMatch(/Seja bem vindo|Temos horário/);
  });

  it('"Como está meu processo?" de cliente ativo: nenhuma oferta de consulta', async () => {
    const h = setup({ canal: 'telegram', rel: ATIVO, patch: c => ({ ...c, tipoClienteAgenda: 'cadastrado', etapa: 'ativo' as Conversa['etapa'] }) });
    mocks.gerar.mockResolvedValue(resultado({ intencao: 'consulta_processo', mensagem: 'Vou verificar.' }));
    await h.message('Como está meu processo?');
    expect(mocks.ocupados).not.toHaveBeenCalled();
    for (const t of h.enviados()) expect(t).not.toMatch(/Seja bem vindo|Temos horário|gratuita/);
  });

  it('falha da API da agenda (erro): nenhum horário inventado; saudação com o encaminhamento, equipe assume e é avisada', async () => {
    const h = setup();
    mocks.ocupados.mockRejectedValue(new Error('ProJuris fora do ar'));
    await h.message('Olá Dra. Carolina, gostaria de agendar uma consulta gratuita.');
    // 14/12/2026: a falha adia o turno (nada sai ao cliente); a equipe assume só depois da terceira tentativa.
    expect(h.enviados()).toEqual([]);
    expect(h.saved.agenteAna?.humano).not.toBe(true);
    await h.esgotarAgenda();
    expect(h.enviados()).toEqual([`${SAUDACAO_CLIENTE_NOVO}\n\n${TEXTO_ENCAMINHAMENTO_AGENDA_ANA}`]);
    expect(h.saved.agenteAna?.humano).toBe(true);
    expect(h.saved.agenteAna?.horariosTeste ?? []).toEqual([]);
    expect(h.saved.avisosEquipe?.filter(a => a.id.startsWith('agenda-indisponivel:'))).toEqual([expect.objectContaining({ prioridade: true })]);
  });

  it('agenda sem leitura (nem cópia): mesmo encaminhamento transparente, sem horário', async () => {
    const h = setup();
    mocks.ocupados.mockResolvedValue(null);
    await h.message('Quero marcar uma consulta.');
    await h.esgotarAgenda();
    expect(h.enviados()).toEqual([`${SAUDACAO_CLIENTE_NOVO}\n\n${TEXTO_ENCAMINHAMENTO_AGENDA_ANA}`]);
    expect(h.saved.agenteAna?.humano).toBe(true);
  });

  it('várias mensagens seguidas: uma mensagem institucional só, mesmo com o webhook processando cada uma', async () => {
    const h = setup();
    const a = h.chegar('Oi');
    const b = h.chegar('Boa tarde');
    const c = h.chegar('Gostaria de agendar uma consulta');
    await h.processar(c);
    await h.processar(a);
    await h.processar(b);
    conferirInstitucional(h);
    expect(h.saved.mensagens.filter(m => m.de === 'escritorio')).toHaveLength(1);
  });

  it('horário ocupado durante a reserva: relê a agenda e oferece outros, sem confirmar o ocupado', async () => {
    const h = setup();
    await h.message('Quero marcar uma consulta.');
    const [primeiro] = h.saved.agenteAna?.horariosTeste ?? [];
    mocks.gerar.mockResolvedValue(resultado({ intencao: 'agendamento' }));
    await h.message('o primeiro');
    expect(h.saved.agenteAna?.horarioPendente).toBe(primeiro);
    mocks.reservar.mockRejectedValueOnce(new Error('Esse horário acabou de ficar ocupado. Escolha outro horário.'));
    mocks.ocupados.mockResolvedValueOnce([{ start: primeiro!, end: new Date(Date.parse(primeiro!) + 1800000).toISOString() }]);
    await h.message('Mariana Souza Lima');
    expect(mocks.reservar).toHaveBeenCalledOnce();
    expect(h.saved.consultaAgendada).toBeUndefined();
    const ultima = h.enviados().at(-1) ?? '';
    expect(ultima.startsWith('Esse horário acabou de ser ocupado.')).toBe(true);
    expect(h.saved.agenteAna?.horariosTeste?.length).toBeGreaterThan(0);
    expect(h.saved.agenteAna?.horariosTeste).not.toContain(primeiro);
  });
});

describe('caminhos que antes escapavam da mensagem institucional', () => {
  it('cliente que se apresenta no primeiro turno: mensagem institucional inteira; o nome fica guardado', async () => {
    const h = setup();
    await h.message('Oi, meu nome é Maria Souza e gostaria de agendar uma consulta');
    conferirInstitucional(h);
    expect(h.saved.agenteAna?.dados?.nome).toBe('Maria Souza');
  });

  it('dúvida jurídica com palavra sensível ("tenho direito") no primeiro contato: consulta oferecida, não transferência', async () => {
    const h = setup();
    await h.message('Quero saber se tenho direito a pensão, gostaria de agendar');
    conferirInstitucional(h);
  });

  it('assunto urgente no primeiro contato: horários na mesma mensagem e prioridade para a equipe', async () => {
    const h = setup();
    await h.message('Fui demitido ontem e preciso de um advogado');
    conferirInstitucional(h);
    expect(h.saved.agenteAna?.urgente).toBe(true);
  });

  it('violência doméstica sem risco imediato: horários reais (nada de "vamos verificar os horários") e urgência', async () => {
    const h = setup();
    await h.message('Meu marido me agrediu, preciso de ajuda de uma advogada');
    const { texto } = conferirInstitucional(h);
    expect(texto).not.toMatch(/vamos verificar/i);
    expect(h.saved.agenteAna?.urgente).toBe(true);
  });

  it('IA pausada (chave do modelo recusada): o atendimento inicial sai mesmo assim, sem modelo', async () => {
    const h = setup({ estado: { anaPausa: { ativa: true, motivo: 'chave recusada' } } });
    await h.message('Olá Dra. Carolina, gostaria de agendar uma consulta gratuita.');
    conferirInstitucional(h);
  });

  it('IA pausada e mensagem que não é atendimento inicial: continua estacionada, como antes', async () => {
    const h = setup({ estado: { anaPausa: { ativa: true, motivo: 'chave recusada' } }, patch: c => ({ ...c, agenteAna: { ...c.agenteAna, apresentado: true }, mensagens: [{ id: 'antiga', de: 'escritorio', canal: 'ultramsg', texto: 'Olá! Como posso ajudar?', hora: '09:00', dataHora: '2026-12-07T12:00:00Z' }] }) });
    await h.message('Tenho uma dúvida sobre o contrato de aluguel');
    expect(mocks.enviar).not.toHaveBeenCalled();
    expect(mocks.gerar).not.toHaveBeenCalled();
    expect(mocks.ocupados).not.toHaveBeenCalled();
  });

  it('pedido de horário específico no primeiro contato: mensagem institucional (o horário é tratado na resposta seguinte)', async () => {
    const h = setup();
    await h.message('Quero agendar uma consulta amanhã às 14h');
    conferirInstitucional(h);
  });
});

describe('contexto preservado (sem boas-vindas repetidas)', () => {
  it('pedido de consulta repetido depois da oferta: nenhuma nova saudação', async () => {
    const h = setup();
    await h.message('Gostaria de agendar uma consulta gratuita');
    mocks.gerar.mockResolvedValue(resultado({ intencao: 'agendamento', mensagem: 'Certo.' }));
    await h.message('Quero marcar uma consulta');
    expect(h.enviados()).toHaveLength(2);
    expect(h.enviados()[1]).not.toMatch(/Seja bem vindo|Equipe CS Advocacia/);
  });

  it('pedido de pessoa ("quero falar com um atendente"): equipe, sem mensagem institucional', async () => {
    const h = setup();
    await h.message('Quero falar com um atendente');
    expect(mocks.ocupados).not.toHaveBeenCalled();
    expect(h.enviados()[0] ?? '').not.toMatch(/Seja bem vindo/);
    expect(h.saved.agenteAna?.humano).toBe(true);
  });

  it('cliente ativo pedindo consulta: nunca recebe a mensagem de primeira consulta gratuita', async () => {
    const h = setup({ rel: ATIVO, patch: c => ({ ...c, tipoClienteAgenda: 'cadastrado', etapa: 'ativo' as Conversa['etapa'] }), canal: 'telegram' });
    mocks.gerar.mockResolvedValue(resultado({ intencao: 'agendamento', mensagem: 'Posso verificar a agenda de retorno.' }));
    await h.message('Quero marcar uma consulta');
    for (const t of h.enviados()) expect(t).not.toMatch(/Seja bem vindo|primeira consulta é on-line e gratuita/);
  });

  it('consulta já marcada: nenhuma oferta nova nem saudação', async () => {
    const marcada = '2026-12-09T13:00:00.000Z';
    const h = setup({ patch: c => ({ ...c, consultaAgendada: marcada, agenteAna: { ...c.agenteAna, apresentado: true, reservaCalendar: { id: 'pj:9', inicio: marcada, fim: '2026-12-09T13:30:00.000Z' } } }) });
    mocks.gerar.mockResolvedValue(resultado({ mensagem: 'Sua consulta está confirmada.' }));
    await h.message('Gostaria de mais informações.');
    expect(mocks.ocupados).not.toHaveBeenCalled();
    for (const t of h.enviados()) expect(t).not.toMatch(/Seja bem vindo/);
  });
});

describe('decisão determinística (unidade)', () => {
  const base: EntradaAtendimentoInicial = { modo: 'Automática', consultaInicial: true, tipoCliente: 'novo', consultaAgendada: false, iniciadoAntes: false, retomada: false, cobranca: false, textos: [] };
  const decide = (texto: string, extra: Partial<EntradaAtendimentoInicial> = {}) => decidirAtendimentoInicialAna({ ...base, textos: [texto], ...extra });

  // Gatilhos existentes e variações com erro de digitação, abreviação e sem acento: todos continuam valendo.
  it.each([
    'Olá Dra. Carolina, gostaria de agendar uma consulta gratuita.',
    'Olá Dra. Carolina! Gostaria de mais informações.',
    'ola dra carolina gostaria de agendar uma consulta gratuita',
    'Oii, qria agendar uma consuta',
    'gostaria de agenda uma consulta pfv',
    'Vim pelo site',
    'Bom dia',
    'Quero me divorciar.',
    'Preciso de um advogado.',
    'Preciso falar com uma advogada',
    'Como funciona a consulta?',
    'Quanto custa a consulta?',
    'vcs atendem trabalhista?',
    'Fui demitido ontem',
  ])('"%s" é atendimento inicial', texto => {
    expect(decide(texto)).toMatchObject({ inicial: true });
  });

  it.each([
    ['Quero falar com um atendente', 'pedido_pessoa'],
    ['Preciso falar com alguém da equipe', 'pedido_pessoa'],
    ['Como está meu processo?', 'processo'],
    ['Tem alguma novidade do meu processo?', 'processo'],
    ['Quero cancelar minha consulta', 'cancelamento'],
    ['Não quero agendar, só tirar uma dúvida', 'recusa_agendamento'],
    ['Ele vai me matar, estou com medo', 'risco_imediato'],
  ] as const)('"%s" fica com o fluxo próprio (%s)', (texto, motivo) => {
    expect(decide(texto)).toEqual({ inicial: false, motivo });
  });

  it('estado da conversa decide antes do texto', () => {
    const t = 'Quero marcar uma consulta';
    expect(decide(t, { modo: 'Sugerir' })).toEqual({ inicial: false, motivo: 'modo' });
    expect(decide(t, { consultaInicial: false })).toEqual({ inicial: false, motivo: 'relacionamento' });
    expect(decide(t, { tipoCliente: 'cadastrado' })).toEqual({ inicial: false, motivo: 'carteira' });
    expect(decide(t, { tipoCliente: undefined })).toEqual({ inicial: false, motivo: 'carteira' });
    expect(decide(t, { consultaAgendada: true })).toEqual({ inicial: false, motivo: 'consulta_marcada' });
    expect(decide(t, { iniciadoAntes: true })).toEqual({ inicial: false, motivo: 'atendimento_iniciado' });
    expect(decide(t, { retomada: true })).toEqual({ inicial: false, motivo: 'retomada' });
    expect(decide('', {})).toEqual({ inicial: false, motivo: 'sem_texto' });
  });

  it('urgência e violência doméstica entram com prioridade', () => {
    expect(decide('Recebi uma citação do oficial de justiça, quero agendar')).toEqual({ inicial: true, urgente: true });
    expect(decide('Meu ex me agrediu e quero medida protetiva')).toEqual({ inicial: true, urgente: true });
    expect(decide('Quero marcar uma consulta')).toEqual({ inicial: true, urgente: false });
  });

  it('turno com várias mensagens conta como uma resposta só', () => {
    expect(decidirAtendimentoInicialAna({ ...base, textos: ['Oi', 'Boa tarde', 'Quero agendar'] })).toMatchObject({ inicial: true });
    expect(decidirAtendimentoInicialAna({ ...base, textos: ['Oi', 'Como está meu processo?'] })).toEqual({ inicial: false, motivo: 'processo' });
  });
});

describe('recusa das opções oferecidas', () => {
  it.each(['Nenhum desses horários funciona.', 'nenhum desses funciona pra mim', 'Esses horários não dão', 'não consigo nesses', 'Nenhum serve', 'quero outro dia'])('"%s" é pedido de novas opções', t => {
    expect(recusaOpcoesAna(t)).toBe(true);
  });
  it.each(['Pode ser o primeiro horário.', 'Sim, está ótimo.', 'Às 14h', 'Mais tarde te respondo'])('"%s" não é recusa', t => {
    expect(recusaOpcoesAna(t)).toBe(false);
  });
});

describe('trava final das frases proibidas (respostas do modelo nos turnos seguintes do cliente novo)', () => {
  const lead = { lead: true, opcoesAbertas: 0 };
  it.each([
    ['Gostaria que eu verificasse os horários disponíveis?', 'consulta_narrada'],
    ['Quer que eu consulte a agenda?', 'consulta_narrada'],
    ['Posso verificar os horários para você?', 'consulta_narrada'],
    ['Vou verificar a disponibilidade.', 'consulta_narrada'],
    ['Aguarde o retorno da equipe.', 'promessa_retorno'],
    ['Gostaria de agendar uma consulta?', 'consulta_narrada'],
  ])('cliente novo: "%s"', (texto, esperado) => {
    expect(violacaoOfertaAna(texto, lead)).toBe(esperado);
  });

  it('"Como posso te ajudar?" só é barrado quando o cliente pediu consulta ou atendimento neste turno', () => {
    expect(violacaoOfertaAna('Claro! Como posso te ajudar?', { ...lead, pedido: true })).toBe('consulta_narrada');
    expect(violacaoOfertaAna('Claro! Como posso te ajudar?', lead)).toBeUndefined();
  });

  it('fora do cliente novo nada muda; com horários na mensagem, a pergunta de agendamento é legítima', () => {
    for (const t of ['Gostaria que eu verificasse os horários disponíveis?', 'Quer que eu consulte a agenda?', 'Aguarde o retorno da equipe.', 'Gostaria de agendar uma consulta?']) {
      expect(violacaoOfertaAna(t, { lead: false, opcoesAbertas: 0 }), t).toBeUndefined();
    }
    expect(violacaoOfertaAna('Temos amanhã às 14h30 ou quinta às 15h30. Gostaria de agendar?', lead)).toBeUndefined();
    expect(violacaoOfertaAna('Você já tem uma consulta marcada para Quarta-feira, 09/12, às 10h. Deseja remarcar ou cancelar esse agendamento?', lead)).toBeUndefined();
    expect(violacaoOfertaAna(TEXTO_ENCAMINHAMENTO_AGENDA_ANA, { ...lead, pedido: true })).toBeUndefined();
  });
});
