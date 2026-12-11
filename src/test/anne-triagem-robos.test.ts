// Triagem obrigatória antes da Anne (10/12/2026). Caso real: "Pedido confirmado! ✅ Tudo será entregue em sua casa
// entre 07h00 e 08h00 de amanhã! ..." recebeu "Esse horário não está disponível." e uma lista de horários da agenda.
// Regra: notificação automática, outro robô, propaganda, spam e ciclo entre robôs ficam em silêncio (nenhum envio,
// nenhuma leitura de agenda nem do ProJuris, nenhum fluxo começa); pessoa com pedido real é sempre atendida. Registro
// em docs/ANNE_TRIAGEM_ROBOS_2026-12-10.md. Textos e números fictícios; nada sai daqui (envio, agenda e ProJuris
// substituídos por dublês).
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';
import type { Conversa, Mensagem } from '@/lib/mock-data';
import { conversas } from '@/test/dados-ficticios';
import { defaultState } from '@/lib/office';
import { processarAna } from '@/lib/atendimento/ana.server';
import { PEDIDO_NOME_AGENDA_ANA, SAUDACAO_CLIENTE_NOVO, type AnaResult } from '@/lib/atendimento/ana-rules';
import { needsReply } from '@/lib/atendimento';
import { avisosPendentes } from '@/lib/atendimento/avisos-equipe';
import { textoFiltroComercial } from '@/lib/atendimento/filtro-comercial';
import { turnoDoCliente } from '@/lib/atendimento/turno-cliente';
import { temPreferenciaAna } from '@/lib/atendimento/ana-scheduling';
import { classificarEntrada } from '@/lib/atendimento/intake-rules';
import {
  decisaoSilencioModelo, detectarCicloRobo, LIMITES_CICLO_PADRAO, liberarCicloRobo, limitesCicloRobo, pedidoDeHorarioValido,
  PREFIXO_AVISO_CICLO, registrarTriagem, registroTriagem, semFinalidadeAparente, triarMensagem,
} from '@/lib/atendimento/triagem-mensagem';

const CASO_REAL = 'Pedido confirmado! ✅ Tudo será entregue em sua casa entre 07h00 e 08h00 de amanhã! Qualquer dúvida, pode falar com a gente por aqui!';
const AGORA = new Date('2026-12-07T13:00:00Z'); // segunda-feira, 10h em São Paulo

function conversa(extra: Partial<Conversa> = {}): Conversa {
  return { id: 'c-teste', nome: 'Contato fictício', cpf: '', telefone: '5511999990000', atendimento: 'AT-T', etapa: 'inicial', naoLidas: 0, etapaPipeline: 0, syncs: [], processos: [], documentos: [], mensagens: [], timeline: [], ...extra };
}
const quando = (segundos: number) => new Date(AGORA.getTime() + segundos * 1000).toISOString();
const doContato = (id: string, texto: string, segundos = 0, extra: Partial<Mensagem> = {}): Mensagem => ({ id, de: 'cliente', canal: 'ultramsg', texto, hora: '10:00', dataHora: quando(segundos), recebidaEm: quando(segundos), ...extra });
const daAnne = (id: string, texto: string, segundos: number, respondeu: string): Mensagem => ({ id, de: 'escritorio', canal: 'ultramsg', texto, hora: '10:00', dataHora: quando(segundos), autor: 'Ana · assistente virtual', respostaAnaDe: respondeu });

/** Triagem de uma mensagem nova (a última da conversa). */
function triar(texto: string, o: { antes?: Mensagem[]; extra?: Partial<Mensagem>; conversa?: Partial<Conversa>; agora?: Date } = {}) {
  const atual = doContato('atual', texto, 0, o.extra);
  const c = conversa({ ...o.conversa, mensagens: [...(o.antes ?? []), atual] });
  return triarMensagem({ conversa: c, mensagemId: 'atual', canal: 'ultramsg', texto, mensagens: [atual], agora: o.agora ?? new Date(AGORA.getTime() + 1000) });
}

