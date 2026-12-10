import { describe, expect, it } from 'vitest';
import {
  consultaVigente,
  decidirComConsultaAgendada,
  lerMensagemComConsulta,
  linkEntregavel,
  mensagemEquipeConsultaAgendada,
  normalizarConsulta,
  perguntaRemarcarCancelar,
  quandoConsulta,
} from '@/lib/atendimento/intencao-consulta-agendada';
import { decidirAlteracaoConsulta } from '@/lib/atendimento/appointment-management';
import { respostaConfirmacao40 } from '@/lib/atendimento/confirmacao-consulta';

// Caso real de 10/12/2026: consulta quinta-feira, 10/12, às 15h30 (São Paulo); mensagem de manhã.
const INICIO = '2026-12-10T18:30:00.000Z';
const AGORA = new Date('2026-12-10T12:00:00.000Z');
const LINK = 'https://meet.google.com/abc-defg-hij';
const decidir = (textos: string | string[], extra: { link?: string; nome?: string } = {}) =>
  decidirComConsultaAgendada({ textos: Array.isArray(textos) ? textos : [textos], inicio: INICIO, link: extra.link, primeiroNome: extra.nome, agora: AGORA });

const TEXTO_EQUIPE_NATALLY = 'Claro, Natally! 😊\n\nVou encaminhar seu atendimento para a equipe da Dra. Carolina, que dará continuidade por aqui.\n\nEquipe CS LAWYERS\nwww.carolinasantos.com.br';
const TEXTO_EQUIPE_SEM_NOME = 'Claro! 😊\n\nVou encaminhar seu atendimento para a equipe da Dra. Carolina, que dará continuidade por aqui.\n\nEquipe CS LAWYERS\nwww.carolinasantos.com.br';

describe('texto fixo da passagem para a equipe', () => {
  it('é o texto aprovado, com e sem nome', () => {
    expect(mensagemEquipeConsultaAgendada('Natally')).toBe(TEXTO_EQUIPE_NATALLY);
    expect(mensagemEquipeConsultaAgendada()).toBe(TEXTO_EQUIPE_SEM_NOME);
    expect(mensagemEquipeConsultaAgendada('  ')).toBe(TEXTO_EQUIPE_SEM_NOME);
  });
});

describe('caso real: "Posso tirar uma dúvida ??" com consulta marcada', () => {
  it('vai para a equipe com o texto fixo, sem perguntar remarcar ou cancelar', () => {
    const d = decidir('Posso tirar uma dúvida ??', { nome: 'Natally' });
    expect(d.fluxo).toBe('equipe');
    expect(d.resposta).toBe(TEXTO_EQUIPE_NATALLY);
    expect(perguntaRemarcarCancelar(d.resposta ?? '')).toBe(false);
  });
  it('a regra antiga não transforma mais a pergunta em pedido de alteração', () => {
    expect(decidirAlteracaoConsulta('Posso tirar uma dúvida ??', true)).toBeUndefined();
  });
});

