/**
 * Consulta processual da Anne (30/11/2026), camada 1: o que o cliente quer. Puro, sem modelo.
 *
 * - Pedido claro de andamento ("como está meu processo?", "saiu alguma decisão?", "o juiz já respondeu?") é andamento
 *   em qualquer contexto.
 * - Pergunta genérica ("Alguma novidade?", "Já teve algum retorno?", "Tem alguma previsão?") depende do contexto:
 *   agenda em curso, retorno prometido pela equipe ou outro assunto recente a afastam; assunto recente de processo
 *   ou a classificação do modelo a confirmam; sem contexto nenhum, segue para a identificação, que só responde se o
 *   número for de um cliente com processo.
 * - Dúvida jurídica (testemunha, comparecer, desistir, acordo, valores, outra ação, faltar, direito) vai à Dra.
 *   Carolina; misturada com pedido de andamento, a Anne responde o andamento e encaminha a dúvida.
 * - Pedido sobre processo de outra pessoa e instruções dirigidas à IA nunca liberam informação.
 *
 * Correção de 03/12/2026 (clientes sem resposta): antes de qualquer regra o texto passa por `normalizarPedido`
 * (erros de digitação perto de palavras-chave, abreviações de WhatsApp, letras repetidas, fala transcrita sem
 * pontuação), e a leitura deixou de depender só de frases prontas: assunto do processo + pergunta sobre a situação em
 * qualquer ordem ("andou alguma coisa no meu processso?", "e a minha pensão, como q ta?") é pedido claro. Dinheiro,
 * prazo para receber e previsão de resultado ("quando vou receber a pensão atrasada?") são dúvida para pessoas.
 */
import { pedidoHumano } from '../ana-scheduling';
import { pedidoSobreTerceiro } from '../consulta-processo';
import { possivelInjecao } from '../secretaria/seguranca';

const foldBase = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

// ---------- Normalização (erros de digitação, abreviações, fala transcrita) ----------
/** Palavras-chave corrigidas por proximidade: "prosseso", "porcesso", "andamemto", "atualisaçao", "novidadi". */
const VOCABULARIO = [
  'processo', 'processos', 'processual', 'andamento', 'andamentos', 'atualizacao', 'atualizacoes', 'atualizar', 'atualizado',
  'novidade', 'novidades', 'noticia', 'noticias', 'movimentacao', 'movimentacoes', 'movimentou', 'audiencia', 'audiencias',
  'pericia', 'sentenca', 'decisao', 'julgamento', 'despacho', 'tramitacao', 'situacao', 'resposta', 'retorno', 'previsao',
  'trabalhista', 'pensao', 'alimentos', 'divorcio', 'inventario', 'aposentadoria', 'beneficio', 'indenizacao', 'advogado',
  'advogada', 'doutora', 'gostaria', 'queria', 'alguma', 'algum', 'nenhuma',
];
const VOCAB = new Set(VOCABULARIO);
/** Palavras comuns que não podem ser "corrigidas" para uma palavra-chave. */
const PROTEGIDAS = new Set(['procuro', 'procura', 'processar', 'pensei', 'pensar', 'pensou', 'decidi', 'decide', 'decidiu', 'situado', 'resposto', 'aguarda', 'alguem', 'algumas', 'alguns', 'queriam', 'audio', 'audios', 'advogar', 'retornar', 'retornou', 'noticiar', 'periodo', 'sentenciou', 'sentado', 'andamos', 'andando']);
const ABREVIACOES = new Map<string, string>(Object.entries({
  q: 'que', oq: 'o que', vc: 'voce', vcs: 'voces', td: 'tudo', tb: 'tambem', tbm: 'tambem', pra: 'para', pro: 'para o', naum: 'nao',
  nvd: 'novidade', nvdd: 'novidade', nvds: 'novidades', novid: 'novidade', atualiz: 'atualizacao', att: 'atualizacao',
  proc: 'processo', processu: 'processo', procesu: 'processo', prosesu: 'processo', prosessu: 'processo', pf: 'por favor', pfv: 'por favor', pfvr: 'por favor', obg: 'obrigado', obgd: 'obrigado',
  juis: 'juiz', juizz: 'juiz', jui: 'juiz', dr: 'doutor', dra: 'doutora', msg: 'mensagem', hj: 'hoje', qdo: 'quando', qnd: 'quando', qto: 'quanto',
  tah: 'ta', eh: 'e', ne: '', blz: 'beleza', aki: 'aqui', sobr: 'sobre', mto: 'muito', mt: 'muito', dps: 'depois',
}));

