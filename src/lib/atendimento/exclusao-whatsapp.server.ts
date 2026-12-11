// Exclusão "para todos" feita no WhatsApp, levada ao MANAGER ADV (11/12/2026; regras em `exclusao-whatsapp.ts`,
// registro em docs/ATENDIMENTO_MENSAGEM_APAGADA_2026-12-11.md). Só leitura no UltraMsg (`GET chats/messages`): nada é
// enviado nem apagado no WhatsApp. Nada de texto, nome ou telefone vai para log ou auditoria.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, Json } from '@/integrations/supabase/types';
import type { Conversa } from '../mock-data';
import { numeroWhatsApp } from './canais/ultramsg';
import { credenciaisUltramsg } from './audio-celular.server';
import { aplicarExclusoesWhatsApp, exclusoesDoChat, JANELA_EXCLUSAO_MS, type ExclusaoWhatsApp, type MensagemChatWhatsApp } from './exclusao-whatsapp';

type Db = SupabaseClient<Database>;
type Credenciais = { instancia: string; token: string };
export type LerChat = (contato: string, limite: number, timeoutMs: number) => Promise<MensagemChatWhatsApp[]>;

/** Chave mestra no servidor: `WHATSAPP_EXCLUSOES_DESLIGADA=1` para todas as leituras do chat (o webhook continua). */
export function conferenciaDesligada(env: Record<string, string | undefined> = process.env): boolean {
  return ['1', 'true'].includes((env['WHATSAPP_EXCLUSOES_DESLIGADA'] ?? '').trim().toLowerCase());
}

/** Últimas mensagens do chat do contato (rota documentada do UltraMsg; limite máximo dela: 1.000). */
export async function lerChatWhatsApp(contato: string, limite: number, timeoutMs: number, cred: Credenciais = credenciaisUltramsg()): Promise<MensagemChatWhatsApp[]> {
  if (!cred.instancia || !cred.token) throw new Error('WhatsApp não configurado.');
  const numero = numeroWhatsApp(contato);
  if (!numero) throw new Error('Contato sem número do WhatsApp.');
  const url = `https://api.ultramsg.com/${encodeURIComponent(cred.instancia)}/chats/messages?${new URLSearchParams({ token: cred.token, chatId: `${numero}@c.us`, limit: String(Math.max(1, Math.min(1000, Math.round(limite)))) })}`;
  const r = await fetch(url, { signal: AbortSignal.timeout(Math.max(500, timeoutMs)) });
  if (!r.ok) throw new Error(`Leitura do chat no WhatsApp falhou (HTTP ${r.status}).`);
  const corpo: unknown = await r.json().catch(() => null);
  if (!Array.isArray(corpo)) throw new Error('O WhatsApp não devolveu as mensagens do chat.');
  return corpo as MensagemChatWhatsApp[];
}

export interface ResultadoConferencia {
  situacao: 'ok' | 'desligada' | 'sem_contato' | 'falha';
  /** Mensagens marcadas agora como apagadas (as que já estavam marcadas não contam). */
  marcadas: number;
  motivo?: string | undefined;
}

async function auditar(db: Db, resumo: string) {
  await db.rpc('registrar_audit_log', { p_ator: 'canal', p_perfil: 'whatsapp', p_acao: 'mensagemApagadaWhatsApp', p_resumo: resumo, p_status: 'sucesso' }).then(() => undefined, () => undefined);
}

function resumo(marcadas: { de: string }[], origem: string) {
  const cliente = marcadas.filter(m => m.de === 'cliente').length, escritorio = marcadas.length - cliente;
  const partes = [cliente && `${cliente} do cliente`, escritorio && `${escritorio} do escritório`].filter(Boolean).join(' e ');
  return `Apagada para todos no WhatsApp (${origem}): ${partes}; marcada na conversa, texto original guardado`;
}

/**
 * Aplica exclusões já conhecidas (leitura do chat ou webhook) na conversa: lê antes e só grava quando há o que marcar,
 * para a conferência repetida não gerar gravações (nem atualizações na tela) à toa.
 */
export async function aplicarExclusoesNaConversa(db: Db, conversaId: string, exclusoes: readonly ExclusaoWhatsApp[], origem: string, chat: readonly MensagemChatWhatsApp[] = [], agora = new Date()): Promise<number> {
  if (!exclusoes.length) return 0;
  const row = await db.from('casos').select('dados').eq('id', conversaId).maybeSingle();
  if (row.error) throw new Error('Conversa indisponível.');
  const atual = row.data?.dados as unknown as Conversa | undefined;
  const em = agora.toISOString();
  if (!atual || !aplicarExclusoesWhatsApp(atual, exclusoes, em, chat).marcadas.length) return 0;
  const { atualizarConversa } = await import('./ana.server');
  let marcadas: { de: string }[] = [];
  await atualizarConversa(db, conversaId, c => { const r = aplicarExclusoesWhatsApp(c, exclusoes, em, chat); marcadas = r.marcadas; return r.conversa; });
  if (marcadas.length) {
    await auditar(db, resumo(marcadas, origem));
    console.log(JSON.stringify({ evento: 'whatsapp_mensagem_apagada', conversa: conversaId, origem, marcadas: marcadas.length }));
  }
  return marcadas.length;
}

/**
 * Confere o chat do contato desta conversa e marca o que o WhatsApp mostra como apagado para todos. Falha de leitura
 * não muda nada (próxima conferência). `contato` evita uma leitura quando quem chama já o tem.
 */
