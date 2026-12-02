// Adaptador UltraMsg (WhatsApp). Token e instância vêm só do servidor e nunca aparecem em logs ou erros.
import type { AdaptadorCanal, ResultadoEnvio } from './tipos';
import { numeroWhatsAppAtendido } from '../production-channel';
import { chaveTelefone } from '../../projuris/telefone';
import { whatsappResponsavelValido } from '../secretaria/encaminhamento-config';

const TIMEOUT_MS = 15000;

/** Converte "5511999999999@c.us" ou "+55 (11) 99999-9999" em só dígitos. */
export function numeroWhatsApp(valor: string): string {
  return valor.replace(/@.*$/, '').replace(/\D/g, '');
}

/**
 * O horário já aparece no texto? Procura uma linha com a data (dd/mm) cujo primeiro horário (9h, 9h30) é o início,
 * em Brasília. Só o primeiro conta: em "9h30 às 10h", o "10h" é o fim de outro horário, não uma opção.
 */
function horarioNoTexto(texto: string, iso: string): boolean {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return false;
  const p = Object.fromEntries(new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date(t)).map(x => [x.type, x.value]));
  const data = `${p['day']}/${p['month']}`;
  const inicio = `${Number(p['hour'])}h${p['minute'] === '00' ? '' : p['minute']}`;
  return texto.split('\n').some(linha => linha.includes(data) && /(?<!\d)\d{1,2}h(?:\d{2})?(?!\d)/.exec(linha)?.[0] === inicio);
}

/**
 * Listas interativas e botões não existem no UltraMsg (documentação oficial conferida em 29/10/2026).
 * A lista segue o modelo oficial (marcadores + numeração); o cliente responde com número, dia ou hora.
 * Se o texto já traz um horário, ele não é repetido; os que faltarem entram ao final como marcadores.
 */
export function textoComOpcoes(texto: string, botoes?: { texto: string; dados?: string }[]): string {
  if (!botoes?.length) return texto;
  // Saudação/oferta oficial já traz os horários em linha e termina sempre na pergunta: nada é acrescentado.
  if (texto.trimEnd().endsWith('O que fica melhor para você?')) return texto;
  const faltam = botoes.filter(b => {
    const iso = b.dados?.startsWith('slot:') ? b.dados.slice('slot:'.length) : undefined;
    return !iso || !horarioNoTexto(texto, iso);
  });
  if (!faltam.length) return texto;
  return `${texto}\n\n${faltam.map(b => `• ${b.texto.replace(/^🗓️\s*/u, '')}`).join('\n')}`;
}

export async function enviarTextoUltramsg(numero: string, texto: string, cred: { instancia: string; token: string }, entradaAberta = false, referenceId?: string): Promise<ResultadoEnvio> {
  if (!numeroWhatsAppAtendido(numero, entradaAberta)) return { ok: false, erro: 'Número não autorizado nesta fase de produção.' };
  return enviarSemLista(numero, texto, cred, referenceId);
}

/**
 * Envio à revisora configurada no servidor (REVISORA_WHATSAPP): a única exceção à lista de números liberados.
 * Só aceita o número do segredo; clientes continuam passando por enviarTextoUltramsg.
 */
export async function enviarTextoRevisora(texto: string, env: Record<string, string | undefined> = process.env): Promise<ResultadoEnvio> {
  const revisora = env['REVISORA_WHATSAPP']?.trim() ?? '';
  if (!chaveTelefone(revisora)) return { ok: false, erro: 'Revisora não configurada.' };
  return enviarSemLista(revisora, texto, { instancia: env['ULTRAMSG_INSTANCE_ID']?.trim() ?? '', token: env['ULTRAMSG_TOKEN']?.trim() ?? '' });
}

/**
 * `referenceId`: identificador da tarefa operacional enviado junto (o UltraMsg o devolve na lista de mensagens nas
 * versões que o aceitam; se for ignorado, a conferência usa destino + texto). Nunca leva dado de cliente.
 */
