// Correção definitiva do agendamento automático da Anne (14/12/2026). Caso real: "Olá Dra. Carolina, gostaria de agendar
// uma consulta gratuita." recebeu a saudação com "Seu atendimento foi direcionado à nossa equipe, que vai continuar com
// você por aqui." A leitura da agenda tinha falhado no webhook (o ProJuris recusou o pedido de token, 403) e toda falha
// virava passagem para a equipe. Regra: cliente novo elegível que quer agendar recebe pelo menos duas opções reais
// lidas no ProJuris sempre que existirem; a passagem para a equipe não substitui o fluxo de agendamento. Falha que
// pode passar adia o turno para a recuperação (nada sai ao cliente); só a terceira tentativa vai para a equipe, com o
// motivo registrado. Registro em docs/ANNE_AGENDA_ADIADA_2026-12-14.md.
//
// Fluxo completo do servidor (processarAna) com o modelo, a agenda, a reserva e o envio substituídos: dados fictícios,
// nenhuma mensagem real sai daqui e nenhum compromisso é criado.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';
import { processarAna } from '@/lib/atendimento/ana.server';
import { type Conversa } from '@/lib/mock-data';
import { conversas } from '@/test/dados-ficticios';
import { defaultState } from '@/lib/office';
import { PEDIDO_NOME_AGENDA_ANA, PERGUNTA_HORARIO_UNICO_ANA, SAUDACAO_CLIENTE_NOVO, TEXTO_ENCAMINHAMENTO_AGENDA_ANA, primeiraMensagemAna, type AnaResult } from '@/lib/atendimento/ana-rules';
import { deveAdiarTurnoSemAgenda, ErroAgendaAdiada, erroAgendaAdiada, falhaAgendaPassageira, motivoFalhaAgenda, pontoExecucao, textoAvisoAgendaIndisponivel, TENTATIVAS_TURNO_ANA } from '@/lib/atendimento/agenda-adiada';
import { agendaAdiadaPronta, recuperarAgendaAdiada } from '@/lib/atendimento/ana-recovery.server';
import { podeExecutarAna } from '@/lib/atendimento/ana-execution';

const mocks = vi.hoisted(() => ({ gerar: vi.fn(), reservar: vi.fn(), ocupados: vi.fn(), enviar: vi.fn(), rel: vi.fn(), acesso: vi.fn() }));
vi.mock('@/lib/atendimento/ana-relacionamento.server', () => ({ reconhecerRelacionamentoAna: (...a: unknown[]) => mocks.rel(...a) }));
vi.mock('@/lib/atendimento/ana.functions', () => ({ gerarRespostaAna: mocks.gerar }));
vi.mock('@/lib/atendimento/google-calendar.server', () => ({ cancelarGoogleCalendar: vi.fn(), remarcarGoogleCalendar: vi.fn(), reservarGoogleCalendar: vi.fn(), ocupadosGoogleCalendar: vi.fn() }));
vi.mock('@/lib/atendimento/projuris-agenda.server', () => ({
  cancelarAgenda: vi.fn(), remarcarAgenda: vi.fn(),
  reservarAgenda: (_d: unknown, _o: unknown, ...a: unknown[]) => (mocks.reservar as (...x: unknown[]) => unknown)(...a),
  ocupadosAgenda: (_d: unknown, _o: unknown, ...a: unknown[]) => (mocks.ocupados as (...x: unknown[]) => unknown)(...a),
}));
vi.mock('@/lib/atendimento/envio.functions', () => ({ enviarMensagemSistema: mocks.enviar }));
vi.mock('@/lib/projuris/acesso.server', () => ({ conferirAcessoProjuris: (...a: unknown[]) => mocks.acesso(...a) }));
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

type Ocupado = { start: string; end: string };
type PortasLidas = { aoVivo?: boolean; aoFalhar?: (f: { tipo: string; status: number | null }) => void };
const sp = (dia: string, hora: string) => new Date(`${dia}T${hora}:00-03:00`).toISOString();
const oc = (dia: string, de: string, ate: string): Ocupado => ({ start: sp(dia, de), end: sp(dia, ate) });
// Segunda-feira, 14/12/2026, 11h29 em São Paulo (hora do caso real).
const SEG_11H29 = new Date('2026-12-14T14:29:00Z');
const ORIGINAL = 'Olá Dra. Carolina, gostaria de agendar uma consulta gratuita.';
const ENCAMINHAMENTO_REAL = 'Seu atendimento foi direcionado à nossa equipe, que vai continuar com você por aqui.';
/** Frases proibidas pelo pedido de 14/12/2026 (e pelas regras anteriores). */
const PROIBIDAS = /vou verificar os hor[aá]rios|posso verificar|quer que eu consulte a agenda|vou confirmar os hor[aá]rios|nossa equipe entrar[aá] em contato|seu atendimento foi direcionado|aguarde o retorno|vou encaminhar|vou solicitar que algu[eé]m|deseja que eu verifique|em breve enviaremos/i;

