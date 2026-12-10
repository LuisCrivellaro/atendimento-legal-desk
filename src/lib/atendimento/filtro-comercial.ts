import type { Conversa, Mensagem } from '../mock-data';
import { registrarAviso } from './avisos-equipe';
import { origemMensagem } from './secretaria/origem';

/**
 * Filtro de comunicação comercial e automática, antes de qualquer resposta da Anne (produção e simulador).
 * Determinístico e sem modelo: pesa sinais de mensagem que não é atendimento (oferta, curso, assinatura, prospecção
 * para o escritório, lista de transmissão, robô de atendimento e, desde 10/12/2026, notificação de pedido, entrega,
 * pagamento ou reserva, código de verificação, resposta automática de ausência, oferta de crédito, golpe e corrente)
 * contra sinais de quem procura atendimento jurídico (problema próprio com cobrança, contrato, plano, empresa;
 * pedido de consulta; pergunta sobre o escritório).
 * - comercial: a Anne não responde, não inicia atendimento nem agenda; a mensagem fica no histórico, marcada.
 * - duvida: também sem resposta; vai em silêncio para a equipe conferir (aviso interno).
 * - atender: segue o fluxo normal da Anne.
 * Contato já conhecido (cliente, consulta, contrato, conversa com a equipe, mensagem anterior escrita por pessoa)
 * nunca é ignorado sozinho: no máximo vira dúvida para a equipe.
 *
 * Quem usa: `triagem-mensagem.ts` (camada que roda antes de qualquer fluxo da Anne), o relatório do Fernando e a
 * conciliação da fila do advogado.
 */

export type ResultadoFiltroComercial = 'comercial' | 'duvida' | 'atender';

/** Tipo do que não é atendimento (10/12/2026). Decide o rótulo na conversa e o registro, nunca o texto ao cliente. */
export type ClasseAutomatica =
  | 'notificacao_automatica' // pedido, entrega, rastreio, pagamento, reserva de outra empresa
  | 'codigo_verificacao'
  | 'outro_robo' // menu, URA, assistente virtual, protocolo
  | 'resposta_automatica' // ausência, horário de atendimento, "recebemos sua mensagem"
  | 'propaganda' // promoção, cupom, curso, evento, lista de transmissão
  | 'oferta_comercial' // prospecção, plano, assinatura, crédito, empréstimo, cartão
  | 'spam'; // golpe, phishing, corrente

export interface ClassificacaoComercial {
  resultado: ResultadoFiltroComercial;
  pontos: number;
  sinaisComerciais: string[];
  sinaisCliente: string[];
  /** Tipo de maior peso entre os sinais encontrados (sem sinal: undefined). */
  classe?: ClasseAutomatica | undefined;
}

export interface ContextoFiltroComercial {
  /** Cliente, consulta, contrato, vínculo, etapa adiantada, conversa com a equipe ou mensagem anterior de pessoa. */
  contatoConhecido: boolean;
}

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

