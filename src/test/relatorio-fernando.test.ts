// Fila do advogado na tela (30/11/2026) e assuntos, ordem e nomes do relatório ao Fernando (15/12/2026). Dados fictícios;
// nenhuma mensagem é enviada. Prazo, robôs, partes e disparos: relatorio-fernando-2026-12-15.test.ts.
import { describe, expect, it } from 'vitest';
import { type Conversa, type Mensagem } from '@/lib/mock-data';
import { conversas } from '@/test/dados-ficticios';
import { marcarEncaminhamento, registrarEncaminhamento } from '@/lib/atendimento/encaminhamento-advogado';
import { clienteEncerrou, mensagemDePedido, soCortesia } from '@/lib/atendimento/pedido-cliente';
import { analisarPendencia, pendenciasFernando, pendenteParaAdvogado, rotuloHorario, tempoEspera, textoRelatorioFernando, tratamentoResponsavel } from '@/lib/atendimento/relatorio-fernando';
import { descricaoConsolidada, rotulosDaMensagem } from '@/lib/atendimento/relatorio-descricao';
import { diasCorridos } from '@/lib/atendimento/relatorio-elegibilidade';
import { avaliarConversaAdvogado } from '@/lib/atendimento/reconciliacao-advogado';

const base0 = conversas[0];
if (!base0) throw new Error('Fixture ausente');
const { contrato: _c, ...limpa } = base0;
const AGORA = new Date('2026-11-30T12:00:00Z'); // segunda 09:00 em São Paulo
const DIA = 86400000;
const t = (msAtras: number) => new Date(AGORA.getTime() - msAtras).toISOString();
const msg = (id: string, de: Mensagem['de'], texto: string, quando: string, extra: Partial<Mensagem> = {}): Mensagem => ({ id, de, texto, canal: 'ultramsg', hora: '', dataHora: quando, ...extra });
const EQUIPE = { autor: 'Fernando' };