const LEAD = { identidade: { tipo: 'nao_encontrado' }, rel: { situacao: 'novo_lead', consultaInicial: true, quantidadeProcessos: 0 }, nome: '' };
const ATIVO = { identidade: { tipo: 'unico', pessoa: { codigo: 7, nome: 'Cliente Ativo' } }, rel: { situacao: 'ativo', consultaInicial: false, quantidadeProcessos: 1 }, nome: 'Cliente Ativo' };
const resultado = (extra: Partial<AnaResult> = {}): AnaResult => ({ acao: 'enviar', mensagem: ENCAMINHAMENTO_REAL, intencao: 'outro', encaminhar_humano: true, motivo_aprovacao: '', urgente: false, dados_coletados: { nome: '', cpf: '', email: '', assunto: '' }, proximo_passo: '', ...extra });

/** A leitura falha como em produção: o ProJuris recusa o acesso (403) e a agenda volta sem leitura (null). */
const recusaAcesso = async (_a: Date, _d: number, p: PortasLidas) => { p.aoFalhar?.({ tipo: 'autenticacao', status: 403 }); return null; };
const falha = (tipo: string, status: number | null = null) => async (_a: Date, _d: number, p: PortasLidas) => { p.aoFalhar?.({ tipo, status }); return null; };

function setup(o: { agora?: Date; rel?: unknown; patch?: (c: Conversa) => Conversa } = {}) {
  vi.clearAllMocks(); vi.useFakeTimers(); vi.setSystemTime(o.agora ?? SEG_11H29);
  const canal = 'ultramsg' as const;
  const original = conversas[0]; if (!original) throw new Error('Fixture missing');
  const { tipoClienteAgenda: _tipo, consultaAgendada: _consulta, ...fixture } = original;
  const telefone = '5588900000000', contato = telefone;
  let saved: Conversa = { ...fixture, modoIA: 'Automática', etapa: 'inicial', horariosOfertados: [], avisosEquipe: [], mensagens: [], timeline: [], agenteAna: { apresentado: false, dados: { nome: '', email: '', cpf: '', assunto: '' } } };
  if (o.patch) saved = o.patch(saved);
  const rpc = vi.fn().mockResolvedValue({ error: null });
  const db = { from(table: string) { let patch: { dados: Conversa } | undefined; let updating = false;
    const result = () => { if (table === 'casos') { if (patch) saved = patch.dados; return { error: null, data: updating ? [{ id: fixture.id }] : { owner_id: 'owner', dados: saved, updated_at: 'revision' } }; } return { error: null, data: table === 'checklist_itens' ? [] : table === 'office_workspace' ? { dados: defaultState } : table === 'atendimento_canal_config' ? { agente_ativo: true, canal_ativo: canal, modo_teste: true } : { contato_externo: contato, telefone_ficticio: telefone, status: 'liberado' } }; };
    const query = { select: () => query, eq: () => query, update: (value: { dados: Conversa }) => { patch = value; updating = true; return query; }, single: async () => result(), maybeSingle: async () => result(), then: (resolve: (value: ReturnType<typeof result>) => unknown) => Promise.resolve(result()).then(resolve) }; return query; }, rpc };
  mocks.rel.mockResolvedValue(o.rel ?? LEAD);
  mocks.gerar.mockResolvedValue(resultado());
  mocks.ocupados.mockResolvedValue([]);
  mocks.enviar.mockResolvedValue({ simulado: false, idExterno: 'envio' });
  mocks.acesso.mockResolvedValue(undefined);
  let n = 0;
  const request = new Request('http://localhost:8080');
  const processar = (id: string, origem?: 'recuperacao') => processarAna(db as unknown as SupabaseClient<Database>, fixture.id, id, request, origem ? { origem } : {});
  return {
    get saved() { return saved; },
    rpc,
    enviados: () => mocks.enviar.mock.calls.map(c => String((c[0] as { texto: string }).texto)),
    ultimaCliente: () => [...saved.mensagens].reverse().find(x => x.de === 'cliente'),
    chegar(texto: string) { const id = `${canal}:${contato}:${++n}`; saved = { ...saved, mensagens: [...saved.mensagens, { id, de: 'cliente', canal, texto, hora: '11:29', dataHora: new Date().toISOString() }] }; return id; },
    processar,
    async message(texto: string) { await processar(this.chegar(texto)); },
    /** Nova tentativa da recuperação do monitor (o monitor de 5 min retoma o turno adiado). */
    async recuperar(esperaMs = 11000) { vi.setSystemTime(new Date(Date.now() + esperaMs)); const u = this.ultimaCliente(); if (u) await processar(u.id, 'recuperacao'); },
  };
}