describe('tabela obrigatória (cliente com consulta marcada)', () => {
  const equipe = ['Posso tirar uma dúvida?', 'Queria perguntar uma coisa', 'Tenho uma dúvida sobre meu processo', 'Posso falar com a doutora?', 'Preciso de ajuda', 'Minha dúvida é sobre pensão', 'Não quero cancelar, só tirar uma dúvida'];
  it.each(equipe)('"%s" → equipe', texto => {
    const d = decidir(texto, { nome: 'Natally' });
    expect(d.fluxo).toBe('equipe');
    expect(d.resposta).toBe(TEXTO_EQUIPE_NATALLY);
  });
  it('"Qual é o horário da minha consulta?" → informa o horário conferido', () => {
    const d = decidir('Qual é o horário da minha consulta?');
    expect(d.fluxo).toBe('dados');
    expect(d.resposta).toBe('Sua consulta com a Dra. Carolina está marcada para hoje, quinta-feira, 10/12, às 15h30.');
  });
  it('"Pode me mandar o link?" → informa o link conferido', () => {
    const d = decidir('Pode me mandar o link?', { link: LINK });
    expect(d.fluxo).toBe('dados');
    expect(d.resposta).toBe(`Segue o link da sua consulta com a Dra. Carolina, marcada para hoje, quinta-feira, 10/12, às 15h30:\n${LINK}`);
  });
  it('"Pode me mandar o link?" sem link entregável → equipe, sem inventar link', () => {
    const d = decidir('Pode me mandar o link?', { nome: 'Natally' });
    expect(d.fluxo).toBe('equipe');
    expect(d.motivoEquipe).toBe('sem_link');
    expect(d.resposta).toBe(TEXTO_EQUIPE_NATALLY);
  });
  it('"Quero remarcar minha consulta" → remarcação', () => {
    expect(decidir('Quero remarcar minha consulta').fluxo).toBe('remarcar');
  });
  it('"Preciso cancelar minha consulta" → cancelamento', () => {
    expect(decidir('Preciso cancelar minha consulta').fluxo).toBe('cancelar');
  });
  it('"Obrigada" → resposta de contexto, sem pergunta de alteração', () => {
    const d = decidir('Obrigada');
    expect(d.fluxo).toBe('cortesia');
    expect(d.resposta).toBe('Por nada! 😊 Sua consulta com a Dra. Carolina continua marcada para hoje, quinta-feira, 10/12, às 15h30.');
  });
  it('"Até mais tarde" → resposta de contexto', () => {
    const d = decidir('Até mais tarde');
    expect(d.fluxo).toBe('cortesia');
    expect(d.resposta).toBe('Até lá! 😊 Sua consulta com a Dra. Carolina continua marcada para hoje, quinta-feira, 10/12, às 15h30.');
  });
});

describe('outras formas de escrever a mesma dúvida', () => {
  const equipe = [
    'posso tirar uma duvida', 'POSSO TIRAR UMA DÚVIDA???', 'posso tira uma duvda?', 'tenho uma dvd', 'tenho uma duvidinha',
    'Oi, tudo bem? Tenho uma pergunta', 'queria saber uma coisa', 'Gostaria de uma informação', 'preciso de uma orientação',
    'vc pode me ajudar?', 'me ajuda pfv', 'quero falar com a dra', 'Posso falar com alguém da equipe?', 'pode me ligar?',
    'esqueci de perguntar uma coisa na hora', 'tenho uma pergunta sobre o processo', 'uma dúvida: preciso levar documento?',
    'Como funciona a consulta?', 'preciso levar algum documento?', 'quanto custa a consulta?', 'Dúviiiida rápida',
    'é sobre pensão', 'tenho dúvida sobre a guarda do meu filho', 'queria entender melhor uma coisa',
    'nao quero remarcar nem cancelar, quero só tirar uma dúvida', 'não é para cancelar, eu só queria perguntar uma coisa',
  ];
  it.each(equipe)('"%s" → equipe', texto => {
    expect(decidir(texto).fluxo).toBe('equipe');
  });
  it('turno em pedaços: "Oi" + "posso" + "tirar uma dúvida" é um pedido só', () => {
    expect(decidir(['Oi', 'posso', 'tirar uma dúvida']).fluxo).toBe('equipe');
  });
  it('turno em pedaços: "Doutora" + "queria perguntar" + "uma coisa"', () => {
    expect(decidir(['Doutora', 'queria perguntar', 'uma coisa']).fluxo).toBe('equipe');
  });
  it('erro comum de digitação na palavra-chave é corrigido; palavra comum perto dela não', () => {
    expect(normalizarConsulta('tenho uma duvdia')).toContain('duvida');
    expect(normalizarConsulta('pergunat rapida')).toContain('pergunta');
    expect(normalizarConsulta('eu duvido')).toContain('duvido');
  });
});

