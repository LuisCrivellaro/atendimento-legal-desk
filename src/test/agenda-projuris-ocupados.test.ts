// Agenda da Anne (07/12/2026): a Anne oferecia como livres horários ocupados no ProJuris. Causas cobertas aqui:
// ProJuris fora caía no Google Agenda (sem as consultas do ProJuris) ou numa agenda vazia; audiências (tarefas com
// classificação AUDIENCIA) não eram lidas; compromisso sem hora de fim ou de dia inteiro não ocupava horário; resposta
// do modelo com horário inventado saía; consulta provisória que não entrava no ProJuris ficava só no log.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { audienciaDe, audienciasDaResposta, compromissoDe, corpoConsultaAudiencias, intervaloOcupado } from '@/lib/projuris/agenda';
import { definirEsperasTravaAgenda, reservarCompromisso } from '@/lib/projuris/agenda.server';
import { ocupadosAgenda, PRAZO_AUDIENCIAS_MS, sincronizarReservasPendentes } from '@/lib/atendimento/projuris-agenda.server';
import { gerarHorarios } from '@/lib/atendimento/schedule-rules';
import { horariosCitadosAna, horarioNaoVerificadoAna } from '@/lib/atendimento/ana-rules';
import type { Conversa } from '@/lib/mock-data';

const mocks = vi.hoisted(() => ({ chamar: vi.fn(), google: vi.fn(), atualizar: vi.fn() }));
vi.mock('@/lib/projuris/cliente.server', async orig => ({ ...await orig<typeof import('@/lib/projuris/cliente.server')>(), projuris: { chamar: mocks.chamar } }));
vi.mock('@/lib/atendimento/google-calendar.server', () => ({ ocupadosGoogleCalendar: mocks.google, criarEventoMeet: vi.fn(), apagarEventoMeet: vi.fn() }));
vi.mock('@/lib/atendimento/ana.server', () => ({ atualizarConversa: mocks.atualizar }));

definirEsperasTravaAgenda([]);
afterEach(() => { vi.useRealTimers(); vi.clearAllMocks(); });

// Quarta-feira, 09/12/2026, em São Paulo (UTC-3).
const MEIA_NOITE = Date.parse('2026-12-09T03:00:00Z');
const H = (h: number, m = 0) => MEIA_NOITE + (h * 60 + m) * 60000;
const resposta = (itens: unknown[]) => ({ tarefasAgrupadasDataTipoWs: [{ tarefaConsultaWs: itens }] });

describe('período que um compromisso ocupa', () => {
  it('compromisso sem hora de fim ocupa 30 minutos e bloqueia o horário da mesma hora', () => {
    expect(intervaloOcupado({ inicioMs: H(14), fimMs: H(14) })).toEqual({ inicioMs: H(14), fimMs: H(14, 30) });
    const c = compromissoDe({ codigoTarefaEvento: 1, dataInicioCompromisso: H(14) });
    const o = intervaloOcupado(c!);
    const busy = [{ start: new Date(o.inicioMs).toISOString(), end: new Date(o.fimMs).toISOString() }];
    const slots = gerarHorarios(busy, new Date('2026-12-08T12:00:00Z'), 'novo', 100, 2);
    expect(slots).not.toContain(new Date(H(14)).toISOString());
    expect(slots).toContain(new Date(H(14, 30)).toISOString());
  });

  it('compromisso com início e fim continua igual', () => {
    expect(intervaloOcupado({ inicioMs: H(10), fimMs: H(11) })).toEqual({ inicioMs: H(10), fimMs: H(11) });
  });

  it('compromisso de dia inteiro ocupa o dia todo em São Paulo', () => {
    const c = compromissoDe({ codigoTarefaEvento: 2, dataInicioCompromisso: MEIA_NOITE, dataFimCompromisso: MEIA_NOITE, diaTodo: true });
    expect(c?.diaTodo).toBe(true);
    expect(intervaloOcupado(c!)).toEqual({ inicioMs: MEIA_NOITE, fimMs: MEIA_NOITE + 86400000 });
    // Dois dias, com o fim na meia-noite do terceiro: só os dois dias.
    expect(intervaloOcupado({ inicioMs: MEIA_NOITE, fimMs: MEIA_NOITE + 2 * 86400000, diaTodo: true })).toEqual({ inicioMs: MEIA_NOITE, fimMs: MEIA_NOITE + 2 * 86400000 });
    // Início com hora (ex.: 09:00) num compromisso de dia inteiro: o dia inteiro mesmo assim.
    expect(intervaloOcupado({ inicioMs: H(9), fimMs: H(9), diaTodo: true })).toEqual({ inicioMs: MEIA_NOITE, fimMs: MEIA_NOITE + 86400000 });
  });
});