async function enviarSemLista(numero: string, texto: string, cred: { instancia: string; token: string }, referenceId?: string): Promise<ResultadoEnvio> {
  if (!cred.instancia || !cred.token) return { ok: false, erro: 'WhatsApp não configurado.' };
  const ctrl = new AbortController();
  const limite = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const r = await fetch(`https://api.ultramsg.com/${encodeURIComponent(cred.instancia)}/messages/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token: cred.token, to: `+${numeroWhatsApp(numero)}`, body: texto, ...(referenceId ? { referenceId: referenceId.slice(0, 100) } : {}) }).toString(),
      signal: ctrl.signal,
    });
    const corpo = (await r.json().catch(() => undefined)) as { sent?: string | boolean; id?: string | number; error?: unknown } | undefined;
    if (!r.ok || !(corpo?.sent === 'true' || corpo?.sent === true)) return { ok: false, erro: `UltraMsg recusou o envio (HTTP ${r.status}).` };
    return { ok: true, idExterno: String(corpo.id ?? '') };
  } catch {
    return { ok: false, erro: 'Falha de comunicação com o UltraMsg.', ambiguo: true };
  } finally {
    clearTimeout(limite);
  }
}

/**
 * Relatório ao advogado responsável (encaminhamentos): só o número da configuração central, celular brasileiro
 * completo; nunca grupo nem lista. Mesmo envio da revisora, fora da lista de clientes liberados.
 */
export async function enviarTextoResponsavel(numero: string, texto: string, env: Record<string, string | undefined> = process.env, referenceId?: string): Promise<ResultadoEnvio> {
  const destino = whatsappResponsavelValido(numero);
  if (!destino) return { ok: false, erro: 'WhatsApp do responsável inválido.' };
  return enviarSemLista(destino, texto, { instancia: env['ULTRAMSG_INSTANCE_ID']?.trim() ?? '', token: env['ULTRAMSG_TOKEN']?.trim() ?? '' }, referenceId);
}

/**
 * Envio de TESTE pelo painel de automações: só o número de teste configurado pela administração
 * (`secretaria.testeAutomacoes.numero`) ou o WhatsApp do responsável; quem chama confere que não é contato de cliente.
 */
export async function enviarTextoTesteAutorizado(numero: string, texto: string, env: Record<string, string | undefined> = process.env): Promise<ResultadoEnvio> {
  const d = numeroWhatsApp(numero);
  if (d.length < 12 || d.length > 13 || !d.startsWith('55')) return { ok: false, erro: 'Número de teste inválido (use 55 + DDD + número).' };
  return enviarSemLista(d, texto, { instancia: env['ULTRAMSG_INSTANCE_ID']?.trim() ?? '', token: env['ULTRAMSG_TOKEN']?.trim() ?? '' });
}

/**
 * Comunicado de segurança (`comunicado/`, 02/12/2026): a Dra. autorizou o envio a todos os contatos do WhatsApp
 * oficial, então não passa pela lista de números liberados do atendimento. Só contato individual com número
 * plausível; grupo, canal e lista de transmissão nunca. Quem chama reserva o envio antes (uma vez por contato).
 */
export async function enviarTextoComunicado(numero: string, texto: string, referenceId: string, env: Record<string, string | undefined> = process.env): Promise<ResultadoEnvio> {
  if (/@(?:g\.us|broadcast|newsletter|lid)$/.test(numero)) return { ok: false, erro: 'Destino não é um contato individual.' };
  const d = numeroWhatsApp(numero);
  if (d.length < 10 || d.length > 15) return { ok: false, erro: 'Número inválido.' };
  return enviarSemLista(d, texto, { instancia: env['ULTRAMSG_INSTANCE_ID']?.trim() ?? '', token: env['ULTRAMSG_TOKEN']?.trim() ?? '' }, referenceId);
}

/**
 * Últimas mensagens de uma conversa (GET /chats/messages, só leitura), para saber se o comunicado já saiu antes.
 * Resposta 200 que não é lista (o provedor devolve um objeto de erro quando não há conversa) vem como `semConversa`.
 */
export async function lerHistoricoChatUltramsg(numero: string, limite = 100, env: Record<string, string | undefined> = process.env): Promise<{ ok: true; corpo: unknown } | { ok: false; erro: string; semConversa?: boolean }> {
  const inst = env['ULTRAMSG_INSTANCE_ID']?.trim(), token = env['ULTRAMSG_TOKEN']?.trim();
  if (!inst || !token) return { ok: false, erro: 'WhatsApp não configurado.' };
  const d = numeroWhatsApp(numero);
  try {
    const r = await fetch(`https://api.ultramsg.com/${encodeURIComponent(inst)}/chats/messages?${new URLSearchParams({ token, chatId: `${d}@c.us`, limit: String(limite) }).toString()}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!r.ok) return { ok: false, erro: `UltraMsg não devolveu a conversa (HTTP ${r.status}).` };
    const corpo: unknown = await r.json().catch(() => undefined);
    if (Array.isArray(corpo)) return { ok: true, corpo };
    return { ok: false, erro: 'UltraMsg não devolveu a conversa (sem lista).', semConversa: !!corpo && typeof corpo === 'object' && 'error' in corpo };
  } catch {
    return { ok: false, erro: 'Falha de comunicação com o UltraMsg.' };
  }
}

