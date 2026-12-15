// Regressão do erro de 30/11/2026 (memória conversacional e agendamento da Anne).
//
// A cliente recebeu "hoje (30/11) às 14h, ou terça (01/12) às 9h ou às 17h30", mandou "14h" e logo depois "Hoje".
// A Anne respondeu "Perfeito, então fica hoje, segunda-feira (30/11), às 14h. Para concluir a reserva, pode me
// informar seu nome completo?". Com o nome, perguntou "Qual das opções já apresentadas fica melhor para você?".
//
// Causa raiz (três falhas somadas):
// 1. Cada mensagem era lida sozinha: a resposta a "14h" foi descartada porque chegou "Hoje" (correto, para não
//    responder duas vezes), e a leitura do horário no servidor só olhava "Hoje", que não tinha hora.
// 2. O modelo, que via o histórico, afirmou a escolha e pediu o nome; o servidor não tinha gravado nada e a trava
//    contra "escolha não gravada" só reconhecia "anotei o horário".
// 3. Ao receber o nome, a recuperação olhava uma única mensagem anterior ("Hoje") e o texto fixo pedia o horário
//    de novo. Além disso, qualquer mensagem no meio (uma dúvida) apagava a escolha gravada no salvamento.
//
// Nas fixtures a opção de terça é às 11h: 9h deixou de existir para cliente novo em 15/12/2026.
//
// Tudo aqui roda com banco em memória (gravação condicional como no Supabase), modelo, agenda e WhatsApp simulados.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';
import { processarAna } from '@/lib/atendimento/ana.server';
import { type Conversa, type Mensagem } from '@/lib/mock-data';
import { conversas } from '@/test/dados-ficticios';
import { defaultState } from '@/lib/office';
import { aguardarAgrupamento, decidirAgrupamento, inserirRespostaAna, janelaAgrupamento, turnoAnteriorDoCliente, turnoDoCliente } from '@/lib/atendimento/turno-cliente';
import { escolhaDoTurno, estadoAgendamento, nomeDoTurno, pedeEscolhaDeHorario, afirmaEscolhaDeHorario, pedidoEspecificoDoTurno, registrarFluxoAgendamento, retrocessoIndevido, semPedidoDeEscolha } from '@/lib/atendimento/fluxo-agendamento';
import { escolherHorarioAna } from '@/lib/atendimento/ana-scheduling';
import { textoEscolhaHorario } from '@/lib/atendimento/botoes-horario';
import { precisaRecuperar } from '@/lib/atendimento/ana-recovery.server';
import { PEDIDO_NOME_AGENDA_ANA, validarNome, type AnaResult } from '@/lib/atendimento/ana-rules';

const mocks = vi.hoisted(() => ({ gerar: vi.fn(), reservar: vi.fn(), enviar: vi.fn(), remarcar: vi.fn(), cancelar: vi.fn(), ocupados: vi.fn() }));
vi.mock('@/lib/atendimento/ana-relacionamento.server', () => ({ reconhecerRelacionamentoAna: async () => ({ identidade: { tipo: 'nao_encontrado' }, rel: { situacao: 'novo_lead', consultaInicial: true, quantidadeProcessos: 0 }, nome: '' }) }));
vi.mock('@/lib/atendimento/ana.functions', () => ({ gerarRespostaAna: mocks.gerar }));
vi.mock('@/lib/atendimento/projuris-agenda.server', () => ({
  cancelarAgenda: (_d: unknown, _o: unknown, ...a: unknown[]) => (mocks.cancelar as (...x: unknown[]) => unknown)(...a),
  remarcarAgenda: (_d: unknown, _o: unknown, ...a: unknown[]) => (mocks.remarcar as (...x: unknown[]) => unknown)(...a),
  reservarAgenda: (_d: unknown, _o: unknown, ...a: unknown[]) => (mocks.reservar as (...x: unknown[]) => unknown)(...a),
  ocupadosAgenda: (_d: unknown, _o: unknown, ...a: unknown[]) => (mocks.ocupados as (...x: unknown[]) => unknown)(...a),
}));
vi.mock('@/lib/atendimento/envio.functions', () => ({ enviarMensagemSistema: mocks.enviar }));

// Segunda-feira, 30/11/2026, 11:50 em São Paulo (dia do erro).
const AGORA = new Date('2026-11-30T14:50:00.000Z');
const HOJE_14 = '2026-11-30T17:00:00.000Z';
const TER_11 = '2026-12-01T14:00:00.000Z';
const TER_1730 = '2026-12-01T20:30:00.000Z';
const OFERTA = [HOJE_14, TER_11, TER_1730];
const TEL = '5511999600306';
const NOME = 'Hedléia Moraes Olentino';
const SAUDACAO = 'Olá!\n\nSeja bem vindo (a)😊\nEquipe CS Advocacia \nwww.carolinasantos.com.br\n\nVou te ajudar!\nNossa primeira consulta é on-line e gratuita.\nTemos horários hoje (segunda-feira, 30/11) às 14h, ou terça-feira (01/12) às 11h ou às 17h30\n\nO que fica melhor para você?';
// Texto exato que o modelo escreveu no erro real.
const RESPOSTA_MODELO_ERRO = 'Perfeito, então fica hoje, segunda-feira (30/11), às 14h. Para concluir a reserva, pode me informar seu nome completo?';
const PERGUNTA_DE_NOVO = /qual (?:das|dos) (?:op[cç][oõ]es|hor[aá]rios)|tenho estes hor[aá]rios livres/i;