/** Categorias: o primeiro sinal vale o peso; cada sinal extra da mesma categoria soma 2 (até `maximo`). */
const CATEGORIAS: { nome: string; classe: ClasseAutomatica; peso: number; maximo: number; sinais: RegExp[] }[] = [
  {
    nome: 'lista de transmissão ou descadastro', classe: 'propaganda', peso: 5, maximo: 7,
    sinais: [
      /\b(?:responda|digite|envie|mande)\s+(?:a\s+palavra\s+)?["']?(?:sair|pare|stop|cancelar|remover)\b/,
      /\bpara\s+(?:nao|deixar\s+de)\s+receber\b/,
      /\bdescadastr/,
      /\bnewsletter\b/,
      /\blista\s+de\s+transmissao\b/,
    ],
  },
  {
    nome: 'robô de atendimento de outra empresa', classe: 'outro_robo', peso: 5, maximo: 8,
    sinais: [
      /\b(?:sou|aqui e|eu sou)\s+(?:a|o)\s+(?:assistente|atendente|robo)\s+virtual\b/,
      /\b(?:sou|aqui e|eu sou)\s+(?:a|o)\s+[a-z]+,?\s+(?:(?:a|o|sua|seu)\s+)?(?:assistente|atendente)\s+(?:virtual|digital)\b/,
      /\bassistente\s+(?:virtual|digital)\s+(?:da|do|de)\s+[a-z0-9]/,
      /\bchat\s?bot\b/,
      /\b(?:mensagem|resposta|atendimento)\s+automatic[ao]\b/,
      /\bdigite\s+(?:o\s+)?(?:numero|n[ºo°]|opcao)\b/,
      /\b(?:digite|tecle|envie|responda|mande|selecione|escolha)\s+(?:o\s+(?:numero|n[ºo°]|digito)\s+)?\d{1,2}\s+(?:para|pra|e\s+fale|se)\b/,
      /\bescolha\s+uma\s+das\s+opcoes\b/,
      /\bopc(?:ao|oes)\s+(?:invalida|valida|abaixo|disponiveis)\b/,
      /\bmenu\s+(?:principal|de\s+opcoes|inicial)\b/,
      /\bdigite\s+(?:menu|sair|voltar|inicio|#|\*)/,
      /\b1\s*[-–.)]\s*[a-z][^0-9]{2,60}\b2\s*[-–.)]\s*[a-z]/,
      /\bprotocolo\s+(?:de\s+atendimento\s+)?(?:n[ºo°]|numero)\b/,
      /\bem\s+breve\s+(?:um|uma)\s+(?:de\s+nossos|atendente|consultor)/,
      /\b(?:aguarde|aguardando)\s+(?:um\s+momento|alguns\s+(?:instantes|minutos)|que\s+(?:ja\s+)?(?:um|uma)\s+(?:atendente|de\s+nossos))/,
      /\bnao\s+entendi\b.{0,40}\b(?:digite|escolha\s+uma|opcao\s+valida|opcoes\s+abaixo)/,
    ],
  },
  {
    nome: 'promoção ou oferta', classe: 'propaganda', peso: 3, maximo: 7,
    sinais: [
      /\bpromo(?:cao|cional|coes)\b/,
      /\bofertas?\s+(?:especial|especiais|exclusiva|exclusivas|imperdive|relampago|valida)/,
      /\bdescontos?\s+de\s+(?:ate\s+)?\d/,
      /\b\d{1,2}\s?%\s?(?:de\s+desconto|off)\b/,
      /\bcupom\b/,
      /\bblack\s?friday\b/,
      /\bfrete\s+gratis\b/,
      /\baproveite\b/,
      /\bgaranta\s+(?:ja|agora|o\s+seu|a\s+sua|sua|seu)\b/,
      /\b(?:ultimas|poucas)\s+vagas\b|\bvagas\s+limitadas\b/,
      /\bso\s+(?:hoje|ate\s+amanha)\b|\bpor\s+tempo\s+limitado\b/,
      /\bcondicao\s+especial\b/,
      /\bcompre\s+(?:ja|agora|o\s+seu|a\s+sua)\b/,
      /\b(?:promocao|oferta|liquidacao|desconto)\s+(?:termina|acaba|encerra|vale\s+ate|valida\s+ate)\b/,
    ],
  },
  {
    nome: 'curso, evento ou material', classe: 'propaganda', peso: 3, maximo: 7,
    sinais: [
      /\binscricoes\s+abertas\b/,
      /\b(?:curso|mentoria|workshop|webinar|webinario|imersao|masterclass|palestra|congresso|treinamento|aula\s+gratuita|e-?book)\b[^.!?]{0,80}\b(?:inscri|vagas|garanta|acesse|participe|matricul|link|gratuit|online)/,
      /\b(?:inscreva-se|matricule-se|participe\s+gratuitamente)\b/,
    ],
  },
  {
    nome: 'venda de plano, assinatura ou serviço', classe: 'oferta_comercial', peso: 3, maximo: 7,
    sinais: [
      /\bassine\s+(?:ja|agora|o|a|nosso|nossa)\b/,
      /\bplanos?\s+a\s+partir\s+de\b/,
      /\bpor\s+apenas\s+r\$/,
      /\b(?:teste|periodo)\s+gratis\b|\bperiodo\s+de\s+teste\b/,
      /\bdemonstracao\s+gratuita\b/,
      /\bmensalidades?\s+de\s+apenas\b/,
    ],
  },
  {
    nome: 'prospecção comercial para o escritório', classe: 'oferta_comercial', peso: 3, maximo: 7,
    sinais: [
      /\b(?:seu|sua|para\s+o\s+seu|para\s+a\s+sua)\s+(?:escritorio|banca|empresa|negocio)\b/,
      /\bescritorios?\s+de\s+advocacia\b|\bpara\s+advogad|\badvogados?\s+que\s+(?:querem|desejam)\b/,
      /\bmarketing\s+juridico\b|\btrafego\s+pago\b|\bcaptacao\s+de\s+clientes\b|\bgestao\s+de\s+redes\s+sociais\b/,
      /\b(?:software|sistema|plataforma|ferramenta|solucao)\s+(?:juridic|para\s+advog|para\s+escritor)/,
      /\bgostaria(?:mos)?\s+de\s+apresentar\b|\bapresentar\s+(?:nossa|nossos|nossas|a\s+nossa|o\s+nosso)\b/,
      /\b(?:proposta\s+de\s+parceria|parceria\s+comercial)\b/,
      /\bnossa\s+empresa\s+(?:oferece|trabalha|e\s+especializada)\b|\bsomos\s+(?:uma|a)\s+(?:empresa|agencia|startup|consultoria)\b/,
      /\bagendar\s+uma\s+(?:reuniao|demonstracao|call|apresentacao)\b/,
      /\b(?:falar|conversar)\s+com\s+o\s+responsavel\s+(?:pelo|pela)\s+(?:escritorio|marketing|financeiro|compras|ti)\b/,
    ],
  },
  // 10/12/2026: notificações automáticas de outras empresas. Caso real: "Pedido confirmado! ✅ Tudo será entregue em
  // sua casa entre 07h00 e 08h00 de amanhã!" recebeu "Esse horário não está disponível." e uma lista de horários.
  {
    nome: 'notificação de pedido ou entrega', classe: 'notificacao_automatica', peso: 5, maximo: 9,
    sinais: [
      /\bpedido\s+(?:n[ºo°]?\s*)?#?\s*\d*\s*(?:foi\s+|ja\s+foi\s+|esta\s+)?(?:confirmado|recebido|aprovado|aceito|enviado|despachado|entregue|cancelado|finalizado|pronto|separado|faturado|em\s+(?:preparo|preparacao|separacao|rota|transito|andamento))\b/,
      /\bseu\s+pedid\w*\b[^.!?]{0,30}\b(?:confirmad|recebid|aprovad|enviad|despachad|entregue|saiu|a\s+caminho|chega|esta\s+pronto|em\s+preparo|foi\s+(?:feito|realizado))/,
      /\b(?:saiu|sai|saira|esta\s+saindo|acabou\s+de\s+sair)\s+(?:para|pra|p\/)\s+(?:a\s+)?entrega\b/,
      /\b(?:sera|serao|vai\s+ser|vao\s+ser)\s+entregues?\b[^.!?]{0,30}\b(?:entre\s+(?:as\s+)?\d|em\s+(?:sua|seu)\s+(?:casa|endereco|residencia))/,
      /\b(?:pedido|encomenda|compra|pacote|produto|objeto|remessa|mercadoria)s?\s+(?:ja\s+)?(?:foi|foram)\s+(?:entregue|enviad|despachad|postad)/,
      /\b(?:sua|seu)\s+(?:encomenda|entrega|pacote|objeto|remessa)\b/,
      /\bentrega\s+(?:prevista|programada|agendada|realizada|confirmada|concluida|entre|ate\s+(?:as|o|a)|em\s+ate)\b/,
      /\b(?:pedido|entrega|entregador|encomenda|motorista)\s+(?:ja\s+)?(?:esta|estao)\s+a\s+caminho\b/,
      /\bprevisao\s+de\s+(?:entrega|chegada)\b/,
      /\b(?:codigo|cod)\s+de\s+rastr|\brastreie\b|\brastreamento\b|\bobjeto\s+(?:postado|encaminhado|em\s+transito|saiu)\b|\bsaiu\s+da\s+unidade\b/,
      /\bacompanhe\s+(?:o\s+seu|seu|sua|a\s+sua)\s+(?:pedido|entrega|encomenda|compra)\b/,
      /\bobrigad[oa]\s+(?:pela|por\s+sua|pelo\s+seu)\s+(?:compra|preferencia|pedido)\b/,
    ],
  },
  {
    nome: 'aviso automático de pagamento ou cobrança', classe: 'notificacao_automatica', peso: 5, maximo: 7,
    sinais: [
      /\b(?:seu|sua)\s+(?:boleto|fatura|pagamento|pix|parcela|mensalidade|conta|recarga|assinatura|compra|transferencia)\b[^.!?]{0,40}\b(?:vence|vencera|venceu|vencimento|aprovad|confirmad|recusad|processad|gerad|emitid|disponivel|pendente|em\s+atraso|compensad|efetuad)/,
      /\bevite\s+(?:juros|multa|o\s+corte|a\s+suspensao|o\s+bloqueio|a\s+negativacao)\b/,
      /\blinha\s+digitavel\b/,
    ],
  },
  {
    nome: 'confirmação de reserva ou serviço de outra empresa', classe: 'notificacao_automatica', peso: 5, maximo: 7,
    sinais: [
      /\b(?:seu|sua)\s+(?:voo|embarque|check-?in|reserva|hospedagem|ingresso|corrida|viagem)\b/,
      /\breserva\s+(?:confirmada|cancelada|n[ºo°]|numero)\b/,
      /\b(?:sua|seu)\s+(?:consulta|exame|sessao|atendimento|agendamento|horario)\s+(?:esta|foi|ja\s+esta)\s+(?:confirmad|agendad|marcad|reagendad|cancelad)/,
    ],
  },
  {
    nome: 'código de verificação', classe: 'codigo_verificacao', peso: 6, maximo: 8,
    sinais: [
      /\b(?:seu|o)\s+codigo\s+(?:de\s+)?(?:verificacao|confirmacao|seguranca|acesso|ativacao|autenticacao|validacao)\b[^.!?]{0,20}\b\d{4,8}\b/,
      /\bseu\s+codigo\s+(?:e|:)?\s*\d{4,8}\b/,
      /\b\d{4,8}\s+e\s+(?:o\s+)?seu\s+codigo\b/,
      /\b(?:use|utilize|digite|insira|informe)\s+o\s+codigo\s+\d{4,8}\b/,
      /\bnao\s+(?:compartilhe|informe|repasse|divulgue)\s+(?:este|esse|o\s+seu|seu|o)\s+codigo\b/,
    ],
  },
  {
    nome: 'resposta automática ou de ausência', classe: 'resposta_automatica', peso: 5, maximo: 7,
    sinais: [
      /\bno\s+momento\s+(?:nao\s+)?(?:estamos|estou|nos\s+encontramos)\s+(?:ausentes?|indisponive|fora|sem\s+atendimento|fechad)/,
      /\b(?:o\s+)?nosso\s+horario\s+de\s+(?:atendimento|funcionamento)\b/,
      /\bfora\s+do\s+nosso\s+horario\b|\bestamos\s+fora\s+do\s+horario\b/,
      /\bagradecemos\s+(?:o\s+|pelo\s+|seu\s+|sua\s+)?(?:seu\s+|sua\s+)?(?:contato|mensagem|preferencia)\b/,
      /\bobrigad[oa]\s+por\s+(?:entrar\s+em\s+contato\s+com\s+(?:a|o)\b|nos\s+contatar|escolher)/,
      /\brecebemos\s+(?:a\s+)?sua\s+(?:mensagem|solicitacao)\b/,
      /\b(?:retornaremos|responderemos|atenderemos)\b|\bentraremos\s+em\s+contato\b/,
    ],
  },
  {
    nome: 'texto padrão de atendimento de empresa', classe: 'resposta_automatica', peso: 3, maximo: 5,
    sinais: [
      /\bqualquer\s+duvida,?\s+(?:e\s+so\s+)?(?:pode\s+)?(?:falar|chamar|entrar\s+em\s+contato|nos\s+chamar)\s+(?:com\s+a\s+gente|conosco)/,
      /\b(?:seja\s+)?bem[- ]?vind[oa]\s+(?:a|ao|as|aos)\s+[a-z]/,
      /\b(?:como|em\s+que)\s+(?:posso|podemos)\s+(?:te\s+|lhe\s+|o\s+|a\s+)?ajudar\b/,
      /\bnossa\s+(?:loja|unidade|filial|clinica|farmacia|academia|escola)\s+(?:abre|fecha|funciona|esta\s+aberta|estara|atende)\b/,
      /\b(?:abrimos|fechamos|funcionamos)\s+(?:de|das|a\s+partir|hoje|amanha|ate|aos|todos)\b/,
    ],
  },
  {
    nome: 'oferta de crédito, empréstimo ou cartão', classe: 'oferta_comercial', peso: 4, maximo: 7,
    sinais: [
      /\b(?:emprestimo|credito)\s+(?:consignado\s+)?(?:pre-?aprovado|aprovado\s+para\s+voce|liberado\s+para\s+voce|disponivel\s+para\s+voce|facilitado|na\s+hora|sem\s+consulta)/,
      /\bcartao\s+(?:de\s+credito\s+)?(?:pre-?aprovado|sem\s+anuidade|aprovado\s+para\s+voce)/,
      /\bsimule\s+(?:agora|ja|seu|sua|gratis)\b/,
      /\b(?:taxas?|juros)\s+(?:a\s+partir\s+de|de\s+apenas|reduzid[oa]s?)\b/,
      /\bantecip(?:e|acao\s+d[oe])\s+(?:o\s+)?(?:seu\s+)?(?:saque|fgts|13)/,
      /\bdinheiro\s+(?:rapido|na\s+conta\s+(?:hoje|em))/,
    ],
  },
  {
    nome: 'golpe, phishing ou corrente', classe: 'spam', peso: 5, maximo: 7,
    sinais: [
      /\b(?:clique|acesse|toque)\s+(?:no\s+link|aqui|agora|abaixo)\b.{0,80}\b(?:atualiz|regulariz|desbloque|evitar|resgat|confirmar\s+(?:seus|os)\s+dados|receber)/,
      /\b(?:sua|seu)\s+(?:conta|cpf|cartao|chave\s+pix|whatsapp|cadastro)\s+(?:sera|foi|esta)\s+(?:bloquead|suspens|cancelad|desativad)/,
      /\bvoce\s+(?:foi\s+sorteado|ganhou|acaba\s+de\s+ganhar)\b/,
      /\b(?:resgate|resgatar)\s+(?:seu|sua|o\s+seu)\s+(?:premio|bonus|saldo|valor)\b/,
      /\b(?:repasse|compartilhe|encaminhe|envie)\s+(?:essa\s+mensagem|esta\s+mensagem|para|pra)\s+(?:para\s+)?(?:\d+|todos|seus\s+contatos|o\s+maximo|amigos|grupos)\b/,
      /\bnao\s+quebre\s+(?:a|essa|esta)\s+corrente\b/,
    ],
  },
];

