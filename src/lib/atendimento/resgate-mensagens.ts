// Resgate de mensagens que o webhook não gravou (15/12/2026, registro em docs/ANNE_SEM_SILENCIO_2026-12-15.md).
//
// O UltraMsg não documenta reenvio do webhook quando o sistema responde com erro, nem uma lista das mensagens recebidas
// de todos os chats. Com o banco fora do ar (14–15/12/2026, projeto pausado por falta de créditos), o que o cliente
// escreveu ficou só no WhatsApp. O monitor passa a conferir os chats com movimento recente (`GET chats` e
// `GET chats/messages`, as rotas que a importação já usa; só leitura) e grava o que falta, com o mesmo id que o webhook
// gravaria: o webhook atrasado ou repetido reconhece a mensagem e nada duplica.
//
// Regras puras. Na dúvida se uma mensagem já está gravada, ela é tratada como gravada: duplicar faria a Anne responder
// de novo a um cliente já atendido.
import type { Conversa, Mensagem } from '../mock-data';
import { AUTOR_CELULAR, TEXTO_ANEXO_CELULAR, tipoAudioWhatsApp } from './audio';
import { ultimaParaAnne } from './audio-anne';
import { marcarArquivosPendentes } from './arquivo-conversa';
import { mensagemDoSistema } from './entrada-whatsapp';
import { mesmoIdWhatsApp, tipoApagadaParaTodos, type MensagemChatWhatsApp } from './exclusao-whatsapp';
import { iniciarAtendimentoAutomatico } from './initial-attendance';
import { classificarEntrada } from './intake-rules';

/** Até quando uma mensagem perdida é buscada (uma parada pode atravessar um fim de semana ou feriado). */
export const JANELA_RESGATE_MS = 7 * 24 * 3600000;
/** Mensagem mais nova que isto ainda pode estar sendo gravada pelo webhook. */
export const IDADE_MINIMA_RESGATE_MS = 3 * 60000;
/** Conferência completa no máximo a cada 10 min, com 15 min de sobreposição com a anterior. */
export const INTERVALO_RESGATE_MS = 10 * 60000;
export const FOLGA_RESGATE_MS = 15 * 60000;
/** Sem conferência completa há mais que isto: o sistema esteve parado. */
export const PARADA_MS = 30 * 60000;
/** Se o UltraMsg não mandar a hora da última mensagem do chat: quantos chats do começo da lista são conferidos. */
export const CHATS_SEM_HORA_ROTINA = 15;
export const CHATS_SEM_HORA_DEPOIS_DE_PARADA = 80;
export const MAXIMO_CHATS = 300;
/** Mensagens lidas por chat. */
export const LIMITE_MENSAGENS_CHAT = 100;

export interface ChatWhatsApp { id?: unknown; name?: unknown; isGroup?: unknown; last_time?: unknown; lastTime?: unknown; timestamp?: unknown; t?: unknown }
export interface MensagemChat extends MensagemChatWhatsApp { body?: unknown; caption?: unknown; filename?: unknown; isForwarded?: unknown }

/** Segundos ou milissegundos (número ou texto) → ms. */
export function instanteWhatsApp(v: unknown): number | undefined {
  const n = typeof v === 'number' ? v : typeof v === 'string' && /^\d+$/.test(v.trim()) ? Number(v) : NaN;
  if (!Number.isFinite(n) || n <= 0) return undefined;
  return n < 1e12 ? n * 1000 : n;
}

/** Número do chat individual; grupo, lista, status e canal nunca entram. */
export function numeroDoChat(chat: ChatWhatsApp): string | undefined {
  if (chat.isGroup === true || typeof chat.id !== 'string') return undefined;
  const m = /^(\d{8,15})@c\.us$/.exec(chat.id.trim());
  return m?.[1];
}

const horaDoChat = (c: ChatWhatsApp) => instanteWhatsApp(c.last_time) ?? instanteWhatsApp(c.lastTime) ?? instanteWhatsApp(c.timestamp) ?? instanteWhatsApp(c.t);

/**
 * Chats a conferir desde `desde`. Com a hora da última mensagem, só os que se mexeram nesse período; sem ela, os
 * primeiros da lista (mais depois de uma parada).
 */
export function chatsParaConferir(lista: readonly ChatWhatsApp[], o: { desde: number; depoisDeParada: boolean }): string[] {
  const vistos = new Set<string>();
  const comHora: { numero: string; t: number }[] = [], semHora: string[] = [];
  for (const c of lista) {
    const numero = numeroDoChat(c);
    if (!numero || vistos.has(numero)) continue;
    vistos.add(numero);
    const t = horaDoChat(c);
    if (t === undefined) semHora.push(numero);
    else if (t >= o.desde) comHora.push({ numero, t });
  }
  // Os mais antigos primeiro: quem espera há mais tempo é atendido antes.
  return [...comHora.sort((a, b) => a.t - b.t).map(x => x.numero), ...semHora.slice(0, o.depoisDeParada ? CHATS_SEM_HORA_DEPOIS_DE_PARADA : CHATS_SEM_HORA_ROTINA)].slice(0, MAXIMO_CHATS);
}