const resultado = (mensagem: string, intencao: AnaResult['intencao'] = 'agendamento', nome = ''): AnaResult => ({ acao: 'enviar', mensagem, motivo_aprovacao: '', intencao, urgente: false, encaminhar_humano: false, dados_coletados: { nome, cpf: '', assunto: '', email: '' }, proximo_passo: '' });

function conversaInicial(extra: Partial<Conversa> = {}): Conversa {
  const fixture = conversas[0]!;
  return {
    ...fixture, consultaAgendada: undefined, modoIA: 'Automática', tipoClienteAgenda: 'novo', etapa: 'inicial', avisosEquipe: [],
    agenteAna: { apresentado: true, agendaReal: true, tipoCliente: 'novo', telefone: TEL, horariosTeste: OFERTA, horariosApresentados: OFERTA, listasHorarios: 1, dados: { nome: '', cpf: '', assunto: '', email: '' } },
    mensagens: [
      { id: `ultramsg:${TEL}:oi`, de: 'cliente', canal: 'ultramsg', texto: 'Oi, boa tarde', hora: '11:40', dataHora: '2026-11-30T14:40:00.000Z', iaProcessada: true, iaExecucao: { estado: 'concluida', tentativas: 1, desde: '2026-11-30T14:40:01.000Z' } },
      { id: 'oferta', de: 'escritorio', canal: 'ultramsg', texto: SAUDACAO, hora: '11:40', dataHora: '2026-11-30T14:40:05.000Z', autor: 'Ana · assistente virtual', respostaAnaDe: `ultramsg:${TEL}:oi`, status: 'enviada' },
    ],
    ...extra,
  };
}

// Ids únicos no arquivo todo (o teste de reinício recria o banco a partir da conversa gravada).
let seq = 0;
/** Banco em memória com gravação condicional por versão (igual a `.eq('updated_at', ...)` no Supabase). */
function criarBanco(inicial: Conversa) {
  const estado = { conversa: JSON.parse(JSON.stringify(inicial)) as Conversa, versao: 1, conflitos: 0 };
  const config = { agente_ativo: true, canal_ativo: 'ultramsg', modo_teste: true };
  const contato = { contato_externo: TEL, telefone_ficticio: TEL, status: 'liberado' };
  const db = {
    from(table: string) {
      let patch: { dados: Conversa } | undefined;
      let atualizando = false;
      const filtros: Record<string, unknown> = {};
      const resultadoConsulta = () => {
        if (table === 'casos') {
          if (atualizando && patch) {
            if (filtros['updated_at'] !== undefined && filtros['updated_at'] !== String(estado.versao)) { estado.conflitos++; return { error: null, data: [] }; }
            estado.conversa = JSON.parse(JSON.stringify(patch.dados)) as Conversa; estado.versao++;
            return { error: null, data: [{ id: 'caso-teste' }] };
          }
          return { error: null, data: { owner_id: 'owner-teste', dados: JSON.parse(JSON.stringify(estado.conversa)) as Conversa, updated_at: String(estado.versao) } };
        }
        return { error: null, data: table === 'checklist_itens' ? [] : table === 'office_workspace' ? { dados: defaultState } : table === 'atendimento_canal_config' ? config : contato };
      };
      const query: Record<string, unknown> = {
        select: () => query, eq: (k: string, v: unknown) => { filtros[k] = v; return query; }, gte: () => query, order: () => query, limit: () => query, in: () => query,
        update: (v: { dados: Conversa }) => { patch = v; atualizando = true; return query; },
        single: async () => resultadoConsulta(), maybeSingle: async () => resultadoConsulta(),
        then: (resolve: (v: unknown) => unknown) => Promise.resolve(resultadoConsulta()).then(resolve),
      };
      return query;
    },
    rpc: async () => ({ error: null }),
  };
  const h = {
    estado,
    db: db as unknown as SupabaseClient<Database>,
    get c() { return estado.conversa; },
    /** Grava mensagens do cliente como o webhook (1,5 s entre elas) e devolve os ids, sem chamar a Anne. */
    receber(textos: string[]) {
      const base = Date.now();
      return textos.map((texto, i) => {
        const quando = new Date(base - (textos.length - 1 - i) * 1500).toISOString();
        const m: Mensagem = { id: `ultramsg:${TEL}:m${++seq}`, de: 'cliente', canal: 'ultramsg', texto, hora: '11:50', dataHora: quando, recebidaEm: quando };
        estado.conversa = { ...estado.conversa, mensagens: [...estado.conversa.mensagens, m] };
        estado.versao++;
        return m.id;
      });
    },
    /** Mensagens seguidas do cliente processadas como depois do agrupamento: a Anne responde ao turno (última mensagem). */
    async turno(textos: string[]) {
      const ids = h.receber(textos);
      await processarAna(h.db, 'caso-teste', ids.at(-1)!, new Request('http://localhost:8080'));
      return ids;
    },
    anne() { return estado.conversa.mensagens.filter(m => m.de === 'escritorio').map(m => m.texto); },
    ultimaAnne() { return h.anne().at(-1) ?? ''; },
  };
  return h;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(AGORA);
  mocks.gerar.mockResolvedValue(resultado('Claro! Vou ver os horários livres para você.'));
  mocks.reservar.mockImplementation(async (_id: string, inicio: string) => ({ id: `evento-${inicio}`, inicio, meetUrl: 'https://meet.google.com/abc-defg-hij' }));
  mocks.ocupados.mockResolvedValue([]);
  let envio = 0;
  mocks.enviar.mockImplementation(async () => ({ simulado: false, idExterno: `envio-${++envio}` }));
});
afterEach(() => { vi.useRealTimers(); });