describe('tabela pedida: mensagens automáticas ficam em silêncio', () => {
  it.each([
    ['Pedido confirmado! Entrega entre 19h40 e 19h55.', 'notificacao_automatica'],
    ['Seu pedido saiu para entrega.', 'notificacao_automatica'],
    ['Tudo será entregue amanhã entre 7h e 8h.', 'notificacao_automatica'],
    [CASO_REAL, 'notificacao_automatica'],
    ['Digite 1 para falar com um atendente.', 'outro_robo'],
    ['Aproveite nossa promoção de 50%.', 'propaganda'],
    ['Seu código de verificação é 123456.', 'codigo_verificacao'],
    ['Seu boleto vence amanhã.', 'notificacao_automatica'],
    ['Olá, sou a assistente virtual da empresa.', 'outro_robo'],
  ])('"%s" → ignorar (%s), sem resposta e sem ferramentas', (texto, classe) => {
    const d = triar(texto);
    expect(d).toMatchObject({ acao: 'ignorar', responder: false, permiteFerramentas: false, resposta: null, classificacao: classe });
  });

  it.each([
    '📦 Seu pedido #4521 foi enviado! Acompanhe a entrega pelo link: https://rastreio.exemplo.com/x',
    'PEDIDO CONFIRMADO ✅ entrega prevista p/ amanhã entre 8h e 12h',
    'Seu pedidoo saiu pra entrega 🚚 chega hoje até as 18h',
    'Oi! Eu sou a assistente virtual da Loja Exemplo 🤖 Digite 1 para pedidos, 2 para trocas.',
    'Seu codigo de acesso é 884213. Nao compartilhe com ninguem.',
    '🔥🔥 SÓ HOJE: 50% OFF em toda a loja! Aproveite: www.loja.exemplo.com',
    'Parabéns!!! Você foi sorteado e ganhou um prêmio 🎁 clique no link para resgatar: bit.ly/x',
    'Crédito pré-aprovado de R$ 5.000 na sua conta! Taxa reduzida, sem consulta ao SPC. Responda SIM para contratar.',
    'Sua fatura de dezembro vence amanhã. Evite juros: pague pelo app.',
    'Olá! No momento estamos fora do horário de atendimento. Retornaremos sua mensagem em breve.',
    'Opção inválida. Digite apenas o número da opção desejada.',
  ])('variação (erros, emojis, maiúsculas): "%s" → ignorar', texto => {
    expect(triar(texto).acao).toBe('ignorar');
  });

  it('o registro estruturado não leva texto, nome nem telefone', () => {
    const r = registroTriagem('conv-1', 'ultramsg:5511999990000:ABC', triar(CASO_REAL));
    expect(r).toMatchObject({ evento: 'anne_triagem', conversa: 'conv-1', mensagem: 'ABC', acao: 'ignorar', classificacao: 'notificacao_automatica', origem: 'texto' });
    expect(JSON.stringify(r)).not.toMatch(/5511999990000|entregue|Pedido confirmado/);
  });
});

describe('tabela pedida: pessoas com pedido real são sempre atendidas', () => {
  it.each([
    'Gostaria de agendar uma consulta gratuita.',
    'Olá! Gostaria de agendar uma consulta. Venho pelo site!',
    'Quero me divorciar.',
    'Gostaria de saber como está meu processo.',
    'Preciso receber minha pensão em atraso.',
    'Pode ser amanhã às 9h?',
    'Prefiro a opção 2.',
    'Recebi essa cobrança indevida, vocês podem me ajudar?',
    // Encaminhou propaganda e confirmação de pedido como prova, com pedido próprio.
    'Recebi essa mensagem: "Aproveite nossa promoção de 50%! Só hoje!" Isso é golpe? Vocês podem me ajudar?',
    'Olha o que a loja me mandou: "Pedido confirmado! Entrega entre 19h e 20h." Mas não entregaram nada e já cobraram. O que eu faço?',
    // Erros de digitação, emojis, várias intenções.
    'qero marca uma consuta',
    'oi boa tarde preciso de advogado 🙏',
    'bom dia, fui demitida e nao me pagaram nada',
    'Bom dia! Quero agendar uma consulta e também saber do meu processo.',
    'Olá Dra. Carolina! Gostaria de mais informações.',
    'Oi',
  ])('"%s" → atender', texto => {
    expect(triar(texto)).toMatchObject({ acao: 'atender', responder: true, permiteFerramentas: true });
  });

  it('prova encaminhada com horário: o horário do texto citado não vira pedido de horário', () => {
    const d = triar('Olha o que a loja me mandou: "Pedido confirmado! Tudo será entregue em sua casa entre 7h e 8h de amanhã." Mas não entregaram nada. O que eu faço?');
    expect(d.acao).toBe('atender');
    expect(d.conteudoAutomatico).toBe(true);
  });

  it('pedido comum não é marcado como conteúdo automático', () => {
    expect(triar('Vi a consulta gratuita no site, pode ser amanhã às 9h?').conteudoAutomatico).toBe(false);
  });
});

