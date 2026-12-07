import type { Mensagem } from '../mock-data';
import { numeroWhatsApp } from './canais/ultramsg';
import { mensagemDeTexto } from './apagar-mensagem';

type Credenciais = { instancia: string; token: string };
type MensagemChat = { id?: string; body?: string; fromMe?: boolean; timestamp?: number | string };

const base = (cred: Credenciais) => `https://api.ultramsg.com/${encodeURIComponent(cred.instancia)}`;
const normalizar = (t: string) => t.normalize('NFC').replace(/\s+/g, ' ').trim();

/**
 * Acha a mensagem enviada no chat do próprio contato da conversa (`/chats/messages`) e devolve o id dela no WhatsApp.
 * Vale o id exato (do eco `message_create` ou do celular do escritório); sem ele, só texto idêntico enviado por nós
 * com até 60 s de diferença e uma única candidata. Áudio e arquivo só pelo id exato. O id da fila do UltraMsg nunca
 * é enviado como id do WhatsApp. Qualquer dúvida: erro, nada é apagado.
 */
export async function localizarNoWhatsApp(m: Mensagem, contato: string, cred: Credenciais): Promise<string> {
  if (!cred.instancia || !cred.token) throw new Error('WhatsApp não configurado. Nada foi alterado.');
  const r = await fetch(`${base(cred)}/chats/messages?${new URLSearchParams({ token: cred.token, chatId: `${numeroWhatsApp(contato)}@c.us`, limit: '100' })}`, { signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error(`Não foi possível conferir a mensagem no WhatsApp (HTTP ${r.status}). Nada foi alterado.`);
  const rows: unknown = await r.json();
  if (!Array.isArray(rows)) throw new Error('O WhatsApp não devolveu mensagens que possam ser conferidas. Nada foi alterado.');
  const mensagens = (rows as MensagemChat[]).filter(x => x.fromMe === true && typeof x.id === 'string' && !!x.id);
  const ids = [m.idWhatsApp, m.idExterno].filter((x): x is string => !!x);
  const texto = mensagemDeTexto(m) ? normalizar(m.texto) : '';
  const corpoConfere = (x: MensagemChat) => !texto || (() => { const b = normalizar(x.body ?? ''); return b === texto || b.startsWith(texto); })();
  const exata = mensagens.find(x => ids.includes(x.id!));
  if (exata) {
    if (!corpoConfere(exata)) throw new Error('O texto no WhatsApp não confere com o registrado aqui. Nada foi alterado.');
    return exata.id!;
  }
  const stamp = Date.parse(m.dataHora ?? '');
  const candidatas = texto && Number.isFinite(stamp)
    ? mensagens.filter(x => normalizar(x.body ?? '') === texto && Math.abs(Number(x.timestamp) * 1000 - stamp) <= 60000)
    : [];
  if (candidatas.length !== 1) throw new Error('Não foi possível identificar com segurança esta mensagem no WhatsApp. Nada foi alterado.');
  return candidatas[0]!.id!;
}

/** Pede a exclusão para todos; só volta sem erro com a confirmação explícita do UltraMsg. */
export async function revogarNoWhatsApp(idWhatsApp: string, cred: Credenciais): Promise<void> {
  const response = await fetch(`${base(cred)}/messages/delete`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token: cred.token, msgId: idWhatsApp }), signal: AbortSignal.timeout(15000) });
  const body: unknown = await response.json().catch(() => null);
  const ack = body as { deleted?: boolean | string; success?: boolean | string } | null;
  if (!response.ok || !(ack?.deleted === true || ack?.deleted === 'true' || ack?.success === true || ack?.success === 'true')) throw new Error(`O WhatsApp não confirmou a exclusão (HTTP ${response.status}). A mensagem continua registrada.`);
}

/** Resolve only a sent message in the conversation-owned chat. Never pass API queue IDs as WhatsApp IDs. */
export async function apagarNoWhatsApp(m: Mensagem, contato: string, cred: Credenciais): Promise<void> {
  await revogarNoWhatsApp(await localizarNoWhatsApp(m, contato, cred), cred);
}
