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

export type ViolacaoOferta = 'promessa_retorno' | 'consulta_narrada' | 'pergunta_sem_opcoes' | 'pedido_sem_horarios' | 'indisponibilidade_sem_leitura';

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

/** A frase fala dos horários da agenda (não da Dra., do atendimento ou de documentos). */
const HORARIOS = /horario|\bhoras?\b|opco|agenda|disponib|\bdatas?\b|\bvagas?\b/;
/**
 * Promessa de (re)enviar horários sem enviar (11/12/2026, pedido da Dra. Carolina): "Vou enviar novamente", "vou te
 * mandar os horários", "já envio", "Posso te passar os horários?". Só vale sem horário na mesma mensagem.
 */
const PROMESSA_REENVIO = [
  /\b(?:vou|irei|vamos|iremos|ja vou|posso|poderia)\s+(?:te\s+|lhe\s+)?(?:re ?enviar|enviar|mandar|passar|repetir|mostrar|listar)\b/,
  /\b(?:ja|logo|agora)\s+(?:te\s+|lhe\s+)?(?:re ?envio|envio|mando|passo|repito)\b/,
  /\b(?:re ?envio|envio|mando|repito|passo)\s+(?:novamente|de novo|outra vez|ja|em seguida|agora)\b/,
];
/** Referência às opções de antes sem escrevê-las: "Qual dos horários anteriores fica melhor?", "as opções acima". */
const REFERENCIA_ANTERIOR = /\b(?:anteriores?|acima|ja (?:enviad|apresentad|oferecid|passad|mandad|informad)\w*|que (?:te |lhe )?(?:enviei|mandei|passei|ofereci|informei|apresentei)|enviad[oa]s?)\b/;
/**
 * Falta de horário afirmada sem leitura da agenda neste turno (11/12/2026): "No momento não temos horários", "não há
 * disponibilidade para agora", "a agenda está cheia", "não temos nada antes". Falha do ProJuris também não é falta de
 * horário: sem leitura boa, nenhuma frase dessas sai.
 */
const INDISPONIVEL = [
  /\b(?:nao|sem)\s+(?:temos|tenho|ha|existe|existem|possuimos|encontrei|encontramos|consegui|conseguimos|tem|teremos|teria|teriamos|havera|haveria)\s+(?:mais\s+)?(?:nenhum\s+|nenhuma\s+|um\s+|uma\s+|outro\s+|outra\s+)?(?:horarios?|vagas?|disponibilidade|agenda|encaixe|opcoes|opcao|datas?)\b/,
  /\b(?:nao|sem)\s+(?:temos|tem|ha|existe)\s+(?:nada|nenhum\w*)\s+(?:livre|disponivel|antes|mais cedo|mais proximo|para (?:hoje|agora))\b/,
  /\bnao\s+(?:ha|tem|temos|existe|consigo|conseguimos)\s+(?:como\s+)?(?:atender|encaixar|agendar|marcar)\b.{0,25}\b(?:agora|hoje|no momento|imediatamente|neste momento)\b/,
  /\bagenda\s+(?:esta|ta|encontra-se|se encontra|segue)\s+(?:cheia|lotada|fechada|completa|sem\b)/,
  /\bsem\s+(?:horarios?|vagas?|disponibilidade)\b/,
  /\b(?:horarios?|vagas?|agenda)\s+(?:esgotad|lotad|indisponive)\w*/,
  /\bnao\s+(?:esta|estao|estara|estarao)\s+disponive(?:l|is)\b/,
];

export interface ContextoOferta {
  lead: boolean;
  /** Opções reais ainda em aberto (oferecidas e futuras). */
  opcoesAbertas: number;
  /** O cliente pediu consulta ou atendimento neste turno. */
  pedido?: boolean;
  /** O cliente pediu os horários neste turno (reenvio, lista, horário imediato ou mais próximo). */
  pediuHorarios?: boolean;
  /** Leitura do ProJuris neste turno: true = bem-sucedida; false = não houve ou falhou; ausente = não conferir. */
  agendaLida?: boolean;
}

function fraseViolacao(frase: string, ctx: ContextoOferta): ViolacaoOferta | undefined {
  const t = fold(frase);
  if (ctx.lead && ESPERA.test(t)) return 'promessa_retorno';
  if (ctx.lead && ctx.pedido && COMO_AJUDAR.test(t)) return 'consulta_narrada';
  if (ctx.agendaLida === false && INDISPONIVEL.some(p => p.test(t))) return 'indisponibilidade_sem_leitura';
  if ((ctx.pediuHorarios || HORARIOS.test(t)) && PROMESSA_REENVIO.some(p => p.test(t))) return 'pedido_sem_horarios';
  if (ctx.pediuHorarios && REFERENCIA_ANTERIOR.test(t)) return 'pedido_sem_horarios';
  // Só frases sobre agenda, horário, disponibilidade ou a Dra.: "Vou consultar as informações do seu processo e te
  // retorno" é do fluxo de processo (com a fila do Fernando) e não entra aqui. Com pedido de horários no turno, toda
  // frase é sobre a agenda ("Vou verificar." responde a "Quais são os horários?").
  if (!ASSUNTO_AGENDA.test(t) && !ctx.pediuHorarios) return undefined;
  if (PROMESSA.some(p => p.test(t))) return 'promessa_retorno';
  if (NARRACAO.some(p => p.test(t)) || ctx.lead && LICENCA.test(t)) return 'consulta_narrada';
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
 * Desde 11/12/2026 também: promessa de (re)enviar horários sem eles ("Vou enviar novamente"), resposta sem horário a um
 * pedido de horários (`pediuHorarios`: "Qual dos horários anteriores fica melhor?") e falta de horário afirmada sem
 * leitura boa da agenda neste turno (`agendaLida: false`: "No momento não temos horários").
 */
export function violacaoOfertaAna(texto: string, ctx: ContextoOferta): ViolacaoOferta | undefined {
  if (!texto.trim()) return undefined;
  const comHorario = horariosCitadosAna(texto).length > 0;
  let achada: ViolacaoOferta | undefined;
  for (const f of frases(texto)) {
    const v = fraseViolacao(f, ctx);
    if (v === 'promessa_retorno' || v === 'indisponibilidade_sem_leitura') return v;
    if (v && !comHorario) achada ??= v;
  }
  if (achada) return achada;
  if (!comHorario && ctx.opcoesAbertas === 0 && PERGUNTA_HORARIO.test(fold(texto))) return 'pergunta_sem_opcoes';
  // Pedido de horários respondido sem nenhum horário: nunca sai (11/12/2026).
  if (!comHorario && ctx.pediuHorarios) return 'pedido_sem_horarios';
  return undefined;
}

/**
 * O texto sem as frases que prometem retorno, narram a consulta da agenda, afirmam falta de horário sem leitura ou
 * perguntam o horário sem opções. O que sobra (ex.: "Claro! Nossa consulta inicial com a Dra. Carolina é online e
 * gratuita.") vai antes dos horários reais.
 */
export function semPromessaAgendaAna(texto: string, lead: boolean, pedido = false, extra: Pick<ContextoOferta, 'pediuHorarios' | 'agendaLida'> = {}): string {
  const ctx: ContextoOferta = { lead, opcoesAbertas: 0, pedido, ...extra };
  return frases(texto).filter(f => !fraseViolacao(f, ctx) && !PERGUNTA_HORARIO.test(fold(f)) && !(extra.pediuHorarios && REFERENCIA_ANTERIOR.test(fold(f)))).join('\n').trim();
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
