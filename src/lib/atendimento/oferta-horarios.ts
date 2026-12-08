// Oferta de horários sem promessa de retorno (07/12/2026, segunda correção da agenda no mesmo dia).
// Caso real: "Olá Dra. Carolina! Gostaria de mais informações." recebeu a saudação oficial seguida de "Vou confirmar os
// horários livres na agenda e te retorno por aqui." A regra da Dra. Carolina: a agenda é lida antes da resposta e os
// horários reais saem na própria mensagem. Sem leitura possível (ou sem horário livre), o atendimento vai para a equipe
// e a resposta diz isso; a Anne nunca promete voltar com horários nem narra que vai consultar a agenda.
// Regras puras, usadas pelo servidor (`ana.server.ts`) e pelo simulador (`tools/simulador-ana/engine.ts`).
import { pedidoHumano } from './ana-scheduling';
import { horariosCitadosAna, TEXTO_ENCAMINHAMENTO_AGENDA_ANA } from './ana-rules';

export { TEXTO_ENCAMINHAMENTO_AGENDA_ANA };
/** Motivo da resposta retida (conversa fora do fluxo de agendamento de cliente novo). */
export const MOTIVO_PROMESSA_AGENDA = 'A resposta prometia retorno ou consulta da agenda sem oferecer horário; revise antes de enviar.';

export type ViolacaoOferta = 'promessa_retorno' | 'consulta_narrada' | 'pergunta_sem_opcoes';

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** A frase fala de agenda, horário, disponibilidade ou da Dra. (promessas sobre outros assuntos ficam de fora). */
const ASSUNTO_AGENDA = /horario|agenda|disponib|\bvagas?\b|\bconsultas?\b|\bdra\b|doutora|carolina/;
/** Promessa de voltar depois: "te retorno", "retorno por aqui", "assim que tiver", "aviso você", "já te passo". */
const PROMESSA = [
  /\b(?:te|lhe)\s+(?:retorno|aviso|passo|envio|mando|informo|chamo)\b/,
  /\bretorno\s+(?:por aqui|em breve|assim que|logo|ja|em seguida|com)\b/,
  /\bassim que (?:eu )?(?:tiver|souber|conseguir|verificar|confirmar|consultar|checar|conferir)\b/,
  /\b(?:ja|logo|em breve)\s+(?:te\s+|lhe\s+)?(?:retorno|aviso|volto|respondo)\b/,
  /\baviso (?:voce|vc|o senhor|a senhora)\b/,
  /\bvolto (?:a falar|com voce|aqui|em breve|logo)\b/,
];
/** Narração da consulta à agenda feita pela própria Anne: "vou verificar", "estou consultando", "aguarde". */
const NARRACAO = [
  /\b(?:vou|irei|vamos|iremos|deixa eu|deixe-me|deixa-me|preciso|estou|estamos)\s+(?:(?:so|dar uma|rapidinho)\s+)?(?:verificar|verificando|confirmar|confirmando|consultar|consultando|checar|checando|conferir|conferindo|olhar|olhando|ver|vendo|buscar|buscando|levantar|levantando)\b/,
  /\baguard[ea]\b|\b(?:um|so um)\s+(?:instante|momento|minutinho)\b/,
];
/**
 * Pedido de licença para consultar ("Posso verificar os horários?", "Gostaria que eu verificasse os horários
 * disponíveis?", "Quer que eu consulte a agenda?") ou pergunta se quer agendar ("Gostaria de agendar uma consulta?"): no
 * cliente novo, os horários já vêm na resposta (frases proibidas pela equipe em 08/12/2026).
 */
const LICENCA = /\bposso\s+(?:verificar|consultar|ver|checar|olhar|conferir)\b|\b(?:gostaria|quer|queria|deseja)\s+que\s+eu\s+(?:verifi|consult|vej|vis|chec|olh|confir|busqu|procur|levant)\w*|\b(?:gostaria|quer|queria|deseja)\s+(?:de\s+)?(?:agendar|marcar)\b/;
/** Espera sem horário para o cliente novo ("Aguarde o retorno da equipe"), com ou sem assunto de agenda na frase. */
const ESPERA = /\baguard[ea]\s+(?:o\s+|a\s+|um\s+)?(?:retorno|contato|resposta)\b/;
/** Pergunta aberta ("Como posso te ajudar?") a cliente novo que já pediu consulta ou atendimento neste turno. */
const COMO_AJUDAR = /\bcomo\s+(?:eu\s+)?(?:posso|poderia|podemos)\s+(?:te\s+|lhe\s+)?ajud/;
/** Pergunta pelo horário preferido ("Qual horário seria melhor para você?"). */
const PERGUNTA_HORARIO = /\b(?:qual|quais|que)\s+(?:o\s+|a\s+)?(?:melhor\s+)?(?:dias?|datas?|horarios?|horas|periodos?)\b[^?]*\?|\bquando\s+(?:voce\s+)?(?:pode|prefere|fica melhor|seria melhor|consegue)\b[^?]*\?/;