describe('erro real de 30/11/2026: "14h" + "Hoje" e depois o nome', () => {
  it('reproduz a conversa e a Anne reserva hoje às 14h sem perguntar o horário de novo', async () => {
    const h = criarBanco(conversaInicial());
    mocks.gerar.mockResolvedValueOnce(resultado(RESPOSTA_MODELO_ERRO));
    await h.turno(['14h', 'Hoje']);
    // A escolha foi lida no turno inteiro e gravada antes de pedir o nome.
    expect(h.c.agenteAna?.horarioPendente).toBe(HOJE_14);
    expect(h.c.agenteAna?.fluxoAgendamento).toMatchObject({ etapa: 'horario_escolhido', horarioEscolhido: HOJE_14, dataEscolhida: '2026-11-30', pendentes: ['nome'], status: 'aguardando_dados' });
    expect(h.ultimaAnne()).toBe(PEDIDO_NOME_AGENDA_ANA);
    expect(mocks.gerar).toHaveBeenCalledTimes(1);
    // O modelo recebeu as duas mensagens como uma resposta só.
    expect(mocks.gerar.mock.calls[0]?.[1].ultima_mensagem).toEqual({ texto: '14h\nHoje', arquivo: '', mensagens_agrupadas: 2 });

    // No erro, com o nome o modelo e o texto fixo voltaram à pergunta do horário.
    mocks.gerar.mockResolvedValueOnce(resultado('Obrigada! Qual das opções já apresentadas fica melhor para você?', 'duvida_geral'));
    await h.turno([NOME]);
    expect(mocks.reservar).toHaveBeenCalledTimes(1);
    expect(mocks.reservar.mock.calls[0]?.[1]).toBe(HOJE_14);
    expect(mocks.reservar.mock.calls[0]?.[3]).toMatchObject({ nome: NOME, telefone: TEL, tipo: 'novo' });
    expect(h.c.consultaAgendada).toBe(HOJE_14);
    expect(h.ultimaAnne()).toMatch(/está agendada/);
    expect(h.anne().some(t => PERGUNTA_DE_NOVO.test(t) && t !== SAUDACAO)).toBe(false);
    expect(h.c.agenteAna?.humano).toBe(false);
    const fluxo = h.c.agenteAna?.fluxoAgendamento;
    expect(fluxo).toMatchObject({ etapa: 'agendado', eventoId: `evento-${HOJE_14}` });
    expect(fluxo?.transicoes.map(t => `${t.de}>${t.para}:${t.motivo}`)).toEqual(['horarios_apresentados>horario_escolhido:escolha', 'horario_escolhido>agendado:reserva']);
  });

  it('conversa que já estava no estado do erro (nome pedido sem escolha gravada) é recuperada pelo turno anterior inteiro', async () => {
    const inicial = conversaInicial();
    inicial.mensagens.push(
      { id: `ultramsg:${TEL}:a`, de: 'cliente', canal: 'ultramsg', texto: '14h', hora: '11:49', dataHora: '2026-11-30T14:49:00.000Z', iaProcessada: true, iaExecucao: { estado: 'concluida', tentativas: 1, desde: '2026-11-30T14:49:01.000Z' } },
      { id: `ultramsg:${TEL}:b`, de: 'cliente', canal: 'ultramsg', texto: 'Hoje', hora: '11:49', dataHora: '2026-11-30T14:49:03.000Z', iaProcessada: true, iaExecucao: { estado: 'concluida', tentativas: 1, desde: '2026-11-30T14:49:04.000Z' } },
      { id: 'resposta-modelo', de: 'escritorio', canal: 'ultramsg', texto: RESPOSTA_MODELO_ERRO, hora: '11:49', dataHora: '2026-11-30T14:49:10.000Z', autor: 'Ana · assistente virtual', respostaAnaDe: `ultramsg:${TEL}:b`, status: 'enviada' },
    );
    const h = criarBanco(inicial);
    mocks.gerar.mockResolvedValueOnce(resultado('Obrigada! Qual das opções já apresentadas fica melhor para você?', 'duvida_geral'));
    await h.turno([NOME]);
    expect(mocks.reservar.mock.calls[0]?.[1]).toBe(HOJE_14);
    expect(h.c.consultaAgendada).toBe(HOJE_14);
    expect(h.ultimaAnne()).toMatch(/está agendada/);
  });
});