describe('contexto: cliente conhecido, encaminhada, metadados e mensagem sem finalidade', () => {
  it('cliente com contrato manda notificação automática: sem resposta, a equipe confere (nunca descartada sozinha)', () => {
    const d = triar(CASO_REAL, { conversa: { contrato: 'assinado', etapa: 'documentos' } });
    expect(d).toMatchObject({ acao: 'equipe', responder: false, permiteFerramentas: false });
  });

  it('a resposta anterior da Anne a outra notificação não torna o robô "contato conhecido"', () => {
    const antes = [doContato('n1', 'Seu pedido foi confirmado!', -120), daAnne('a1', 'Esse horário não está disponível. Tenho estes horários livres...', -110, 'n1')];
    expect(triar(CASO_REAL, { antes }).acao).toBe('ignorar');
  });

  it('notificação encaminhada por uma pessoa (isForwarded): não é descartada; a equipe confere', () => {
    expect(triar(CASO_REAL, { extra: { encaminhada: true } })).toMatchObject({ acao: 'equipe', classificacao: 'notificacao_automatica' });
  });

  it('robô e pessoa no mesmo turno: a equipe confere', () => {
    const msgs = [doContato('p', 'Gente, olha isso que chegou pra mim?', -2), doContato('atual', 'Aproveite nossa promoção de 50%. Só hoje!', 0)];
    const c = conversa({ mensagens: msgs });
    const d = triarMensagem({ conversa: c, mensagemId: 'atual', canal: 'ultramsg', texto: msgs.map(m => m.texto).join('\n'), mensagens: msgs, agora: AGORA });
    expect(d.acao).not.toBe('ignorar');
  });

  it('mensagem com botões ou lista (só empresa manda): ignorada para contato novo; contato conhecido vai à equipe', () => {
    expect(triar('Escolha uma opção abaixo', { extra: { tipoWhatsApp: 'buttons' } })).toMatchObject({ acao: 'ignorar', classificacao: 'outro_robo', origem: 'metadados' });
    expect(triar('Escolha uma opção abaixo', { extra: { tipoWhatsApp: 'list' }, conversa: { consultaAgendada: '2026-12-09T13:00:00Z' } }).acao).toBe('equipe');
  });

  it('evento do próprio WhatsApp (mensagem apagada) é ignorado', () => {
    expect(triar('', { extra: { tipoWhatsApp: 'revoked' } })).toMatchObject({ acao: 'ignorar', origem: 'metadados' });
  });

  it('aviso sem pedido nenhum de contato novo ("O evento começa às 15h.") não recebe a mensagem com horários; a equipe confere', () => {
    expect(semFinalidadeAparente('O evento começa às 15h.')).toBe(true);
    expect(triar('O evento começa às 15h.')).toMatchObject({ acao: 'equipe', origem: 'sem_finalidade' });
    // Pessoa com cumprimento, pergunta, primeira pessoa ou menção ao escritório continua atendida.
    for (const t of ['Bom dia! Amanhã às 15h.', 'Amanhã às 15h?', 'Eu posso amanhã às 15h', 'Dra, amanhã às 15h']) {
      expect(semFinalidadeAparente(t), t).toBe(false);
    }
    // Só o horário, como primeira mensagem de um número desconhecido: a equipe confere (não recebe a oferta automática).
    expect(semFinalidadeAparente('Amanhã às 15h')).toBe(true);
  });

  it('o modelo leu como automática: contato novo ignorado; conhecido vai à equipe', () => {
    expect(decisaoSilencioModelo(triar('Agradecemos o contato.'), 'resposta_automatica', false)).toMatchObject({ acao: 'ignorar', origem: 'modelo', resposta: null });
    expect(decisaoSilencioModelo(triar('Agradecemos o contato.'), 'resposta_automatica', true)).toMatchObject({ acao: 'equipe', origem: 'modelo' });
  });
});

describe('horário citado só é pedido de horário com intenção de agendar', () => {
  it.each([
    'Tudo será entregue amanhã entre 7h e 8h.',
    'Pedido confirmado! Entrega entre 19h40 e 19h55.',
    CASO_REAL,
    'A loja abre às 9h.',
    'O evento começa às 15h de amanhã.',
    'Meu pedido será entregue amanhã às 8h.',
    'Seu voo sai amanhã às 7h, embarque às 6h20.',
  ])('"%s" → não é pedido, nem com agendamento em andamento', texto => {
    expect(pedidoDeHorarioValido(texto, { contextoAgenda: false })).toBe(false);
    expect(pedidoDeHorarioValido(texto, { contextoAgenda: true })).toBe(false);
  });

  it.each([
    'Pode ser amanhã às 9h?',
    'Amanhã às 9h',
    '14h',
    'Prefiro quinta às 15h',
    'Tem horário sexta às 14h?',
    'Quero marcar amanhã às 10h',
    'Gostaria de agendar para segunda às 10h',
    'Esse horário de amanhã às 9h ainda está livre?',
  ])('"%s" → pedido de horário', texto => {
    expect(pedidoDeHorarioValido(texto, { contextoAgenda: false })).toBe(true);
  });

  it('com agendamento em andamento, resposta com horário da pessoa vale ("Hoje eu consigo às 16h, se tiver")', () => {
    expect(pedidoDeHorarioValido('Hoje eu consigo às 16h, se tiver', { contextoAgenda: true })).toBe(true);
  });

  it('"amanhã" não é "manhã" e "boa tarde" não é "à tarde"', () => {
    expect(temPreferenciaAna('Pode ser amanhã?')).toBe(false);
    expect(temPreferenciaAna('Boa tarde!')).toBe(false);
    expect(temPreferenciaAna('Boa tarde, prefiro à tarde')).toBe(true);
    expect(temPreferenciaAna('Amanhã de manhã')).toBe(true);
    expect(temPreferenciaAna('mais tarde')).toBe(true);
  });
});