describe('audiências do ProJuris (tarefas com classificação AUDIENCIA)', () => {
  it('lê a hora completa (horaLimite como instante) e ocupa 1 hora', () => {
    expect(audienciaDe({ codigoTarefa: 5, tarefaTipoClassificacao: 'AUDIENCIA', dataLimite: MEIA_NOITE, horaLimite: H(14) })).toEqual({ codigo: 5, inicioMs: H(14), fimMs: H(15), diaTodo: false });
  });

  it('lê horaLimite como milissegundos do dia', () => {
    expect(audienciaDe({ codigoTarefa: 6, tarefaTipoClassificacao: 'AUDIENCIA', dataLimite: MEIA_NOITE, horaLimite: 14 * 3600000 })?.inicioMs).toBe(H(14));
  });

  it('sem hora: ocupa o dia inteiro, nunca inventa horário', () => {
    expect(audienciaDe({ codigoTarefa: 7, tarefaTipoClassificacao: 'AUDIENCIA', dataLimite: MEIA_NOITE })).toEqual({ codigo: 7, inicioMs: MEIA_NOITE, fimMs: MEIA_NOITE + 86400000, diaTodo: true });
  });

  it('audiência lançada como evento usa os campos do compromisso', () => {
    expect(audienciaDe({ codigoTarefaEvento: 8, nomeTarefaTipo: 'Audiência de conciliação', dataInicioCompromisso: H(10), dataFimCompromisso: H(12) })).toEqual({ codigo: 8, inicioMs: H(10), fimMs: H(12), diaTodo: false });
  });

  it('ignora tarefa comum, audiência concluída, inativa e sem data', () => {
    expect(audienciaDe({ codigoTarefa: 9, tarefaTipoClassificacao: 'TAREFA', nomeTarefaTipo: 'Prazo', dataLimite: MEIA_NOITE })).toBeUndefined();
    expect(audienciaDe({ codigoTarefa: 10, tarefaTipoClassificacao: 'AUDIENCIA', dataLimite: MEIA_NOITE, horaLimite: H(14), flagSituacaoConcluida: true })).toBeUndefined();
    expect(audienciaDe({ codigoTarefa: 11, tarefaTipoClassificacao: 'AUDIENCIA', dataLimite: MEIA_NOITE, ativo: false })).toBeUndefined();
    expect(audienciaDe({ codigoTarefa: 12, tarefaTipoClassificacao: 'AUDIENCIA' })).toBeUndefined();
  });

  it('pede só audiências em aberto e conta os itens lidos', () => {
    expect(corpoConsultaAudiencias(1, 2)).toMatchObject({ flagClassificacaoAudiencia: true, flagSituacaoConcluida: false, filtroTarefaCompromisso: 'TAREFA' });
    const lidas = audienciasDaResposta(resposta([{ codigoTarefa: 5, tarefaTipoClassificacao: 'AUDIENCIA', dataLimite: MEIA_NOITE, horaLimite: H(14) }, { codigoTarefa: 9, tarefaTipoClassificacao: 'TAREFA', dataLimite: MEIA_NOITE }]));
    expect(lidas.itens).toBe(2);
    expect(lidas.audiencias.map(a => a.codigo)).toEqual([5]);
  });
});

