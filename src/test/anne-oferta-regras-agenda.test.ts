// Oferta de horários sem promessa de retorno e leitura da agenda mais resistente (07/12/2026).
// - trava: as frases proibidas pela Dra. Carolina são reconhecidas; as mensagens legítimas do sistema, não;
// - formato: "Temos horários hoje (segunda-feira, 07/12) às 14h ou amanhã (terça-feira, 08/12) às 10h.";
// - leitura: nova rodada em falha passageira, prazo total, cópia da última leitura boa (até 15 min) e nada de agenda
//   vazia nem de Google Agenda quando o ProJuris falha.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { juntarRespostaAna, pedidoAdvogadaAna, semPromessaAgendaAna, violacaoOfertaAna } from '@/lib/atendimento/oferta-horarios';
import { linhaDoisHorariosAna, mensagemBreveAna, ofertaHorariosAna, PEDIDO_NOME_AGENDA_ANA, perguntaEscolhaHorarioAna, primeiraMensagemAna, TEXTO_ENCAMINHAMENTO_AGENDA_ANA } from '@/lib/atendimento/ana-rules';
import { JANELAS_OFERTA_UTEIS, selecionarOpcoesAmpliadasAna } from '@/lib/atendimento/ana-scheduling';
import { atualizarCopiaAgenda, ID_COPIA_AGENDA, leituraParaCopia, lerCopiaAgenda, ocupadosDaCopia, VALIDADE_COPIA_COMPROMISSOS_MS } from '@/lib/atendimento/copia-agenda';
import { ocupadosAgenda, PRAZO_LEITURA_AGENDA_MS, TEMPO_RESPOSTA_AGENDA_MS } from '@/lib/atendimento/projuris-agenda.server';

const mocks = vi.hoisted(() => ({ chamar: vi.fn(), google: vi.fn() }));
vi.mock('@/lib/projuris/cliente.server', async orig => ({ ...await orig<typeof import('@/lib/projuris/cliente.server')>(), projuris: { chamar: mocks.chamar } }));
vi.mock('@/lib/atendimento/google-calendar.server', () => ({ ocupadosGoogleCalendar: mocks.google, criarEventoMeet: vi.fn(), apagarEventoMeet: vi.fn() }));
afterEach(() => { vi.useRealTimers(); vi.clearAllMocks(); vi.restoreAllMocks(); });

const sp = (dia: string, hora: string) => new Date(`${dia}T${hora}:00-03:00`).toISOString();
// Segunda-feira, 07/12/2026, 10h em São Paulo.
const SEG_10H = new Date('2026-12-07T13:00:00Z');