describe('ciclo entre robôs e disjuntor', () => {
  /** Robô que responde em 2 s a cada resposta da Anne. */
  function conversaComRobo(rodadas: number, texto = 'Certo, anotado aqui.') {
    const msgs: Mensagem[] = [];
    for (let i = 0; i < rodadas; i++) {
      msgs.push(doContato(`r${i}`, texto, -600 + i * 60, { iaProcessada: true }));
      msgs.push(daAnne(`a${i}`, 'Pode me contar um pouco mais?', -600 + i * 60 + 10, `r${i}`));
    }
    return msgs;
  }

  it('respostas imediatas repetidas às mensagens da Anne abrem o disjuntor', () => {
    // Anne responde; 2 s depois chega outra mensagem do contato (textos diferentes, sem sinal automático).
    const linha = (rodadas: number) => {
      const msgs: Mensagem[] = [];
      for (let i = 0; i < rodadas; i++) {
        msgs.push(daAnne(`a${i}`, 'Pode me contar um pouco mais?', -300 + i * 30, `r${i}`));
        msgs.push(doContato(`r${i + 1}`, `Mensagem número ${i + 1} recebida`, -300 + i * 30 + 2, { iaProcessada: true }));
      }
      return msgs;
    };
    const agora = new Date(AGORA.getTime() + 1000);
    expect(detectarCicloRobo(conversa({ mensagens: linha(3) }), 'ultramsg', 'Mensagem nova', [], agora, LIMITES_CICLO_PADRAO)).toBeUndefined();
    expect(detectarCicloRobo(conversa({ mensagens: linha(4) }), 'ultramsg', 'Mensagem nova', [], agora, LIMITES_CICLO_PADRAO)?.motivo).toMatch(/4 respostas em até 5 s/);
    // Pessoa que responde em 20 s não conta como resposta imediata.
    const mais18s = (iso?: string) => new Date(Date.parse(iso ?? '') + 18000).toISOString();
    const devagar = linha(6).map(m => m.de === 'cliente' ? { ...m, dataHora: mais18s(m.dataHora), recebidaEm: mais18s(m.recebidaEm) } : m);
    expect(detectarCicloRobo(conversa({ mensagens: devagar }), 'ultramsg', 'Mensagem nova', [], new Date(AGORA.getTime() + 60000), LIMITES_CICLO_PADRAO)).toBeUndefined();
  });

  it('a mesma mensagem de novo, apesar das respostas da Anne, abre o disjuntor (texto sem sinal automático)', () => {
    const d = triar('Certo, anotado aqui.', { antes: conversaComRobo(2) });
    expect(d).toMatchObject({ acao: 'ignorar', classificacao: 'outro_robo', origem: 'ciclo' });
    expect(d.abrirCiclo).toMatch(/mesma mensagem recebida 3 vezes/);
  });

  it('pessoa que escreve devagar ou com pedido claro nunca é cortada por velocidade', () => {
    expect(triar('Certo, anotado aqui.', { antes: conversaComRobo(1) }).acao).toBe('atender');
    expect(triar('Quero agendar uma consulta, por favor', { antes: conversaComRobo(4, 'Quero agendar uma consulta, por favor') }).acao).toBe('atender');
  });

  it('disjuntor aberto: o robô fica em silêncio; pedido claro de pessoa reabre e resolve o aviso', () => {
    const antes = conversaComRobo(2);
    const d = triar('Certo, anotado aqui.', { antes });
    const c = conversa({ mensagens: [...antes, doContato('atual', 'Certo, anotado aqui.')] });
    const aberta = registrarTriagem(c, 'atual', ['atual'], d, AGORA);
    expect(aberta.agenteAna?.cicloRobo).toMatchObject({ mensagemId: 'atual', ate: new Date(AGORA.getTime() + 24 * 3600000).toISOString() });
    expect(avisosPendentes(aberta).filter(a => a.id.startsWith(PREFIXO_AVISO_CICLO))).toHaveLength(1);
    expect(textoFiltroComercial(aberta.mensagens.at(-1)!.filtroComercial!)).toBe('Possível conversa entre robôs: ignorada pela Anne');

    const robo = doContato('r-novo', 'Tudo certo por aqui!', 30);
    const depois = { ...aberta, mensagens: [...aberta.mensagens, robo] };
    expect(triarMensagem({ conversa: depois, mensagemId: 'r-novo', canal: 'ultramsg', texto: robo.texto, mensagens: [robo], agora: new Date(AGORA.getTime() + 31000) })).toMatchObject({ acao: 'ignorar', origem: 'disjuntor' });

    const pessoa = doContato('p-novo', 'Oi, quero marcar uma consulta com a Dra. Carolina', 60);
    const comPessoa = { ...aberta, mensagens: [...aberta.mensagens, pessoa] };
    const volta = triarMensagem({ conversa: comPessoa, mensagemId: 'p-novo', canal: 'ultramsg', texto: pessoa.texto, mensagens: [pessoa], agora: new Date(AGORA.getTime() + 61000) });
    expect(volta).toMatchObject({ acao: 'atender', liberarCiclo: true });
    const liberada = liberarCicloRobo(comPessoa, new Date(AGORA.getTime() + 61000));
    expect(liberada.agenteAna?.cicloRobo).toBeUndefined();
    expect(avisosPendentes(liberada).filter(a => a.id.startsWith(PREFIXO_AVISO_CICLO))).toHaveLength(0);
  });

  it('disjuntor vencido não segura mais nada', () => {
    const c = conversa({ agenteAna: { cicloRobo: { desde: quando(-90000), ate: quando(-10), motivo: 'x', mensagemId: 'm' } } as NonNullable<Conversa['agenteAna']> });
    const atual = doContato('atual', 'Bom dia, tudo bem?');
    expect(triarMensagem({ conversa: { ...c, mensagens: [atual] }, mensagemId: 'atual', canal: 'ultramsg', texto: atual.texto, mensagens: [atual], agora: AGORA }).acao).toBe('atender');
  });

  it('limites configuráveis pelos segredos ANNE_CICLO_*; valor inválido fica no padrão; chave para desligar', () => {
    expect(limitesCicloRobo({})).toEqual(LIMITES_CICLO_PADRAO);
    expect(limitesCicloRobo({ ANNE_CICLO_RAPIDAS: '6', ANNE_CICLO_HORAS: '2', ANNE_CICLO_SEGUNDOS: 'abc' })).toMatchObject({ respostasRapidas: 6, horas: 2, segundosResposta: 5 });
    expect(limitesCicloRobo({ ANNE_CICLO_DESLIGADO: '1' }).ativo).toBe(false);
    expect(triarMensagem({ conversa: conversa({ mensagens: [...conversaComRobo(2), doContato('atual', 'Certo, anotado aqui.')] }), mensagemId: 'atual', canal: 'ultramsg', texto: 'Certo, anotado aqui.', mensagens: [doContato('atual', 'Certo, anotado aqui.')], agora: new Date(AGORA.getTime() + 1000), limites: { ativo: false } }).acao).toBe('atender');
  });
});

