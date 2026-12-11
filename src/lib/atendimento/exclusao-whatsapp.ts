// Mensagem apagada para todos pelo próprio WhatsApp (11/12/2026, pedido da Dra. Carolina): quando o cliente ou a
// equipe (pelo celular do escritório) usa "Apagar para todos", a mensagem some do WhatsApp e tem de sumir também do
// MANAGER ADV, no mesmo lugar, com o mesmo horário e o mesmo remetente, como "🚫 Esta mensagem foi apagada".
//
// O que o UltraMsg oferece (documentação conferida em 11/12/2026, docs.ultramsg.com): nenhum evento de webhook para
// mensagem apagada. As opções de webhook da instância são só `webhook_message_received`, `webhook_message_create`,
// `webhook_message_ack` e `webhook_message_download_media`. Por isso a exclusão é descoberta de dois jeitos:
// 1. leitura do chat do contato (`GET chats/messages`, rota documentada, a mesma que o "Apagar para todos" do MANAGER
//    ADV já usa): o WhatsApp mantém a mensagem apagada no chat com o tipo `revoked` (nome do tipo no WhatsApp Web),
//    sem o texto. É o caminho principal: monitor de 5 min, conversa aberta na tela e antes de a Anne responder;
// 2. webhook: se algum evento chegar com o tipo `revoked` (ou com um nome de evento de revogação), ele é aplicado na
//    hora. Não é documentado; serve só para chegar mais cedo quando o UltraMsg mandar.
//
// "Apagar para mim" é diferente: só some do aparelho de quem apagou e o outro lado continua vendo. O WhatsApp não manda
// nada ao outro lado, e uma mensagem que deixa de aparecer na leitura do chat não prova nada (pode ter sido apagada só
// no celular do escritório ou estar além do limite da leitura). Por isso só o tipo `revoked` marca a mensagem; ausência
// nunca apaga nada no MANAGER ADV, que tem o seu próprio "Apagar para mim" por pessoa.
//
// O texto original continua guardado na conversa (regra de 07/12/2026 e de retenção do escritório): some da tela, da
// busca, das prévias, da Anne e dos relatórios.
import type { Conversa, Mensagem } from '../mock-data';

/** Texto mostrado no lugar da mensagem apagada, igual ao do WhatsApp. */
export const TEXTO_MENSAGEM_APAGADA = '🚫 Esta mensagem foi apagada';
/** `apagadaParaTodos.por` quando a exclusão veio do próprio WhatsApp (no MANAGER ADV é o id de quem apagou). */
export const APAGADA_PELO_WHATSAPP = 'whatsapp';
/**
 * O WhatsApp deixa apagar para todos até "cerca de 2 dias" depois do envio. Com folga, a conferência olha as conversas
 * com mensagem nas últimas 72 h; antes disso nada mais pode ser apagado para todos.
 */
export const JANELA_EXCLUSAO_MS = 72 * 3_600_000;

/** Tipo que o WhatsApp dá à mensagem apagada para todos. */
export function tipoApagadaParaTodos(tipo: unknown): boolean {
  return typeof tipo === 'string' && tipo.trim().toLowerCase() === 'revoked';
}

/** Nomes de evento de revogação. Nenhum está na documentação do UltraMsg: valem só se algum dia chegarem. */
const EVENTOS_PARA_TODOS = new Set(['message_revoke', 'message_revoked', 'message_revoke_everyone']);
const EVENTOS_PARA_MIM = new Set(['message_revoke_me']);

/**
 * O que o evento do webhook diz sobre exclusão: `para_todos` (marca a mensagem), `para_mim` (nada muda no MANAGER ADV,
 * como no WhatsApp do outro lado) ou nada.
 */
export function exclusaoNoEvento(eventType: string, data: { type?: unknown }): 'para_todos' | 'para_mim' | undefined {
  const evento = eventType.trim().toLowerCase();
  if (EVENTOS_PARA_MIM.has(evento)) return 'para_mim';
  if (EVENTOS_PARA_TODOS.has(evento) || tipoApagadaParaTodos(data.type)) return 'para_todos';
  return undefined;
}

