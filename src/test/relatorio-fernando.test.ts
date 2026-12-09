// Relatório curto ao Fernando (pedido da Dra. de 30/11/2026): classificação das pendências, motivo em até 10 palavras,
// urgência, um item por cliente e limites. Dados fictícios; nenhuma mensagem é enviada.
import { describe, expect, it } from 'vitest';
import { type Conversa, type Mensagem } from '@/lib/mock-data';
import { conversas } from '@/test/dados-ficticios';
import { marcarEncaminhamento, registrarEncaminhamento } from '@/lib/atendimento/encaminhamento-advogado';
import { clienteEncerrou, mensagemDePedido, soCortesia } from '@/lib/atendimento/pedido-cliente';
import {
  analisarPendencia, motivoCurto, pendenciasFernando, pendenteParaAdvogado, rotuloHorario, tempoCurto, textoRelatorioFernando, urgenciaJuridica,
  LIMITE_CARACTERES_RELATORIO, TEXTO_SEM_PENDENCIAS, type PendenciaFernando,
} from '@/lib/atendimento/relatorio-fernando';
import { avaliarConversaAdvogado } from '@/lib/atendimento/reconciliacao-advogado';

const base0 = conversas[0];
if (!base0) throw new Error('Fixture ausente');
const { contrato: _c, ...limpa } = base0;
const AGORA = new Date('2026-11-30T12:00:00Z'); // segunda 09:00 em São Paulo
const DIA = 86400000;
const t = (msAtras: number) => new Date(AGORA.getTime() - msAtras).toISOString();
const msg = (id: string, de: Mensagem['de'], texto: string, quando: string, extra: Partial<Mensagem> = {}): Mensagem => ({ id, de, texto, canal: 'ultramsg', hora: '', dataHora: quando, ...extra });
const EQUIPE = { autor: 'Fernando' };
const LINK = 'https://atendimento-legal-desk.lovable.app/atendimento?fila=advogado';

/** Conversa com pendência aberta a partir da primeira mensagem do cliente (como a Anne ou a verificação registram). */
function caso(id: string, nome: string, telefone: string, mensagens: Mensagem[], extra: Partial<Conversa> = {}) {
  const c: Conversa = { ...limpa, id, nome: `WhatsApp ${telefone}`, telefone, etapa: 'ativo', processos: [], mensagens, timeline: [], agenteAna: {}, ...extra };
  const primeira = mensagens.find(m => m.de === 'cliente');
  if (!primeira) throw new Error('sem mensagem do cliente');
  const r = registrarEncaminhamento(c, { conversaId: id, mensagemId: primeira.id, texto: primeira.texto, responsavel: 'Fernando', nomeCliente: nome, telefone, processo: 'nº 1000001-11.2026.5.02.0001 · TRT-2', aviso: 'fora_horario' }, 'ultramsg', new Date(primeira.dataHora ?? AGORA));
  return { id, conversa: r.conversa };
}

describe('o que é pedido do cliente (e o que não é)', () => {
  it.each([
    'Dra., a perícia é amanhã e não sei o que levar?', 'Como está meu processo?', 'Alguma novidade?', 'Estou aguardando retorno', 'Conseguiu verificar?',
    'Quero incluir uma testemunha no processo', 'O seguro já foi pago?', 'Recebi uma carta do fórum', 'Preciso falar com a doutora', 'Fico no aguardo',
    'Meu patrão não pagou a rescisão', 'Quando vou receber o dinheiro do acordo?',
  ])('"%s" é pedido', texto => expect(mensagemDePedido(texto)).toBe(true));
  it.each([
    'Obrigada!', 'Muito obrigada pela ajuda, Dra!', 'ok obrigado', 'Bom dia, tudo bem?', 'Deus abençoe a senhora e sua família, obrigada por tudo', 'kkkkk',
    'Bom fim de semana pra vocês', 'Amém 🙏', 'Viu o jogo ontem? Que virada', 'Vou almoçar e já volto', '👍', 'Tchau, até mais',
  ])('"%s" não é pedido', texto => expect(mensagemDePedido(texto)).toBe(false));
  it('cortesia pura e encerramento pelo cliente', () => {
    expect(soCortesia('Boa tarde Dra, obrigada')).toBe(true);
    expect(clienteEncerrou('Já resolvi, obrigada')).toBe(true);
    expect(clienteEncerrou('Pode desconsiderar a mensagem anterior')).toBe(true);
    expect(clienteEncerrou('Obrigada')).toBe(false);
  });
});