describe('registro do silêncio', () => {
  it('ignorada: marcada, fora da fila de respostas, execução concluída, sem aviso; o turno seguinte não a inclui', () => {
    const c = conversa({ mensagens: [doContato('m1', CASO_REAL, 0, { iaExecucao: { estado: 'executando', tentativas: 1, desde: quando(0) } })] });
    const x = registrarTriagem(c, 'm1', ['m1'], triar(CASO_REAL), AGORA);
    expect(x.mensagens[0]).toMatchObject({ texto: CASO_REAL, iaProcessada: true, iaExecucao: { estado: 'concluida' }, filtroComercial: { resultado: 'comercial', categoria: 'notificacao_automatica', origem: 'texto' } });
    expect(x.avisosEquipe ?? []).toHaveLength(0);
    expect(needsReply(x)).toBe(false);
    expect(textoFiltroComercial(x.mensagens[0]!.filtroComercial!)).toBe('Notificação automática: ignorada pela Anne');
    const comPessoa = { ...x, mensagens: [...x.mensagens, doContato('m2', 'Oi, quero agendar uma consulta', 30)] };
    expect(turnoDoCliente(comPessoa, 'ultramsg', 'm2').ids).toEqual(['m2']);
  });

  it('mensagem separada pela triagem não apaga a origem de captação de quem escreve depois', () => {
    const robo = registrarTriagem(conversa({ mensagens: [doContato('m1', CASO_REAL)] }), 'm1', ['m1'], triar(CASO_REAL), AGORA);
    const comPessoa = { ...robo, mensagens: [...robo.mensagens, doContato('m2', 'Olá Dra. Carolina, gostaria de agendar uma consulta gratuita.', 60)] };
    expect(classificarEntrada(comPessoa).etiquetaAcao).toBe('AC');
  });

  it('equipe confere: um aviso interno só, mesmo repetido, e a conversa continua na fila da equipe', () => {
    const d = triar(CASO_REAL, { extra: { encaminhada: true } });
    const c = conversa({ mensagens: [doContato('m1', CASO_REAL, 0, { encaminhada: true })] });
    const x = registrarTriagem(registrarTriagem(c, 'm1', ['m1'], d, AGORA), 'm1', ['m1'], d, AGORA);
    expect((x.avisosEquipe ?? []).filter(a => a.tipo === 'triagem')).toHaveLength(1);
    expect(avisosPendentes(x)[0]?.prioridade).toBeFalsy();
    expect(needsReply(x)).toBe(true);
    expect(textoFiltroComercial(x.mensagens[0]!.filtroComercial!)).toBe('Notificação automática? A equipe confere (sem resposta da Anne)');
  });
});