describe('ocupadosAgenda: leitura da agenda oficial', () => {
  const agora = new Date('2026-12-08T12:00:00Z');

  it('ProJuris fora: devolve null e nunca usa o Google Agenda nem uma agenda vazia', async () => {
    mocks.chamar.mockRejectedValue(Object.assign(new Error('fora'), { tipo: 'tempo' }));
    expect(await ocupadosAgenda({} as never, 'dono', agora, 14)).toBeNull();
    expect(mocks.google).not.toHaveBeenCalled();
  });

  it('soma compromissos (com o mínimo de 30 min) e audiências', async () => {
    mocks.chamar.mockImplementation(async (op: string) => op === 'tarefa.compromissoConsulta'
      ? resposta([{ codigoTarefaEvento: 1, dataInicioCompromisso: H(14) }])
      : resposta([{ codigoTarefa: 5, tarefaTipoClassificacao: 'AUDIENCIA', dataLimite: MEIA_NOITE, horaLimite: H(10) }]));
    expect(await ocupadosAgenda({} as never, 'dono', agora, 14)).toEqual([
      { start: new Date(H(14)).toISOString(), end: new Date(H(14, 30)).toISOString() },
      { start: new Date(H(10)).toISOString(), end: new Date(H(11)).toISOString() },
    ]);
  });

  it('falha só na leitura das audiências: segue com os compromissos', async () => {
    mocks.chamar.mockImplementation(async (op: string) => {
      if (op === 'tarefa.compromissoConsulta') return resposta([{ codigoTarefaEvento: 1, dataInicioCompromisso: H(14), dataFimCompromisso: H(15) }]);
      throw Object.assign(new Error('400'), { tipo: 'requisicao', status: 400 });
    });
    expect(await ocupadosAgenda({} as never, 'dono', agora, 14)).toEqual([{ start: new Date(H(14)).toISOString(), end: new Date(H(15)).toISOString() }]);
  });

  it('audiências demorando: depois do prazo a oferta segue com os compromissos', async () => {
    vi.useFakeTimers();
    mocks.chamar.mockImplementation((op: string) => op === 'tarefa.compromissoConsulta' ? Promise.resolve(resposta([])) : new Promise(() => undefined));
    const lido = ocupadosAgenda({} as never, 'dono', agora, 14);
    await vi.advanceTimersByTimeAsync(PRAZO_AUDIENCIAS_MS);
    expect(await lido).toEqual([]);
  });
});

describe('reserva: compromisso sem hora de fim conta como conflito', () => {
  it('não grava em cima de compromisso que começa na mesma hora', async () => {
    const liberar = { then: (f: () => void) => { f(); return Promise.resolve(); } };
    const db = { rpc: async () => ({ data: true, error: null }), from: () => ({ update: () => ({ eq: () => ({ eq: () => liberar }) }) }) };
    let consultas = 0;
    const cliente = { chamar: async (op: string) => {
      if (op !== 'tarefa.compromissoConsulta') throw new Error('não deveria gravar: ' + op);
      return ++consultas === 1 ? resposta([]) : resposta([{ codigoTarefaEvento: 3, dataInicioCompromisso: H(14) }]);
    } };
    const r = await reservarCompromisso(db as never, 'dono', { titulo: 'Consulta', inicioMs: H(14), fimMs: H(14, 30), codigoExterno: 'manageradv:consulta:c1:1' }, cliente as never);
    expect(r).toMatchObject({ ok: false, motivo: 'conflito' });
  });
});