/** Mensagem como o UltraMsg devolve em `chats/messages` (só os campos usados aqui). */
export interface MensagemChatWhatsApp { id?: unknown; type?: unknown; fromMe?: unknown; timestamp?: unknown }

/** Mensagem apagada para todos, lida do chat ou do webhook. */
export interface ExclusaoWhatsApp { id: string; fromMe?: boolean | undefined; timestamp?: number | undefined }

/**
 * Id serializado do WhatsApp: `true_5511999999999@c.us_3EB0C767D26A1D6C5A7A` (de quem é, chat e chave). Devolve a
 * direção e a chave final; ids sem esse formato valem só por igualdade exata.
 */
function partesId(id: string): { fromMe?: boolean; chave: string } | undefined {
  const m = /^(true|false)_[^_]+@[a-z.]+_([A-Za-z0-9]+)$/.exec(id.trim());
  return m ? { fromMe: m[1] === 'true', chave: m[2]! } : undefined;
}

/** Mesma mensagem do WhatsApp: id igual, ou mesma direção e mesma chave (a chave é aleatória e longa). */
export function mesmoIdWhatsApp(a: string | undefined, b: string | undefined): boolean {
  if (!a || !b) return false;
  if (a.trim() === b.trim()) return true;
  const pa = partesId(a), pb = partesId(b);
  return !!pa && !!pb && pa.fromMe === pb.fromMe && pa.chave.length >= 8 && pa.chave === pb.chave;
}

/** Id de mensagem do WhatsApp (e não o número da fila de envio do UltraMsg, que é só dígitos). */
export function pareceIdWhatsApp(id: string | undefined): boolean {
  return !!id && /@/.test(id) && /_/.test(id);
}

/**
 * Mensagem da conversa que corresponde ao id do WhatsApp: a do cliente e a do celular do escritório guardam o id em
 * `idExterno`; a enviada pelo MANAGER ADV (equipe ou Anne) em `idWhatsApp`, lido do eco.
 */
export function mensagemDoIdWhatsApp(c: Pick<Conversa, 'mensagens'>, id: string): Mensagem | undefined {
  // Só id do WhatsApp: o número da fila do UltraMsg (em `idExterno` dos envios do MANAGER ADV) nunca identifica nada.
  if (!pareceIdWhatsApp(id)) return undefined;
  return (c.mensagens ?? []).find(m => m.de !== 'sistema' && (!m.canal || m.canal === 'ultramsg')
    && (mesmoIdWhatsApp(m.idWhatsApp, id) || mesmoIdWhatsApp(m.idExterno, id)));
}

function numeroOuUndefined(v: unknown): number | undefined {
  const n = typeof v === 'number' ? v : typeof v === 'string' && /^\d+$/.test(v.trim()) ? Number(v) : NaN;
  if (!Number.isFinite(n) || n <= 0) return undefined;
  return n < 1e12 ? n * 1000 : n;
}

/** Mensagens apagadas para todos numa leitura do chat (`chats/messages`). */
export function exclusoesDoChat(lista: readonly MensagemChatWhatsApp[]): ExclusaoWhatsApp[] {
  return lista.filter(x => typeof x.id === 'string' && !!x.id && tipoApagadaParaTodos(x.type))
    .map(x => ({ id: x.id as string, fromMe: x.fromMe === true ? true : x.fromMe === false ? false : undefined, timestamp: numeroOuUndefined(x.timestamp) }));
}

const COM_RECIBO = new Set(['enviada', 'entregue', 'lida']);
/** Diferença máxima entre o horário gravado aqui e o do WhatsApp para a conferência pelo horário. */
const TOLERANCIA_HORARIO_MS = 60_000;

/**
 * Mensagem do escritório enviada pelo MANAGER ADV cujo eco nunca chegou (sem o id do WhatsApp): só é ligada a uma
 * exclusão do próprio número se for a única candidata aqui e a única mensagem do escritório no chat, as duas com até
 * 60 s de diferença. Qualquer dúvida: nada é marcado.
 */