describe('trava da oferta: frases proibidas', () => {
  const lead = { lead: true, opcoesAbertas: 0 };
  it.each([
    ['Vou confirmar os horários livres na agenda e te retorno por aqui.', 'promessa_retorno'],
    ['Vou confirmar os horários livres na agenda.', 'consulta_narrada'],
    ['Vou verificar a disponibilidade e te retorno.', 'promessa_retorno'],
    ['Vou consultar a agenda.', 'consulta_narrada'],
    ['Assim que tiver os horários, aviso você.', 'promessa_retorno'],
    ['Aguarde enquanto verifico a disponibilidade.', 'consulta_narrada'],
    ['Vou verificar com a Dra. Carolina.', 'consulta_narrada'],
    ['Qual horário seria melhor para você?', 'pergunta_sem_opcoes'],
    ['Posso verificar os horários disponíveis para você?', 'consulta_narrada'],
    ['Olá!\n\nSeja bem vindo (a)😊\nEquipe CS Advocacia \nwww.carolinasantos.com.br\n\nVou te ajudar!\nNossa primeira consulta é on-line e gratuita.\n\nVou confirmar os horários livres na agenda e te retorno por aqui.', 'promessa_retorno'],
  ])('"%s"', (texto, esperado) => {
    expect(violacaoOfertaAna(texto, lead)).toBe(esperado);
  });

  it('promessa de retorno vale mesmo com horário na mensagem; narração e pergunta, não', () => {
    expect(violacaoOfertaAna('Temos hoje às 14h. Se não der, vou verificar outros horários e te retorno.', lead)).toBe('promessa_retorno');
    expect(violacaoOfertaAna('Vou verificar: temos hoje às 14h ou às 17h. Qual horário fica melhor?', lead)).toBeUndefined();
  });

  it('"Posso verificar os horários?" só conta para cliente novo (nos outros casos é a licença de sempre)', () => {
    expect(violacaoOfertaAna('Posso verificar os horários disponíveis para você?', { lead: false, opcoesAbertas: 0 })).toBeUndefined();
  });

  it('pergunta pelo horário com oferta ainda aberta é legítima', () => {
    expect(violacaoOfertaAna('Qual horário seria melhor para você?', { lead: true, opcoesAbertas: 2 })).toBeUndefined();
  });

  it('mensagens do sistema e de outros assuntos não são barradas', () => {
    const oferta = [sp('2026-12-07', '14:00'), sp('2026-12-08', '10:00')];
    for (const texto of [
      primeiraMensagemAna(oferta, SEG_10H),
      ofertaHorariosAna([sp('2026-12-08', '10:00')], SEG_10H),
      TEXTO_ENCAMINHAMENTO_AGENDA_ANA,
      PEDIDO_NOME_AGENDA_ANA,
      perguntaEscolhaHorarioAna(oferta, SEG_10H),
      'Quem confere se o documento atende é a equipe. Vou pedir para olharem e te retornam por aqui.',
      'Vou consultar as informações do seu processo e te retorno em seguida.',
      'Claro! Já passei sua conversa para a equipe.\nAlguém responsável te responde por aqui ainda hoje.',
      'Você já tem uma consulta marcada para Quarta-feira, 09/12, às 10h. Deseja remarcar ou cancelar esse agendamento?',
      'Não encontrei novas opções livres nesse período nos próximos 30 dias úteis. Quer que a equipe entre em contato com você?',
    ]) expect(violacaoOfertaAna(texto, { lead: true, opcoesAbertas: 0 }), texto).toBeUndefined();
  });

  it('tira só as frases barradas e junta com os horários reais', () => {
    const resto = semPromessaAgendaAna('Claro! A consulta é on-line e gratuita. Vou confirmar os horários livres na agenda e te retorno por aqui. Qual horário seria melhor para você?', true);
    expect(resto).toBe('Claro!\nA consulta é on-line e gratuita.');
    expect(juntarRespostaAna(resto, 'Temos horários hoje.')).toBe('Claro!\nA consulta é on-line e gratuita.\n\nTemos horários hoje.');
    expect(juntarRespostaAna('', TEXTO_ENCAMINHAMENTO_AGENDA_ANA)).toBe(TEXTO_ENCAMINHAMENTO_AGENDA_ANA);
  });

  it('"falar com advogada" é pedido de consulta; pessoa, atendente ou equipe continua indo para a equipe', () => {
    expect(pedidoAdvogadaAna('Preciso falar com uma advogada.')).toBe(true);
    expect(pedidoAdvogadaAna('Quero conversar com a Dra. Carolina')).toBe(true);
    expect(pedidoAdvogadaAna('Quero falar com uma pessoa')).toBe(false);
    expect(pedidoAdvogadaAna('Quero falar com alguém da equipe')).toBe(false);
    expect(pedidoAdvogadaAna('Gostaria de agendar uma consulta.')).toBe(false);
  });
});