/** Oferta institucional com horários reais, lida antes do envio, sem frase proibida nem passagem para a equipe. */
function conferirOferta(h: ReturnType<typeof setup>, agora: Date) {
  const oferecidos = h.saved.agenteAna?.horariosTeste ?? [];
  expect(oferecidos.length).toBeGreaterThanOrEqual(2);
  const texto = h.enviados().at(-1) ?? '';
  expect(texto).toBe(primeiraMensagemAna(oferecidos, agora));
  expect(texto).not.toMatch(PROIBIDAS);
  expect(h.saved.agenteAna?.humano).not.toBe(true);
  expect(h.saved.agenteAna?.agendaReal).toBe(true);
  return { texto, oferecidos };
}

describe('regressão do caso real de 14/12/2026 (mensagem original)', () => {
  it('ProJuris recusa o acesso no webhook: nada sai, o turno é adiado e, na recuperação, o cliente recebe os horários reais', async () => {
    const h = setup();
    const avisos = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    mocks.ocupados.mockImplementationOnce(recusaAcesso);
    await h.message(ORIGINAL);
    // Antes da correção: saudação + "Seu atendimento foi direcionado à nossa equipe…" e a conversa ia para a equipe.
    expect(h.enviados()).toEqual([]);
    expect(h.saved.agenteAna?.humano).not.toBe(true);
    expect(h.saved.avisosEquipe?.some(a => a.id.startsWith('agenda-indisponivel:'))).toBe(false);
    const m = h.ultimaCliente();
    expect(m?.iaExecucao).toMatchObject({ estado: 'aguardando', tentativas: 1, adiadaAgenda: 'autenticacao' });
    // Registro estruturado do adiamento: sem texto do cliente, telefone, token ou credencial.
    const registro = avisos.mock.calls.map(c => String(c[0])).find(x => x.includes('anne_turno_adiado')) ?? '';
    expect(JSON.parse(registro)).toMatchObject({ evento: 'anne_turno_adiado', motivo: 'agenda_sem_leitura', tipo: 'autenticacao', status: 403, tentativa: 1, origem: 'webhook' });
    expect(registro).not.toMatch(/5588900000000|consulta gratuita|Bearer|segredo/);
    expect(h.rpc).toHaveBeenCalledWith('registrar_audit_log', expect.objectContaining({ p_acao: 'anaRetry', p_resumo: expect.stringContaining('turno adiado') }));
    // Recuperação do monitor: a leitura ao vivo dá certo e sai a oferta com os horários reais.
    await h.recuperar();
    expect(mocks.ocupados).toHaveBeenCalledTimes(2);
    expect(h.enviados()).toHaveLength(1);
    const { texto } = conferirOferta(h, new Date());
    expect(texto.startsWith(SAUDACAO_CLIENTE_NOVO)).toBe(true);
    expect(texto).toMatch(/^Temos horários .+\.$/m);
    expect(texto.endsWith('\n\nO que fica melhor para você?')).toBe(true);
    expect(h.ultimaCliente()?.iaExecucao?.estado).toBe('concluida');
  });

  it('com a leitura funcionando: horários reais já na primeira resposta, sem modelo e sem passagem para a equipe', async () => {
    const h = setup();
    await h.message(ORIGINAL);
    expect(mocks.gerar).not.toHaveBeenCalled();
    conferirOferta(h, SEG_11H29);
    expect(h.saved.agenteAna?.resultado?.intencao).toBe('agendamento');
  });

  it('o webhook repetido não executa o turno adiado (só a recuperação, para não gastar as tentativas no ponto que falhou)', async () => {
    const h = setup();
    mocks.ocupados.mockImplementation(recusaAcesso);
    const id = h.chegar(ORIGINAL);
    await h.processar(id);
    vi.setSystemTime(new Date(Date.now() + 60000));
    await h.processar(id);
    await h.processar(id);
    expect(mocks.ocupados).toHaveBeenCalledTimes(1);
    expect(h.ultimaCliente()?.iaExecucao).toMatchObject({ estado: 'aguardando', tentativas: 1 });
    expect(h.enviados()).toEqual([]);
  });
});