/**
 * Conversas (GET /chats), agenda do celular (GET /contacts) e o próprio número (GET /instance/me), só leitura, para
 * montar a lista do comunicado. Conversas e agenda são obrigatórias; o próprio número é opcional.
 */
export async function lerChatsEContatosUltramsg(env: Record<string, string | undefined> = process.env): Promise<{ chats: unknown[]; contatos: unknown[]; proprio?: string | undefined }> {
  const inst = env['ULTRAMSG_INSTANCE_ID']?.trim(), token = env['ULTRAMSG_TOKEN']?.trim();
  if (!inst || !token) throw new Error('WhatsApp não configurado.');
  const base = `https://api.ultramsg.com/${encodeURIComponent(inst)}`;
  const ler = async (caminho: string, nome: string) => {
    const r = await fetch(`${base}/${caminho}?${new URLSearchParams({ token }).toString()}`, { signal: AbortSignal.timeout(30000) });
    if (!r.ok) throw new Error(`UltraMsg não devolveu ${nome} (HTTP ${r.status}).`);
    const corpo: unknown = await r.json().catch(() => undefined);
    if (!Array.isArray(corpo)) throw new Error(`UltraMsg devolveu ${nome} em formato não confirmado.`);
    return corpo;
  };
  const [chats, contatos, eu] = await Promise.all([
    ler('chats', 'as conversas'), ler('contacts', 'a agenda'),
    fetch(`${base}/instance/me?${new URLSearchParams({ token }).toString()}`, { signal: AbortSignal.timeout(8000) }).then(r => (r.ok ? r.json() : undefined)).catch(() => undefined),
  ]);
  const id = (eu as { id?: unknown } | undefined)?.id;
  return { chats, contatos, ...(typeof id === 'string' && id ? { proprio: numeroWhatsApp(id) } : {}) };
}