/** Conversa com pendência aberta a partir da primeira mensagem do cliente (como a Anne ou a verificação registram). */
function caso(id: string, nome: string, telefone: string, mensagens: Mensagem[], extra: Partial<Conversa> = {}) {
  const c: Conversa = { ...limpa, id, nome: `WhatsApp ${telefone}`, telefone, etapa: 'ativo', processos: [], mensagens, timeline: [], agenteAna: {}, ...extra };
  const primeira = mensagens.find(m => m.de === 'cliente');
  if (!primeira) throw new Error('sem mensagem do cliente');
  const r = registrarEncaminhamento(c, { conversaId: id, mensagemId: primeira.id, texto: primeira.texto, responsavel: 'Fernando', nomeCliente: nome, telefone, processo: 'nº 1000001-11.2026.5.02.0001 · TRT-2', aviso: 'fora_horario' }, 'ultramsg', new Date(primeira.dataHora ?? AGORA));
  return { id, nome: nome || `+${telefone}`, situacao: 'ativo' as const, conversa: r.conversa };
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
    expect(analisarPendencia(p.conversa.encaminhamentos![0]!, p.conversa)).toEqual({ incluir: true });
  });
  it('agradecimento, encerramento, bênção ou conversa pessoal sem pedido: fora', () => {
    for (const texto of ['Muito obrigada pela ajuda, Dra!', 'Deus abençoe, bom fim de semana', 'Viu o jogo ontem? Que virada', 'kkkk']) {
      const p = caso('a', 'Sara Fictícia', TEL, [msg('1', 'cliente', texto, t(DIA))]);
      expect(analisarPendencia(p.conversa.encaminhamentos![0]!, p.conversa), texto).toEqual({ incluir: false, exclusao: 'sem_pedido' });
    }
  });
  it('propaganda e bots: fora', () => {
    const spam = caso('a', '', TEL, [msg('1', 'cliente', 'PROMOÇÃO IMPERDÍVEL! Curso online com desconto de 70%, clique no link e garanta sua vaga: https://bit.ly/curso', t(DIA))]);
    expect(analisarPendencia(spam.conversa.encaminhamentos![0]!, spam.conversa)).toEqual({ incluir: false, exclusao: 'comercial' });
    const marcada = caso('b', '', TEL, [msg('1', 'cliente', 'Olá! Sou o assistente virtual da Loja X. Digite 1 para ofertas.', t(DIA), { filtroComercial: { resultado: 'comercial', motivos: ['bot'], em: t(DIA) } })]);
    expect(analisarPendencia(marcada.conversa.encaminhamentos![0]!, marcada.conversa)).toMatchObject({ incluir: false });
  });
  it('o cliente disse que resolveu ou não precisa mais: fora', () => {
    const p = caso('a', 'Bruna Fictícia', TEL, [msg('1', 'cliente', 'Como está meu processo?', t(2 * DIA)), msg('2', 'cliente', 'Já consegui ver no site, não precisa mais. Obrigada', t(DIA))]);
    expect(analisarPendencia(p.conversa.encaminhamentos![0]!, p.conversa)).toEqual({ incluir: false, exclusao: 'encerrada_pelo_cliente' });
  });
  it('respondida pela equipe ou marcada Respondido/Concluir: fora; pendente de dias anteriores: continua', () => {
    const antiga = caso('a', 'Yasmin Fictícia', TEL, [msg('1', 'cliente', 'Como está o andamento do meu processo?', t(3 * DIA))]);
    expect(pendenciasFernando([antiga], AGORA).itens).toMatchObject([{ dias: 3 }]);
    const respondida = { ...antiga, conversa: { ...antiga.conversa, mensagens: [...antiga.conversa.mensagens, msg('2', 'escritorio', 'Yasmin, o processo está aguardando a sentença; avisaremos assim que sair.', t(2 * DIA), EQUIPE)] } };
    expect(pendenciasFernando([respondida], AGORA)).toMatchObject({ itens: [], fora: [{ motivo: 'respondida' }] });
    const concluida = { ...antiga, conversa: marcarEncaminhamento(antiga.conversa, antiga.conversa.encaminhamentos![0]!.id, 'concluido', 'Fernando', AGORA).conversa };
    expect(pendenciasFernando([concluida], AGORA)).toMatchObject({ itens: [], fora: [{ motivo: 'respondida' }] });
  });
  it('áudio sem texto pede ação (a equipe ouve); arquivo sem texto não entra', () => {
    const audio = caso('a', 'Elias Fictício', TEL, [msg('1', 'cliente', '', t(DIA), { tipo: 'audio', arquivo: 'a.ogg' })]);
    expect(analisarPendencia(audio.conversa.encaminhamentos![0]!, audio.conversa)).toEqual({ incluir: true });
    const arquivo = caso('b', 'Elias Fictício', TEL, [msg('1', 'cliente', '', t(DIA), { tipo: 'documento', arquivo: 'rg.pdf' })]);
    expect(analisarPendencia(arquivo.conversa.encaminhamentos![0]!, arquivo.conversa)).toEqual({ incluir: false, exclusao: 'sem_pedido' });
  });
  it('a verificação da fila também não abre pendência sem pedido (mesma regra)', () => {
    const c: Conversa = { ...limpa, id: 'x', telefone: TEL, etapa: 'ativo', processos: [], timeline: [], agenteAna: {}, mensagens: [msg('1', 'cliente', 'Deus abençoe a senhora, obrigada por tudo', t(DIA))] };
    expect(avaliarConversaAdvogado(c, { situacao: 'ativo', agora: AGORA }).tipo).toBe('sem_solicitacao');
    const resolveu = { ...c, mensagens: [msg('1', 'cliente', 'Tenho uma dúvida sobre o acordo', t(2 * DIA)), msg('2', 'cliente', 'Já resolvi aqui, pode desconsiderar', t(DIA))] };
    expect(avaliarConversaAdvogado(resolveu, { situacao: 'ativo', agora: AGORA })).toMatchObject({ tipo: 'sem_solicitacao', motivo: expect.stringMatching(/resolveu/) });
  });
  it('a fila do advogado no Atendimento mostra só quem pediu algo, inclusive o pedido antigo que saiu do relatório (15/12/2026)', () => {
    const antigo = caso('c', 'Sara', TEL, [msg('1', 'cliente', 'O seguro já foi pago?', t(12 * DIA))]);
    expect(pendenteParaAdvogado(antigo.conversa, AGORA)).toBeDefined();
    expect(pendenciasFernando([antigo], AGORA)).toMatchObject({ itens: [], fora: [{ motivo: 'prazo' }] });
    expect(pendenteParaAdvogado(caso('a', 'Sara', TEL, [msg('1', 'cliente', 'Obrigada!', t(DIA))]).conversa, AGORA)).toBeUndefined();
    expect(pendenteParaAdvogado(caso('b', 'Sara', TEL, [msg('1', 'cliente', 'O seguro já foi pago?', t(DIA))]).conversa, AGORA)).toBeDefined();
  });
});