describe('tabela de cenários pedida (cliente novo)', () => {
  it.each([
    'Quero marcar uma consulta.',
    'Tem horário disponível?',
    'Olá! Vim pelo site e gostaria de mais informações.',
    'Vi o anúncio de vocês e gostaria de agendar.',
    'Preciso de um advogado.',
    'Gostaria de falar com a doutora.',
    'Como faço para marcar uma consulta?',
    'Vocês atendem trabalhista?',
  ])('"%s": horários reais na primeira resposta', async texto => {
    const h = setup();
    await h.message(texto);
    conferirOferta(h, SEG_11H29);
  });

  it('dois horários livres no mesmo dia: os dois saem na mesma linha', async () => {
    const h = setup();
    // Livres só hoje às 15h e às 15h30; depois, tudo ocupado.
    mocks.ocupados.mockResolvedValue([oc('2026-12-14', '11:00', '15:00'), { start: sp('2026-12-14', '16:00'), end: sp('2027-12-31', '00:00') }]);
    await h.message(ORIGINAL);
    const { texto, oferecidos } = conferirOferta(h, SEG_11H29);
    expect(oferecidos).toEqual([sp('2026-12-14', '15:00'), sp('2026-12-14', '15:30')]);
    expect(texto).toContain('Temos horários hoje (segunda-feira, 14/12) às 15h ou às 15h30.');
  });

  it('um horário só no primeiro dia: completa com o dia seguinte', async () => {
    const h = setup();
    mocks.ocupados.mockResolvedValue([oc('2026-12-14', '11:00', '17:30'), oc('2026-12-14', '18:00', '23:59'), oc('2026-12-15', '00:00', '10:00'), { start: sp('2026-12-15', '10:30'), end: sp('2027-12-31', '00:00') }]);
    await h.message(ORIGINAL);
    const { texto, oferecidos } = conferirOferta(h, SEG_11H29);
    expect(oferecidos).toEqual([sp('2026-12-14', '17:30'), sp('2026-12-15', '10:00')]);
    expect(texto).toContain('hoje (segunda-feira, 14/12) às 17h30 ou amanhã (terça-feira, 15/12) às 10h');
  });

  it('nenhum horário no primeiro dia: procura nos dias seguintes', async () => {
    const h = setup();
    mocks.ocupados.mockResolvedValue([oc('2026-12-14', '11:00', '23:59')]);
    await h.message(ORIGINAL);
    const { oferecidos } = conferirOferta(h, SEG_11H29);
    for (const s of oferecidos) expect(Date.parse(s)).toBeGreaterThan(Date.parse(sp('2026-12-15', '00:00')));
  });

  it('um único horário em todo o período: oferece esse, sem inventar outro', async () => {
    const unico = sp('2026-12-16', '10:00');
    const h = setup();
    mocks.ocupados.mockResolvedValue([{ start: SEG_11H29.toISOString(), end: unico }, { start: new Date(Date.parse(unico) + 1800000).toISOString(), end: sp('2027-12-31', '00:00') }]);
    await h.message(ORIGINAL);
    expect(h.saved.agenteAna?.horariosTeste).toEqual([unico]);
    expect(h.enviados()[0]).toContain(PERGUNTA_HORARIO_UNICO_ANA);
    expect(h.saved.agenteAna?.humano).not.toBe(true);
  });

  it('agenda lida e sem nenhum horário livre na janela: passa para a equipe na hora (motivo legítimo), sem horário inventado', async () => {
    const h = setup();
    mocks.ocupados.mockResolvedValue([{ start: SEG_11H29.toISOString(), end: sp('2027-12-31', '00:00') }]);
    await h.message(ORIGINAL);
    expect(h.enviados()).toEqual([`${SAUDACAO_CLIENTE_NOVO}\n\n${TEXTO_ENCAMINHAMENTO_AGENDA_ANA}`]);
    expect(h.saved.agenteAna?.humano).toBe(true);
    expect(h.saved.avisosEquipe?.filter(a => a.id.startsWith('agenda-sem-horario:'))).toEqual([expect.objectContaining({ prioridade: true })]);
    expect(mocks.ocupados).toHaveBeenCalledTimes(1);
  });

  it('falha temporária (ProJuris não respondeu a tempo): adia e, na nova tentativa, oferece os horários', async () => {
    const h = setup();
    mocks.ocupados.mockImplementationOnce(falha('tempo'));
    await h.message(ORIGINAL);
    expect(h.enviados()).toEqual([]);
    expect(h.ultimaCliente()?.iaExecucao?.adiadaAgenda).toBe('tempo');
    await h.recuperar();
    conferirOferta(h, new Date());
  });

  it('falha persistente: três tentativas; só a última passa para a equipe, com o motivo registrado e sem detalhe técnico ao cliente', async () => {
    const h = setup();
    mocks.ocupados.mockImplementation(recusaAcesso);
    await h.message(ORIGINAL);
    await h.recuperar();
    expect(h.enviados()).toEqual([]);
    expect(h.ultimaCliente()?.iaExecucao).toMatchObject({ estado: 'aguardando', tentativas: 2 });
    await h.recuperar();
    expect(mocks.ocupados).toHaveBeenCalledTimes(3);
    expect(h.enviados()).toEqual([`${SAUDACAO_CLIENTE_NOVO}\n\n${TEXTO_ENCAMINHAMENTO_AGENDA_ANA}`]);
    expect(h.enviados()[0]).not.toMatch(/403|ProJuris|token|credencial|autentica/i);
    expect(h.saved.agenteAna?.humano).toBe(true);
    const aviso = h.saved.avisosEquipe?.find(a => a.id.startsWith('agenda-indisponivel:'));
    expect(aviso).toMatchObject({ prioridade: true, texto: textoAvisoAgendaIndisponivel({ tipo: 'autenticacao' }, 3) });
    expect(aviso?.texto).toContain('em 3 tentativas (o ProJuris recusou o acesso da integração)');
    expect(h.ultimaCliente()?.iaExecucao?.estado).toBe('concluida');
  });

  it('dados inválidos da API (formato desconhecido): não adia nem inventa horário; a equipe assume com o motivo', async () => {
    const h = setup();
    mocks.ocupados.mockImplementation(falha('resposta'));
    await h.message(ORIGINAL);
    expect(h.enviados()).toEqual([`${SAUDACAO_CLIENTE_NOVO}\n\n${TEXTO_ENCAMINHAMENTO_AGENDA_ANA}`]);
    expect(h.saved.agenteAna?.horariosTeste ?? []).toEqual([]);
    expect(h.saved.avisosEquipe?.find(a => a.id.startsWith('agenda-indisponivel:'))?.texto).toContain('formato desconhecido');
  });

  it('cliente escolhe um horário: reserva com releitura e confirma só depois do recibo', async () => {
    const h = setup();
    await h.message(ORIGINAL);
    const primeiro = h.saved.agenteAna?.horariosTeste?.[0] ?? '';
    mocks.gerar.mockResolvedValue(resultado({ intencao: 'agendamento', encaminhar_humano: false, mensagem: 'Perfeito!' }));
    await h.message('Pode ser o primeiro.');
    expect(h.enviados().at(-1)).toBe(PEDIDO_NOME_AGENDA_ANA);
    mocks.reservar.mockResolvedValueOnce({ id: 'pj:1', inicio: primeiro, fim: new Date(Date.parse(primeiro) + 1800000).toISOString(), meetUrl: 'https://meet.google.com/abc-defg-hij' });
    mocks.gerar.mockResolvedValue(resultado({ intencao: 'agendamento', encaminhar_humano: false, mensagem: 'Obrigada!' }));
    await h.message('Mariana Souza Lima');
    expect(mocks.acesso).toHaveBeenCalledOnce();
    expect(mocks.reservar).toHaveBeenCalledWith(expect.any(String), primeiro, expect.any(Date), expect.objectContaining({ nome: 'Mariana Souza Lima' }), { revalidar: expect.any(Function), semProvisoria: true });
    expect(h.saved.consultaAgendada).toBe(primeiro);
  });

  it('sem acesso ao ProJuris na hora de reservar: adia antes de começar (nada reservado nem enviado) e reserva na recuperação', async () => {
    const h = setup();
    await h.message(ORIGINAL);
    const primeiro = h.saved.agenteAna?.horariosTeste?.[0] ?? '';
    mocks.gerar.mockResolvedValue(resultado({ intencao: 'agendamento', encaminhar_humano: false, mensagem: 'Perfeito!' }));
    await h.message('Pode ser o primeiro.');
    const enviadosAntes = h.enviados().length;
    mocks.acesso.mockResolvedValueOnce({ tipo: 'autenticacao', status: 403 });
    mocks.reservar.mockResolvedValue({ id: 'pj:1', inicio: primeiro, fim: new Date(Date.parse(primeiro) + 1800000).toISOString(), meetUrl: 'https://meet.google.com/abc-defg-hij' });
    mocks.gerar.mockResolvedValue(resultado({ intencao: 'agendamento', encaminhar_humano: false, mensagem: 'Obrigada!' }));
    await h.message('Mariana Souza Lima');
    expect(mocks.reservar).not.toHaveBeenCalled();
    expect(h.enviados()).toHaveLength(enviadosAntes);
    expect(h.ultimaCliente()?.iaExecucao).toMatchObject({ estado: 'aguardando', adiadaAgenda: 'autenticacao' });
    await h.recuperar();
    expect(mocks.reservar).toHaveBeenCalledOnce();
    expect(h.saved.consultaAgendada).toBe(primeiro);
    expect(h.enviados()).toHaveLength(enviadosAntes + 1);
  });

  it('falha na reserva: nenhuma confirmação falsa; o cliente sabe que o horário não está confirmado', async () => {
    const h = setup();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await h.message(ORIGINAL);
    mocks.gerar.mockResolvedValue(resultado({ intencao: 'agendamento', encaminhar_humano: false, mensagem: 'Perfeito!' }));
    await h.message('Pode ser o primeiro.');
    mocks.reservar.mockRejectedValueOnce(new Error('Falha ao gravar o compromisso.'));
    await h.message('Mariana Souza Lima');
    expect(h.saved.consultaAgendada).toBeUndefined();
    expect(h.enviados().at(-1)).toMatch(/^Não consegui concluir a reserva na agenda\./);
    expect(h.enviados().at(-1)).not.toMatch(/confirmad[ao] para|agendad[ao] para/i);
    expect(h.saved.avisosEquipe?.some(a => a.id.startsWith('falha-reserva:'))).toBe(true);
  });

  it('horário ocupado depois de oferecido: relê a agenda e oferece outros reais, sem confirmar o ocupado', async () => {
    const h = setup();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await h.message(ORIGINAL);
    const [primeiro] = h.saved.agenteAna?.horariosTeste ?? [];
    mocks.gerar.mockResolvedValue(resultado({ intencao: 'agendamento', encaminhar_humano: false, mensagem: 'Perfeito!' }));
    await h.message('Pode ser o primeiro.');
    mocks.reservar.mockRejectedValueOnce(new Error('Esse horário acabou de ficar ocupado. Escolha outro horário.'));
    await h.message('Mariana Souza Lima');
    expect(h.saved.consultaAgendada).toBeUndefined();
    expect(h.enviados().at(-1)).toMatch(/^Esse horário acabou de ser ocupado\./);
    expect(h.saved.agenteAna?.horariosTeste).not.toContain(primeiro);
    expect((h.saved.agenteAna?.horariosTeste ?? []).length).toBeGreaterThan(0);
  });
});

