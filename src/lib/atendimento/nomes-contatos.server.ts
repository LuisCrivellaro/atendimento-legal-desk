/**
 * Sincronização dos nomes da agenda do WhatsApp do escritório (UltraMsg GET /contacts, só leitura).
 * Regra e motivos em `nomes-contatos.ts` e em `docs/WHATSAPP_NOMES_CONTATOS_2026-12-10.md`.
 * - Grava só `office_workspace.dados.agendaWhatsApp` da conta do escritório, e só para números que já têm conversa:
 *   nenhum cliente, caso, conversa, mensagem, vínculo ou nome jurídico é criado ou alterado.
 * - Falha de leitura (rede, HTTP, formato, lista vazia) não muda nenhum nome: só registra o erro no resumo.
 * - Remoção em massa (muitos contatos deixando de estar salvos de uma vez) fica retida até a equipe confirmar.
 * - Os registros alterados ficam copiados em `copiaAnterior` antes de cada sincronização com mudanças.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, Json } from '@/integrations/supabase/types';
import { emPaginas } from './conversas-lote.server';
import {
  aplicarSincronizacao, chaveContatoConversa, fotoContatoValida, indexarNomesContatos, nomeSalvoContato, registrarFalhaSincronizacao,
  telefoneInternacional, type AgendaWhatsApp, type ContatoUltraNome, type NomeContatoWhatsApp, type ResumoSincronizacao,
} from './nomes-contatos';

type Db = SupabaseClient<Database>;
type Workspace = Record<string, unknown> & { agendaWhatsApp?: AgendaWhatsApp };

/** Leitura automática completa no máximo a cada 15 min; número de conversa nova antecipa, com 4 min entre tentativas. */
export const INTERVALO_SINCRONIZACAO_MS = 15 * 60000;
export const INTERVALO_MINIMO_MS = 4 * 60000;
/** Fotos buscadas por rodada (o restante fica para as próximas). */
const FOTOS_POR_RODADA = 16;

export async function lerAgendaWhatsApp(db: Db, owner: string) {
  const r = await db.from('office_workspace').select('dados').eq('owner_id', owner).maybeSingle();
  if (r.error) throw new Error('Nomes dos contatos indisponíveis.');
  return (r.data?.dados as unknown as Workspace | undefined)?.agendaWhatsApp;
}

/**
 * Nome salvo na agenda do WhatsApp do escritório para a conversa, ou '' (sem nome salvo ou leitura indisponível:
 * nunca lança). A Anne usa só a parte que é nome de pessoa (`nomePessoaDaAgenda`), nunca o nome inteiro com códigos.
 */
export async function nomeSalvoDaConversa(db: Db, owner: string, c: { telefone?: string | undefined; origem?: string | undefined }): Promise<string> {
  try {
    const chave = chaveContatoConversa(c);
    if (!chave) return '';
    const r = await db.from('office_workspace').select('contatos:dados->agendaWhatsApp->contatos').eq('owner_id', owner).maybeSingle();
    if (r.error) return '';
    const contatos = (r.data as { contatos?: Record<string, NomeContatoWhatsApp> | null } | null)?.contatos;
    return nomeSalvoContato(contatos?.[chave]);
  } catch { return ''; }
}

/** Números (chave da agenda → número internacional) das conversas da conta, lidos em páginas, sem o resto do caso. */
export async function lerChavesConversas(db: Db, owner: string): Promise<Record<string, string>> {
  const linhas = await emPaginas<{ id: string; telefone: string | null; origem: string | null }>(
    (de, ate) => db.from('casos').select('id,telefone:dados->>telefone,origem:dados->>origem').eq('owner_id', owner).order('id').range(de, ate) as unknown as PromiseLike<{ data: { id: string; telefone: string | null; origem: string | null }[] | null; error: unknown }>,
    'Não foi possível conferir as conversas.', 1000,
  );
  const chaves: Record<string, string> = {};
  for (const l of linhas) {
    const c = { telefone: l.telefone ?? '', origem: l.origem ?? undefined };
    const chave = chaveContatoConversa(c);
    if (chave && !chaves[chave]) chaves[chave] = telefoneInternacional(c);
  }
  return chaves;
}