describe('análise da pendência pelo contexto da conversa (não só a última mensagem)', () => {
  const TEL = '5511990000001';
  it('pedido sem resposta seguido de agradecimento: continua pendente', () => {
    const p = caso('a', 'Rosangela Fictícia Lima', TEL, [msg('1', 'cliente', 'Dra., o que preciso levar na perícia?', t(2 * DIA)), msg('2', 'cliente', 'Obrigada!', t(2 * DIA - 60000))]);
    expect(analisarPendencia(p.conversa.encaminhamentos![0]!, p.conversa, AGORA)).toMatchObject({ incluir: true, motivo: 'Dúvida sobre perícia' });
  });
  it('agradecimento, encerramento, bênção ou conversa pessoal sem pedido: fora', () => {
    for (const texto of ['Muito obrigada pela ajuda, Dra!', 'Deus abençoe, bom fim de semana', 'Viu o jogo ontem? Que virada', 'kkkk']) {
      const p = caso('a', 'Sara Fictícia', TEL, [msg('1', 'cliente', texto, t(DIA))]);
      expect(analisarPendencia(p.conversa.encaminhamentos![0]!, p.conversa, AGORA), texto).toEqual({ incluir: false, exclusao: 'sem_pedido' });
    }
  });
  it('propaganda e bots: fora', () => {
    const spam = caso('a', '', TEL, [msg('1', 'cliente', 'PROMOÇÃO IMPERDÍVEL! Curso online com desconto de 70%, clique no link e garanta sua vaga: https://bit.ly/curso', t(DIA))]);
    expect(analisarPendencia(spam.conversa.encaminhamentos![0]!, spam.conversa, AGORA)).toEqual({ incluir: false, exclusao: 'comercial' });
    const marcada = caso('b', '', TEL, [msg('1', 'cliente', 'Olá! Sou o assistente virtual da Loja X. Digite 1 para ofertas.', t(DIA), { filtroComercial: { resultado: 'comercial', motivos: ['bot'], em: t(DIA) } })]);
    expect(analisarPendencia(marcada.conversa.encaminhamentos![0]!, marcada.conversa, AGORA)).toMatchObject({ incluir: false });
  });
  it('o cliente disse que resolveu ou não precisa mais: fora', () => {
    const p = caso('a', 'Bruna Fictícia', TEL, [msg('1', 'cliente', 'Como está meu processo?', t(2 * DIA)), msg('2', 'cliente', 'Já consegui ver no site, não precisa mais. Obrigada', t(DIA))]);
    expect(analisarPendencia(p.conversa.encaminhamentos![0]!, p.conversa, AGORA)).toEqual({ incluir: false, exclusao: 'encerrada_pelo_cliente' });
  });
  it('respondida pela equipe ou marcada Respondido/Concluir: fora; pendente de dias anteriores: continua', () => {
    const antiga = caso('a', 'Yasmin Fictícia', TEL, [msg('1', 'cliente', 'Como está o andamento do meu processo?', t(3 * DIA))]);
    expect(pendenciasFernando([antiga], AGORA)).toHaveLength(1);
    const respondida = { ...antiga, conversa: { ...antiga.conversa, mensagens: [...antiga.conversa.mensagens, msg('2', 'escritorio', 'Yasmin, o processo está aguardando a sentença; avisaremos assim que sair.', t(2 * DIA), EQUIPE)] } };
    expect(pendenciasFernando([respondida], AGORA)).toHaveLength(0);
    const concluida = { ...antiga, conversa: marcarEncaminhamento(antiga.conversa, antiga.conversa.encaminhamentos![0]!.id, 'concluido', 'Fernando', AGORA).conversa };
    expect(pendenciasFernando([concluida], AGORA)).toHaveLength(0);
  });
  it('áudio sem texto pede ação (a equipe ouve); arquivo sem texto não entra', () => {
    const audio = caso('a', 'Elias Fictício', TEL, [msg('1', 'cliente', '', t(DIA), { tipo: 'audio', arquivo: 'a.ogg' })]);
    expect(analisarPendencia(audio.conversa.encaminhamentos![0]!, audio.conversa, AGORA)).toMatchObject({ incluir: true, motivo: 'Mensagem de áudio' });
    const arquivo = caso('b', 'Elias Fictício', TEL, [msg('1', 'cliente', '', t(DIA), { tipo: 'documento', arquivo: 'rg.pdf' })]);
    expect(analisarPendencia(arquivo.conversa.encaminhamentos![0]!, arquivo.conversa, AGORA)).toEqual({ incluir: false, exclusao: 'sem_pedido' });
  });
  it('a verificação da fila também não abre pendência sem pedido (mesma regra)', () => {
    const c: Conversa = { ...limpa, id: 'x', telefone: TEL, etapa: 'ativo', processos: [], timeline: [], agenteAna: {}, mensagens: [msg('1', 'cliente', 'Deus abençoe a senhora, obrigada por tudo', t(DIA))] };
    expect(avaliarConversaAdvogado(c, { situacao: 'ativo', agora: AGORA }).tipo).toBe('sem_solicitacao');
    const resolveu = { ...c, mensagens: [msg('1', 'cliente', 'Tenho uma dúvida sobre o acordo', t(2 * DIA)), msg('2', 'cliente', 'Já resolvi aqui, pode desconsiderar', t(DIA))] };
    expect(avaliarConversaAdvogado(resolveu, { situacao: 'ativo', agora: AGORA })).toMatchObject({ tipo: 'sem_solicitacao', motivo: expect.stringMatching(/resolveu/) });
  });
  it('a fila do advogado no Atendimento mostra só o que vai ao relatório', () => {
    expect(pendenteParaAdvogado(caso('a', 'Sara', TEL, [msg('1', 'cliente', 'Obrigada!', t(DIA))]).conversa, AGORA)).toBeUndefined();
    expect(pendenteParaAdvogado(caso('b', 'Sara', TEL, [msg('1', 'cliente', 'O seguro já foi pago?', t(DIA))]).conversa, AGORA)).toBeDefined();
  });
});