describe('fluxos que não mudam', () => {
  it('cliente ativo perguntando do processo: nenhuma leitura de agenda nem oferta de consulta', async () => {
    const h = setup({ rel: ATIVO, patch: c => ({ ...c, tipoClienteAgenda: 'cadastrado', etapa: 'ativo' as Conversa['etapa'] }) });
    mocks.gerar.mockResolvedValue(resultado({ intencao: 'consulta_processo', encaminhar_humano: false, mensagem: 'Certo.' }));
    await h.message('Como está meu processo?');
    expect(mocks.ocupados).not.toHaveBeenCalled();
    for (const t of h.enviados()) expect(t).not.toMatch(/Seja bem vindo|Temos horário/);
  });

  it('pedido explícito de atendente: vai para a equipe sem leitura da agenda nem adiamento', async () => {
    const h = setup();
    mocks.gerar.mockResolvedValue(resultado({ intencao: 'outro', encaminhar_humano: true, mensagem: 'Certo.' }));
    await h.message('Quero falar com um atendente, por favor.');
    expect(mocks.ocupados).not.toHaveBeenCalled();
    expect(h.ultimaCliente()?.iaExecucao?.adiadaAgenda).toBeUndefined();
  });

  it('atendimento assumido pela equipe: a Anne não responde nem lê a agenda', async () => {
    const h = setup({ patch: c => ({ ...c, agenteAna: { ...c.agenteAna, humano: true } }) });
    await h.message(ORIGINAL);
    expect(mocks.ocupados).not.toHaveBeenCalled();
    expect(h.enviados()).toEqual([]);
  });

  it('mensagem automática de entrega (robô): nada sai e a agenda não é lida', async () => {
    const h = setup();
    await h.message('Pedido confirmado! ✅ Tudo será entregue em sua casa entre 07h00 e 08h00 de amanhã! Acompanhe pelo link.');
    expect(mocks.ocupados).not.toHaveBeenCalled();
    expect(h.enviados()).toEqual([]);
  });

  it('webhook repetido da mesma mensagem: uma resposta só', async () => {
    const h = setup();
    const id = h.chegar(ORIGINAL);
    await h.processar(id);
    await h.processar(id);
    expect(h.enviados()).toHaveLength(1);
    expect(mocks.ocupados).toHaveBeenCalledOnce();
  });

  it('nova mensagem do cliente enquanto o turno espera: responde uma vez, pela mensagem nova', async () => {
    const h = setup();
    mocks.ocupados.mockImplementationOnce(recusaAcesso);
    await h.message(ORIGINAL);
    await h.message('Olá?');
    expect(h.enviados()).toHaveLength(1);
    conferirOferta(h, SEG_11H29);
  });
});