/** Sinais de quem procura atendimento jurídico (problema próprio, pedido de consulta, pergunta ao escritório). */
const CLIENTE: [RegExp, string][] = [
  [/\b(?:fui|fomos|estou\s+sendo|estamos\s+sendo)\s+(?:cobrad|demitid|despedid|mandad[oa]\s+embora|enganad|lesad|prejudicad|negativad|assediad|ameacad|processad|agredid|roubad|furtad|atropelad|discriminad|humilhad|ofendid)/, 'relata problema próprio'],
  [/\b(?:cobranca|cobrancas|desconto|descontos|juros|tarifa|tarifas|multa)\s+(?:indevid|abusiv|errad|que\s+nao)/, 'cobrança contestada'],
  [/\b(?:continuam|continua|estao|esta)\s+(?:me\s+)?cobrando\b/, 'cobrança contestada'],
  [/\b(?:meu|minha|meus|minhas)\s+(?:plano|contrato|processo|beneficio|aposentadoria|salario|rescisao|ferias|fgts|inss|pensao|divorcio|guarda|nome|cpf|filh[oa]s?|marido|esposa|ex|carteira|patrao|chefe|consulta|caso|direito|direitos|indenizacao|pedido|compra|boleto|fatura|conta|encomenda|emprestimo|cartao)\b/, 'fala do próprio caso'],
  [/\b(?:nao|nunca)\s+(?:me\s+)?(?:pagaram|pagou|querem|quer|deixam|deixa|aceitam|devolvem|devolveram|liberam|liberaram|cumpriram|cumpre|reembolsaram|entregaram|chegou)\b/, 'relata descumprimento'],
  [/\bnao\s+consigo\s+(?:cancelar|receber|sacar|resolver|falar)\b/, 'relata descumprimento'],
  [/\b(?:negou|negaram|negado|negada|cancelaram|bloquearam|cortaram|suspenderam)\b/, 'relata negativa'],
  [/\b(?:quero|queria|preciso|gostaria\s+de|posso|como\s+faco\s+para)\s+(?:processar|entrar\s+com|abrir\s+(?:um\s+)?processo|cancelar\s+(?:o|meu|minha|a|esse|essa)|reclamar|saber\s+(?:se|sobre)|uma\s+consulta|agendar|marcar|falar\s+com\s+(?:a\s+)?(?:doutora|dra|advogad)|ajuda|orientacao)\b/, 'pede atendimento'],
  [/\b(?:voces|a\s+doutora|a\s+dra|o\s+escritorio|a\s+senhora)\s+(?:atende|atendem|trabalha|trabalham|faz|fazem|pega|pegam|cuida|cuidam|resolve|resolvem)\b/, 'pergunta se o escritório atende'],
  [/\b(?:voces|vcs|a\s+doutora|a\s+dra|a\s+senhora)\s+(?:pode|podem|poderia|poderiam|consegue|conseguem)\s+(?:me\s+)?(?:ajudar|orientar|ver\s+isso|olhar|analisar)\b/, 'pede ajuda ao escritório'],
  [/\brecebi\s+(?:uma|um|essa|esta|esse|este|isso|isto)\s+(?:oferta|proposta|cobranca|notificacao|intimacao|carta|citacao|mensagem|propaganda|ligacao|e-?mail|sms|boleto|aviso|comunicado)?\b/, 'pergunta sobre algo que recebeu'],
  [/\b(?:tenho\s+direito|meus\s+direitos|e\s+legal\s+isso|isso\s+e\s+legal|pode\s+isso|e\s+golpe|sera\s+que\s+e\s+golpe|isso\s+e\s+golpe|e\s+verdade\s+isso|o\s+que\s+(?:eu\s+)?faco)\b/, 'dúvida jurídica própria'],
];

