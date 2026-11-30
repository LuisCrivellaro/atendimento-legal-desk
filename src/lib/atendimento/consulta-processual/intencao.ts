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
 */
import { pedidoHumano } from '../ana-scheduling';
import { pedidoSobreTerceiro } from '../consulta-processo';
import { possivelInjecao } from '../secretaria/seguranca';

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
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
const GENERICO = /\b(?:alguma|algum|tem|teve|ha|houve|ja tem|ja teve|nenhuma|nenhum)\s+(?:novidades?|noticias?|atualizac(?:ao|oes)|retorno|resposta|posicao|coisa nova|previsao|novo)\b|^(?:e\s+)?(?:as\s+)?(?:novidades?|noticias?|atualizac(?:ao|oes))\s*[?!.]*$|\btem\s+(?:alguma\s+)?previsao\b|\bmais atualizac(?:ao|oes)\b|^e (?:ai|entao)\s*[?!.]*$/;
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
];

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
  const t = fold(texto).replace(/⃣|️/g, '').replace(/[.!)]+$/, '').replace(/\s*(?:,?\s*(?:por favor|pf|pfv|obrigad[oa]|obg))+\s*$/, '').trim();
  const m = /^(?:(?:o|a|e|e o|e a|quero o|quero a|seria o|seria a)\s+)?(?:(?:processo|opcao|numero|n|no|nº|item)\s*)?(\d{1,2})$/.exec(t);
  if (m) return Number(m[1]);
  const o = /^(?:(?:o|a)\s+)?(primeir[oa]|segund[oa]|terceir[oa]|quart[oa]|quint[oa]|sext[oa]|setim[oa]|oitav[oa]|non[oa]|decim[oa])(?:\s+(?:processo|opcao))?$/.exec(t);
  return o ? ORDINAIS[o[1]!] : undefined;
}

export function pedidoAndamentoForte(texto: string): boolean {
  const t = fold(texto).replace(SAUDACAO, '');
  return ANDAMENTO_FORTE.some(r => r.test(t));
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