/**
 * A rotina automática precisa ler a agenda agora? Sem leitura boa há 15 min, ou com número de conversa que a agenda
 * ainda não conferiu (conversa nova); nunca duas tentativas em menos de 4 min (nem depois de uma falha).
 */
export function sincronizacaoDevida(agenda: AgendaWhatsApp | undefined, chaves: Record<string, string>, agora = new Date()) {
  const desde = (iso: string | undefined) => { const t = Date.parse(iso ?? ''); return Number.isFinite(t) ? agora.getTime() - t : Infinity; };
  if (desde(agenda?.ultimaSincronizacao?.em) < INTERVALO_MINIMO_MS) return false;
  if (desde(agenda?.sincronizadoEm) >= INTERVALO_SINCRONIZACAO_MS) return true;
  return Object.keys(chaves).some(k => !agenda?.contatos[k]);
}

export interface OpcoesSincronizacao {
  origem?: 'manual' | 'automatica';
  /** Aplicar as remoções em massa retidas (botão da equipe, com confirmação). */
  confirmarRemocoes?: boolean;
  /** Horário-limite (ms) para terminar: a leitura é cortada antes e nada é gravado pela metade. */
  prazo?: number;
  agora?: Date;
  /** Números das conversas já lidos por quem chamou (monitor). */
  chaves?: Record<string, string>;
}

export interface ResultadoSincronizacao { resumo: ResumoSincronizacao | undefined; agenda: AgendaWhatsApp | undefined; reutilizada: boolean }

/** Grava `montar(agenda atual)` com conferência de versão (até 5 tentativas). */
async function gravarAgenda(db: Db, owner: string, montar: (atual: AgendaWhatsApp | undefined) => AgendaWhatsApp, em: string) {
  for (let tentativa = 0; tentativa < 5; tentativa++) {
    const row = await db.from('office_workspace').select('dados,updated_at').eq('owner_id', owner).maybeSingle();
    if (row.error) throw new Error('Agenda local indisponível.');
    const atual = (row.data?.dados ?? {}) as unknown as Workspace;
    const agenda = montar(atual.agendaWhatsApp);
    const dados = { ...atual, agendaWhatsApp: agenda } as unknown as Json;
    const salvo = row.data
      ? await db.from('office_workspace').update({ dados, updated_at: em }).eq('owner_id', owner).eq('updated_at', row.data.updated_at).select('owner_id')
      : await db.from('office_workspace').insert({ owner_id: owner, dados }).select('owner_id');
    if (salvo.error) throw new Error('Não foi possível salvar os nomes dos contatos.');
    if (salvo.data?.length) return agenda;
  }
  throw new Error('A agenda mudou ao mesmo tempo; tente sincronizar de novo.');
}

/** Erro amigável e sem dados sensíveis (o token nunca aparece). */
class FalhaLeitura extends Error {}
/** Pouco tempo nesta rodada do monitor: nada é lido nem registrado; a próxima rodada tenta. */
class SemTempo extends Error {}

async function lerContatosUltraMsg(prazo: number): Promise<ContatoUltraNome[]> {
  const instance = process.env['ULTRAMSG_INSTANCE_ID']?.trim();
  const token = process.env['ULTRAMSG_TOKEN']?.trim();
  if (!instance || !token) throw new FalhaLeitura('WhatsApp não configurado.');
  const tempo = Math.min(20000, prazo - Date.now() - 1500);
  if (tempo < 2500) throw new SemTempo('Sem tempo para ler a agenda nesta rodada.');
  let r: Response;
  try {
    r = await fetch(`https://api.ultramsg.com/${encodeURIComponent(instance)}/contacts?${new URLSearchParams({ token })}`, { signal: AbortSignal.timeout(tempo) });
  } catch {
    throw new FalhaLeitura('O UltraMsg não respondeu a tempo.');
  }
  if (!r.ok) throw new FalhaLeitura(`O UltraMsg não devolveu a agenda (HTTP ${r.status}).`);
  const lista: unknown = await r.json().catch(() => undefined);
  if (!Array.isArray(lista) || lista.some(c => !c || typeof c !== 'object')) throw new FalhaLeitura('O UltraMsg devolveu a agenda num formato não confirmado.');
  if (!lista.length) throw new FalhaLeitura('O UltraMsg devolveu a agenda vazia.');
  return lista as ContatoUltraNome[];
}