describe('motivo em até 10 palavras e urgência', () => {
  it('assunto reconhecido vira rótulo curto; sem assunto, as palavras do próprio cliente (nada inventado)', () => {
    expect(motivoCurto(['O seguro de vida já foi liberado?'])).toBe('Dúvida sobre seguro');
    expect(motivoCurto(['Como está meu processo?'])).toBe('Andamento do processo');
    expect(motivoCurto(['Quero incluir minha irmã como testemunha'])).toBe('Inclusão de testemunha');
    expect(motivoCurto(['Recebi uma intimação ontem'])).toBe('Recebeu intimação ou citação');
    expect(motivoCurto(['Bom dia Dra, a senhora pode me mandar o boleto do mês?'])).toBe('Dúvida sobre contrato/honorários');
    const livre = motivoCurto(['Bom dia doutora, queria entender melhor aquela parte que a senhora explicou ontem sobre o prazo de entrega']);
    expect(livre.split(' ').length).toBeLessThanOrEqual(10);
    const semAssunto = motivoCurto(['Boa tarde, a senhora vai estar no escritório quinta-feira de manhã para eu passar aí?']);
    expect(semAssunto).toBe('A senhora vai estar no escritório quinta-feira de manhã…');
    expect(semAssunto.split(' ').length).toBeLessThanOrEqual(10);
  });
  it('urgência jurídica: audiência/perícia próxima, intimação, prazo, violência; ou evento registrado nos próximos 7 dias', () => {
    expect(urgenciaJuridica(['A audiência é amanhã, preciso levar o quê?'], {}, AGORA)).toBe(true);
    expect(urgenciaJuridica(['Recebi uma intimação'], {}, AGORA)).toBe(true);
    expect(urgenciaJuridica(['O prazo vence hoje?'], {}, AGORA)).toBe(true);
    expect(urgenciaJuridica(['Como está meu processo?'], {}, AGORA)).toBe(false);
    const evento = { agenteAna: { eventosProcessuais: [{ chave: 'k', tipo: 'pericia' as const, codigoProcesso: 1, data: '02/12/2026', hora: '14h30', estado: 'comunicado' as const, pedido: 'p', criadoEm: t(DIA) }] } };
    expect(urgenciaJuridica(['Tenho uma dúvida'], evento, AGORA)).toBe(true);
    expect(urgenciaJuridica(['Tenho uma dúvida'], { agenteAna: { eventosProcessuais: [{ ...evento.agenteAna.eventosProcessuais[0]!, data: '20/12/2026' }] } }, AGORA)).toBe(false);
  });
  it('tempo e horário curtos', () => {
    expect(tempoCurto(t(2 * DIA + 3600000), AGORA)).toBe('2 dias');
    expect(tempoCurto(t(DIA), AGORA)).toBe('1 dia');
    expect(tempoCurto(t(5 * 3600000), AGORA)).toBe('5 h');
    expect(tempoCurto(t(40 * 60000), AGORA)).toBe('40 min');
    expect(rotuloHorario('09:00')).toBe('09h');
    expect(rotuloHorario('16:30')).toBe('16h30');
  });
});