/** Lista recente de mensagens do provedor (conferência antes de nova tentativa) e estado da instância. */
export async function lerMensagensRecentesUltramsg(env: Record<string, string | undefined> = process.env): Promise<{ ok: true; corpo: unknown } | { ok: false; erro: string }> {
  const inst = env['ULTRAMSG_INSTANCE_ID']?.trim(), token = env['ULTRAMSG_TOKEN']?.trim();
  if (!inst || !token) return { ok: false, erro: 'WhatsApp não configurado.' };
  try {
    const r = await fetch(`https://api.ultramsg.com/${encodeURIComponent(inst)}/messages?${new URLSearchParams({ token, page: '1', limit: '100', status: 'all', sort: 'desc' }).toString()}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!r.ok) return { ok: false, erro: `UltraMsg não respondeu à consulta (HTTP ${r.status}).` };
    return { ok: true, corpo: await r.json() };
  } catch {
    return { ok: false, erro: 'Falha de comunicação com o UltraMsg.' };
  }
}

export async function lerEstadoInstanciaUltramsg(env: Record<string, string | undefined> = process.env): Promise<{ ok: true; corpo: unknown } | { ok: false; erro: string }> {
  const inst = env['ULTRAMSG_INSTANCE_ID']?.trim(), token = env['ULTRAMSG_TOKEN']?.trim();
  if (!inst || !token) return { ok: false, erro: 'WhatsApp não configurado.' };
  try {
    const r = await fetch(`https://api.ultramsg.com/${encodeURIComponent(inst)}/instance/status?token=${encodeURIComponent(token)}`, { signal: AbortSignal.timeout(8000) });
    if (!r.ok) return { ok: false, erro: `UltraMsg não respondeu (HTTP ${r.status}).` };
    return { ok: true, corpo: await r.json() };
  } catch {
    return { ok: false, erro: 'Falha de comunicação com o UltraMsg.' };
  }
}

/**
 * Documento ou imagem (documentação oficial conferida em 25/11/2026): POST /messages/document (token, to, filename,
 * document, caption) e /messages/image (token, to, image, caption); aceitam URL HTTP ou base64. Limites: documento
 * 30 MB, imagem 16 MB, base64 até 10.000.000 caracteres. Usamos URL assinada de curta duração do Storage privado.
 * O formato da resposta não está documentado; vale o mesmo critério do texto ("sent" verdadeiro), senão é falha.
 */
export async function enviarArquivoUltramsg(numero: string, arquivo: { tipo: 'documento' | 'imagem'; url: string; nome: string; legenda?: string | undefined }, cred: { instancia: string; token: string }, entradaAberta = false): Promise<ResultadoEnvio> {
  if (!numeroWhatsAppAtendido(numero, entradaAberta)) return { ok: false, erro: 'Número não autorizado nesta fase de produção.' };
  if (!cred.instancia || !cred.token) return { ok: false, erro: 'WhatsApp não configurado.' };
  if (!/^https:\/\//.test(arquivo.url)) return { ok: false, erro: 'Arquivo sem endereço seguro.' };
  const ctrl = new AbortController();
  const limite = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  const corpo = new URLSearchParams({ token: cred.token, to: `+${numeroWhatsApp(numero)}`, caption: (arquivo.legenda ?? '').slice(0, 1024) });
  if (arquivo.tipo === 'imagem') corpo.set('image', arquivo.url);
  else { corpo.set('document', arquivo.url); corpo.set('filename', arquivo.nome.slice(0, 255)); }
  try {
    const r = await fetch(`https://api.ultramsg.com/${encodeURIComponent(cred.instancia)}/messages/${arquivo.tipo === 'imagem' ? 'image' : 'document'}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: corpo.toString(),
      signal: ctrl.signal,
    });
    const resposta = (await r.json().catch(() => undefined)) as { sent?: string | boolean; id?: string | number } | undefined;
    if (!r.ok || !(resposta?.sent === 'true' || resposta?.sent === true)) return { ok: false, erro: `UltraMsg recusou o envio do arquivo (HTTP ${r.status}).` };
    return { ok: true, idExterno: String(resposta.id ?? '') };
  } catch {
    return { ok: false, erro: 'Falha de comunicação com o UltraMsg.' };
  } finally {
    clearTimeout(limite);
  }
}

export const ultramsgAdapter: AdaptadorCanal = {
  nome: 'ultramsg',
  enviarTexto: (contato, texto, ref) => enviarTextoUltramsg(contato, textoComOpcoes(texto, ref?.botoes), {
    instancia: process.env['ULTRAMSG_INSTANCE_ID'] ?? '',
    token: ref?.token ?? process.env['ULTRAMSG_TOKEN'] ?? '',
  }, ref?.entradaAberta ?? false, ref?.referenceId),
};