describe('mensagens fragmentadas', () => {
  it.each([
    [['Hoje', '14h'], HOJE_14],
    [['14h', 'Hoje'], HOJE_14],
    [['Hoje às 14h'], HOJE_14],
    [['Amanhã', 'Às 11'], TER_11],
    [['Pode ser', '17h30'], TER_1730],
    [['Terça', 'De manhã'], TER_11],
    [['Oi', 'Pode ser', 'hoje', '14h'], HOJE_14],
  ])('%j vira a escolha %s, gravada, e a Anne pede só o nome', async (textos, esperado) => {
    const h = criarBanco(conversaInicial());
    await h.turno(textos);
    expect(h.c.agenteAna?.horarioPendente).toBe(esperado);
    expect(h.ultimaAnne()).toBe(PEDIDO_NOME_AGENDA_ANA);
    expect(mocks.enviar).toHaveBeenCalledTimes(1);
    expect(mocks.reservar).not.toHaveBeenCalled();
  });

  it('várias mensagens rápidas com horário e nome: uma chamada ao modelo, uma resposta e a reserva', async () => {
    const h = criarBanco(conversaInicial());
    await h.turno(['Oi', 'Pode ser', '14h', 'hoje', NOME]);
    expect(mocks.gerar).toHaveBeenCalledTimes(1);
    expect(mocks.enviar).toHaveBeenCalledTimes(1);
    expect(mocks.reservar.mock.calls[0]?.[1]).toBe(HOJE_14);
    expect(h.c.consultaAgendada).toBe(HOJE_14);
    // As outras mensagens do turno ficam marcadas como respondidas junto (nunca viram uma segunda resposta).
    const clientes = h.c.mensagens.filter(m => m.de === 'cliente').slice(-5);
    expect(clientes.slice(0, 4).every(m => m.iaProcessada && m.agrupadaCom === clientes[4]!.id)).toBe(true);
  });

  it('nome em duas mensagens depois da escolha', async () => {
    const h = criarBanco(conversaInicial());
    await h.turno(['14h', 'Hoje']);
    await h.turno(['Hedléia', 'Moraes Olentino']);
    expect(mocks.reservar.mock.calls[0]?.[3]).toMatchObject({ nome: NOME });
    expect(h.c.consultaAgendada).toBe(HOJE_14);
  });

  it('nome antes do horário: a escolha depois reserva direto, sem pedir o nome de novo', async () => {
    const h = criarBanco(conversaInicial());
    mocks.gerar.mockResolvedValueOnce(resultado('Prazer!', 'duvida_geral', NOME));
    await h.turno([NOME]);
    expect(h.c.agenteAna?.dados?.nome).toBe(NOME);
    expect(mocks.reservar).not.toHaveBeenCalled();
    await h.turno(['Hoje às 14h']);
    expect(mocks.reservar.mock.calls[0]?.[1]).toBe(HOJE_14);
    expect(h.anne().filter(t => /nome completo/i.test(t))).toHaveLength(0);
  });

  it('ambiguidade real não vira escolha: "11h" + "Hoje" (não há 11h hoje)', async () => {
    const h = criarBanco(conversaInicial());
    await h.turno(['11h', 'Hoje']);
    expect(h.c.agenteAna?.horarioPendente).toBeUndefined();
    expect(mocks.reservar).not.toHaveBeenCalled();
  });
});

describe('a escolha gravada nunca volta atrás sem motivo', () => {
  it('mensagem depois da janela de agrupamento ("Hoje" em outro turno) mantém a escolha e não pergunta o horário', async () => {
    const h = criarBanco(conversaInicial());
    await h.turno(['14h']);
    expect(h.c.agenteAna?.horarioPendente).toBe(HOJE_14);
    vi.setSystemTime(new Date(AGORA.getTime() + 20000));
    mocks.gerar.mockResolvedValueOnce(resultado('Certo! Qual dos horários fica melhor para você?', 'agendamento'));
    await h.turno(['Hoje']);
    expect(h.c.agenteAna?.horarioPendente).toBe(HOJE_14);
    expect(h.ultimaAnne()).not.toMatch(PERGUNTA_DE_NOVO);
    await h.turno([NOME]);
    expect(h.c.consultaAgendada).toBe(HOJE_14);
  });

  it('dúvida no meio ("é online?") não apaga a escolha; a resposta pede o nome, nunca o horário', async () => {
    const h = criarBanco(conversaInicial());
    await h.turno(['14h', 'Hoje']);
    mocks.gerar.mockResolvedValueOnce(resultado('Sim, é online e gratuita! Qual dos horários fica melhor para você?', 'duvida_geral'));
    await h.turno(['A consulta é online?']);
    expect(h.c.agenteAna?.horarioPendente).toBe(HOJE_14);
    expect(h.ultimaAnne()).not.toMatch(PERGUNTA_DE_NOVO);
    expect(h.ultimaAnne()).toMatch(/nome completo/);
    await h.turno([NOME]);
    expect(h.c.consultaAgendada).toBe(HOJE_14);
  });

  it('cliente demora vários minutos para mandar o nome: a escolha continua valendo', async () => {
    const h = criarBanco(conversaInicial());
    await h.turno(['14h', 'Hoje']);
    vi.setSystemTime(new Date(AGORA.getTime() + 40 * 60000));
    await h.turno([NOME]);
    expect(mocks.reservar.mock.calls[0]?.[1]).toBe(HOJE_14);
  });

  it('cliente troca o horário: a nova escolha substitui a anterior (motivo registrado) e é a reservada', async () => {
    const h = criarBanco(conversaInicial());
    await h.turno(['14h', 'Hoje']);
    await h.turno(['Na verdade prefiro terça às 11h']);
    expect(h.c.agenteAna?.horarioPendente).toBe(TER_11);
    expect(h.c.agenteAna?.fluxoAgendamento?.transicoes.at(-1)).toMatchObject({ motivo: 'alteracao_cliente' });
    await h.turno(['Sim']);
    await h.turno([NOME]);
    expect(mocks.reservar.mock.calls.at(-1)?.[1]).toBe(TER_11);
    expect(h.c.consultaAgendada).toBe(TER_11);
  });

  it('horário escolhido ficou indisponível: novas opções reais, escolha anterior sai com motivo "indisponivel"', async () => {
    const h = criarBanco(conversaInicial());
    await h.turno(['14h', 'Hoje']);
    mocks.reservar.mockRejectedValueOnce(new Error('Esse horário acabou de ficar ocupado. Escolha outro horário.'));
    mocks.ocupados.mockResolvedValue([{ start: HOJE_14, end: '2026-11-30T17:30:00.000Z' }]);
    await h.turno([NOME]);
    expect(h.c.consultaAgendada).toBeUndefined();
    expect(h.c.agenteAna?.horarioPendente).toBeUndefined();
    expect(h.c.agenteAna?.horariosTeste).not.toContain(HOJE_14);
    expect(h.c.agenteAna?.horariosTeste?.length).toBeGreaterThan(0);
    expect(h.ultimaAnne()).toMatch(/^Esse horário acabou de ser ocupado\./);
    expect(h.c.agenteAna?.fluxoAgendamento).toMatchObject({ etapa: 'horarios_apresentados' });
    expect(h.c.agenteAna?.fluxoAgendamento?.transicoes.at(-1)).toMatchObject({ de: 'horario_escolhido', para: 'horarios_apresentados', motivo: 'indisponivel' });
    // O nome já ficou gravado: a nova escolha reserva direto.
    expect(h.c.agenteAna?.dados?.nome).toBe(NOME);
  });

  it('modelo afirma uma escolha que o servidor não reconheceu: a resposta não confirma nada', async () => {
    const h = criarBanco(conversaInicial());
    mocks.gerar.mockResolvedValueOnce(resultado(RESPOSTA_MODELO_ERRO));
    await h.turno(['Pode ser a de hoje mesmo ou amanhã, tanto faz']);
    expect(h.c.agenteAna?.horarioPendente).toBeUndefined();
    expect(h.ultimaAnne()).not.toMatch(/fica hoje|concluir a reserva/i);
  });
});