function frases(texto: string): string[] {
  return texto.split(/(?<!\b(?:Dra|Dr|Sra|Sr)\.)(?<=[.!?])\s+|\n/).map(f => f.trim()).filter(Boolean);
}

function fraseViolacao(frase: string, lead: boolean, pedido: boolean): ViolacaoOferta | undefined {
  const t = fold(frase);
  if (lead && ESPERA.test(t)) return 'promessa_retorno';
  if (lead && pedido && COMO_AJUDAR.test(t)) return 'consulta_narrada';
  // Só frases sobre agenda, horário, disponibilidade ou a Dra.: "Vou consultar as informações do seu processo e te
  // retorno" é do fluxo de processo (com a fila do Fernando) e não entra aqui.
  if (!ASSUNTO_AGENDA.test(t)) return undefined;
  if (PROMESSA.some(p => p.test(t))) return 'promessa_retorno';
  if (NARRACAO.some(p => p.test(t)) || lead && LICENCA.test(t)) return 'consulta_narrada';
  return undefined;
}

/**
 * Resposta que não pode sair como está: promessa de voltar com horários ("Vou confirmar os horários livres na agenda e
 * te retorno por aqui", "Assim que tiver os horários, aviso você"), consulta da agenda narrada sem oferecer horário
 * ("Vou consultar a agenda", "Aguarde enquanto verifico a disponibilidade", "Vou verificar com a Dra. Carolina") ou
 * pergunta pelo horário preferido sem opções na mensagem nem oferta aberta ("Qual horário seria melhor para você?").
 * `lead`: conversa de cliente novo (aí "Posso verificar os horários?", "Quer que eu consulte a agenda?", "Gostaria de
 * agendar uma consulta?" e "Aguarde o retorno da equipe" também contam, porque os horários já vêm juntos).
 * `pedido`: o cliente pediu consulta ou atendimento neste turno (aí "Como posso te ajudar?" também conta).
 */
export function violacaoOfertaAna(texto: string, ctx: { lead: boolean; opcoesAbertas: number; pedido?: boolean }): ViolacaoOferta | undefined {
  if (!texto.trim()) return undefined;
  const comHorario = horariosCitadosAna(texto).length > 0;
  let achada: ViolacaoOferta | undefined;
  for (const f of frases(texto)) {
    const v = fraseViolacao(f, ctx.lead, !!ctx.pedido);
    if (v === 'promessa_retorno') return v;
    if (v && !comHorario) achada ??= v;
  }
  if (achada) return achada;
  if (!comHorario && ctx.opcoesAbertas === 0 && PERGUNTA_HORARIO.test(fold(texto))) return 'pergunta_sem_opcoes';
  return undefined;
}

/**
 * O texto sem as frases que prometem retorno, narram a consulta da agenda ou perguntam o horário sem opções. O que
 * sobra (ex.: "Claro! Nossa consulta inicial com a Dra. Carolina é online e gratuita.") vai antes dos horários reais.
 */
export function semPromessaAgendaAna(texto: string, lead: boolean, pedido = false): string {
  return frases(texto).filter(f => !fraseViolacao(f, lead, pedido) && !PERGUNTA_HORARIO.test(fold(f))).join('\n').trim();
}

/** Junta o que sobrou da resposta com a oferta (ou com o encaminhamento), separados por uma linha em branco. */
export function juntarRespostaAna(inicio: string, fim: string): string {
  return [inicio.trim(), fim.trim()].filter(Boolean).join('\n\n');
}

/**
 * "Preciso falar com uma advogada", "quero conversar com a Dra. Carolina": no primeiro contato de cliente novo é pedido de
 * consulta (a conversa com a Dra. é a consulta), não pedido de atendente. Pedido de pessoa, atendente, humano, equipe ou
 * responsável continua indo para a equipe.
 */
export function pedidoAdvogadaAna(texto: string): boolean {
  const t = fold(texto);
  if (!pedidoHumano(texto)) return false;
  if (/pessoa|humano|atendente|alguem|equipe|responsavel|secretari/.test(t)) return false;
  return /\b(?:falar|conversar)\b.{0,40}(?:advogad|\bdra\b|doutora|carolina)/.test(t);
}