/** Só o assunto (sem pedido nem problema próprio): não protege sozinho uma mensagem claramente comercial. */
const ASSUNTO_JURIDICO = /\b(?:golpe|fraude|procon|reclame\s+aqui|danos?\s+morais|indenizacao|demitid|acidente\s+de\s+trabalho|auxilio-?doenca|aposentadoria|pensao\s+alimenticia|divorcio|inventario|despejo|rescisao)\b/;

export function classificarMensagemComercial(texto: string, contexto: ContextoFiltroComercial): ClassificacaoComercial {
  const t = fold(texto);
  if (!t) return { resultado: 'atender', pontos: 0, sinaisComerciais: [], sinaisCliente: [] };
  let pontos = 0;
  const sinaisComerciais: string[] = [];
  let classe: ClasseAutomatica | undefined;
  let maior = 0;
  for (const cat of CATEGORIAS) {
    const n = cat.sinais.filter(r => r.test(t)).length;
    if (!n) continue;
    const valor = Math.min(cat.maximo, cat.peso + (n - 1) * 2);
    pontos += valor;
    sinaisComerciais.push(cat.nome);
    if (valor > maior) { maior = valor; classe = cat.classe; }
  }
  // Link sozinho não é comercial; reforça quando já há intenção comercial.
  if (pontos > 0 && /https?:\/\/|www\.|\bbit\.ly\b/.test(t)) { pontos += /utm_|\bbit\.ly\b|wa\.me\/\d+\?text=/.test(t) ? 2 : 1; sinaisComerciais.push('link de divulgação'); }
  const sinaisCliente = [...new Set(CLIENTE.filter(([r]) => r.test(t)).map(([, s]) => s))];
  const assunto = ASSUNTO_JURIDICO.test(t);

  let resultado: ResultadoFiltroComercial;
  if (pontos === 0) resultado = 'atender';
  // Pedido ou problema próprio (inclusive quem encaminha uma propaganda ou cobrança como prova): atende; só uma
  // mensagem com sinais de várias categorias automáticas vai para a equipe conferir. Antes de 10/12/2026 o limite
  // era 8 pontos, e "Recebi essa propaganda, é golpe?" com o anúncio colado ficava sem resposta.
  else if (sinaisCliente.length) resultado = pontos >= 12 ? 'duvida' : 'atender';
  else if (contexto.contatoConhecido) resultado = pontos >= 4 ? 'duvida' : 'atender';
  // Só o assunto jurídico (ex.: curso sobre aposentadoria): nunca ignorado sem a equipe ver.
  else if (assunto) resultado = pontos >= 3 ? 'duvida' : 'atender';
  else resultado = pontos >= 5 ? 'comercial' : pontos >= 3 ? 'duvida' : 'atender';
  return { resultado, pontos, sinaisComerciais, sinaisCliente: assunto ? [...sinaisCliente, 'assunto jurídico'] : sinaisCliente, classe };
}