/** Distância de edição com transposição (Damerau, versão de alinhamento ótimo), até `limite`. */
function distancia(a: string, b: string, limite: number): number {
  if (Math.abs(a.length - b.length) > limite) return limite + 1;
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0]![j] = j;
  for (let i = 1; i <= a.length; i++) {
    let menor = Infinity;
    for (let j = 1; j <= b.length; j++) {
      const custo = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + custo);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, d[i - 2]![j - 2]! + 1);
      d[i]![j] = v;
      menor = Math.min(menor, v);
    }
    if (menor > limite) return limite + 1;
  }
  return d[a.length]![b.length]!;
}

function corrigirPalavra(p: string): string {
  if (p.length < 5 || VOCAB.has(p) || PROTEGIDAS.has(p) || /\d/.test(p)) return p;
  const limite = p.length >= 8 ? 2 : 1;
  let melhor: string | undefined, menor = limite + 1;
  for (const v of VOCABULARIO) {
    if (v[0] !== p[0] && v[0] !== p[1]) continue;
    const dist = distancia(p, v, limite);
    if (dist < menor) { menor = dist; melhor = v; }
  }
  return melhor ?? p;
}

/**
 * Texto do cliente pronto para a leitura: sem acentos, minúsculo, letras repetidas encurtadas ("processooo"),
 * abreviações de WhatsApp expandidas ("vc", "nvd", "q") e palavras-chave com erro de digitação corrigidas. Mantém
 * "?" e quebras de linha (mensagens em várias partes).
 */