describe('List Message (lista numerada) e texto digitado', () => {
  it('resposta pelo número da lista (o webhook troca "1" pelo texto da opção) escolhe o horário', async () => {
    const h = criarBanco(conversaInicial());
    expect(textoEscolhaHorario(HOJE_14)).toBe('Quero agendar a consulta para Segunda-feira, 30/11, às 14h.');
    await h.turno([textoEscolhaHorario(HOJE_14)]);
    expect(h.c.agenteAna?.horarioPendente).toBe(HOJE_14);
  });
  it('resposta digitada em vez da lista ("terça às 11h") escolhe o horário', async () => {
    const h = criarBanco(conversaInicial());
    await h.turno(['terça às 11h']);
    expect(h.c.agenteAna?.horarioPendente).toBe(TER_11);
  });
});

describe('webhooks repetidos, simultâneos, reinício e equipe', () => {
  it('webhook duplicado: a mesma mensagem processada duas vezes ao mesmo tempo gera uma resposta só', async () => {
    const h = criarBanco(conversaInicial());
    const [id] = h.receber(['Hoje às 14h']);
    await Promise.all([processarAna(h.db, 'caso-teste', id!, new Request('http://localhost')), processarAna(h.db, 'caso-teste', id!, new Request('http://localhost'))]);
    expect(mocks.gerar).toHaveBeenCalledTimes(1);
    expect(mocks.enviar).toHaveBeenCalledTimes(1);
    expect(h.c.agenteAna?.horarioPendente).toBe(HOJE_14);
    // Repetição tardia do mesmo webhook não processa de novo (já respondida).
    expect(decidirAgrupamento(h.c, 'ultramsg', id!, Date.now())).toEqual({ acao: 'encerrar', motivo: 'respondida' });
  });

  it('webhooks simultâneos: "14h" ainda em geração quando chega "Hoje" — uma resposta, ao turno inteiro', async () => {
    const h = criarBanco(conversaInicial());
    let liberar: (r: AnaResult) => void = () => undefined;
    mocks.gerar.mockImplementationOnce(() => new Promise<AnaResult>(r => { liberar = r; }));
    const [id1] = h.receber(['14h']);
    const primeira = processarAna(h.db, 'caso-teste', id1!, new Request('http://localhost'));
    await vi.waitFor(() => expect(mocks.gerar).toHaveBeenCalledTimes(1));
    const [id2] = h.receber(['Hoje']);
    await processarAna(h.db, 'caso-teste', id2!, new Request('http://localhost'));
    liberar(resultado('Resposta atrasada à primeira mensagem.'));
    await primeira;
    expect(mocks.enviar).toHaveBeenCalledTimes(1);
    expect(h.anne().filter(t => t === 'Resposta atrasada à primeira mensagem.')).toHaveLength(0);
    expect(h.c.agenteAna?.horarioPendente).toBe(HOJE_14);
    expect(mocks.gerar.mock.calls[1]?.[1].ultima_mensagem.texto).toBe('14h\nHoje');
    expect(h.c.mensagens.find(m => m.id === id1)?.iaExecucao?.estado).toBe('concluida');
  });

  it('sistema reinicia no meio: o estado gravado basta para concluir (nada fica só na memória)', async () => {
    const antes = criarBanco(conversaInicial());
    await antes.turno(['14h', 'Hoje']);
    const depois = criarBanco(JSON.parse(JSON.stringify(antes.c)) as Conversa);
    await depois.turno([NOME]);
    expect(depois.c.consultaAgendada).toBe(HOJE_14);
  });

  it('webhook cortado antes da Anne: a recuperação pega o turno inteiro depois de 90 s', async () => {
    const h = criarBanco(conversaInicial());
    const ids = h.receber(['14h', 'Hoje']);
    expect(precisaRecuperar(h.c, Date.now() + 1000)).toBe(false);
    expect(precisaRecuperar(h.c, Date.now() + 91000)).toBe(true);
    vi.setSystemTime(new Date(AGORA.getTime() + 91000));
    await processarAna(h.db, 'caso-teste', ids.at(-1)!, new Request('http://localhost'));
    expect(h.c.agenteAna?.horarioPendente).toBe(HOJE_14);
  });

  it('atendente humano assume: a Anne não responde nem reserva, e a escolha continua gravada para a equipe', async () => {
    const h = criarBanco(conversaInicial());
    await h.turno(['14h', 'Hoje']);
    h.estado.conversa = { ...h.c, agenteAna: { ...h.c.agenteAna, humano: true, controleHumanoEm: new Date().toISOString() }, mensagens: [...h.c.mensagens, { id: 'equipe-1', de: 'escritorio', canal: 'ultramsg', texto: 'Oi! Aqui é a equipe, vou te ajudar.', hora: '11:51', dataHora: new Date().toISOString(), autor: 'Equipe · celular do escritório' }] };
    h.estado.versao++;
    vi.clearAllMocks();
    await h.turno([NOME]);
    expect(mocks.gerar).not.toHaveBeenCalled();
    expect(mocks.reservar).not.toHaveBeenCalled();
    expect(mocks.enviar).not.toHaveBeenCalled();
    expect(h.c.agenteAna?.horarioPendente).toBe(HOJE_14);
  });

  it('logs estruturados do agendamento não levam nome, telefone nem texto do cliente', async () => {
    const logs: string[] = [];
    const spy = vi.spyOn(console, 'log').mockImplementation((...a: unknown[]) => { logs.push(a.map(String).join(' ')); });
    try {
      const h = criarBanco(conversaInicial());
      await h.turno(['14h', 'Hoje']);
      await h.turno([NOME]);
    } finally { spy.mockRestore(); }
    const fluxo = logs.filter(l => l.includes('anne_fluxo_agendamento'));
    expect(fluxo.length).toBeGreaterThanOrEqual(2);
    expect(fluxo.some(l => l.includes('"etapa_depois":"horario_escolhido"'))).toBe(true);
    for (const l of fluxo) { expect(l).not.toContain('Hedléia'); expect(l).not.toContain(TEL); expect(l).not.toContain('Hoje'); }
  });
});