/**
 * Sincroniza os nomes. Automática: só quando devida (`sincronizacaoDevida`). Manual: sempre lê. Falha de leitura
 * grava só o resumo com o erro (sem tocar nos nomes) e, na manual, devolve o resumo com `status: 'erro'`.
 */
export async function sincronizarNomesWhatsApp(db: Db, owner: string, opcoes: OpcoesSincronizacao = {}): Promise<ResultadoSincronizacao> {
  const origem = opcoes.origem ?? 'manual';
  const agora = opcoes.agora ?? new Date();
  const prazo = opcoes.prazo ?? Date.now() + 25000;
  const anterior = await lerAgendaWhatsApp(db, owner);
  const chaves = opcoes.chaves ?? await lerChavesConversas(db, owner);
  if (origem === 'automatica' && !sincronizacaoDevida(anterior, chaves, agora)) {
    return { resumo: anterior?.ultimaSincronizacao, agenda: anterior, reutilizada: true };
  }
  const em = agora.toISOString();
  let lista: ContatoUltraNome[];
  try {
    lista = await lerContatosUltraMsg(prazo);
  } catch (e) {
    if (e instanceof SemTempo) return { resumo: anterior?.ultimaSincronizacao, agenda: anterior, reutilizada: true };
    const motivo = e instanceof FalhaLeitura ? e.message : 'Leitura da agenda indisponível.';
    const ultima = anterior?.ultimaSincronizacao;
    // Falha repetida com o mesmo motivo não regrava a área de trabalho a cada rodada.
    const repetida = ultima?.status === 'erro' && ultima.motivo === motivo && origem === 'automatica';
    const agenda = repetida ? anterior : await gravarAgenda(db, owner, atual => registrarFalhaSincronizacao(atual, em, origem, motivo), em).catch(() => anterior);
    return { resumo: agenda?.ultimaSincronizacao ?? registrarFalhaSincronizacao(anterior, em, origem, motivo).ultimaSincronizacao, agenda, reutilizada: false };
  }
  const { contatos: lidos, ambiguos } = indexarNomesContatos(lista);

  // Fotos: no máximo uma por contato por dia, buscadas pelo id exato do chat, dentro do prazo.
  const fotos: Record<string, { foto: string; fotoEm: string }> = {};
  const instance = process.env['ULTRAMSG_INSTANCE_ID']?.trim() ?? '';
  const token = process.env['ULTRAMSG_TOKEN']?.trim() ?? '';
  const pendentes = Object.keys(chaves).filter(k => {
    const lido = lidos[k]; const a = anterior?.contatos[k];
    return lido?.chatId && /@(?:c\.us|s\.whatsapp\.net)$/.test(lido.chatId) && (!a?.fotoEm || agora.getTime() - Date.parse(a.fotoEm) > 864e5);
  }).slice(0, FOTOS_POR_RODADA);
  for (let i = 0; i < pendentes.length && prazo - Date.now() > 6000; i += 8) {
    await Promise.all(pendentes.slice(i, i + 8).map(async k => {
      try {
        const f = await fetch(`https://api.ultramsg.com/${encodeURIComponent(instance)}/contacts/image?${new URLSearchParams({ token, chatId: lidos[k]?.chatId ?? '' })}`, { signal: AbortSignal.timeout(Math.min(8000, Math.max(1000, prazo - Date.now() - 4000))) });
        if (f.ok) fotos[k] = { foto: fotoContatoValida(await f.json()), fotoEm: em };
      } catch { /* foto anterior continua; nova tentativa na próxima rodada */ }
    }));
  }

  let resumo: ResumoSincronizacao | undefined;
  const agenda = await gravarAgenda(db, owner, atual => {
    const r = aplicarSincronizacao(atual, lidos, ambiguos, Object.keys(chaves), em, { origem, confirmarRemocoes: !!opcoes.confirmarRemocoes, telefones: chaves });
    for (const [k, f] of Object.entries(fotos)) if (r.agenda.contatos[k]) r.agenda.contatos[k] = { ...r.agenda.contatos[k], ...f };
    resumo = r.resumo;
    return r.agenda;
  }, em);
  return { resumo, agenda, reutilizada: false };
}