describe('regra de adiamento (agenda-adiada.ts)', () => {
  it('adia só sem efeito iniciado, antes da última tentativa e com falha que pode passar', () => {
    expect(TENTATIVAS_TURNO_ANA).toBe(3);
    expect(deveAdiarTurnoSemAgenda({ tentativa: 1, efeitosIniciados: false, falha: { tipo: 'autenticacao', status: 403 } })).toBe(true);
    expect(deveAdiarTurnoSemAgenda({ tentativa: 2, efeitosIniciados: false, falha: { tipo: 'tempo' } })).toBe(true);
    expect(deveAdiarTurnoSemAgenda({ tentativa: 3, efeitosIniciados: false, falha: { tipo: 'tempo' } })).toBe(false);
    expect(deveAdiarTurnoSemAgenda({ tentativa: 1, efeitosIniciados: true, falha: { tipo: 'tempo' } })).toBe(false);
    expect(deveAdiarTurnoSemAgenda({ tentativa: 1, efeitosIniciados: false, falha: { tipo: 'configuracao' } })).toBe(false);
    expect(deveAdiarTurnoSemAgenda({ tentativa: 1, efeitosIniciados: false, falha: { tipo: 'resposta' } })).toBe(false);
    expect(deveAdiarTurnoSemAgenda({ tentativa: 1, efeitosIniciados: false, falha: undefined })).toBe(true);
    for (const t of ['autenticacao', 'sem_permissao', 'tempo', 'prazo', 'indisponivel', 'limite', 'erro']) expect(falhaAgendaPassageira({ tipo: t })).toBe(true);
  });
  it('o erro de adiamento é temporário e carrega só o tipo da falha', () => {
    const e = new ErroAgendaAdiada({ tipo: 'autenticacao', status: 403 }, 'reserva');
    expect(erroAgendaAdiada(e)).toBe(true);
    expect(e).toMatchObject({ retryable: true, code: 'agenda_adiada', momento: 'reserva', falha: { tipo: 'autenticacao', status: 403 } });
    expect(erroAgendaAdiada(new Error('x'))).toBe(false);
  });
  it('motivo para a equipe sem termo técnico do provedor', () => {
    expect(motivoFalhaAgenda({ tipo: 'autenticacao' })).toBe('o ProJuris recusou o acesso da integração');
    expect(motivoFalhaAgenda(undefined)).toBe('falha na leitura');
    expect(textoAvisoAgendaIndisponivel({ tipo: 'tempo' }, 1)).toBe('A agenda do ProJuris não pôde ser lida (o ProJuris não respondeu a tempo): a Anne não ofereceu horário e passou o atendimento para a equipe. Oferecer horários conferidos no ProJuris.');
  });
  it('ponto de execução: datacenter e país de entrada, quando o servidor informa', () => {
    expect(pontoExecucao(Object.assign(new Request('http://x'), { cf: { colo: 'GRU', country: 'BR' } }))).toEqual({ colo: 'GRU', pais: 'BR' });
    expect(pontoExecucao(new Request('http://x'))).toEqual({ colo: null, pais: null });
  });
});