const TIPOS_CLIENTE = new Set(['chat', 'image', 'document', 'video', 'audio', 'ptt', 'sticker', 'location', 'vcard', 'multi_vcard', 'buttons_response', 'list_response', 'buttons', 'list', 'template', 'interactive', 'hsm', 'order', 'product', 'poll_creation']);
const tipoDe = (m: MensagemChat) => (typeof m.type === 'string' && m.type.trim() ? m.type.trim().toLowerCase() : 'chat');
const idDe = (m: MensagemChat) => (typeof m.id === 'string' && m.id.trim() ? m.id.trim() : undefined);
const doEscritorio = (m: MensagemChat) => m.fromMe === true || m.fromMe === 'true' || typeof m.id === 'string' && m.id.startsWith('true_');
const normalizar = (t: string) => t.normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();

/** Texto escrito: o corpo no texto comum; na mídia, só a legenda (o corpo da mídia pode ser a miniatura em base64). */
function textoDe(m: MensagemChat): string {
  const corpo = typeof m.body === 'string' ? m.body : '';
  if (tipoDe(m) === 'chat') return corpo;
  if (typeof m.caption === 'string') return m.caption;
  return /^[A-Za-z0-9+/=\r\n]{80,}$/.test(corpo) || /^(?:https?:|data:)/i.test(corpo) ? '' : corpo;
}

/** Horários iguais (mesma origem, o relógio do WhatsApp) ou texto igual em até 10 min: é a mesma mensagem. */
const MESMO_HORARIO_MS = 5000;
const MESMO_TEXTO_MS = 10 * 60000;

export interface FaltandoNoChat {
  /** Mensagens perdidas do cliente e respostas da equipe pelo celular depois delas, em ordem cronológica. */
  mensagens: MensagemChat[];
  /** O escritório já tinha falado neste chat antes da mensagem perdida. */
  contatoAnterior: boolean;
}

/**
 * O que está no chat do WhatsApp e não na conversa, de `desde` a `ate`: as mensagens perdidas do cliente e as respostas
 * dadas pelo celular do escritório depois dela, ou depois da última mensagem do cliente ainda sem resposta aqui (para a
 * Anne não responder a quem a equipe já atendeu). Cada mensagem gravada só corresponde a uma do chat.
 */
export function mensagensFaltando(chat: readonly MensagemChat[], conversa: Pick<Conversa, 'mensagens' | 'agenteAna'> | undefined, o: { desde: number; ate: number }): FaltandoNoChat {
  const lista = chat.flatMap(m => {
    const id = idDe(m), t = instanteWhatsApp(m.timestamp);
    if (!id || t === undefined || tipoApagadaParaTodos(m.type) || !TIPOS_CLIENTE.has(tipoDe(m))) return [];
    return [{ m, id, t, escritorio: doEscritorio(m) }];
  }).sort((a, b) => a.t - b.t);
  const gravadas = (conversa?.mensagens ?? []).filter(m => m.de !== 'sistema' && (!m.canal || m.canal === 'ultramsg'));
  const usadas = new Set<string>();
  const achadas = new Set<string>();
  const achar = (x: (typeof lista)[number], criterio: (g: Mensagem) => boolean) => {
    const g = gravadas.find(y => !usadas.has(y.id) && (y.de === 'escritorio') === x.escritorio && criterio(y));
    if (g) { usadas.add(g.id); achadas.add(x.id); }
  };
  const finalId = (g: Mensagem) => g.id.split(':').slice(2).join(':');
  for (const x of lista) achar(x, g => mesmoIdWhatsApp(g.idExterno, x.id) || mesmoIdWhatsApp(g.idWhatsApp, x.id) || mesmoIdWhatsApp(finalId(g), x.id));
  for (const x of lista) if (!achadas.has(x.id)) achar(x, g => { const t = Date.parse(g.dataHora ?? ''); return Number.isFinite(t) && Math.abs(t - x.t) <= MESMO_HORARIO_MS; });
  for (const x of lista) if (!achadas.has(x.id)) achar(x, g => { const t = Date.parse(g.dataHora ?? ''), a = normalizar(textoDe(x.m)); return !!a && Number.isFinite(t) && Math.abs(t - x.t) <= MESMO_TEXTO_MS && normalizar(g.texto ?? '') === a; });

  const perdidas = lista.filter(x => !x.escritorio && !achadas.has(x.id) && x.t >= o.desde && x.t <= o.ate);
  // Mensagem do cliente já gravada e sem resposta aqui: a resposta pelo celular pode ter se perdido.
  const ultima = ultimaParaAnne(conversa?.mensagens);
  const aberta = ultima?.de === 'cliente' && (!ultima.canal || ultima.canal === 'ultramsg') ? Date.parse(ultima.dataHora ?? '') : NaN;
  const inicio = Math.min(perdidas[0]?.t ?? Infinity, Number.isFinite(aberta) && aberta >= o.desde ? aberta : Infinity);
  if (!Number.isFinite(inicio)) return { mensagens: [], contatoAnterior: false };
  const sistema = (x: (typeof lista)[number]) => mensagemDoSistema(textoDe(x.m), { mensagens: conversa?.mensagens ?? [], ...(conversa?.agenteAna?.envioAna ? { agenteAna: { envioAna: conversa.agenteAna.envioAna } } : {}) }, new Date(x.t));
  const respostas = lista.filter(x => x.escritorio && !achadas.has(x.id) && x.t >= inicio && x.t <= o.ate && !sistema(x));
  return {
    mensagens: [...perdidas, ...respostas].sort((a, b) => a.t - b.t).map(x => x.m),
    contatoAnterior: lista.some(x => x.escritorio && x.t < inicio),
  };
}