describe('formato da oferta (modelo de 07/12/2026)', () => {
  it('hoje e amanhã, um horário em cada dia', () => {
    expect(linhaDoisHorariosAna([sp('2026-12-07', '14:00'), sp('2026-12-08', '10:00')], SEG_10H)).toBe('Temos horários hoje (segunda-feira, 07/12) às 14h ou amanhã (terça-feira, 08/12) às 10h');
    expect(ofertaHorariosAna([sp('2026-12-07', '14:00'), sp('2026-12-08', '10:00')], SEG_10H)).toBe('Temos horários hoje (segunda-feira, 07/12) às 14h ou amanhã (terça-feira, 08/12) às 10h.\n\nO que fica melhor para você?');
  });
  it('um horário só', () => {
    expect(ofertaHorariosAna([sp('2026-12-08', '10:00')], SEG_10H)).toBe('Temos horário amanhã (terça-feira, 08/12) às 10h.\n\nEsse horário fica bom para você?');
  });
  it('"Dra." não quebra a frase na mensagem curta', () => {
    expect(mensagemBreveAna('Nossa consulta inicial com a Dra. Carolina é online e gratuita. Tudo bem?')).toBe('Nossa consulta inicial com a Dra. Carolina é online e gratuita.\nTudo bem?');
  });
});

describe('janela ampliada da oferta', () => {
  const agora = SEG_10H;
  it('sem horário nos próximos 15 dias úteis: procura em 30', () => {
    const busy = [{ start: agora.toISOString(), end: sp('2027-01-11', '00:00') }];
    const r = selecionarOpcoesAmpliadasAna(busy, agora, 'novo');
    expect(r.slots.length).toBeGreaterThan(0);
    expect(r.diasUteis).toBe(30);
    expect(r.slots.every(s => s >= sp('2027-01-11', '00:00'))).toBe(true);
  });
  it('sempre 2 opções: um horário só em 15 dias úteis amplia a janela até achar o segundo', () => {
    const livre = sp('2026-12-09', '10:00');
    const busy = [
      { start: agora.toISOString(), end: livre },
      { start: new Date(Date.parse(livre) + 1800000).toISOString(), end: sp('2027-01-11', '00:00') },
    ];
    const r = selecionarOpcoesAmpliadasAna(busy, agora, 'novo');
    expect(r.slots).toHaveLength(2);
    expect(r.diasUteis).toBe(30);
    expect(r.slots[0]).toBe(livre);
  });
  it('agenda cheia em toda a janela: nenhum horário (quem chama passa para a equipe)', () => {
    const r = selecionarOpcoesAmpliadasAna([{ start: agora.toISOString(), end: new Date(agora.getTime() + 200 * 86400000).toISOString() }], agora, 'novo');
    expect(r.slots).toEqual([]);
    expect(r.diasUteis).toBe(JANELAS_OFERTA_UTEIS.at(-1));
  });
});