describe('várias intenções na mesma mensagem', () => {
  it('horário + dúvida → os dados conferidos e a passagem para a equipe', () => {
    const d = decidir('Que horas é a consulta? E tenho uma dúvida', { nome: 'Natally' });
    expect(d.fluxo).toBe('equipe');
    expect(d.resposta).toBe(`Sua consulta com a Dra. Carolina está marcada para hoje, quinta-feira, 10/12, às 15h30.\n\n${TEXTO_EQUIPE_NATALLY}`);
  });
  it('link + dúvida → link e a passagem para a equipe', () => {
    const d = decidir('me manda o link? e queria tirar uma dúvida', { link: LINK, nome: 'Natally' });
    expect(d.fluxo).toBe('equipe');
    expect(d.resposta).toContain(LINK);
    expect(d.resposta?.endsWith(TEXTO_EQUIPE_NATALLY)).toBe(true);
  });
  it('remarcar + dúvida → remarcação primeiro, e a equipe é avisada da dúvida', () => {
    const d = decidir('quero remarcar e também tenho uma dúvida');
    expect(d.fluxo).toBe('remarcar');
    expect(d.avisoDuvida).toBe(true);
  });
  it('cancelar + pergunta → cancelamento com confirmação, e aviso da dúvida', () => {
    const d = decidir('preciso cancelar a consulta, mas tenho uma pergunta');
    expect(d.fluxo).toBe('cancelar');
    expect(d.avisoDuvida).toBe(true);
  });
  it('remarcar e cancelar juntos → fluxo de alteração existente', () => {
    expect(decidir('não sei se remarco ou cancelo, quero cancelar ou remarcar').fluxo).toBe('alteracao');
  });
});

describe('negativas e pedidos de manter', () => {
  it('"não quero cancelar" sozinho → mantém, sem perguntar nada', () => {
    const d = decidir('não quero cancelar');
    expect(d.fluxo).toBe('manter');
    expect(d.resposta).toBe('Combinado, sua consulta continua marcada para hoje, quinta-feira, 10/12, às 15h30.');
  });
  it('"pode manter" → mantém', () => {
    expect(decidir('pode manter a consulta').fluxo).toBe('manter');
  });
  it('"não tenho dúvida, obrigada" não é dúvida', () => {
    expect(decidir('não tenho dúvida, obrigada').fluxo).toBe('cortesia');
  });
  it('"não vou conseguir ir" segue o fluxo de alteração (o cliente pediu)', () => {
    expect(decidir('não vou conseguir ir').fluxo).toBe('alteracao');
  });
  it('"não vou poder ir, quero remarcar" → remarcação', () => {
    expect(decidir('não vou poder ir, quero remarcar').fluxo).toBe('remarcar');
  });
  it('"vou atrasar uns 10 minutos" segue o fluxo de sempre (a confirmação de 40 min não muda)', () => {
    expect(decidir('vou atrasar uns 10 minutos').fluxo).toBe('alteracao');
  });
});

describe('o que nunca é dúvida para a equipe', () => {
  it.each(['ok', 'Ok, obrigada', 'Combinado', 'perfeito', '👍', 'sim, estarei aí'])('"%s" → cortesia', texto => {
    expect(decidir(texto).fluxo).toBe('cortesia');
  });
  it.each(['Oi', 'Bom dia', 'Boa tarde, doutora'])('"%s" → segue o atendimento normal', texto => {
    expect(decidir(texto).fluxo).toBe('seguir');
  });
  it('"quero agendar uma consulta" de quem já tem consulta → informa a consulta marcada', () => {
    const d = decidir('quero agendar uma consulta');
    expect(d.fluxo).toBe('dados');
    expect(d.resposta).toBe('Sua consulta com a Dra. Carolina já está marcada para hoje, quinta-feira, 10/12, às 15h30.');
  });
  it.each(['quero marcar outra consulta para minha mãe', 'queria agendar mais uma consulta, é outro assunto'])('"%s" → equipe (nunca uma segunda consulta pela Anne)', texto => {
    const d = decidir(texto);
    expect(d.fluxo).toBe('equipe');
    expect(d.motivoEquipe).toBe('nova_consulta');
  });
  it('"a consulta é hoje né?" → informa o horário', () => {
    expect(decidir('a consulta é hoje né?').fluxo).toBe('dados');
  });
  it('"esqueci o horário" → informa o horário', () => {
    expect(decidir('esqueci o horário').fluxo).toBe('dados');
  });
  it('"não consigo entrar no link" → equipe (problema de acesso)', () => {
    expect(decidir('não consigo entrar no link', { link: LINK }).fluxo).toBe('equipe');
  });
});

describe('leitura', () => {
  it('nenhuma leitura de dúvida vira pedido de alteração', () => {
    for (const t of ['Posso tirar uma dúvida ??', 'Como funciona?', 'posso perguntar uma coisa?', 'Não quero cancelar, só tirar uma dúvida']) {
      const l = lerMensagemComConsulta([t]);
      expect(l.cancelar || l.remarcar, t).toBe(false);
    }
  });
});