describe('recuperação dos turnos adiados (primeira etapa do monitor)', () => {
  const conversa = (id: string, extra: Partial<Conversa['mensagens'][number]> = {}, c: Partial<Conversa> = {}) => ({
    id,
    dados: { id, mensagens: [{ id: `ultramsg:55:${id}`, de: 'cliente', canal: 'ultramsg', texto: ORIGINAL, hora: '11:29', dataHora: '2026-12-14T14:29:00Z', iaProcessada: true, iaExecucao: { estado: 'aguardando', tentativas: 1, desde: '2026-12-14T14:29:05Z', retryEm: '2026-12-14T14:29:15Z', adiadaAgenda: 'autenticacao' }, ...extra }], agenteAna: {}, ...c } as unknown as Conversa,
  });
  function banco(linhas: { id: string; dados: Conversa }[], liberadas: string[]) {
    return { from(table: string) {
      const q = { select: () => q, gte: () => q, order: () => q, limit: async () => ({ error: null, data: linhas }), eq: () => q, in: async () => ({ error: null, data: liberadas.map(conversa_id => ({ conversa_id, contato_externo: '55' })) }) };
      void table; return q;
    } } as unknown as SupabaseClient<Database>;
  }

  it('renova o token, confere mensagens apagadas e retoma até 2 turnos adiados, os mais antigos primeiro', async () => {
    const agora = new Date('2026-12-14T14:31:00Z');
    const linhas = [conversa('a'), conversa('b'), conversa('c'), conversa('d', { iaExecucao: { estado: 'aguardando', tentativas: 1, desde: '2026-12-14T14:29:05Z', retryEm: '2026-12-14T14:29:15Z' } })];
    const processar = vi.fn().mockResolvedValue(undefined), conferir = vi.fn().mockResolvedValue(undefined), renovarToken = vi.fn().mockResolvedValue('novo');
    const r = await recuperarAgendaAdiada(banco(linhas, ['a', 'b', 'c', 'd']), new Request('http://x'), agora, { processar, conferirExclusoes: conferir, renovarToken });
    expect(renovarToken).toHaveBeenCalledOnce();
    expect(r).toEqual({ token: 'novo', adiadas: 3, retomadas: 2 });
    expect(processar).toHaveBeenCalledTimes(2);
    expect(conferir).toHaveBeenCalledTimes(2);
  });

  it('não retoma conversa com a equipe, contato não liberado nem antes da espera mínima', async () => {
    const agora = new Date('2026-12-14T14:31:00Z');
    const linhas = [conversa('humano', {}, { agenteAna: { humano: true } } as Partial<Conversa>), conversa('bloqueado'), conversa('cedo', { iaExecucao: { estado: 'aguardando', tentativas: 1, desde: '2026-12-14T14:30:55Z', retryEm: '2026-12-14T14:32:00Z', adiadaAgenda: 'tempo' } })];
    const processar = vi.fn();
    const r = await recuperarAgendaAdiada(banco(linhas, ['humano', 'cedo']), new Request('http://x'), agora, { processar, conferirExclusoes: vi.fn(), renovarToken: async () => 'memoria' });
    expect(processar).not.toHaveBeenCalled();
    expect(r.retomadas).toBe(0);
  });

  it('falha ao renovar o token não para a retomada (fica registrada no resumo da etapa)', async () => {
    const agora = new Date('2026-12-14T14:31:00Z');
    const processar = vi.fn().mockResolvedValue(undefined);
    const r = await recuperarAgendaAdiada(banco([conversa('a')], ['a']), new Request('http://x'), agora, { processar, conferirExclusoes: vi.fn().mockResolvedValue(undefined), renovarToken: async () => { throw Object.assign(new Error('Credencial recusada pelo ProJuris.'), { tipo: 'autenticacao' }); } });
    expect(r.token).toBe('falha: autenticacao');
    expect(processar).toHaveBeenCalledOnce();
  });

  it('turno adiado: pronto só depois da espera, nunca com três tentativas', () => {
    const c = conversa('a').dados;
    expect(agendaAdiadaPronta(c, Date.parse('2026-12-14T14:29:10Z'))).toBe(false);
    expect(agendaAdiadaPronta(c, Date.parse('2026-12-14T14:29:20Z'))).toBe(true);
    const m = c.mensagens[0]!;
    expect(podeExecutarAna({ ...m, iaExecucao: { ...m.iaExecucao!, tentativas: 3 } }, Date.parse('2026-12-14T14:40:00Z'))).toBe(false);
  });
});