const horaSP = (d: Date) => d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });

/** Mesmo formato do webhook (`whatsapp.ts`), com a marca do resgate. */
export function mensagemResgatada(m: MensagemChat, contato: string, o: { agora: Date; contatoAnterior: boolean }): Mensagem {
  const id = idDe(m)!, t = new Date(instanteWhatsApp(m.timestamp)!), bruto = tipoDe(m), texto = textoDe(m);
  const base = { id: `ultramsg:${contato}:${id}`, hora: horaSP(t), dataHora: t.toISOString(), canal: 'ultramsg', idExterno: id, resgatada: { em: o.agora.toISOString(), ...(o.contatoAnterior ? { contatoAnterior: true } : {}) } };
  if (doEscritorio(m)) {
    const audio = tipoAudioWhatsApp(bruto);
    return { ...base, de: 'escritorio', texto: texto || TEXTO_ANEXO_CELULAR, autor: AUTOR_CELULAR, status: 'enviada', ...(audio ? { tipo: 'audio' as const, tipoWhatsApp: bruto } : {}) };
  }
  const tipo = bruto === 'chat' ? 'texto' : bruto === 'ptt' || bruto === 'audio' ? 'audio' : bruto === 'image' ? 'imagem' : bruto === 'video' ? 'video' : 'arquivo';
  return {
    ...base, de: 'cliente', tipo: tipo === 'arquivo' ? 'documento' : tipo, texto,
    arquivo: tipo === 'texto' ? undefined : `[${tipo} recebido pelo WhatsApp]`,
    ...(m.isForwarded === true ? { encaminhada: true } : {}), ...(bruto !== 'chat' ? { tipoWhatsApp: bruto } : {}),
  };
}

/** Coloca a mensagem no lugar dela pela data (a ordem da lista decide quem é a última para a Anne). */
function inserirNaOrdem(lista: Mensagem[], nova: Mensagem): Mensagem[] {
  const t = Date.parse(nova.dataHora ?? '');
  let i = lista.length;
  while (i > 0) { const x = Date.parse(lista[i - 1]!.dataHora ?? ''); if (!Number.isFinite(x) || x <= t) break; i--; }
  return [...lista.slice(0, i), nova, ...lista.slice(i)];
}

export interface ResultadoResgate { conversa: Conversa; clientes: Mensagem[]; escritorio: number }

const AVISO_CELULAR = 'Equipe respondeu pelo celular do escritório enquanto o sistema não gravava; Ana pausada nesta conversa. Use "Retomar Ana" para devolver.';

/**
 * Grava na conversa o que falta (puro, dentro do CAS): as mensagens no lugar certo, a entrada do cliente como no
 * webhook e, quando a equipe respondeu pelo celular, a conversa com a equipe, como em qualquer resposta pelo celular.
 */
export function aplicarResgate(c: Conversa, chat: readonly MensagemChat[], contato: string, o: { desde: number; ate: number; agora: Date }): ResultadoResgate {
  const faltando = mensagensFaltando(chat, c, o);
  const novas = faltando.mensagens.map(m => mensagemResgatada(m, contato, { agora: o.agora, contatoAnterior: faltando.contatoAnterior })).filter(m => !c.mensagens.some(x => x.id === m.id));
  if (!novas.length) return { conversa: c, clientes: [], escritorio: 0 };
  const em = o.agora.toISOString();
  const clientes = novas.filter(m => m.de === 'cliente'), manuais = novas.length - clientes.length;
  let x: Conversa = { ...(clientes.length ? iniciarAtendimentoAutomatico(c) : c), mensagens: novas.reduce(inserirNaOrdem, c.mensagens) };
  if (clientes.length) {
    const evento = clientes.length === 1 ? '1 mensagem do cliente não tinha sido gravada (sistema fora do ar) e foi buscada no WhatsApp.' : `${clientes.length} mensagens do cliente não tinham sido gravadas (sistema fora do ar) e foram buscadas no WhatsApp.`;
    x = classificarEntrada({ ...x, timeline: [...(x.timeline ?? []), { data: em, evento }] });
  }
  if (manuais) x = {
    ...x,
    agenteAna: { ...x.agenteAna, humano: true, controleHumanoEm: em, proximoPasso: AVISO_CELULAR },
    timeline: [...(x.timeline ?? []), { data: em, evento: AVISO_CELULAR }],
  };
  return { conversa: marcarArquivosPendentes(x, o.agora), clientes, escritorio: manuais };
}