describe('descrição: o assunto, nunca o texto do cliente', () => {
  it('assunto reconhecido vira rótulo; pergunta vira "Dúvida sobre …"', () => {
    const casos: [string, string[]][] = [
      ['O seguro de vida já foi liberado?', ['Dúvida sobre seguro']],
      ['Como está meu processo?', ['Andamento do processo']],
      ['Quero incluir minha irmã como testemunha', ['Inclusão de testemunha']],
      ['Recebi uma intimação ontem', ['Recebimento de intimação ou citação']],
      ['Bom dia Dra, a senhora pode me mandar o boleto do mês?', ['Dúvida sobre contrato ou honorários']],
      ['Quero falar com a Dra. sobre a audiência', ['Audiência do processo']],
      ['Fui demitida em março. Como está o processo?', ['Andamento do processo']],
    ];
    for (const [texto, rotulos] of casos) expect(rotulosDaMensagem(texto), texto).toEqual(rotulos);
  });
  it('sem assunto reconhecido: descrição neutra, sem trecho da mensagem, documento ou dado sensível', () => {
    expect(rotulosDaMensagem('Boa tarde, a senhora vai estar no escritório quinta-feira de manhã para eu passar aí?')).toEqual(['Dúvida a esclarecer']);
    const sensivel = rotulosDaMensagem('Preciso de ajuda, fui diagnosticada com uma doença grave, CPF 000.000.001-91, processo 1000001-11.2026.5.02.0001').join(' ');
    expect(sensivel).not.toMatch(/doen|diagnos|\d/i);
  });
  it('vários pedidos numa linha só, sem repetir; áudio e documento só dizem que precisam de análise', () => {
    const nada = { audios: 0, documentos: 0, tipos: [] };
    expect(descricaoConsolidada(['Andamento do processo', 'Dúvida sobre documentação', 'Andamento do processo'], nada)).toBe('Andamento do processo e dúvida sobre documentação');
    expect(descricaoConsolidada(['Dúvida sobre perícia', 'Dúvida sobre acordo'], nada)).toBe('Dúvidas sobre perícia e acordo');
    expect(descricaoConsolidada(['Andamento do processo', 'Pedido de retorno'], nada)).toBe('Andamento do processo');
    expect(descricaoConsolidada(['Andamento do processo'], { audios: 1, documentos: 0, tipos: [] })).toBe('Andamento do processo; áudio precisa de análise');
    expect(descricaoConsolidada([], { audios: 2, documentos: 1, tipos: [] })).toBe('2 áudios e documento precisam de análise');
    expect(descricaoConsolidada([], { audios: 0, documentos: 1, tipos: ['Holerite'] })).toBe('Holerite precisa de análise');
  });
  it('dias corridos pelo calendário de São Paulo, horário e tratamento do responsável', () => {
    expect(diasCorridos('2026-11-30T03:10:00Z', AGORA)).toBe(0); // 00h10 de hoje em São Paulo
    expect(diasCorridos('2026-11-30T02:50:00Z', AGORA)).toBe(1); // 23h50 de ontem
    expect([0, 1, 2, 5].map(tempoEspera)).toEqual(['Hoje', '1 dia', '2 dias', '5 dias']);
    expect(rotuloHorario('09:00')).toBe('09h');
    expect(rotuloHorario('16:30')).toBe('16h30');
    expect(tratamentoResponsavel('Fernando')).toBe('Dr. Fernando');
    expect(tratamentoResponsavel('Dra. Paula Fictícia')).toBe('Dra. Paula Fictícia');
  });
});