describe('consulta vigente, link e data', () => {
  const base = { consultaAgendada: INICIO, agenteAna: { reservaCalendar: { inicio: INICIO, fim: '2026-12-10T19:00:00.000Z', eventId: 'e1', meetUrl: LINK } } } as never;
  it('consulta marcada e ainda por vir vale; depois de terminada, não', () => {
    expect(consultaVigente(base, AGORA)).toBe(true);
    expect(consultaVigente(base, new Date('2026-12-10T19:30:00.000Z'))).toBe(false);
    expect(consultaVigente({ consultaAgendada: undefined, agenteAna: {} } as never, AGORA)).toBe(false);
  });
  it('consulta cancelada não vale', () => {
    expect(consultaVigente({ consultaAgendada: INICIO, agenteAna: { situacaoConsulta: { estado: 'cancelada', inicio: INICIO, em: AGORA.toISOString() } } } as never, AGORA)).toBe(false);
  });
  it('link só do recibo da mesma consulta e no formato do Meet', () => {
    expect(linkEntregavel(base)).toBe(LINK);
    expect(linkEntregavel({ consultaAgendada: INICIO, agenteAna: { reservaCalendar: { inicio: '2026-12-11T18:30:00.000Z', meetUrl: LINK } } } as never)).toBeUndefined();
    expect(linkEntregavel({ consultaAgendada: INICIO, agenteAna: { reservaCalendar: { inicio: INICIO, meetUrl: 'https://exemplo.com/x' } } } as never)).toBeUndefined();
  });
  it('data com hoje/amanhã', () => {
    expect(quandoConsulta(INICIO, AGORA)).toBe('hoje, quinta-feira, 10/12, às 15h30');
    expect(quandoConsulta(INICIO, new Date('2026-12-09T12:00:00.000Z'))).toBe('amanhã, quinta-feira, 10/12, às 15h30');
    expect(quandoConsulta(INICIO, new Date('2026-12-01T12:00:00.000Z'))).toBe('quinta-feira, 10/12, às 15h30');
  });
});

describe('trava da resposta', () => {
  it.each([
    'Você já tem uma consulta marcada para Quinta-feira, 10/12, às 15h30. Deseja remarcar ou cancelar esse agendamento?',
    'Você quer remarcar ou cancelar?',
    'Gostaria de cancelar a sua consulta?',
    'Quer reagendar sua consulta?',
  ])('detecta "%s"', texto => expect(perguntaRemarcarCancelar(texto)).toBe(true));
  it.each([
    'Combinado, sua consulta continua marcada para quinta-feira, 10/12, às 15h30.',
    'Sua consulta foi remarcada para sexta-feira, 11/12, às 10h.',
    TEXTO_EQUIPE_NATALLY,
  ])('não detecta "%s"', texto => expect(perguntaRemarcarCancelar(texto)).toBe(false));
});

describe('regras antigas corrigidas', () => {
  it('decidirAlteracaoConsulta só pergunta com palavra de alteração', () => {
    expect(decidirAlteracaoConsulta('Como funciona a consulta?', true)).toBeUndefined();
    expect(decidirAlteracaoConsulta('Posso falar com a doutora?', true)).toBeUndefined();
    expect(decidirAlteracaoConsulta('Como posso cancelar?', true)).toBe('perguntar');
    expect(decidirAlteracaoConsulta('Quero cancelar minha consulta', true)).toBe('cancelar');
    expect(decidirAlteracaoConsulta('Quero remarcar minha consulta', true)).toBe('remarcar');
  });
  it('confirmação de 40 min: negativa de alteração com dúvida não é "não"', () => {
    expect(respostaConfirmacao40('Não quero cancelar, só tirar uma dúvida')).toBeUndefined();
    expect(respostaConfirmacao40('não quero cancelar')).toBeUndefined();
    expect(respostaConfirmacao40('Posso tirar uma dúvida?')).toBeUndefined();
    expect(respostaConfirmacao40('Não vou conseguir')).toBe('nao');
    expect(respostaConfirmacao40('preciso remarcar')).toBe('nao');
    expect(respostaConfirmacao40('não')).toBe('nao');
  });
});
