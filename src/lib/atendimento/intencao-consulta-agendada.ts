import type { Conversa } from '../mock-data';
import { formatarHorarioCliente } from '../atendimento';
import { dataAgenda, hora, pedidoHumano } from './ana-scheduling';
import { leituraMensagemAna, pedidoConsultaAna } from './ana-demanda';
import { avisosPendentes, registrarAviso } from './avisos-equipe';
import { consultaSuspensa, situacaoConsulta } from './situacao-consulta';

/**
 * Intenção de quem já tem consulta marcada (10/12/2026, docs/ANNE_INTENCAO_CONSULTA_2026-12-10.md).
 *
 * Caso real: depois da confirmação da consulta, a cliente escreveu "Posso tirar uma dúvida ??" e recebeu "Você já tem
 * uma consulta marcada para Quinta-feira, 10/12, às 15h30. Deseja remarcar ou cancelar esse agendamento?". A consulta
 * marcada decidia a intenção: qualquer pergunta ("?", "posso", "como") de quem tinha consulta virava pergunta de
 * remarcar ou cancelar. Aqui a intenção vem só do que o cliente escreveu no turno, e a consulta fica intacta.
 *
 * Hierarquia (pedido da Dra. Carolina):
 * 1. pedido explícito de cancelar → cancelamento (fluxo existente, com confirmação);
 * 2. pedido explícito de remarcar → remarcação (fluxo existente);
 * 3. dúvida, pergunta, orientação ou pedido de falar com alguém → equipe, com o texto fixo abaixo;
 * 4. pergunta só sobre data, horário ou link da consulta → resposta com os dados conferidos;
 * 5. agradecimento ou confirmação → resposta de contexto, quando necessária;
 * 6. ambíguo → nunca presumir remarcar ou cancelar.
 * Várias intenções na mesma mensagem: todas são tratadas, sem mexer no agendamento além do que foi pedido.
 *
 * Leitura por sentido, não por lista fixa de frases: acentos, maiúsculas, letras repetidas, abreviações de WhatsApp e
 * um erro de digitação por palavra-chave são normalizados antes. Negativas ("não quero cancelar") saem do texto antes
 * da leitura dos pedidos de alteração.
 */

// ---------- Texto fixo da passagem para a equipe (não alterar palavras, emojis, espaços ou quebras) ----------
const LINHAS_EQUIPE = ['Vou encaminhar seu atendimento para a equipe da Dra. Carolina, que dará continuidade por aqui.', 'Equipe CS LAWYERS\nwww.carolinasantos.com.br'];
/** Única variável: o primeiro nome confiável (`nomeParaCliente` + `primeiroNome`). Sem ele, só "Claro! 😊". */
export function mensagemEquipeConsultaAgendada(primeiroNome?: string | undefined): string {
  const n = primeiroNome?.trim();
  return [n ? `Claro, ${n}! 😊` : 'Claro! 😊', ...LINHAS_EQUIPE].join('\n\n');
}
/** Prefixo do aviso da equipe (um aberto por conversa). */
export const PREFIXO_AVISO_CONSULTA_EQUIPE = 'consulta-agendada-equipe:';

// ---------- Normalização ----------
const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const ABREVIACOES = new Map<string, string>(Object.entries({
  vc: 'voce', vcs: 'voces', q: 'que', oq: 'o que', pq: 'porque', pra: 'para', pro: 'para o', tb: 'tambem', tbm: 'tambem',
  naum: 'nao', n: 'nao', nn: 'nao', dr: 'doutor', dra: 'doutora', drª: 'doutora', msg: 'mensagem', hj: 'hoje', amnh: 'amanha',
  obg: 'obrigado', obgd: 'obrigado', obgda: 'obrigada', brigada: 'obrigada', brigado: 'obrigado', vlw: 'valeu', blz: 'beleza',
  pfv: 'por favor', pf: 'por favor', pfvr: 'por favor', td: 'tudo', qdo: 'quando', qnd: 'quando', tah: 'ta', eh: 'e',
  aki: 'aqui', dps: 'depois', dvd: 'duvida', dvds: 'duvidas', duvid: 'duvida', info: 'informacao', infos: 'informacoes',
  hr: 'hora', hrs: 'horas', min: 'minutos', mins: 'minutos', tmb: 'tambem', cmg: 'comigo', ctg: 'contigo', kd: 'cade',
  sbr: 'saber', perg: 'pergunta', pergunt: 'pergunta', consult: 'consulta', agend: 'agendamento', bjs: 'beijos', bj: 'beijo',
}));
/** Palavras-chave corrigidas por um erro de digitação ("duvda", "pergunat", "remarcra", "cancelr"). */
const VOCABULARIO = [
  'duvida', 'duvidas', 'duvidinha', 'pergunta', 'perguntas', 'perguntar', 'perguntinha', 'informacao', 'informacoes',
  'orientacao', 'orientacoes', 'esclarecer', 'esclarecimento', 'ajuda', 'ajudar', 'conversar', 'doutora', 'advogada',
  'advogado', 'alguem', 'atendente', 'responsavel', 'remarcar', 'reagendar', 'cancelar', 'cancelamento', 'desmarcar',
  'horario', 'horarios', 'consulta', 'obrigada', 'obrigado', 'esqueci', 'questao', 'assunto', 'orientar',
];
const VOCAB = new Set(VOCABULARIO);
/** Palavras comuns a um erro de distância de uma palavra-chave, que nunca são "corrigidas". */
const PROTEGIDAS = new Set(['duvido', 'duvidar', 'consultar', 'consultas', 'ajude', 'ajudou', 'alguns', 'algumas', 'horaria', 'cancela', 'remarca', 'questoes', 'assuntos', 'orienta', 'pergunte', 'pergunto']);