/**
 * Contato já conhecido pelo escritório: nunca ignorado automaticamente. Relação real (consulta, contrato, processo,
 * cadastro, vínculo, reserva, funil, etapa), mensagem da equipe, ou mensagem anterior do contato escrita por pessoa.
 * Desde 10/12/2026 as respostas da Anne e das automações não contam sozinhas: no caso real, a Anne tinha respondido à
 * notificação anterior do robô de entrega, e isso fazia o robô passar por "contato conhecido".
 */
export function contextoFiltroComercial(c: Conversa, mensagemId: string, turnoIds: string[] = []): ContextoFiltroComercial {
  const a = c.agenteAna;
  const fora = new Set([mensagemId, ...turnoIds]);
  const relacao = !!c.consultaAgendada || !!c.contrato || c.etapa !== 'inicial' || (c.processos?.length ?? 0) > 0
    || c.tipoClienteAgenda === 'cadastrado' || !!a?.vinculoProjuris || !!a?.reservaCalendar || !!c.funilInternacional;
  if (relacao) return { contatoConhecido: true };
  const equipe = c.mensagens.some(m => !fora.has(m.id) && m.de === 'escritorio' && origemMensagem(m) === 'equipe');
  // Mensagem anterior do contato que não foi separada pela triagem nem parece, ela mesma, automática ou comercial.
  const pessoa = c.mensagens.some(m => !fora.has(m.id) && m.de === 'cliente' && !m.filtroComercial && !m.apagadaParaTodos
    && m.tipo !== 'audio' && (!!m.arquivo || classificarMensagemComercial(m.texto ?? '', { contatoConhecido: false }).pontos === 0 && !!(m.texto ?? '').trim()));
  return { contatoConhecido: equipe || pessoa };
}