function candidataPorHorario(c: Pick<Conversa, 'mensagens'>, exclusao: ExclusaoWhatsApp, chat: readonly MensagemChatWhatsApp[]): Mensagem | undefined {
  if (exclusao.fromMe !== true || exclusao.timestamp === undefined) return undefined;
  const t = exclusao.timestamp;
  const perto = (ms: number) => Math.abs(ms - t) <= TOLERANCIA_HORARIO_MS;
  const doEscritorioNoChat = chat.filter(x => x.fromMe === true && (() => { const ms = numeroOuUndefined(x.timestamp); return ms !== undefined && perto(ms); })());
  if (doEscritorioNoChat.length !== 1) return undefined;
  const aqui = (c.mensagens ?? []).filter(m => m.de === 'escritorio' && (!m.canal || m.canal === 'ultramsg') && !m.apagadaParaTodos
    && COM_RECIBO.has(m.status ?? '') && !pareceIdWhatsApp(m.idWhatsApp) && !pareceIdWhatsApp(m.idExterno)
    && (() => { const ms = Date.parse(m.dataHora ?? ''); return Number.isFinite(ms) && perto(ms); })());
  return aqui.length === 1 ? aqui[0] : undefined;
}

export interface ResultadoExclusoes<T> { conversa: T; marcadas: Mensagem[] }

/**
 * Marca como apagadas para todos (puro, dentro do CAS da conversa) as mensagens que o WhatsApp diz apagadas. A
 * mensagem continua no mesmo lugar, com horário, remetente e o texto original guardado; já marcada não muda. Devolve
 * a mesma conversa quando não há nada a marcar. `chat` (a leitura inteira) só serve à conferência pelo horário.
 */
export function aplicarExclusoesWhatsApp<T extends Pick<Conversa, 'mensagens' | 'timeline'> & Partial<Pick<Conversa, 'avisosEquipe'>>>(
  c: T, exclusoes: readonly ExclusaoWhatsApp[], em: string, chat: readonly MensagemChatWhatsApp[] = [],
): ResultadoExclusoes<T> {
  const alvo = new Map<string, Mensagem>();
  for (const e of exclusoes) {
    const m = mensagemDoIdWhatsApp(c, e.id) ?? candidataPorHorario(c, e, chat);
    // A direção precisa bater: uma exclusão do cliente nunca marca mensagem do escritório, e vice-versa.
    if (!m || m.apagadaParaTodos || alvo.has(m.id)) continue;
    if (e.fromMe !== undefined && (m.de === 'escritorio') !== e.fromMe) continue;
    alvo.set(m.id, m);
  }
  if (!alvo.size) return { conversa: c, marcadas: [] };
  const marcadas = [...alvo.values()];
  const timeline = marcadas.map(m => ({ data: em, evento: m.de === 'cliente' ? 'O cliente apagou uma mensagem para todos no WhatsApp; ela aparece como apagada na conversa.' : 'Mensagem do escritório apagada para todos pelo WhatsApp; ela aparece como apagada na conversa.' }));
  // Aviso de áudio do cliente que ele mesmo apagou: não há mais o que ouvir.
  const avisos = c.avisosEquipe?.map(a => !a.resolvidoEm && marcadas.some(m => a.id === `audio-cliente:${m.id}`) ? { ...a, resolvidoEm: em, resolvidoPor: 'WhatsApp: o cliente apagou o áudio' } : a);
  return {
    conversa: {
      ...c,
      mensagens: c.mensagens.map(m => alvo.has(m.id) ? { ...m, apagadaParaTodos: { em, por: APAGADA_PELO_WHATSAPP } } : m),
      timeline: [...(c.timeline ?? []), ...timeline],
      ...(avisos ? { avisosEquipe: avisos } : {}),
    },
    marcadas,
  };
}

/** Texto do balão: o mesmo para todos; a correção da equipe continua dizendo onde está o texto novo. */
export function textoMensagemApagada(m: Pick<Mensagem, 'corrigidaPor'>): string {
  return m.corrigidaPor ? `${TEXTO_MENSAGEM_APAGADA} (corrigida abaixo)` : TEXTO_MENSAGEM_APAGADA;
}