describe('cópia da última leitura da agenda (regras puras)', () => {
  const lida = new Date('2026-12-07T13:00:00Z');
  const p = (h: string, fim: string) => ({ inicioMs: Date.parse(sp('2026-12-08', h)), fimMs: Date.parse(sp('2026-12-08', fim)) });
  const copia = atualizarCopiaAgenda(undefined, { compromissos: leituraParaCopia(lida, lida.getTime() + 30 * 86400000, [p('14:00', '15:00'), { inicioMs: 0, fimMs: 1000 }]) });

  it('guarda só períodos (sem título, nome ou telefone) e descarta os que já terminaram', () => {
    expect(copia.compromissos?.periodos).toEqual([p('14:00', '15:00')]);
    expect(Object.keys(copia.compromissos?.periodos[0] ?? {})).toEqual(['inicioMs', 'fimMs']);
    expect(lerCopiaAgenda(JSON.parse(JSON.stringify(copia)))).toEqual(copia);
    expect(lerCopiaAgenda({ versao: 2 })).toBeUndefined();
    expect(lerCopiaAgenda({ versao: 1, compromissos: { lidaEm: 'x', ateMs: 1, periodos: [] } })).toBeUndefined();
  });

  it('vale por até 15 minutos; mais velha (ou lida "no futuro") não serve', () => {
    const ini = lida.getTime(), fim = ini + 14 * 86400000;
    expect(ocupadosDaCopia(copia, new Date(ini + VALIDADE_COPIA_COMPROMISSOS_MS), ini, fim)?.periodos).toEqual([{ start: sp('2026-12-08', '14:00'), end: sp('2026-12-08', '15:00') }]);
    expect(ocupadosDaCopia(copia, new Date(ini + VALIDADE_COPIA_COMPROMISSOS_MS + 1), ini, fim)).toBeUndefined();
    expect(ocupadosDaCopia(copia, new Date(ini - 5 * 60000), ini, fim)).toBeUndefined();
    expect(ocupadosDaCopia(undefined, lida, ini, fim)).toBeUndefined();
  });

  it('trecho da janela além do que a cópia cobre conta como ocupado (nada oferecido sem leitura)', () => {
    const curta = atualizarCopiaAgenda(undefined, { compromissos: leituraParaCopia(lida, lida.getTime() + 86400000, []) });
    const fim = lida.getTime() + 14 * 86400000;
    expect(ocupadosDaCopia(curta, lida, lida.getTime(), fim)?.periodos).toEqual([{ start: new Date(lida.getTime() + 86400000).toISOString(), end: new Date(fim).toISOString() }]);
  });

  it('audiências entram só se a leitura delas tiver até 2 horas', () => {
    const comAud = atualizarCopiaAgenda(copia, { audiencias: leituraParaCopia(lida, lida.getTime() + 30 * 86400000, [p('16:00', '17:00')]) });
    const ini = lida.getTime(), fim = ini + 14 * 86400000;
    expect(ocupadosDaCopia(comAud, new Date(ini + 60000), ini, fim)?.periodos).toHaveLength(2);
    const audVelha = { ...comAud, audiencias: { ...comAud.audiencias!, lidaEm: new Date(ini - 3 * 3600000).toISOString() } };
    expect(ocupadosDaCopia(audVelha, new Date(ini + 60000), ini, fim)).toMatchObject({ audiencias: false, periodos: [{ start: sp('2026-12-08', '14:00'), end: sp('2026-12-08', '15:00') }] });
  });
});