describe('agrupamento no webhook (janela de 4 s, renovada, com limite)', () => {
  const msg = (id: string, texto: string, ms: number, extra: Partial<Mensagem> = {}): Mensagem => ({ id, de: 'cliente', canal: 'ultramsg', texto, hora: '', dataHora: new Date(ms).toISOString(), recebidaEm: new Date(ms).toISOString(), ...extra });
  const t0 = AGORA.getTime();
  const oferta: Mensagem = { id: 'oferta', de: 'escritorio', canal: 'ultramsg', texto: SAUDACAO, hora: '', dataHora: new Date(t0 - 60000).toISOString() };

  it('espera o silêncio, renova com nova mensagem e só a mais nova processa', () => {
    const c1 = { mensagens: [oferta, msg('a', '14h', t0)] };
    expect(decidirAgrupamento(c1, 'ultramsg', 'a', t0 + 1000)).toEqual({ acao: 'esperar', ms: 3000 });
    const c2 = { mensagens: [...c1.mensagens, msg('b', 'Hoje', t0 + 2000)] };
    expect(decidirAgrupamento(c2, 'ultramsg', 'a', t0 + 4000)).toEqual({ acao: 'encerrar', motivo: 'mais_nova' });
    expect(decidirAgrupamento(c2, 'ultramsg', 'b', t0 + 4000)).toEqual({ acao: 'esperar', ms: 2000 });
    expect(decidirAgrupamento(c2, 'ultramsg', 'b', t0 + 6000)).toEqual({ acao: 'processar', mensagemId: 'b', mensagens: 2 });
  });

  it('limite máximo: cliente que não para de escrever é atendido em até 12 s', () => {
    const mensagens = [oferta, ...Array.from({ length: 5 }, (_, i) => msg(`m${i}`, `parte ${i}`, t0 + i * 3000))];
    expect(decidirAgrupamento({ mensagens }, 'ultramsg', 'm4', t0 + 12500)).toEqual({ acao: 'processar', mensagemId: 'm4', mensagens: 5 });
    // Webhook antigo acordando depois do limite assume o turno se nada estiver em andamento...
    expect(decidirAgrupamento({ mensagens }, 'ultramsg', 'm2', t0 + 13000)).toEqual({ acao: 'processar', mensagemId: 'm4', mensagens: 5 });
    // ...e deixa para o mais novo se a Anne já estiver respondendo.
    const andamento = mensagens.map(m => m.id === 'm3' ? { ...m, iaExecucao: { estado: 'executando' as const, tentativas: 1, desde: new Date(t0).toISOString() } } : m);
    expect(decidirAgrupamento({ mensagens: andamento }, 'ultramsg', 'm2', t0 + 13000)).toEqual({ acao: 'encerrar', motivo: 'mais_nova' });
  });

  it('dois webhooks em paralelo com relógio simulado: um espera e processa o turno, o outro sai', async () => {
    let agora = t0;
    const conversa = { mensagens: [oferta, msg('a', '14h', t0)] };
    const dormir = async (ms: number) => { agora += ms; if (agora >= t0 + 1500 && conversa.mensagens.length === 2) conversa.mensagens.push(msg('b', 'Hoje', t0 + 1500)); };
    const [ra, rb] = await Promise.all([
      aguardarAgrupamento({ ler: async () => conversa, canal: 'ultramsg', mensagemId: 'a', agora: () => agora, dormir }),
      (async () => { await Promise.resolve(); return aguardarAgrupamento({ ler: async () => conversa, canal: 'ultramsg', mensagemId: 'b', agora: () => agora, dormir: async ms => { agora += ms; } }); })(),
    ]);
    expect(ra.mensagemId).toBeUndefined();
    expect(ra.motivo).toBe('mais_nova');
    expect(rb).toMatchObject({ mensagemId: 'b', motivo: 'processar', mensagens: 2 });
  });

  it('leitura com falha processa assim mesmo (a mensagem nunca some)', async () => {
    const r = await aguardarAgrupamento({ ler: async () => { throw new Error('rede'); }, canal: 'ultramsg', mensagemId: 'x' });
    expect(r).toMatchObject({ mensagemId: 'x', motivo: 'leitura_falhou' });
  });

  it('janela configurável no servidor; 0 desliga', () => {
    expect(janelaAgrupamento({})).toEqual({ janelaMs: 4000, maximoMs: 12000 });
    expect(janelaAgrupamento({ ANNE_AGRUPAMENTO_MS: '3000' })).toEqual({ janelaMs: 3000, maximoMs: 9000 });
    expect(janelaAgrupamento({ ANNE_AGRUPAMENTO_MS: '0' })).toEqual({ janelaMs: 0, maximoMs: 0 });
    expect(decidirAgrupamento({ mensagens: [oferta, msg('a', '14h', t0)] }, 'ultramsg', 'a', t0, { janelaMs: 0, maximoMs: 0 })).toMatchObject({ acao: 'processar' });
  });
});