describe('relatório no formato da Dra.', () => {
  it('exemplo da Dra.: 5 clientes, urgentes primeiro e depois o maior tempo de espera; sem processo, link por conversa, status ou transcrição', () => {
    const lista = [
      caso('bruna', 'Bruna Fictícia Alves', '5511990000003', [msg('1', 'cliente', 'Tem alguma atualização do meu processo?', t(2 * DIA))]),
      caso('rosangela', 'Rosangela Fictícia Lima', '5511990000001', [msg('1', 'cliente', 'A perícia é amanhã, tenho uma dúvida sobre o que levar', t(2 * DIA)), msg('2', 'cliente', 'Obrigada', t(2 * DIA - 1000))]),
      caso('elias', 'Elias Fictício Souza', '5511990000005', [msg('1', 'cliente', 'Quero incluir meu colega como testemunha', t(DIA))]),
      caso('sara', 'Sara Fictícia Rocha', '5511990000002', [msg('1', 'cliente', 'Recebi uma intimação sobre o seguro, o que faço?', t(DIA + 3600000))]),
      caso('yasmin', 'Yasmin Fictícia Dias', '5511990000004', [msg('1', 'cliente', 'Como está o andamento do processo?', t(DIA + 1800000))]),
      caso('agradece', 'Carla Fictícia', '5511990000006', [msg('1', 'cliente', 'Muito obrigada por tudo, Dra!', t(3 * DIA))]),
      caso('spam', '', '5511990000007', [msg('1', 'cliente', 'PROMOÇÃO! Curso de marketing digital com 70% de desconto, clique no link https://bit.ly/x', t(DIA))]),
    ];
    const itens = pendenciasFernando(lista, AGORA);
    expect(itens.map(i => i.conversaId)).toEqual(['rosangela', 'sara', 'bruna', 'yasmin', 'elias']);
    const texto = textoRelatorioFernando(itens, AGORA, { horario: '09:00', linkLista: LINK, verificada: true });
    expect(texto).toBe([
      '📋 PENDÊNCIAS — CS LAWYERS | 09h',
      'Total: 5 clientes aguardando retorno.',
      '',
      '🔴 Urgentes',
      '• Rosangela — Dúvida sobre perícia | 2 dias',
      '• Sara — Recebeu intimação ou citação | 1 dia',
      '',
      '🟡 Demais pendências',
      '• Bruna — Andamento do processo | 2 dias',
      '• Yasmin — Andamento do processo | 1 dia',
      '• Elias — Inclusão de testemunha | 1 dia',
      '',
      'Acesse o Manager ADV para realizar os atendimentos.',
    ].join('\n'));
    expect(texto).not.toMatch(/1000001|conversa=|Status|segredo|━|Solicitação:/);
  });
  it('um item por cliente (mesmo telefone em duas conversas: o pedido mais antigo); mesmo primeiro nome: nome e sobrenome; sem nome: telefone', () => {
    const itens = pendenciasFernando([
      caso('a1', 'Maria Fictícia Souza', '5511990000001', [msg('1', 'cliente', 'Como está meu processo?', t(DIA))]),
      caso('a2', 'Maria Fictícia Souza', '5511990000001', [msg('1', 'cliente', 'Alguma novidade do meu processo?', t(3 * DIA))]),
      caso('b', 'Maria Fictícia Lopes', '5511990000002', [msg('1', 'cliente', 'O seguro já foi pago?', t(2 * DIA))]),
      caso('c', '', '5511990000003', [msg('1', 'cliente', 'Preciso falar com o advogado', t(DIA))]),
    ], AGORA);
    expect(itens).toHaveLength(3);
    expect(itens.find(i => i.chave === '1190000001')?.conversaId).toBe('a2');
    const texto = textoRelatorioFernando(itens, AGORA, { horario: '16:00', linkLista: LINK, verificada: true });
    expect(texto).toMatch(/• Maria Souza — Andamento do processo \| 3 dias/);
    expect(texto).toMatch(/• Maria Lopes — Dúvida sobre seguro \| 2 dias/);
    expect(texto).toMatch(/• \+55 11 99000-0003 — Pede contato do advogado \| 1 dia/);
    expect(texto.startsWith('📋 PENDÊNCIAS — CS LAWYERS | 16h\nTotal: 3 clientes aguardando retorno.')).toBe(true);
  });
  it('no máximo 10 clientes e 1.500 caracteres; o restante vira uma linha com a quantidade e um único link', () => {
    const muitos: PendenciaFernando[] = Array.from({ length: 13 }, (_, i) => ({ conversaId: `c${i}`, chave: `k${i}`, nomeCompleto: `Cliente${String.fromCharCode(65 + i)} Fictício`, primeiroNome: `Cliente${String.fromCharCode(65 + i)}`, telefone: '', motivo: 'Andamento do processo', urgente: i === 12, desde: t((i + 1) * 3600000) }));
    const texto = textoRelatorioFernando(muitos, AGORA, { horario: '09:00', linkLista: LINK, verificada: true });
    expect(texto.split('\n').filter(l => l.startsWith('• '))).toHaveLength(10);
    expect(texto).toMatch(/Total: 13 clientes aguardando retorno\./);
    expect(texto).toMatch(new RegExp(`\\+ 3 clientes na lista completa: ${LINK.replace(/[.?]/g, '\\$&')}`));
    expect(texto.match(/https?:\/\//g)).toHaveLength(1);
    expect(texto.length).toBeLessThanOrEqual(LIMITE_CARACTERES_RELATORIO);
    const longos = muitos.map(m => ({ ...m, motivo: 'Motivo bem comprido com muitas palavras longas paralelepípedo inconstitucionalíssimo extraordinariamente…' }));
    const t2 = textoRelatorioFernando(longos, AGORA, { horario: '09:00', linkLista: LINK, verificada: true });
    expect(t2.length).toBeLessThanOrEqual(LIMITE_CARACTERES_RELATORIO);
    expect(t2).toMatch(/\+ \d+ clientes na lista completa/);
  });
  it('sem pendências: só a linha de nenhum cliente; verificação incompleta nunca afirma isso', () => {
    expect(textoRelatorioFernando([], AGORA, { horario: '09:00', linkLista: LINK, verificada: true })).toBe(TEXTO_SEM_PENDENCIAS);
    expect(textoRelatorioFernando([], AGORA, { horario: '09:00', linkLista: LINK, verificada: false })).not.toMatch(/Nenhum cliente/);
    const um = pendenciasFernando([caso('a', 'Ana Fictícia', '5511990000001', [msg('1', 'cliente', 'Como está meu processo?', t(DIA))])], AGORA);
    expect(textoRelatorioFernando(um, AGORA, { horario: '09:00', linkLista: LINK, verificada: false })).toMatch(/Lista pode estar incompleta/);
  });
});