describe('ocupadosAgenda: nova rodada, prazo e cópia', () => {
  const resposta = (itens: unknown[]) => ({ tarefasAgrupadasDataTipoWs: [{ tarefaConsultaWs: itens }] });
  const H = (h: number) => Date.parse(sp('2026-12-08', `${String(h).padStart(2, '0')}:00`));
  const compromisso = { codigoTarefaEvento: 1, dataInicioCompromisso: H(14), dataFimCompromisso: H(15), nomeCliente: 'Maria Exemplo' };
  function banco(estadoInicial?: unknown) {
    let estado = estadoInicial;
    const db = { from: (tabela: string) => {
      if (tabela !== 'ana_monitoramento') throw new Error(`tabela inesperada: ${tabela}`);
      return {
        select: () => ({ eq: (_c: string, id: string) => ({ maybeSingle: async () => ({ data: id === ID_COPIA_AGENDA && estado !== undefined ? { estado } : null, error: null }) }) }),
        upsert: async (linha: { id: string; estado: unknown }) => { if (linha.id === ID_COPIA_AGENDA) estado = linha.estado; return { error: null }; },
      };
    } };
    return { db: db as never, get estado() { return estado; } };
  }
  const chamadasCompromissos = () => mocks.chamar.mock.calls.filter(c => c[0] === 'tarefa.compromissoConsulta').length;

  it('falha passageira (ProJuris fora): nova rodada e leitura boa', async () => {
    vi.useFakeTimers(); vi.setSystemTime(SEG_10H);
    const aviso = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    let n = 0;
    mocks.chamar.mockImplementation(async (op: string) => {
      if (op !== 'tarefa.compromissoConsulta') return resposta([]);
      if (++n === 1) throw Object.assign(new Error('503'), { tipo: 'indisponivel', status: 503 });
      return resposta([compromisso]);
    });
    const b = banco();
    const lido = ocupadosAgenda(b.db, 'dono', SEG_10H, 14);
    await vi.advanceTimersByTimeAsync(1500);
    expect(await lido).toEqual([{ start: new Date(H(14)).toISOString(), end: new Date(H(15)).toISOString() }]);
    expect(chamadasCompromissos()).toBe(2);
    expect(aviso.mock.calls.some(c => String(c[0]).includes('anne_agenda_nova_tentativa'))).toBe(true);
  });

  it('falha que não passa sozinha (autenticação): sem nova rodada; sem cópia, null', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mocks.chamar.mockImplementation(async (op: string) => { if (op === 'tarefa.compromissoConsulta') throw Object.assign(new Error('401'), { tipo: 'autenticacao', status: 401 }); return resposta([]); });
    expect(await ocupadosAgenda(banco().db, 'dono', SEG_10H, 14)).toBeNull();
    expect(chamadasCompromissos()).toBe(1);
    expect(mocks.google).not.toHaveBeenCalled();
  });

  it('ProJuris sem resposta: o prazo total encerra a leitura', async () => {
    vi.useFakeTimers(); vi.setSystemTime(SEG_10H);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mocks.chamar.mockImplementation((op: string) => op === 'tarefa.compromissoConsulta' ? new Promise(() => undefined) : Promise.resolve(resposta([])));
    const lido = ocupadosAgenda(banco().db, 'dono', SEG_10H, 14, { prazoMs: 1000 });
    await vi.advanceTimersByTimeAsync(1000);
    expect(await lido).toBeNull();
  });

  it('leitura boa grava a cópia só com os horários', async () => {
    vi.useFakeTimers(); vi.setSystemTime(SEG_10H);
    mocks.chamar.mockImplementation(async (op: string) => op === 'tarefa.compromissoConsulta' ? resposta([compromisso]) : resposta([]));
    const b = banco();
    await ocupadosAgenda(b.db, 'dono', SEG_10H, 14);
    const copia = lerCopiaAgenda(b.estado);
    expect(copia?.compromissos?.periodos).toEqual([{ inicioMs: H(14), fimMs: H(15) }]);
    expect(copia?.compromissos?.lidaEm).toBe(SEG_10H.toISOString());
    expect(copia?.audiencias).toBeDefined();
    expect(JSON.stringify(b.estado)).not.toContain('Maria');
  });

  it('a leitura dos compromissos espera até 30 s pela resposta (não os 15 s padrão), com uma nova tentativa do cliente', async () => {
    vi.useFakeTimers(); vi.setSystemTime(SEG_10H);
    mocks.chamar.mockImplementation(async (op: string) => op === 'tarefa.compromissoConsulta' ? resposta([compromisso]) : resposta([]));
    await ocupadosAgenda(banco().db, 'dono', SEG_10H, 14);
    const chamada = mocks.chamar.mock.calls.find(c => c[0] === 'tarefa.compromissoConsulta');
    expect(chamada?.[1]).toMatchObject({ timeoutMs: TEMPO_RESPOSTA_AGENDA_MS, tentativas: 2 });
    expect(TEMPO_RESPOSTA_AGENDA_MS).toBeGreaterThan(15000);
    expect(PRAZO_LEITURA_AGENDA_MS).toBeGreaterThan(TEMPO_RESPOSTA_AGENDA_MS);
  });

  it('agenda de reserva da Anne: sem leitura nem cópia recente, cópia antiga + Google; só com a porta ligada', async () => {
    vi.useFakeTimers(); vi.setSystemTime(SEG_10H);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    mocks.chamar.mockImplementation(async (op: string) => { if (op === 'tarefa.compromissoConsulta') throw Object.assign(new Error('401'), { tipo: 'autenticacao' }); return resposta([]); });
    const tresHoras = atualizarCopiaAgenda(undefined, { compromissos: leituraParaCopia(new Date(SEG_10H.getTime() - 3 * 3600000), SEG_10H.getTime() + 75 * 86400000, [{ inicioMs: H(14), fimMs: H(15) }]) });
    const google = [{ start: new Date(H(16)).toISOString(), end: new Date(H(17)).toISOString() }];
    const fontes: unknown[] = [];
    const lido = await ocupadosAgenda(banco(tresHoras).db, 'dono', SEG_10H, 14, { ocupadosGoogle: async () => google, fonteReserva: f => fontes.push(f) });
    expect(lido).toEqual([{ start: new Date(H(14)).toISOString(), end: new Date(H(15)).toISOString() }, ...google]);
    expect(fontes).toEqual([{ copiaIdadeMin: 180, google: true }]);
    // Telas da equipe e demais usos (sem a porta): continua null, como antes.
    expect(await ocupadosAgenda(banco(tresHoras).db, 'dono', SEG_10H, 14, { ocupadosGoogle: async () => google })).toBeNull();
  });

  it('agenda de reserva: só o Google responde; nada responde: null e nenhuma fonte informada', async () => {
    vi.useFakeTimers(); vi.setSystemTime(SEG_10H);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    mocks.chamar.mockImplementation(async (op: string) => { if (op === 'tarefa.compromissoConsulta') throw Object.assign(new Error('401'), { tipo: 'autenticacao' }); return resposta([]); });
    const google = [{ start: new Date(H(16)).toISOString(), end: new Date(H(17)).toISOString() }];
    const fontes: unknown[] = [];
    expect(await ocupadosAgenda(banco().db, 'dono', SEG_10H, 14, { ocupadosGoogle: async () => google, fonteReserva: f => fontes.push(f) })).toEqual(google);
    expect(fontes).toEqual([{ copiaIdadeMin: null, google: true }]);
    const velha = atualizarCopiaAgenda(undefined, { compromissos: leituraParaCopia(new Date(SEG_10H.getTime() - 8 * 86400000), SEG_10H.getTime() + 75 * 86400000, []) });
    expect(await ocupadosAgenda(banco(velha).db, 'dono', SEG_10H, 14, { ocupadosGoogle: async () => null, fonteReserva: f => fontes.push(f) })).toBeNull();
    expect(fontes).toHaveLength(1);
  });

  it('ProJuris fora com cópia de 5 minutos: usa a cópia; com cópia de 20 minutos: null', async () => {
    vi.useFakeTimers(); vi.setSystemTime(SEG_10H);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mocks.chamar.mockImplementation(async (op: string) => { if (op === 'tarefa.compromissoConsulta') throw Object.assign(new Error('401'), { tipo: 'autenticacao' }); return resposta([]); });
    const recente = atualizarCopiaAgenda(undefined, { compromissos: leituraParaCopia(new Date(SEG_10H.getTime() - 5 * 60000), SEG_10H.getTime() + 75 * 86400000, [{ inicioMs: H(14), fimMs: H(15) }]) });
    expect(await ocupadosAgenda(banco(recente).db, 'dono', SEG_10H, 14)).toEqual([{ start: new Date(H(14)).toISOString(), end: new Date(H(15)).toISOString() }]);
    const velha = atualizarCopiaAgenda(undefined, { compromissos: leituraParaCopia(new Date(SEG_10H.getTime() - 20 * 60000), SEG_10H.getTime() + 75 * 86400000, [{ inicioMs: H(14), fimMs: H(15) }]) });
    expect(await ocupadosAgenda(banco(velha).db, 'dono', SEG_10H, 14)).toBeNull();
    expect(mocks.google).not.toHaveBeenCalled();
  });
});