describe('relatório: ordem e nomes', () => {
  it('do maior para o menor tempo de espera; agradecimento e propaganda fora; sem processo nem link', () => {
    const { itens } = pendenciasFernando([
      caso('yasmin', 'Yasmin Fictícia Dias', '5511990000004', [msg('1', 'cliente', 'Como está o andamento do processo?', t(1800000))]),
      caso('rosangela', 'Rosangela Fictícia Lima', '5511990000001', [msg('1', 'cliente', 'A perícia é amanhã, tenho uma dúvida sobre o que levar', t(2 * DIA)), msg('2', 'cliente', 'Obrigada', t(2 * DIA - 1000))]),
      caso('elias', 'Elias Fictício Souza', '5511990000005', [msg('1', 'cliente', 'Quero incluir meu colega como testemunha', t(DIA))]),
      caso('bruna', 'Bruna Fictícia Alves', '5511990000003', [msg('1', 'cliente', 'Tem alguma atualização do meu processo?', t(4 * DIA))]),
      caso('agradece', 'Carla Fictícia', '5511990000006', [msg('1', 'cliente', 'Muito obrigada por tudo, Dra!', t(3 * DIA))]),
      caso('spam', '', '5511990000007', [msg('1', 'cliente', 'PROMOÇÃO! Curso de marketing digital com 70% de desconto, clique no link https://bit.ly/x', t(DIA))]),
    ], AGORA);
    const texto = textoRelatorioFernando(itens, { horario: '09:00', responsavel: 'Fernando' }).partes.map(p => p.texto).join('');
    expect(texto).toBe([
      '📋 PENDÊNCIAS — CS LAWYERS | 09h',
      '👨‍⚖️ Responsável: Dr. Fernando',
      'Total: 4 clientes aguardando retorno.',
      '🔴 Aguardando há 4 ou 5 dias',
      '• Bruna Fictícia Alves — Andamento do processo | 4 dias',
      '🟡 Aguardando há 2 ou 3 dias',
      '• Rosangela Fictícia Lima — Dúvida sobre perícia | 2 dias',
      '🟢 Pendências recentes',
      '• Elias Fictício Souza — Inclusão de testemunha | 1 dia',
      '• Yasmin Fictícia Dias — Andamento do processo | Hoje',
    ].join('\n'));
    expect(texto).not.toMatch(/1000001|https?:|Manager ADV/);
  });
  it('mesmo número em duas conversas: uma linha, desde o pedido mais antigo; mesmo nome em números diferentes: duas linhas', () => {
    const { itens } = pendenciasFernando([
      caso('a1', 'Maria Fictícia Souza', '5511990000001', [msg('a1-1', 'cliente', 'Como está meu processo?', t(DIA))]),
      caso('a2', 'Maria Fictícia Souza', '5511990000001', [msg('a2-1', 'cliente', 'Alguma novidade do meu processo?', t(3 * DIA))]),
      caso('b', 'Maria Fictícia Souza', '5511990000002', [msg('b-1', 'cliente', 'O seguro já foi pago?', t(2 * DIA))]),
    ], AGORA);
    expect(itens.map(i => [i.nome, i.descricao, i.dias])).toEqual([['Maria Fictícia Souza', 'Andamento do processo', 3], ['Maria Fictícia Souza', 'Dúvida sobre seguro', 2]]);
    expect(itens[0]!.conversas.sort()).toEqual(['a1', 'a2']);
  });
});