describe('consulta provisória que não entra no ProJuris', () => {
  it.each(['conversa mexida há pouco', 'conversa parada há mais de 15 dias, achada pelo registro de provisórias'])('conflito vira aviso prioritário para a equipe (antes ficava só no log): %s', async caso => {
    const recente = caso.startsWith('conversa mexida');
    const reserva = { id: 'evento-google', inicio: new Date(H(14)).toISOString(), fim: new Date(H(14, 30)).toISOString(), meetUrl: 'https://meet.google.com/abc-defg-hij', pendenteProjuris: { titulo: 'Consulta', descricao: 'x', codigoExterno: 'manageradv:consulta:c9:1' } };
    let conversa = { id: 'c9', timeline: [], avisosEquipe: [], agenteAna: { reservaCalendar: reserva } } as unknown as Conversa;
    mocks.atualizar.mockImplementation(async (_db: unknown, _id: string, f: (c: Conversa) => Conversa) => { conversa = f(conversa); return conversa; });
    let consultas = 0;
    mocks.chamar.mockImplementation(async (op: string) => {
      if (op !== 'tarefa.compromissoConsulta') throw new Error('não deveria gravar: ' + op);
      return ++consultas === 1 ? resposta([]) : resposta([{ codigoTarefaEvento: 4, dataInicioCompromisso: H(14), dataFimCompromisso: H(15) }]);
    });
    const liberar = { then: (f: () => void) => { f(); return Promise.resolve(); } };
    const db = {
      rpc: async () => ({ data: true, error: null }),
      from: (tabela: string) => tabela === 'casos'
        ? { select: () => ({
          gte: (coluna: string) => { expect(coluna).toBe('updated_at'); return { not: async () => ({ data: recente ? [{ id: 'c9', owner_id: 'dono', dados: conversa }] : [], error: null }) }; },
          in: async (_: string, ids: string[]) => { expect(ids).toEqual(['c9']); return { data: [{ id: 'c9', owner_id: 'dono', dados: conversa }], error: null }; },
        }) }
        : { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { estado: { itens: [{ codigoExterno: 'manageradv:consulta:c9:1', conversaId: 'c9', inicioMs: H(14), fimMs: H(14, 30), criadaEm: 'x' }] } }, error: null }) }) }), update: () => ({ eq: () => ({ eq: () => liberar }) }) },
    };
    expect(await sincronizarReservasPendentes(db as never, new Date(H(10)))).toBe(0);
    expect(conversa.avisosEquipe).toEqual([expect.objectContaining({ id: 'pendencia-projuris:manageradv:consulta:c9:1', tipo: 'projuris', prioridade: true })]);
    expect(conversa.avisosEquipe?.[0]?.texto).toContain('14:00');
  });

  // Caso real (15/12/2026): consulta de 01/12 com o horário ocupado no ProJuris, tentada a cada 5 min por duas semanas.
  it('consulta que já passou há mais de 24 h não é tentada de novo nem segura a trava da agenda; a equipe é avisada uma vez', async () => {
    const reserva = { id: 'evento-google', inicio: new Date(H(14)).toISOString(), fim: new Date(H(14, 30)).toISOString(), pendenteProjuris: { titulo: 'Consulta', descricao: 'x', codigoExterno: 'manageradv:consulta:c9:1' } };
    let conversa = { id: 'c9', timeline: [], avisosEquipe: [], agenteAna: { reservaCalendar: reserva } } as unknown as Conversa;
    mocks.atualizar.mockImplementation(async (_db: unknown, _id: string, f: (c: Conversa) => Conversa) => { conversa = f(conversa); return conversa; });
    const rpc = vi.fn(async () => ({ data: true, error: null }));
    const db = {
      rpc,
      from: (tabela: string) => tabela === 'casos'
        ? { select: () => ({ gte: () => ({ not: async () => ({ data: [{ id: 'c9', owner_id: 'dono', dados: conversa }], error: null }) }) }) }
        : { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) },
    };
    const depois = new Date(H(14, 30) + 24 * 3600000 + 60000);
    expect(await sincronizarReservasPendentes(db as never, depois)).toBe(0);
    expect(await sincronizarReservasPendentes(db as never, depois)).toBe(0);
    expect(mocks.chamar).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
    expect(mocks.atualizar).toHaveBeenCalledTimes(1);
    expect(conversa.avisosEquipe).toEqual([expect.objectContaining({ id: 'pendencia-projuris:manageradv:consulta:c9:1', prioridade: true })]);
    expect(conversa.avisosEquipe?.[0]?.texto).toContain('não tenta mais');
    // O recibo da conversa continua como estava: nada é apagado.
    expect(conversa.agenteAna?.reservaCalendar).toEqual(reserva);
  });
});

describe('horário citado na resposta da Anne', () => {
  it('reconhece os jeitos comuns de escrever horário de consulta', () => {
    expect(horariosCitadosAna('Temos quinta às 10h')).toEqual([600]);
    expect(horariosCitadosAna('pode ser 10h30?')).toEqual([630]);
    expect(horariosCitadosAna('às 14:30')).toEqual([870]);
    expect(horariosCitadosAna('às 2 da tarde')).toEqual([840]);
    expect(horariosCitadosAna('às 10 horas')).toEqual([600]);
  });

  it('ignora horários fora da faixa de consulta (equipe, prazos, 24 horas)', () => {
    expect(horariosCitadosAna('Equipe: segunda a sexta, das 8h às 18h.')).toEqual([]);
    expect(horariosCitadosAna('Atendo 24 horas; retorno em até 48h.')).toEqual([]);
    expect(horariosCitadosAna('Consulta de 30 minutos, online.')).toEqual([]);
  });

  it('aceita só horário conferido pelo servidor, incluindo o fim (início + 30 min)', () => {
    const conferido = new Date(H(16)).toISOString();
    expect(horarioNaoVerificadoAna('Qua, 09/12 · 16h às 16h30 está livre.', [conferido])).toBe(false);
    expect(horarioNaoVerificadoAna('Temos vaga às 10h.', [conferido])).toBe(true);
    expect(horarioNaoVerificadoAna('Temos vaga às 10h.', [undefined])).toBe(true);
    expect(horarioNaoVerificadoAna('Posso verificar os horários para você?', [])).toBe(false);
  });
});