describe('turno do cliente (regras puras)', () => {
  const m = (id: string, de: Mensagem['de'], texto: string, iso: string, extra: Partial<Mensagem> = {}): Mensagem => ({ id, de, canal: 'ultramsg', texto, hora: '', dataHora: iso, ...extra });
  it('ordem cronológica mesmo com webhooks fora de ordem; áudio, propaganda e nota do sistema não entram', () => {
    const c = { mensagens: [
      m('o', 'escritorio', 'oferta', '2026-11-30T14:40:00Z'),
      m('b', 'cliente', 'Hoje', '2026-11-30T14:49:03Z'),
      m('a', 'cliente', '14h', '2026-11-30T14:49:00Z'),
      m('s', 'sistema', 'nota interna', '2026-11-30T14:49:04Z'),
      m('au', 'cliente', '', '2026-11-30T14:49:05Z', { tipo: 'audio' }),
      m('pr', 'cliente', 'Promoção imperdível de tráfego pago', '2026-11-30T14:49:06Z', { filtroComercial: { resultado: 'comercial', motivos: [], em: '' } }),
      m('n', 'cliente', NOME, '2026-11-30T14:49:08Z'),
    ] };
    expect(turnoDoCliente(c, 'ultramsg')).toMatchObject({ ids: ['a', 'b', 'n'], texto: `14h\nHoje\n${NOME}` });
    expect(turnoAnteriorDoCliente({ mensagens: [...c.mensagens, m('r', 'escritorio', 'resposta', '2026-11-30T14:50:00Z'), m('x', 'cliente', 'oi', '2026-11-30T14:51:00Z')] }, 'ultramsg', 'x').ids).toEqual(['a', 'b', 'n']);
  });
  it('mensagem sozinha mantém o texto original (comportamento anterior)', () => {
    expect(turnoDoCliente({ mensagens: [m('a', 'cliente', '  14h ', '2026-11-30T14:49:00Z')] }, 'ultramsg').texto).toBe('  14h ');
  });
  it('resposta gravada depois de uma mensagem nova do cliente fica antes dela (a nova continua sem resposta)', () => {
    const base = [m('a', 'cliente', '14h', '2026-11-30T14:49:00Z'), m('b', 'cliente', 'Hoje', '2026-11-30T14:49:30Z')];
    const r = m('r', 'escritorio', 'resposta à primeira', '2026-11-30T14:49:31Z');
    expect(inserirRespostaAna(base, r, 'a').map(x => x.id)).toEqual(['a', 'r', 'b']);
    expect(inserirRespostaAna(base, r, 'b').map(x => x.id)).toEqual(['a', 'b', 'r']);
  });
});