/** Marca a mensagem, encerra a execução da Anne para ela e, na dúvida, avisa a equipe em silêncio. */
export function registrarFiltroComercial(c: Conversa, mensagemId: string, cls: ClassificacaoComercial, agora = new Date()): Conversa {
  if (cls.resultado === 'atender') return c;
  const em = agora.toISOString();
  const marca: NonNullable<Mensagem['filtroComercial']> = { resultado: cls.resultado, motivos: cls.sinaisComerciais.slice(0, 4), em, ...(cls.classe ? { categoria: cls.classe } : {}) };
  const marcada: Conversa = {
    ...c,
    mensagens: c.mensagens.map(m => m.id === mensagemId ? { ...m, filtroComercial: marca, ...(m.iaExecucao ? { iaExecucao: { ...m.iaExecucao, estado: 'concluida' as const } } : {}) } : m),
  };
  if (cls.resultado === 'comercial') return marcada;
  return registrarAviso(marcada, {
    id: `filtro-comercial:${mensagemId}`, tipo: 'triagem', criadoEm: em,
    texto: `Mensagem que parece comercial (${cls.sinaisComerciais.slice(0, 2).join(', ')}): a Anne não respondeu. Conferir se é cliente.`,
  }, false);
}

export const TEXTO_FILTRO: Record<'comercial' | 'duvida', string> = {
  comercial: 'Comunicação comercial: ignorada pela Anne',
  duvida: 'Parece comercial: a equipe confere (sem resposta da Anne)',
};

/** Rótulo curto de cada tipo, para a conversa e o registro (sem conteúdo da mensagem). */
export const ROTULO_CLASSE: Record<ClasseAutomatica | 'ambigua', string> = {
  notificacao_automatica: 'Notificação automática',
  codigo_verificacao: 'Código de verificação',
  outro_robo: 'Mensagem de outro robô',
  resposta_automatica: 'Resposta automática',
  propaganda: 'Propaganda',
  oferta_comercial: 'Oferta comercial',
  spam: 'Spam ou golpe',
  ambigua: 'Mensagem sem pedido de atendimento',
};

/** Texto mostrado abaixo da mensagem marcada na conversa. */
export function textoFiltroComercial(marca: NonNullable<Mensagem['filtroComercial']>): string {
  const rotulo = marca.categoria ? ROTULO_CLASSE[marca.categoria] : undefined;
  if (marca.origem === 'ciclo' || marca.origem === 'disjuntor') return 'Possível conversa entre robôs: ignorada pela Anne';
  if (!rotulo) return TEXTO_FILTRO[marca.resultado];
  return marca.resultado === 'comercial' ? `${rotulo}: ignorada pela Anne` : `${rotulo}? A equipe confere (sem resposta da Anne)`;
}