// ---------- Anne de ponta a ponta (processarAna), com envio, agenda, modelo e ProJuris substituídos ----------

const mocks = vi.hoisted(() => ({ gerar: vi.fn(), reservar: vi.fn(), ocupados: vi.fn(), enviar: vi.fn(), rel: vi.fn(), processual: vi.fn() }));
vi.mock('@/lib/atendimento/ana-relacionamento.server', () => ({ reconhecerRelacionamentoAna: (...a: unknown[]) => mocks.rel(...a) }));
vi.mock('@/lib/atendimento/ana.functions', () => ({ gerarRespostaAna: mocks.gerar }));
vi.mock('@/lib/atendimento/consulta-processual/fluxo.server', async orig => ({ ...(await orig<object>()), tentarConsultaProcessual: (...a: unknown[]) => mocks.processual(...a) }));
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
const resultado = (extra: Partial<AnaResult> = {}): AnaResult => ({ acao: 'enviar', mensagem: 'Certo.', intencao: 'duvida_geral', encaminhar_humano: false, motivo_aprovacao: '', urgente: false, dados_coletados: { nome: '', cpf: '', email: '', assunto: '' }, proximo_passo: '', ...extra });

function setup(o: { rel?: unknown; patch?: (c: Conversa) => Conversa } = {}) {
  vi.clearAllMocks(); vi.useFakeTimers(); vi.setSystemTime(AGORA);
  const original = conversas[0]; if (!original) throw new Error('Fixture missing');
  // Sem contrato, processos ou consulta: contato novo (a relação de cada teste vem do dublê do reconhecimento).
  const { tipoClienteAgenda: _tipo, consultaAgendada: _consulta, contrato: _contrato, ...fixture } = original;
  const telefone = '5511999600306';
  let saved: Conversa = { ...fixture, modoIA: 'Automática', etapa: 'inicial', horariosOfertados: [], avisosEquipe: [], mensagens: [], timeline: [], agenteAna: { apresentado: false, dados: { nome: '', email: '', cpf: '', assunto: '' } } };
  if (o.patch) saved = o.patch(saved);
  const rpc = vi.fn().mockResolvedValue({ error: null });
  const db = { from(table: string) { let patch: { dados: Conversa } | undefined; let updating = false;
    const result = () => { if (table === 'casos') { if (patch) saved = patch.dados; return { error: null, data: updating ? [{ id: fixture.id }] : { owner_id: 'owner', dados: saved, updated_at: 'revision' } }; } return { error: null, data: table === 'checklist_itens' ? [] : table === 'office_workspace' ? { dados: defaultState } : table === 'atendimento_canal_config' ? { agente_ativo: true, canal_ativo: 'ultramsg', modo_teste: true } : { contato_externo: telefone, telefone_ficticio: telefone, status: 'liberado' } }; };
    const query = { select: () => query, eq: () => query, update: (value: { dados: Conversa }) => { patch = value; updating = true; return query; }, single: async () => result(), maybeSingle: async () => result(), then: (resolve: (value: ReturnType<typeof result>) => unknown) => Promise.resolve(result()).then(resolve) }; return query; }, rpc };
  mocks.rel.mockResolvedValue(o.rel ?? LEAD);
  mocks.gerar.mockResolvedValue(resultado());
  mocks.processual.mockResolvedValue('ignorada');
  mocks.ocupados.mockResolvedValue([]); mocks.enviar.mockResolvedValue({ simulado: false, idExterno: 'envio' });
  let n = 0;
  const processar = (messageId: string) => processarAna(db as unknown as SupabaseClient<Database>, fixture.id, messageId, new Request('http://localhost:8080'));
  return {
    get saved() { return saved; },
    rpc,
    enviados: () => mocks.enviar.mock.calls.map(c => String((c[0] as { texto: string }).texto)),
    chegar(texto: string, extra: Partial<Mensagem> = {}) { const messageId = `ultramsg:${telefone}:${++n}`; saved = { ...saved, mensagens: [...saved.mensagens, { id: messageId, de: 'cliente', canal: 'ultramsg', texto, hora: '10:00', dataHora: new Date().toISOString(), ...extra }] }; return messageId; },
    processar,
    async message(texto: string, extra: Partial<Mensagem> = {}) { const id = this.chegar(texto, extra); await processar(id); return id; },
  };
}