/** Distância de edição com transposição, até `limite`. */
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
  if (VOCAB.has(p) || PROTEGIDAS.has(p) || /\d/.test(p)) return p;
  const simples = p.replace(/([a-z])\1/g, '$1');
  if (VOCAB.has(simples)) return simples;
  if (p.length < 5) return p;
  let melhor: string | undefined;
  for (const v of VOCABULARIO) {
    if (v[0] !== p[0]) continue;
    if (distancia(p, v, 1) <= 1) { melhor = v; break; }
  }
  return melhor ?? p;
}
/**
 * Texto pronto para a leitura: sem acentos, minúsculo, letras repetidas três ou mais vezes encurtadas ("siiim",
 * "dúviiida"), abreviações expandidas ("vc", "dra", "dvd") e palavras-chave com um erro de digitação corrigidas.
 * Mantém "?" e a pontuação que separa frases.
 */
export function normalizarConsulta(texto: string): string {
  return fold(texto)
    .replace(/[“”"'`´]/g, ' ')
    .replace(/([a-z])\1{2,}/g, '$1')
    .split(/(\s+|[,.;:!?()\n]+)/)
    .map(t => {
      if (!/^[a-z0-9ª]+$/.test(t)) return t;
      const abrev = ABREVIACOES.get(t);
      return abrev !== undefined ? abrev : corrigirPalavra(t);
    })
    .join('')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

// ---------- Negativas ----------
const ALTERACAO = '(?:cancelar|cancela|cancele|cancelem|cancelamento|desmarcar|desmarca|desmarque|remarcar|remarca|remarque|remarcacao|reagendar|reagenda|reagende|reagendamento|mudar|alterar|trocar|mexer|adiar|desistir)';
/** Palavras que podem ficar entre o "não" e o verbo sem mudar o alcance da negativa ("não é para cancelar"). */
const MEIO_NEGATIVA = '(?:quero|queria|quer|preciso|precisa|precisamos|precisaria|vou|vamos|vai|pretendo|desejo|e|era|seria|tenho|tem|ha|quis|estou|to|ta|de|que|para|mais|nada|querendo|pensando|pensar|em|a|o|minha|meu|sua|essa|esta|necessidade|intencao|interesse|vontade|motivo|eu|gostaria|nao|ainda|nenhuma|nenhum)';
const NEGA_ALTERACAO = new RegExp(`\\b(?:nao|nem|sem)\\b(?:\\s+${MEIO_NEGATIVA}\\b){0,4}\\s+${ALTERACAO}\\b(?:\\s+(?:a|o|minha|meu|essa|esta)?\\s*(?:consulta|horario|agendamento|reuniao|data|dia|atendimento)\\b)?`, 'g');
const NEGA_DUVIDA = /\b(?:nao|nem)\s+(?:tenho|tem|ha|tive|teve|ficou|restou|resta|restam|tenho mais|tenho nenhuma|ficou nenhuma)\s+(?:mais\s+)?(?:nenhuma\s+)?(?:duvidas?|perguntas?)\b|\bnenhuma (?:duvida|pergunta)\b|\bsem duvidas?\b|\btudo (?:esclarecido|certo|entendido)\b/g;
const MANTER = /\b(?:vou|quero|pode|podem|vamos|prefiro|posso)\s+manter\b|\bmantem\b|\bmantenha\b|\bmantenho\b|\b(?:continua|fica)\s+(?:marcad[oa]|de pe|confirmad[oa]|como esta)\b|\bdeixa (?:como esta|marcad[oa])\b/;

/** Texto normalizado sem as negativas de alteração ("não quero cancelar") nem de dúvida ("não tenho dúvida"). */
export function semNegativas(t: string): string {
  return t.replace(NEGA_ALTERACAO, ' ').replace(NEGA_DUVIDA, ' ').replace(/\s+/g, ' ').trim();
}

// ---------- Leitura ----------
const CANCELAR = /\b(?:cancelar|cancela|cancele|cancelem|cancelamento|desmarcar|desmarca|desmarque|desmarquem|desmarcacao)\b|\bdesisti(?:r)?\s+da\s+consulta\b/;
const REMARCAR = /\b(?:remarcar|remarca|remarque|remarquem|remarcacao|reagendar|reagenda|reagende|reagendamento|adiar|antecipar)\b|\b(?:mudar|trocar|alterar)\b(?:\s+[a-z]+){0,3}\s+(?:horario|hora|dia|data|consulta|agendamento)\b|\boutr[oa]\s+(?:dia|horario|data)\b/;
const NAO_COMPARECER = /\bnao\s+(?:vou|irei|consigo|conseguirei|posso|poderei|vou poder|vou conseguir|vai dar|da|dara|tenho como)\s+(?:mais\s+)?(?:ir|comparecer|participar|estar presente|estar la|fazer a consulta)\b|\bimprevisto\b|\bnao vou (?:poder|conseguir)\s*(?:[.!]|$)/;
const ATRASO = /\b(?:vou|vai|irei|posso|devo)\s+(?:me\s+)?atrasar\b|\b(?:vou|vai|irei)\s+chegar\s+(?:um\s+pouco\s+)?atrasad[oa]\b|\b(?:estou|to|ta|estarei)\s+(?:um\s+pouco\s+)?atrasad[oa]\b/;

/** Pedido de dúvida, pergunta, orientação, informação, ajuda ou de falar com alguém (motivo para a equipe). */
const EQUIPE: { motivo: MotivoEquipe; re: RegExp }[] = [
  { motivo: 'duvida', re: /\bduvidas?\b|\bduvidinhas?\b|\besclarec\w*|\bentender (?:melhor|uma coisa|umas coisas|direito)\b/ },
  { motivo: 'pergunta', re: /\bperguntas?\b|\bperguntar\b|\bperguntinhas?\b|\bpergunte\b|\bpergunto\b|\bquestao\b|\b(?:queria|quero|gostaria|preciso|precisava|posso|poderia|pode|da para|tem como)\s+(?:te\s+|lhe\s+|vos\s+)?(?:saber|perguntar|tirar|confirmar uma coisa|consultar uma coisa)\b|\b(?:saber|falar|dizer|contar|comentar|perguntar)\s+uma coisa\b|\buma coisa\s+(?:para|pra)\s+(?:saber|perguntar|falar|dizer|contar)\b/ },
  { motivo: 'informacao', re: /\binformac(?:ao|oes)\b/ },
  { motivo: 'orientacao', re: /\borientac(?:ao|oes)\b|\borientar\b|\borienta\b|\bconselhos?\b|\baconselh\w*/ },
  { motivo: 'ajuda', re: /\bajuda\b|\bajudar\b|\bajude\b|\bajudem\b|\bsocorro\b|\bme da uma (?:luz|forca)\b/ },
  { motivo: 'esqueci', re: /\besqueci de (?:perguntar|falar|dizer|contar|mandar|informar|avisar|comentar|explicar|enviar)\b/ },
  { motivo: 'pessoa', re: /\b(?:falar|conversar|contato|contatar|atendimento)\b(?:\s+[a-z]+){0,6}\s+(?:doutora|doutor|advogad[oa]s?|alguem|equipe|voces|atendente|responsavel|pessoa|carolina|fernando|escritorio|secretaria)\b|\b(?:queria|quero|gostaria|preciso|posso|poderia)\s+(?:falar|conversar)\b|\b(?:me ligar|me liga|ligar para mim|ligar pra mim|liga para mim|pode me ligar|podem me ligar|uma ligacao|me retornar|me retorne|me chamar)\b/ },
];
export type MotivoEquipe = 'duvida' | 'pergunta' | 'informacao' | 'orientacao' | 'ajuda' | 'esqueci' | 'pessoa' | 'pergunta_aberta' | 'assunto' | 'nova_consulta' | 'link_problema' | 'sem_link' | 'modelo';

const HORARIO = /\b(?:que|qual|quais)\s+(?:e\s+|era\s+|sera\s+)?(?:o\s+|a\s+)?(?:horario|hora|horas|dia|data)\b|\bque horas\b|\b(?:horario|hora|dia|data)\s+(?:da|de|do)\s+(?:minha\s+|a\s+|nossa\s+|meu\s+)?(?:consulta|reuniao|agendamento|atendimento)\b|\bquando\s+(?:e|sera|vai ser|fica|ficou|era)\s+(?:a\s+|minha\s+|o\s+meu\s+|meu\s+)?(?:consulta|reuniao|atendimento|agendamento)\b|\b(?:para|pra)\s+quando\s+(?:ficou|ficaria|esta|ta|foi)\b|\besqueci\s+(?:o|a|qual)\s+(?:horario|hora|dia|data)\b|\bme\s+(?:lembra|lembre|confirma|confirme|passa|passe|fala|diga|diz|manda|mande|informa|informe)\s+(?:de novo\s+)?(?:o\s+|a\s+|qual\s+)?(?:horario|hora|dia|data)\b|\b(?:confirmar|confirma|confirme|lembrar)\s+(?:o\s+|a\s+)?(?:horario|dia|data)\b/;
const CONFIRMA_DADO = /\b(?:consulta|reuniao|atendimento|horario)\b[^?]{0,40}\b(?:ne|certo|mesmo|correto|confirmad[oa]|isso)\s*\?|\b(?:e|sera|vai ser|fica)\s+(?:hoje|amanha|segunda|terca|quarta|quinta|sexta)\b[^?]{0,25}\?/;
const LINK = /\blinks?\b|\bmeet\b|\bvideo ?chamada\b|\bendereco\s+(?:da|de|do)\s+(?:sala|reuniao|consulta|videochamada|chamada)\b|\bcomo\s+(?:eu\s+)?(?:faco\s+|faz\s+)?(?:para|pra)?\s*(?:entrar|acessar|participar)\b|\bonde\s+(?:eu\s+)?(?:entro|acesso|clico)\b/;
const PROBLEMA_LINK = /\bnao\s+(?:funciona|abre|abriu|consigo|carrega|entra|entrou|conecta)\b|\b(?:erro|problema|travou|caiu|bugou)\b/;
const NAO_RECEBI_LINK = /\bnao\s+(?:recebi|chegou|veio|tenho|achei|encontrei)\b/;
const AGENDAR_NOVO = /\b(?:agendar|marcar)\b(?:\s+[a-z]+){0,3}\s+(?:consulta|horario|atendimento|reuniao)\b|\b(?:quero|queria|gostaria|preciso)\s+(?:de\s+)?(?:agendar|marcar|uma consulta)\b/;
const OUTRA_CONSULTA = /\b(?:outra|outro|mais uma|segunda|nova)\s+(?:consulta|horario|reuniao|atendimento)\b|\b(?:para|pra)\s+(?:o\s+|a\s+)?(?:meu|minha|meus|minhas|outra pessoa|um amigo|uma amiga|alguem)\b|\boutro assunto\b/;

const CORTESIA_TOKENS = new Set([
  'obrigado', 'obrigada', 'obrigados', 'obrigadas', 'obrigadao', 'muito', 'muitissimo', 'mt', 'grato', 'grata', 'gratidao', 'valeu',
  'agradeco', 'agradecida', 'agradecido', 'ate', 'mais', 'tarde', 'la', 'logo', 'breve', 'amanha', 'hoje', 'entao', 'segunda',
  'terca', 'quarta', 'quinta', 'sexta', 'sabado', 'domingo', 'depois', 'ja', 'tchau', 'tchauzinho', 'beijo', 'beijos',
  'abraco', 'abracos', 'ok', 'okay', 'okey', 'certo', 'combinado', 'perfeito', 'beleza', 'entendi', 'entendido', 'otimo',
  'otima', 'show', 'top', 'joia', 'legal', 'maravilha', 'certinho', 'tranquilo', 'fechado', 'confirmado', 'confirmada',
  'confirmo', 'estarei', 'estaremos', 'presente', 'aguardo', 'aguardando', 'fico', 'no', 'pode', 'deixar', 'doutora',
  'doutor', 'equipe', 'sim', 'isso', 'a', 'o', 'e', 'de', 'da', 'do', 'pela', 'pelo', 'por', 'voce', 'voces', 'bom', 'boa',
  'dia', 'noite', 'tudo', 'bem', 'novamente', 'demais', 'imensamente', 'gentileza', 'atencao', 'anne', 'ana', 'carolina',
  'kkk', 'kk', 'rs', 'rsrs', 'positivo', 'emoji', 'nos', 'vemos', 'falamos', 'vejo', 'te', 'lhe', 'ai', 'mesmo', 'claro',
  'agradecemos', 'agradece', 'sucesso', 'deus', 'abencoe', 'tenha', 'otimo', 'uma', 'um', 'semana', 'feriado', 'consulta',
]);
const GRATIDAO = /\b(?:obrigad[oa]s?|obrigadao|valeu|grat[oa]|gratidao|agradec\w*)\b/;
const DESPEDIDA = /\bate\b|\btchau\w*|\bbeijos?\b|\babracos?\b|\bestarei\b|\bestaremos\b|\bnos vemos\b|\bnos falamos\b/;
const SAUDACAO_TOKENS = new Set(['oi', 'oie', 'ola', 'opa', 'bom', 'boa', 'dia', 'tarde', 'noite', 'tudo', 'bem', 'como', 'vai', 'esta', 'doutora', 'doutor', 'dra', 'anne', 'ana', 'equipe', 'pessoal', 'e', 'ai', 'td', 'tranquilo']);

export interface LeituraConsulta {
  cancelar: boolean;
  remarcar: boolean;
  naoComparecer: boolean;
  atraso: boolean;
  /** Motivo do pedido para a equipe (dúvida, pergunta, pessoa…); undefined = nenhum. */
  equipe?: MotivoEquipe | undefined;
  horario: boolean;
  link: boolean;
  /** "Quero agendar uma consulta" de quem já tem consulta marcada: informar a consulta, nunca criar outra. */
  agendarNovo: boolean;
  /** "Não quero cancelar", "pode manter": a consulta continua como está. */
  manter: boolean;
  cortesia?: 'agradecimento' | 'despedida' | 'confirmacao' | undefined;
  saudacao: boolean;
}

const palavras = (t: string) => t.replace(/\p{Extended_Pictographic}/gu, ' emoji ').replace(/[^a-z0-9?\s]/g, ' ').replace(/\?/g, ' ').split(/\s+/).filter(Boolean);
const PERGUNTA_ABERTA = /\?|^(?:e\s+)?(?:como|qual|quais|quando|onde|por que|porque|pq|quanto|quanta|quantos|quem|o que|sera que|tem como|precisa|preciso|devo|pode|posso|consigo|da para|da pra|e se)\b/;

/** Leitura do turno inteiro (uma ou várias mensagens seguidas), sem a consulta marcada influenciar nada. */
export function lerMensagemComConsulta(textos: string[]): LeituraConsulta {
  const partes = textos.map(t => t ?? '').filter(t => t.trim());
  const original = partes.join(' ');
  const t = partes.map(normalizarConsulta).join(' . ');
  const s = semNegativas(t);
  const negouAlteracao = new RegExp(NEGA_ALTERACAO.source).test(t);
  const cancelar = CANCELAR.test(s);
  const remarcar = REMARCAR.test(s);
  const naoComparecer = NAO_COMPARECER.test(t);
  const atraso = ATRASO.test(t);
  const linkPedido = LINK.test(s);
  const link = linkPedido && !PROBLEMA_LINK.test(s);
  const horario = HORARIO.test(s) || CONFIRMA_DADO.test(s);
  const agendarNovo = !cancelar && !remarcar && AGENDAR_NOVO.test(s);
  let equipe: MotivoEquipe | undefined = EQUIPE.find(x => x.re.test(s))?.motivo;
  if (!equipe && pedidoHumano(original) && !negouAlteracao) equipe = 'pessoa';
  if (!equipe && linkPedido && PROBLEMA_LINK.test(s) && !NAO_RECEBI_LINK.test(s)) equipe = 'link_problema';
  // Outra consulta (para outra pessoa ou outro assunto): a equipe decide; a Anne nunca cria uma segunda consulta.
  if (!equipe && !cancelar && !remarcar && AGENDAR_NOVO.test(s) && OUTRA_CONSULTA.test(s)) equipe = 'nova_consulta';
  // Pergunta aberta (fora de data, horário, link, alteração ou cumprimento): também é dúvida para a equipe.
  const tokens = palavras(s);
  const saudacao = tokens.length > 0 && tokens.every(x => SAUDACAO_TOKENS.has(x) || x === 'emoji') && tokens.some(x => SAUDACAO_TOKENS.has(x));
  const manterExplicito = !cancelar && !remarcar && MANTER.test(s);
  const semOutroPedido = !equipe && !cancelar && !remarcar && !naoComparecer && !atraso && !horario && !linkPedido && !agendarNovo && !saudacao && !manterExplicito;
  if (semOutroPedido) {
    const frases = s.split(/\s*[.!;\n]\s*|\s*(?<=\?)\s*/).filter(f => f.trim());
    if (frases.some(f => PERGUNTA_ABERTA.test(f.trim()) && !palavras(f).every(x => SAUDACAO_TOKENS.has(x) || CORTESIA_TOKENS.has(x)))) equipe = 'pergunta_aberta';
    // Assunto jurídico citado ("é sobre pensão", "meu ex não paga") ou outro assunto: quem responde é a equipe.
    else if (['nova_demanda', 'outro_assunto'].includes(leituraMensagemAna(original)) && !pedidoConsultaAna(original)) equipe = 'assunto';
  }
  const manter = manterExplicito || !cancelar && !remarcar && negouAlteracao && !tokens.some(x => !CORTESIA_TOKENS.has(x) && !SAUDACAO_TOKENS.has(x));
  const soCortesia = tokens.length > 0 && tokens.every(x => CORTESIA_TOKENS.has(x) || SAUDACAO_TOKENS.has(x)) && !/\?/.test(s);
  const cortesia = soCortesia && !saudacao ? (DESPEDIDA.test(s) ? 'despedida' as const : GRATIDAO.test(s) ? 'agradecimento' as const : 'confirmacao' as const) : undefined;
  return { cancelar, remarcar, naoComparecer, atraso, equipe, horario, link, agendarNovo, manter, cortesia, saudacao };
}

/** O turno pede alguma mudança na consulta (cancelar, remarcar, não comparecer ou atraso). */
export function pedeAlteracao(l: LeituraConsulta): boolean {
  return l.cancelar || l.remarcar || l.naoComparecer || l.atraso;
}

// ---------- Consulta vigente e textos com dados conferidos ----------
const LINK_MEET_ENTREGAVEL = /^https:\/\/meet\.google\.com\/[a-z0-9-]+$/i;
const DURACAO_MS = 30 * 60000;
/**
 * Consulta marcada que ainda vale: com recibo, não cancelada, realizada nem com ausência registrada, não suspensa por
 * conferência da agenda e ainda não terminada. Fora disso a regra desta etapa não se aplica (o fluxo anterior segue).
 */
export function consultaVigente(c: Pick<Conversa, 'consultaAgendada' | 'agenteAna'>, agora = new Date()): boolean {
  const s = situacaoConsulta(c);
  if ((s.estado !== 'agendada' && s.estado !== 'confirmada') || !s.inicio || consultaSuspensa(c)) return false;
  const inicio = Date.parse(s.inicio);
  return Number.isFinite(inicio) && inicio + DURACAO_MS > agora.getTime();
}
/** Link do Meet que pode ir ao cliente (o mesmo filtro da confirmação da reserva); undefined = sem link entregável. */
export function linkEntregavel(c: Pick<Conversa, 'consultaAgendada' | 'agenteAna'>): string | undefined {
  const r = c.agenteAna?.reservaCalendar;
  return r && r.inicio === c.consultaAgendada && LINK_MEET_ENTREGAVEL.test(r.meetUrl ?? '') ? r.meetUrl : undefined;
}
/** "hoje, quinta-feira, 10/12, às 15h30" (São Paulo), só com o horário do recibo. */
export function quandoConsulta(inicio: string, agora = new Date()): string {
  const base = formatarHorarioCliente(inicio);
  const texto = base.charAt(0).toLocaleLowerCase('pt-BR') + base.slice(1);
  const dia = dataAgenda(inicio);
  if (dia === dataAgenda(agora.toISOString())) return `hoje, ${texto}`;
  if (dia === dataAgenda(new Date(agora.getTime() + 86400000).toISOString())) return `amanhã, ${texto}`;
  return texto;
}

export type FluxoConsulta = 'cancelar' | 'remarcar' | 'alteracao' | 'equipe' | 'dados' | 'manter' | 'cortesia' | 'seguir';
export interface DecisaoConsulta {
  fluxo: FluxoConsulta;
  leitura: LeituraConsulta;
  /** Texto determinístico ao cliente (dados, manter, cortesia, equipe); vazio = nada sai. */
  resposta?: string | undefined;
  /** Motivo da passagem para a equipe (aviso interno). */
  motivoEquipe?: MotivoEquipe | undefined;
  /** O cliente também tem dúvida, mas o pedido de alteração vem primeiro: a equipe recebe aviso, sem pausar a Anne. */
  avisoDuvida?: boolean | undefined;
  /** Rótulo curto para log e auditoria (sem texto do cliente). */
  motivo: string;
}

/**
 * Decisão para quem tem consulta vigente, pela hierarquia acima. `cancelar`, `remarcar` e `alteracao` seguem os fluxos
 * existentes (com confirmação); `seguir` volta ao atendimento normal, que nunca pergunta remarcar ou cancelar sem pedido.
 */
export function decidirComConsultaAgendada(e: { textos: string[]; inicio: string; link?: string | undefined; primeiroNome?: string | undefined; agora?: Date }): DecisaoConsulta {
  const agora = e.agora ?? new Date();
  const l = lerMensagemComConsulta(e.textos);
  const quando = quandoConsulta(e.inicio, agora);
  const equipeTexto = mensagemEquipeConsultaAgendada(e.primeiroNome);
  const dadoHorario = `Sua consulta com a Dra. Carolina está marcada para ${quando}.`;
  const dadoLink = e.link ? `Segue o link da sua consulta com a Dra. Carolina, marcada para ${quando}:\n${e.link}` : undefined;
  if (l.cancelar && !l.remarcar) return { fluxo: 'cancelar', leitura: l, avisoDuvida: !!l.equipe, motivo: 'pedido_cancelamento' };
  if (l.remarcar) return { fluxo: l.cancelar ? 'alteracao' : 'remarcar', leitura: l, avisoDuvida: !!l.equipe, motivo: l.cancelar ? 'remarcar_ou_cancelar' : 'pedido_remarcacao' };
  // "Não vou conseguir ir" e "vou atrasar" seguem o fluxo de sempre (confirmação de 40 min e lembrete não mudam).
  if (l.naoComparecer || l.atraso) return { fluxo: 'alteracao', leitura: l, avisoDuvida: !!l.equipe, motivo: l.atraso ? 'atraso' : 'nao_comparecer' };
  // Dados pedidos junto com a dúvida: a resposta traz os dados conferidos e o texto fixo da equipe.
  const dados = [l.link && dadoLink ? dadoLink : l.horario || l.link ? dadoHorario : undefined].filter((x): x is string => !!x);
  if (l.equipe) return { fluxo: 'equipe', leitura: l, motivoEquipe: l.equipe, resposta: [...dados, equipeTexto].join('\n\n'), motivo: `equipe_${l.equipe}` };
  if (l.link && !dadoLink) return { fluxo: 'equipe', leitura: l, motivoEquipe: 'sem_link', resposta: equipeTexto, motivo: 'equipe_sem_link' };
  if (l.link || l.horario) return { fluxo: 'dados', leitura: l, resposta: dados[0] ?? dadoHorario, motivo: l.link ? 'dados_link' : 'dados_horario' };
  if (l.agendarNovo) return { fluxo: 'dados', leitura: l, resposta: `Sua consulta com a Dra. Carolina já está marcada para ${quando}.`, motivo: 'dados_ja_marcada' };
  if (l.manter) return { fluxo: 'manter', leitura: l, resposta: `Combinado, sua consulta continua marcada para ${quando}.`, motivo: 'manter' };
  if (l.cortesia === 'despedida') return { fluxo: 'cortesia', leitura: l, resposta: `Até lá! 😊 Sua consulta com a Dra. Carolina continua marcada para ${quando}.`, motivo: 'cortesia_despedida' };
  if (l.cortesia === 'agradecimento') return { fluxo: 'cortesia', leitura: l, resposta: `Por nada! 😊 Sua consulta com a Dra. Carolina continua marcada para ${quando}.`, motivo: 'cortesia_agradecimento' };
  if (l.cortesia === 'confirmacao') return { fluxo: 'cortesia', leitura: l, resposta: '', motivo: 'cortesia_confirmacao' };
  return { fluxo: 'seguir', leitura: l, motivo: l.saudacao ? 'saudacao' : 'indefinida' };
}

// ---------- Registro da passagem para a equipe (servidor e simulador) ----------
const MOTIVOS: Record<MotivoEquipe, string> = {
  duvida: 'tirar uma dúvida',
  pergunta: 'fazer uma pergunta',
  informacao: 'uma informação',
  orientacao: 'uma orientação',
  ajuda: 'ajuda',
  esqueci: 'falar algo que esqueceu',
  pessoa: 'falar com a Dra. Carolina ou com a equipe',
  pergunta_aberta: 'fazer uma pergunta',
  assunto: 'falar de um assunto jurídico',
  nova_consulta: 'marcar outra consulta (outra pessoa ou outro assunto)',
  link_problema: 'ajuda com o link da consulta',
  sem_link: 'o link da consulta, que não está no recibo da reserva',
  modelo: 'algo que a Anne não deve responder',
};
/** "10/12/2026 às 15h30" (São Paulo), para avisos e linha do tempo da equipe. */
export function quandoEquipe(inicio: string): string {
  const [a, m, d] = dataAgenda(inicio).split('-');
  return `${d}/${m}/${a} às ${hora(inicio)}`;
}
const trecho = (t: string) => { const s = t.replace(/\s+/g, ' ').trim(); return s.length > 220 ? `${s.slice(0, 217)}…` : s; };

/**
 * Passagem de fato: conversa com a equipe (a Anne não responde até a equipe devolver), próximo passo com a consulta
 * mantida e aviso prioritário único com o pedido do cliente. Com outro aviso desta regra ainda aberto, nenhum novo.
 */
export function registrarPassagemConsulta(c: Conversa, e: { messageId: string; inicio: string; motivo: MotivoEquipe; textoCliente: string; agora?: Date }): Conversa {
  const agora = (e.agora ?? new Date()).toISOString();
  const quando = quandoEquipe(e.inicio);
  const proximo = `Equipe: o cliente tem consulta marcada para ${quando} (mantida) e pediu ${MOTIVOS[e.motivo]}. Responder por aqui; a Anne não responde nesta conversa até a equipe devolver o atendimento.`;
  const aberto = avisosPendentes(c).some(a => a.id.startsWith(PREFIXO_AVISO_CONSULTA_EQUIPE));
  const base: Conversa = { ...c, agenteAna: { ...c.agenteAna, humano: true, urgente: c.agenteAna?.urgente ?? false, motivo: '', proximoPasso: proximo, erro: undefined } };
  if (aberto) return { ...base, timeline: [...base.timeline, { data: agora, evento: `Anne: nova mensagem do cliente com consulta marcada para ${quando}; aviso para a equipe já aberto.` }] };
  return registrarAviso(base, {
    id: `${PREFIXO_AVISO_CONSULTA_EQUIPE}${e.messageId}`,
    tipo: 'triagem',
    prioridade: true,
    criadoEm: agora,
    texto: `Cliente com consulta marcada para ${quando} pediu ${MOTIVOS[e.motivo]}: "${trecho(e.textoCliente)}". A consulta continua marcada; a Anne passou a conversa para a equipe e não respondeu ao assunto.`,
  });
}

/** Aviso (sem pausar a Anne) de quem pediu remarcar ou cancelar e também tem uma dúvida. */
export function registrarDuvidaComAlteracao(c: Conversa, messageId: string, textoCliente: string, agora = new Date()): Conversa {
  if (avisosPendentes(c).some(a => a.id.startsWith('consulta-duvida:'))) return c;
  return registrarAviso(c, { id: `consulta-duvida:${messageId}`, tipo: 'triagem', prioridade: true, criadoEm: agora.toISOString(), texto: `Cliente com consulta marcada pediu para remarcar ou cancelar e também tem uma dúvida: "${trecho(textoCliente)}". A Anne segue com o pedido de alteração; a dúvida fica com a equipe.` });
}

// ---------- Trava da resposta ----------
/**
 * A resposta pergunta se o cliente quer remarcar ou cancelar ("Deseja remarcar ou cancelar esse agendamento?",
 * "Você quer cancelar?"). Só pode sair quando o próprio cliente pediu alteração neste turno.
 */
export function perguntaRemarcarCancelar(mensagem: string): boolean {
  const t = fold(mensagem);
  return /\b(?:remarcar|reagendar)\b[^.?!\n]{0,40}\bou\b[^.?!\n]{0,25}\b(?:cancelar|desmarcar)\b|\b(?:cancelar|desmarcar)\b[^.?!\n]{0,40}\bou\b[^.?!\n]{0,25}\b(?:remarcar|reagendar)\b/.test(t)
    || /\b(?:deseja|quer|queria|gostaria|prefere|precisa|pretende|vai querer)\b[^.?!\n]{0,30}\b(?:remarcar|reagendar|cancelar|desmarcar)\b[^.!\n]{0,60}\?/.test(t);
}