export async function conferirExclusoesConversa(db: Db, conversaId: string, opcoes: { contato?: string | undefined; limite?: number; timeoutMs?: number; origem?: string; ler?: LerChat; agora?: Date } = {}): Promise<ResultadoConferencia> {
  if (conferenciaDesligada()) return { situacao: 'desligada', marcadas: 0 };
  let contato = opcoes.contato;
  if (!contato) {
    const r = await db.from('atendimento_contatos_teste').select('contato_externo').eq('conversa_id', conversaId).eq('canal', 'ultramsg').limit(1).maybeSingle();
    if (r.error) return { situacao: 'falha', marcadas: 0, motivo: 'Contatos indisponíveis.' };
    contato = r.data?.contato_externo;
  }
  if (!contato) return { situacao: 'sem_contato', marcadas: 0 };
  let chat: MensagemChatWhatsApp[];
  try { chat = await (opcoes.ler ?? lerChatWhatsApp)(contato, opcoes.limite ?? 100, opcoes.timeoutMs ?? 8000); }
  catch (e) { return { situacao: 'falha', marcadas: 0, motivo: e instanceof Error ? e.message : 'Leitura do chat falhou.' }; }
  try {
    const marcadas = await aplicarExclusoesNaConversa(db, conversaId, exclusoesDoChat(chat), opcoes.origem ?? 'leitura do chat', chat, opcoes.agora);
    return { situacao: 'ok', marcadas };
  } catch (e) {
    return { situacao: 'falha', marcadas: 0, motivo: e instanceof Error ? e.message : 'Conversa indisponível.' };
  }
}

/** Linha própria em `ana_monitoramento`: quando cada conversa foi conferida (rodízio justo entre os ciclos). */
export const ID_ESTADO_EXCLUSOES = 'exclusoes-whatsapp';
interface EstadoExclusoes { conferidas?: Record<string, string> }
const MAXIMO_CONVERSAS = 200;
const SIMULTANEAS = 4;

/**
 * Etapa do monitor de 5 min: conversas com mensagem nas últimas 72 h (só elas ainda podem ter mensagem apagada para
 * todos), da conferida há mais tempo para a mais recente, até o limite de tempo. Leituras em paralelo (4 de cada vez);
 * a leitura de uma conversa que falha não para as outras.
 */
export async function conferirExclusoesRecentes(db: Db, agora = new Date(), opcoes: { limiteMs?: number; ler?: LerChat; relogio?: () => number } = {}) {
  if (conferenciaDesligada()) return { desligada: true };
  const relogio = opcoes.relogio ?? Date.now;
  const fim = relogio() + Math.max(2000, (opcoes.limiteMs ?? 10000) - 1500);
  const desde = new Date(agora.getTime() - JANELA_EXCLUSAO_MS).toISOString();
  const rows = await db.from('casos').select('id,last_message_at').gte('last_message_at', desde).order('last_message_at', { ascending: false }).limit(MAXIMO_CONVERSAS);
  if (rows.error) throw new Error('Conversas indisponíveis.');
  const recentes = (rows.data ?? []) as { id: string; last_message_at: string | null }[];
  if (!recentes.length) return { conversas: 0, conferidas: 0, marcadas: 0, falhas: 0 };
  const { contatosLiberados } = await import('./conversas-lote.server');
  const contatos = await contatosLiberados(db, recentes.map(r => r.id));
  const anterior = await db.from('ana_monitoramento').select('estado').eq('id', ID_ESTADO_EXCLUSOES).maybeSingle();
  const conferidas: Record<string, string> = { ...((anterior.data?.estado as unknown as EstadoExclusoes | null)?.conferidas ?? {}) };
  const fila = recentes.filter(r => contatos.has(r.id))
    .map((r, i) => ({ id: r.id, ordem: i, ultima: Date.parse(conferidas[r.id] ?? '') || 0 }))
    .sort((a, b) => a.ultima - b.ultima || a.ordem - b.ordem);
  let conferidasAgora = 0, marcadas = 0, falhas = 0, proxima = 0;
  const trabalhar = async () => {
    while (proxima < fila.length) {
      const restante = fim - relogio();
      if (restante < 1000) return;
      const item = fila[proxima++]!;
      const r = await conferirExclusoesConversa(db, item.id, { contato: contatos.get(item.id), limite: 100, timeoutMs: Math.min(8000, restante), origem: 'monitor', ...(opcoes.ler ? { ler: opcoes.ler } : {}), agora });
      if (r.situacao === 'ok') { conferidasAgora++; marcadas += r.marcadas; conferidas[item.id] = agora.toISOString(); }
      else if (r.situacao === 'falha') falhas++;
    }
  };
  await Promise.all(Array.from({ length: Math.min(SIMULTANEAS, fila.length) }, trabalhar));
  // Só as conversas ainda dentro da janela continuam no rodízio (o registro não cresce sem limite).
  const dentro = new Set(recentes.map(r => r.id));
  const estado: EstadoExclusoes = { conferidas: Object.fromEntries(Object.entries(conferidas).filter(([id]) => dentro.has(id))) };
  await db.from('ana_monitoramento').upsert({ id: ID_ESTADO_EXCLUSOES, estado: estado as unknown as Json, verificado_em: agora.toISOString() }).then(() => undefined, () => undefined);
  // Nenhuma leitura deu certo (credenciais, UltraMsg fora do ar): a etapa aparece com falha no painel de Automações.
  if (falhas && !conferidasAgora) throw new Error('Leitura dos chats do WhatsApp indisponível; nada foi alterado.');
  return { conversas: fila.length, conferidas: conferidasAgora, marcadas, falhas, restantes: fila.length - proxima };
}