describe('leitura de escolha, nome e estado (regras puras)', () => {
  it('"hoje"/"amanhã", dia + período, recusa e "segunda" como dia da semana', () => {
    expect(escolherHorarioAna(OFERTA, 'Hoje', AGORA)).toBe(HOJE_14);
    expect(escolherHorarioAna(OFERTA, 'amanhã de manhã', AGORA)).toBe(TER_11);
    expect(escolherHorarioAna(OFERTA, 'terça à tarde', AGORA)).toBe(TER_1730);
    expect(escolherHorarioAna(OFERTA, 'Segunda', AGORA)).toBe(HOJE_14);
    expect(escolherHorarioAna(OFERTA, 'a segunda opção', AGORA)).toBe(TER_11);
    expect(escolherHorarioAna(OFERTA, 'hoje não dá', AGORA)).toBeUndefined();
    expect(escolherHorarioAna(OFERTA, 'hoje às 11h', AGORA)).toBeUndefined();
    expect(escolherHorarioAna(OFERTA, 'tem hoje mais tarde?', AGORA)).toBeUndefined();
    expect(escolherHorarioAna(OFERTA, 'outro dia de manhã', AGORA)).toBeUndefined();
  });
  it('turno: todas as partes concordam; correção explícita na última vale; complemento não vira correção', () => {
    expect(escolhaDoTurno(OFERTA, ['14h', 'Hoje'], AGORA)).toBe(HOJE_14);
    expect(escolhaDoTurno(OFERTA, ['14h', 'não, amanhã às 11h'], AGORA)).toBe(TER_11);
    expect(escolhaDoTurno(OFERTA, ['14h', 'prefiro 17h30'], AGORA)).toBe(TER_1730);
    expect(escolhaDoTurno(OFERTA, ['Hoje', '11h'], AGORA)).toBeUndefined();
    expect(escolhaDoTurno(OFERTA, ['11h', 'Hoje'], AGORA)).toBeUndefined();
    expect(escolhaDoTurno(OFERTA, ['É online?', '14h', 'Hoje'], AGORA)).toBe(HOJE_14);
    expect(pedidoEspecificoDoTurno(['Amanhã', '15h'], AGORA)?.iso).toBe('2026-12-01T18:00:00.000Z');
  });
  it('nome inteiro ou em partes, nunca dia/hora', () => {
    const aceitar = (t: string) => validarNome(t);
    expect(nomeDoTurno(['14h', 'Hoje', NOME], aceitar)).toBe(NOME);
    expect(nomeDoTurno(['Hedléia', 'Moraes Olentino'], aceitar)).toBe(NOME);
    expect(nomeDoTurno(['Maria Silva', 'Maria Silva Souza'], aceitar)).toBe('Maria Silva Souza');
    expect(nomeDoTurno(['Hoje', '14h'], aceitar)).toBe('');
  });
  it('respostas que pedem o horário de novo ou afirmam uma escolha são reconhecidas', () => {
    expect(pedeEscolhaDeHorario('Obrigada, Hedléia. Qual das opções já apresentadas fica melhor para você?')).toBe(true);
    expect(pedeEscolhaDeHorario('Claro! A consulta é online. Posso verificar os horários disponíveis para você?')).toBe(true);
    expect(pedeEscolhaDeHorario(PEDIDO_NOME_AGENDA_ANA)).toBe(false);
    expect(afirmaEscolhaDeHorario(RESPOSTA_MODELO_ERRO)).toBe(true);
    expect(afirmaEscolhaDeHorario('A consulta fica online, pelo Google Meet.')).toBe(false);
    expect(semPedidoDeEscolha('Sim, é online! Qual dos horários fica melhor para você?')).toBe('Sim, é online!');
  });
  it('estado do agendamento: etapas, pendências e retrocesso só com motivo permitido', () => {
    const c = conversaInicial();
    expect(estadoAgendamento(c, AGORA)).toMatchObject({ etapa: 'horarios_apresentados', status: 'aguardando_escolha', pendentes: ['horario', 'nome'] });
    const escolhida = registrarFluxoAgendamento({ ...c, agenteAna: { ...c.agenteAna, horarioPendente: HOJE_14, horarioPendenteDesde: AGORA.toISOString() } }, 'escolha', AGORA);
    expect(escolhida.agenteAna?.fluxoAgendamento).toMatchObject({ etapa: 'horario_escolhido', horarioEscolhido: HOJE_14, pendentes: ['nome'], escolhidoEm: AGORA.toISOString() });
    // Depois do horário, a escolha expira sozinha; as outras opções ainda futuras voltam a valer.
    expect(estadoAgendamento(escolhida, new Date('2026-11-30T17:01:00Z'))).toMatchObject({ etapa: 'horarios_apresentados', horariosOferecidos: [TER_11, TER_1730] });
    expect(estadoAgendamento(escolhida, new Date('2026-12-02T12:00:00Z')).etapa).toBe('sem_pedido');
    expect(retrocessoIndevido('horario_escolhido', 'horarios_apresentados', 'nome')).toBe(true);
    expect(retrocessoIndevido('horario_escolhido', 'horarios_apresentados', 'indisponivel')).toBe(false);
    expect(retrocessoIndevido('horario_escolhido', 'agendado', 'reserva')).toBe(false);
    // Sem mudança, nada é regravado.
    expect(registrarFluxoAgendamento(escolhida, 'atualizacao', AGORA)).toBe(escolhida);
  });
});