/** Silêncio completo: nenhum envio, nenhuma leitura de agenda, nenhum ProJuris, nenhum modelo, nenhuma reserva. */
function semNenhumaFerramenta() {
  expect(mocks.enviar).not.toHaveBeenCalled();
  expect(mocks.ocupados).not.toHaveBeenCalled();
  expect(mocks.reservar).not.toHaveBeenCalled();
  expect(mocks.gerar).not.toHaveBeenCalled();
  expect(mocks.rel).not.toHaveBeenCalled();
  expect(mocks.processual).not.toHaveBeenCalled();
}

describe('Anne de ponta a ponta: caso real e silêncio', () => {
  it('caso real, contato novo: nada sai, nada é lido, nenhum fluxo começa; a mensagem fica marcada e auditada', async () => {
    const h = setup();
    const log = vi.spyOn(console, 'log');
    const id = await h.message(CASO_REAL);
    semNenhumaFerramenta();
    const m = h.saved.mensagens.find(x => x.id === id);
    expect(m).toMatchObject({ iaProcessada: true, filtroComercial: { resultado: 'comercial', categoria: 'notificacao_automatica' } });
    expect(h.saved.agenteAna?.horariosTeste ?? []).toEqual([]);
    expect(h.saved.agenteAna?.resultado).toBeUndefined();
    expect(h.saved.modoIA).toBe('Automática');
    expect(avisosPendentes(h.saved)).toHaveLength(0);
    expect(h.rpc).toHaveBeenCalledWith('registrar_audit_log', expect.objectContaining({ p_acao: 'triagemMensagem', p_status: 'bloqueado' }));
    const evento = log.mock.calls.flat().map(String).find(x => x.includes('"anne_triagem"'));
    expect(evento).toBeDefined();
    expect(evento).not.toMatch(/5511999600306|entregue/);
    log.mockRestore();
  });

  it('mesma notificação processada três vezes (webhook repetido, recuperação): continua sem nada sair', async () => {
    const h = setup();
    const id = h.chegar(CASO_REAL);
    await h.processar(id); await h.processar(id); await h.processar(id);
    semNenhumaFerramenta();
    expect(h.rpc.mock.calls.filter(c => (c[1] as { p_acao?: string }).p_acao === 'triagemMensagem')).toHaveLength(1);
  });

  it('pedido legítimo processado três vezes: uma resposta só', async () => {
    const h = setup();
    const id = h.chegar('Gostaria de agendar uma consulta gratuita.');
    await h.processar(id); await h.processar(id); await h.processar(id);
    expect(mocks.enviar).toHaveBeenCalledTimes(1);
  });

  it('notificação de entrega durante um agendamento aberto: ignorada, sem mexer nas opções; a escolha seguinte continua', async () => {
    const h = setup();
    await h.message('Gostaria de agendar uma consulta gratuita.');
    const oferecidos = h.saved.agenteAna?.horariosTeste;
    expect(oferecidos).toHaveLength(3);
    const enviadosAntes = mocks.enviar.mock.calls.length;
    const leiturasAntes = mocks.ocupados.mock.calls.length;
    vi.setSystemTime(new Date(AGORA.getTime() + 5 * 60000));
    await h.message(CASO_REAL);
    expect(mocks.enviar.mock.calls.length).toBe(enviadosAntes);
    expect(mocks.ocupados.mock.calls.length).toBe(leiturasAntes);
    expect(h.saved.agenteAna?.horariosTeste).toEqual(oferecidos);
    expect(h.saved.agenteAna?.horarioPendente).toBeUndefined();
    expect(h.enviados().join('\n')).not.toMatch(/não está disponível/);
    // Pessoa escolhe depois: o agendamento segue do ponto em que estava.
    vi.setSystemTime(new Date(AGORA.getTime() + 6 * 60000));
    mocks.gerar.mockResolvedValue(resultado({ intencao: 'agendamento' }));
    await h.message('Pode ser o primeiro horário.');
    expect(h.enviados().at(-1)).toBe(PEDIDO_NOME_AGENDA_ANA);
    expect(h.saved.agenteAna?.horarioPendente).toBe(oferecidos?.[0]);
  });

  it('contato que só mandou spam e depois escreve de verdade: recebe a mensagem institucional com horários reais', async () => {
    const h = setup();
    await h.message('Aproveite nossa promoção de 50%! Só hoje: www.loja.exemplo.com');
    await h.message('Seu código de verificação é 123456.');
    semNenhumaFerramenta();
    vi.setSystemTime(new Date(AGORA.getTime() + 60000));
    await h.message('Olá! Gostaria de agendar uma consulta. Venho pelo site!');
    expect(mocks.enviar).toHaveBeenCalledTimes(1);
    expect(h.enviados()[0]?.startsWith(SAUDACAO_CLIENTE_NOVO)).toBe(true);
    expect(h.saved.agenteAna?.horariosTeste).toHaveLength(3);
  });

  it('cliente ativo encaminha uma notificação: sem resposta automática e sem ler a agenda; a equipe recebe um aviso', async () => {
    const h = setup({ rel: ATIVO, patch: c => ({ ...c, etapa: 'documentos', contrato: 'assinado' }) });
    await h.message(CASO_REAL, { encaminhada: true });
    semNenhumaFerramenta();
    expect(avisosPendentes(h.saved)).toEqual([expect.objectContaining({ tipo: 'triagem' })]);
  });

  it('cliente encaminha uma propaganda como prova e pergunta: é atendido (nunca silenciado)', async () => {
    const h = setup();
    await h.message('Recebi essa mensagem: "Aproveite nossa promoção de 50%! Só hoje!" Isso é golpe? Vocês podem me ajudar?');
    expect(mocks.enviar).toHaveBeenCalledTimes(1);
    expect(h.enviados()[0]).not.toMatch(/não está disponível/);
  });

  it('o modelo lê uma mensagem como automática: nada sai; com pedido claro, a leitura do modelo é descartada', async () => {
    const conhecida = (c: Conversa): Conversa => ({ ...c, agenteAna: { ...c.agenteAna, apresentado: true } as NonNullable<Conversa['agenteAna']>, mensagens: [{ id: 'antiga', de: 'escritorio', canal: 'ultramsg', texto: 'Olá!', hora: '09:00', dataHora: new Date(AGORA.getTime() - 86400000).toISOString(), autor: 'Equipe' }] });
    const h = setup({ patch: conhecida });
    mocks.gerar.mockResolvedValue(resultado({ classificacao_mensagem: 'outro_robo', acao: 'nenhuma', mensagem: '' }));
    await h.message('Esta conversa foi transferida para outro setor.');
    expect(mocks.enviar).not.toHaveBeenCalled();
    expect(h.saved.mensagens.at(-1)?.filtroComercial).toMatchObject({ origem: 'modelo' });

    const h2 = setup({ patch: conhecida });
    mocks.gerar.mockResolvedValue(resultado({ classificacao_mensagem: 'propaganda', mensagem: 'Claro! Posso te ajudar com isso.' }));
    await h2.message('Quero me divorciar, vocês podem me ajudar?');
    expect(h2.saved.mensagens.find(m => m.de === 'cliente' && m.texto.startsWith('Quero me divorciar'))?.filtroComercial).toBeUndefined();
  });

  it('outro robô respondendo em ciclo: o disjuntor abre, nada sai; depois a pessoa com pedido claro é atendida', async () => {
    const t = (s: number) => new Date(AGORA.getTime() + s * 1000).toISOString();
    const historico: Mensagem[] = [];
    for (let i = 0; i < 2; i++) {
      historico.push({ id: `ultramsg:5511999600306:r${i}`, de: 'cliente', canal: 'ultramsg', texto: 'Certo, anotado aqui.', hora: '09:50', dataHora: t(-600 + i * 60), iaProcessada: true });
      historico.push({ id: `a${i}`, de: 'escritorio', canal: 'ultramsg', texto: 'Pode me contar um pouco mais?', hora: '09:50', dataHora: t(-600 + i * 60 + 10), autor: 'Ana · assistente virtual', respostaAnaDe: `ultramsg:5511999600306:r${i}` });
    }
    const h = setup({ patch: c => ({ ...c, agenteAna: { ...c.agenteAna, apresentado: true } as NonNullable<Conversa['agenteAna']>, mensagens: historico }) });
    await h.message('Certo, anotado aqui.');
    semNenhumaFerramenta();
    expect(h.saved.agenteAna?.cicloRobo).toBeDefined();
    expect(avisosPendentes(h.saved).some(a => a.id.startsWith(PREFIXO_AVISO_CICLO))).toBe(true);
    // Mais uma do robô: continua em silêncio.
    vi.setSystemTime(new Date(AGORA.getTime() + 2000));
    await h.message('Tudo certo!');
    semNenhumaFerramenta();
    // A pessoa volta com pedido claro: a Anne responde de novo e o aviso do ciclo é resolvido.
    vi.setSystemTime(new Date(AGORA.getTime() + 120000));
    mocks.gerar.mockResolvedValue(resultado({ mensagem: 'Claro! Vou te ajudar com o agendamento.', intencao: 'agendamento' }));
    await h.message('Oi, quero marcar uma consulta com a Dra. Carolina');
    expect(h.saved.agenteAna?.cicloRobo).toBeUndefined();
    expect(avisosPendentes(h.saved).some(a => a.id.startsWith(PREFIXO_AVISO_CICLO))).toBe(false);
    expect(mocks.enviar).toHaveBeenCalled();
  });
});