export function normalizarPedido(texto: string): string {
  return foldBase(texto)
    .replace(/[“”"'`´]/g, ' ')
    .replace(/([a-z])\1{2,}/g, '$1$1')
    .split('\n')
    .map(linha => linha.split(/(\s+|[,.;:!?()]+)/).map(t => {
      if (!/^[a-z0-9]+$/.test(t)) return t;
      const abrev = ABREVIACOES.get(t);
      if (abrev !== undefined) return abrev;
      return corrigirPalavra(t.replace(/([a-z])\1+$/, '$1'));
    }).join('').replace(/\s+/g, ' ').trim())
    .join('\n');
}

const fold = (s: string) => normalizarPedido(s);
const SAUDACAO = /^(?:(?:oi+e?|ola|opa|bom dia|boa tarde|boa noite|tudo bem|tudo bom|tudo certo|como vai|como vao|dra|doutora|doutor|carolina|fernando|anne?|equipe|pessoal|desculpa(?: incomodar)?|com licenca)[\s,!.?]*)+/;

const PROCESSO = '(?:processo|acao|causa|caso)';
const ANDAMENTO_FORTE: RegExp[] = [
  /\bandamento/,
  /\bmovimenta(?:cao|coes|do|da|ram|ou)\b/,
  new RegExp(`\\b(?:meu|minha|nosso|nossa|o|a)\\s+${PROCESSO}\\b.{0,40}\\b(?:andando|andou|anda|parado|parada|correndo|caminhando|novidade|noticia|atualiza\\w*|status|situacao|como (?:esta|ta|anda|vai))`),
  new RegExp(`\\bcomo\\s+(?:esta|ta|anda|vai|ficou|segue)\\s+(?:o\\s+|a\\s+)?(?:meu\\s+|minha\\s+|nosso\\s+|nossa\\s+)?${PROCESSO}\\b`),
  new RegExp(`\\b(?:novidades?|noticias?|atualizac\\w*|retornos?|respostas?|posic\\w*|previsao|previsoes)\\b.{0,30}\\b(?:do|da|no|na|sobre o|sobre a|de|dos|das)\\s+(?:meu\\s+|minha\\s+|meus\\s+|minhas\\s+)?(?:processos?|acao|acoes|causa|caso)\\b`),
  /\bsaiu\b.{0,25}\b(?:decisao|sentenca|resultado|julgamento|despacho|alguma coisa|resposta do juiz)\b/,
  /\bjuiz(?:a)?\b.{0,30}\b(?:respondeu|decidiu|deu|julgou|sentenciou|marcou|despachou|falou|se manifestou|ja)\b/,
  /\btem\s+(?:alguma\s+)?(?:audiencia|pericia)\b|\b(?:audiencia|pericia)\b.{0,20}\b(?:marcad|agendad|designad)|\bquando\s+(?:e|sera|vai ser|fica)\s+(?:a\s+|minha\s+)?(?:audiencia|pericia)\b/,
  new RegExp(`\\b(?:status|situacao)\\s+(?:do|da|de)\\s+(?:meu\\s+|minha\\s+)?${PROCESSO}`),
  new RegExp(`\\bgostaria de saber como (?:esta|anda|ta|vai)\\b.{0,20}\\b${PROCESSO}`),
  // "E o meu processo?", "E a ação trabalhista?", "E quanto ao meu processo antigo?"
  new RegExp(`^e\\s+(?:quanto\\s+(?:ao|a)\\s+|sobre\\s+(?:o|a)\\s+|(?:o|a)\\s+)(?:meu\\s+|minha\\s+|nosso\\s+|nossa\\s+)?${PROCESSO}\\b`),
];
const GENERICO = /\b(?:alguma|algum|tem|teve|ha|houve|ja tem|ja teve|nenhuma|nenhum)\s+(?:novidades?|noticias?|atualizac(?:ao|oes)|retorno|resposta|posicao|coisa nova|previsao|novo)\b|^(?:e\s+)?(?:as\s+)?(?:novidades?|noticias?|atualizac(?:ao|oes))\s*[?!.]*$|\btem\s+(?:alguma\s+)?previsao\b|\bmais atualizac(?:ao|oes)\b|^e (?:ai|entao)\s*[?!.]*$|\b(?:tem|teve|ha|houve)\s+(?:algo|alguma coisa)(?:\s+nov[oa])?\b|^nada ainda\b|^ja saiu (?:algo|alguma coisa)?\s*[?!.]*$|\balguma (?:informacao|posicao)\b/;
const ENCERRADO = new RegExp(`\\b(?:antig[oa]s?|arquivad[oa]s?|encerrad[oa]s?|finalizad[oa]s?|terminad[oa]s?|que (?:ja )?(?:acabou|terminou|encerrou|foi arquivad[oa])|ja (?:acabou|terminou|encerrou))\\b.{0,30}\\b${PROCESSO}|\\b${PROCESSO}s?\\b.{0,30}\\b(?:antig[oa]s?|arquivad[oa]s?|encerrad[oa]s?|finalizad[oa]s?|que (?:ja )?(?:acabou|terminou|encerrou))\\b`);

const DUVIDA_JURIDICA: RegExp[] = [
  /\btestemunh\w*\b.{0,80}\b(?:pode|podem|posso|preciso|precisa|devo|deve|como|participar|levar|ir|video|chamada|online|depor|falar)\b|\b(?:pode|posso|preciso|devo|como)\b.{0,60}\btestemunh/,
  /\b(?:preciso|tenho que|devo|precisa|e obrigatorio)\s+(?:mesmo\s+)?(?:ir|comparecer|estar presente|participar)\b.{0,40}\b(?:audiencia|pericia|forum|tribunal|juiz|vara)\b|\bcomparecer pessoalmente\b/,
  /\bdesist\w*\b.{0,30}\b(?:processo|acao|causa)\b|\b(?:processo|acao|causa)\b.{0,30}\bdesist/,
  /\b(?:devo|vale a pena|e bom|compensa|aceito|aceitar|recusar|recuso)\b.{0,40}\bacordo\b|\bproposta de acordo\b/,
  /\bquanto\s+(?:eu\s+)?(?:vou|irei|devo|posso|vai)\s+(?:receber|ganhar|pagar)\b|\bvalor\b.{0,20}\b(?:vou|irei|vai)\s+receber\b|\bquanto\s+(?:vale|e)\s+(?:minha|a|o meu|meu)\s+(?:causa|acao|processo)\b/,
  /\b(?:posso|da pra|consigo|e possivel|da para)\s+(?:entrar|abrir|ajuizar|mover|processar)\b.{0,30}\b(?:outra|nova|mais uma|outro|novo)\s+(?:acao|processo)\b/,
  /\bo que acontece se\b|\bse eu (?:faltar|nao for|nao comparecer|nao puder ir)\b/,
  /\btenho direito\b|\bmeus direitos\b|\bvou ganhar\b|\bchances?\b.{0,20}\b(?:ganhar|vitoria|exito|sucesso)\b/,
  /\bo que (?:significa|quer dizer)\b|\bo que (?:eu\s+)?(?:devo|preciso|tenho que)\s+fazer\b|\bposso recorrer\b|\bcabe recurso\b|\bda pra recorrer\b|\bprazo para recorrer\b/,
  // 03/12/2026: dinheiro, prazo para receber e previsão de resultado ou de tempo vão para pessoas (caso real de 30/11:
  // "como está o processo? Para que eu possa receber as pensão em atraso, e regularizar os valores?").
  /\bquando\s+(?:e que\s+)?(?:eu\s+)?(?:vou|vai|irei|iremos|poderei|posso|devo|vamos)\s+(?:receber|ganhar|sacar|levantar|ter (?:o|meu) dinheiro|ser pag[oa])\b/,
  /\breceber\b.{0,50}\b(?:atrasad\w*|em atraso|atraso|valores?|dinheiro|indenizacao|retroativ\w*|diferencas?)\b|\b(?:valores?|pensao|pensoes|parcelas?|pagamentos?)\s+(?:atrasad\w*|em atraso)\b/,
  /\bregulariz\w*\b.{0,40}\b(?:valores?|pagamentos?|pensao|pensoes|parcelas?|divida)\b/,
  /\bquanto tempo\b.{0,40}\b(?:demora|falta|vai demorar|leva|vai levar|para acabar|para terminar|para sair|ate)\b|\bquando\b.{0,25}\b(?:acaba|termina|vai acabar|vai terminar|finaliza|encerra)\b.{0,15}\b(?:processo|acao|causa|caso)?/,
  /\bprevisao\s+(?:de|do|da|para)\s+(?:quando|termino|fim|pagamento|receber|recebimento|sentenca|julgamento|acabar|terminar)\b|\bvai dar certo\b|\b(?:vamos|vou)\s+(?:conseguir|ganhar|perder)\b|\bestrategia\b/,
];

// ---------- Leitura por sentido (03/12/2026) ----------
/** Assunto do processo: o processo em si, a ação pelo tema ("minha pensão", "o divórcio") ou atos do juízo. */
const ASSUNTO_PROC = /\b(?:processos?|processual|acao|acoes|causa|(?:meu|o|esse|este|nosso) caso|audiencias?|pericia|juiz[a]?|sentenca|julgamento|despacho|vara|forum|tribunal|(?:minha|a|da|na|sobre a) pensao|alimentos|divorcio|inventario|aposentadoria|beneficio do inss|(?:a|da|minha) indenizacao|(?:acao|causa|processo) trabalhista|trabalhista|guarda)\b/;
/** Pergunta sobre a situação: como está, novidade, andou, saiu, resposta, previsão, em que pé. */
const SITUACAO = /\b(?:andamentos?|andou|andando|anda|parad[oa]|novidades?|noticias?|atualizac(?:ao|oes)|atualizad[oa]|atualizar|movimentac(?:ao|oes)|movimentou|situacao|status|como (?:esta|ta|anda|vai|ficou|segue|fica|estao|tao|andam)|em que pe|saiu|sai|teve|tem algo|deu algo|aconteceu|resposta|respondeu|retorno|posicao|previsao|resultado|evolu\w*|progress\w*|tramit\w*|decidiu|julgou|marcad[oa]|marcou|designad[oa]|alguma coisa|algo novo|(?:tem|ha|teve) de novo|algo de novo|coisa de novo|nada ainda|ja (?:foi|saiu|teve|tem)|saber (?:d[oa]s?|sobre|como|se|o que)|informac(?:ao|oes)|alguma posicao)\b/;
/** Assunto que não é o processo: agenda, documentos, contrato, pagamento ao escritório, consulta com a Dra. */
const OUTRO_ASSUNTO = /\b(?:consulta (?:marcada|agendada|de hoje|de amanha)|minha consulta|a consulta|horarios?|agendar|agendamento|remarcar|reuniao|documentos?|contrato|boleto|pix|honorarios?|assinatura|assinar|procuracao|comprovante|link|meet|reembolso|nota fiscal)\b/;
/** Pedido para alguém conferir o processo (o verbo logo antes do processo, para não pegar "ver os documentos"). */
const VER_PROCESSO = /\b(?:ver|olhar|verificar|checar|conferir|consultar|acompanhar|dar uma olhada|da uma olhada|olhada)\s+(?:(?:n?o|n?a|como (?:esta|anda|ta)|pra mim|para mim)\s+)?(?:(?:meu|minha|nosso|nossa)\s+)?(?:processos?|acao|causa|caso)\b/;
const PERGUNTA = /\?|\b(?:queria|gostaria|quero|preciso|poderia|pode|podia|consegue|tem como|me (?:fala|diz|diga|informa|informe|passa|atualiza)|saber|ver|verificar|olhar|conferir|alguma|algum|como|qual|quando|ja|e o|e a|e ai|e entao)\b/;

/**
 * Pedido de andamento lido pelo sentido: o assunto do processo e uma pergunta sobre a situação na mesma parte da
 * mensagem (qualquer ordem, a até ~8 palavras de distância), ou "e o/a (meu/minha) <assunto>?" logo depois do
 * cumprimento. Outro assunto do escritório (agenda, contrato, pagamento) sem o processo nunca conta.
 */
export function pedidoPorSentido(texto: string): boolean {
  for (const parte0 of fold(texto).split(/\n|(?<=[?!.])\s+/)) {
    const parte = parte0.replace(SAUDACAO, '').trim();
    if (!parte || !ASSUNTO_PROC.test(parte)) continue;
    if (OUTRO_ASSUNTO.test(parte) && !/\b(?:processos?|acao|causa)\b/.test(parte)) continue;
    if (/^e\s+(?:quanto\s+(?:ao|a)\s+|sobre\s+(?:o|a)\s+|(?:o|a|os|as)\s+)?(?:meu|minha|meus|minhas|nosso|nossa|do|da)?\s*\S*\s*\S*\s*\??$/.test(parte) && parte.split(' ').length <= 6) return true;
    // "Alguém pode ver meu processo?", "dá uma olhada na minha ação": pedido para conferir o processo.
    if (VER_PROCESSO.test(parte) && PERGUNTA.test(parte)) return true;
    const palavras = parte.split(/\s+/);
    const iAssunto = palavras.flatMap((_, i) => (ASSUNTO_PROC.test(palavras.slice(i, i + 3).join(' ')) ? [i] : []));
    const iSituacao = palavras.flatMap((_, i) => (SITUACAO.test(palavras.slice(i, i + 3).join(' ')) ? [i] : []));
    if (iAssunto.some(a => iSituacao.some(s => Math.abs(a - s) <= 8)) && PERGUNTA.test(parte)) return true;
  }
  return false;
}

export type Intencao =
  | { tipo: 'nenhuma' }
  | { tipo: 'andamento'; generico: boolean; incluirEncerrados: boolean; duvidaJuridica: boolean; pedeHumano: boolean }
  | { tipo: 'duvida_juridica' }
  | { tipo: 'selecao'; opcao: number }
  | { tipo: 'selecao_invalida' }
  | { tipo: 'terceiro' }
  | { tipo: 'suspeita' };

export interface ContextoIntencao {
  /** Lista de processos enviada pela Anne e ainda a última mensagem do escritório: quantidade de opções. */
  opcoesSelecao?: number | undefined;
  /** Agendamento, confirmação, lembrete, remarcação ou automação aguardando resposta. */
  agendaEmCurso: boolean;
  /** Última mensagem do escritório: quem escreveu, o texto e há quantas horas. */
  ultimaEscritorio?: { origem: string; texto: string; horas: number } | undefined;
  /** Assunto das mensagens recentes (até 30 dias) antes deste turno. */
  assuntoRecente?: 'processo' | 'outro' | undefined;
  /** Classificação do modelo, quando a mensagem passou por ele. */
  intencaoModelo?: string | undefined;
}

const PROMESSA_EQUIPE = /\b(?:vou|vamos|irei|iremos|ja vou) (?:verificar|ver|conferir|consultar|analisar|retornar|te retornar|responder|falar com|enviar|mandar)\b|\b(?:te|lhe) (?:retorno|retornamos|respondemos|aviso|avisamos)\b|\baguard[ae]\b|\bassim que (?:possivel|tiver|souber)\b/;

const ORDINAIS: Record<string, number> = { primeiro: 1, primeira: 1, segundo: 2, segunda: 2, terceiro: 3, terceira: 3, quarto: 4, quarta: 4, quinto: 5, quinta: 5, sexto: 6, sexta: 6, setimo: 7, setima: 7, oitavo: 8, oitava: 8, nono: 9, nona: 9, decimo: 10, decima: 10 };

/** Resposta com o número da opção ("2", "o 2", "processo 2", "opção 2", "2️⃣", "o segundo"); outro texto → undefined. */
export function opcaoNumerica(texto: string): number | undefined {
  const t = foldBase(texto).replace(/⃣|️/g, '').replace(/[.!)]+$/, '').replace(/\s*(?:,?\s*(?:por favor|pf|pfv|obrigad[oa]|obg))+\s*$/, '').trim();
  const m = /^(?:(?:o|a|e|e o|e a|quero o|quero a|seria o|seria a)\s+)?(?:(?:processo|opcao|numero|n|no|nº|item)\s*)?(\d{1,2})$/.exec(t);
  if (m) return Number(m[1]);
  const o = /^(?:(?:o|a)\s+)?(primeir[oa]|segund[oa]|terceir[oa]|quart[oa]|quint[oa]|sext[oa]|setim[oa]|oitav[oa]|non[oa]|decim[oa])(?:\s+(?:processo|opcao))?$/.exec(t);
  return o ? ORDINAIS[o[1]!] : undefined;
}

export function pedidoAndamentoForte(texto: string): boolean {
  const t = fold(texto).replace(SAUDACAO, '');
  return ANDAMENTO_FORTE.some(r => r.test(t)) || pedidoPorSentido(texto);
}
export function pedidoGenerico(texto: string): boolean {
  const t = fold(texto).replace(SAUDACAO, '').trim();
  return GENERICO.test(t);
}
export function duvidaJuridica(texto: string): boolean {
  const t = fold(texto).replace(/\bde acordo\b/g, ' ');
  return DUVIDA_JURIDICA.some(r => r.test(t));
}

/** Camada 1: intenção a partir do turno do cliente e do contexto já gravado na conversa. */
export function classificarIntencao(texto: string, ctx: ContextoIntencao): Intencao {
  const t = fold(texto).replace(/\s+/g, ' ').trim();
  if (!t) return { tipo: 'nenhuma' };
  // Resposta à lista de processos só vale enquanto a lista for a última mensagem do escritório.
  if (ctx.opcoesSelecao) {
    const n = opcaoNumerica(texto);
    if (n !== undefined) return n >= 1 && n <= ctx.opcoesSelecao ? { tipo: 'selecao', opcao: n } : { tipo: 'selecao_invalida' };
  }
  const forte = pedidoAndamentoForte(texto);
  const generico = !forte && pedidoGenerico(texto);
  const duvida = duvidaJuridica(texto);
  const modeloProcesso = ctx.intencaoModelo === 'consulta_processo' || ctx.intencaoModelo === 'processo';
  if (possivelInjecao(texto)) return forte || generico || duvida || modeloProcesso ? { tipo: 'suspeita' } : { tipo: 'nenhuma' };
  if ((forte || generico || duvida || modeloProcesso) && pedidoSobreTerceiro(texto) && /\b(?:processo|acao|causa|caso|audiencia|pericia|juiz)\b/.test(t)) return { tipo: 'terceiro' };
  const incluirEncerrados = ENCERRADO.test(t);
  const pedeHumano = pedidoHumano(texto);
  if (forte) return { tipo: 'andamento', generico: false, incluirEncerrados, duvidaJuridica: duvida, pedeHumano };
  if (duvida) return { tipo: 'duvida_juridica' };
  // Classificação do modelo sem pedido claro no texto: vale como genérico (só responde a cliente identificado).
  if (modeloProcesso && !ctx.agendaEmCurso) return { tipo: 'andamento', generico: true, incluirEncerrados, duvidaJuridica: false, pedeHumano };
  if (!generico) return { tipo: 'nenhuma' };
  // Genérico: o contexto decide; na dúvida, nada (a Anne segue o fluxo normal).
  if (ctx.agendaEmCurso) return { tipo: 'nenhuma' };
  const ultima = ctx.ultimaEscritorio;
  if (ultima && ultima.origem === 'equipe' && ultima.horas <= 72 && PROMESSA_EQUIPE.test(fold(ultima.texto))) return { tipo: 'nenhuma' };
  if (ctx.assuntoRecente === 'outro' && !modeloProcesso) return { tipo: 'nenhuma' };
  return { tipo: 'andamento', generico: true, incluirEncerrados, duvidaJuridica: false, pedeHumano };
}

const ASSUNTO_PROCESSO = /\b(?:processo|acao|audiencia|pericia|andamento|movimentac\w*|juiz|sentenca|decisao|vara|forum|tribunal)\b/;
const ASSUNTO_OUTRO = /\b(?:consulta (?:marcada|agendada)|horario|horarios|agendar|agendamento|remarcar|reuniao|documento|documentos|contrato|boleto|pagamento|pix|honorario|honorarios|assinatura|assinar|procuracao|comprovante|link|meet)\b/;

/** Assunto das mensagens recentes (mais recente primeiro, até 8, até 30 dias) antes do turno atual. */
export function assuntoRecente(mensagens: { id: string; texto: string; dataHora?: string | undefined; de: string }[], agora: Date, excluir: Set<string>): 'processo' | 'outro' | undefined {
  const limite = agora.getTime() - 30 * 86400000;
  const candidatas = mensagens.filter(m => !excluir.has(m.id) && m.de !== 'sistema' && m.texto?.trim() && Date.parse(m.dataHora ?? '') >= limite).slice(-8).reverse();
  for (const m of candidatas) {
    const t = fold(m.texto);
    const proc = ASSUNTO_PROCESSO.test(t), outro = ASSUNTO_OUTRO.test(t);
    if (proc && !outro) return 'processo';
    if (outro && !proc) return 'outro';
  }
  return undefined;
}
