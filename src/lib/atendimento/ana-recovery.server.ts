import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';
import type { Conversa } from '../mock-data';
import { podeExecutarAna } from './ana-execution';
import { ultimaParaAnne } from './audio-anne';
import { processarAna, atualizarConversa } from './ana.server';

/** Mensagem nunca reivindicada: espera o webhook terminar antes de assumir que ele foi cortado. */
export const ESPERA_WEBHOOK_MS = 90000;
/** Depois disso, mensagem nunca reivindicada fica com a equipe (não responder horas depois). */
export const JANELA_SEM_CLAIM_MS = 30 * 60000;
/** Resposta em envio sem confirmação há mais que isto: a equipe confere. */
export const ENVIO_SEM_CONFIRMACAO_MS = 10 * 60000;

/**
 * A última mensagem do cliente precisa de nova tentativa da Anne:
 * - reivindicada antes e liberada para repetir (`podeExecutarAna`: execução parada há 90 s ou nova tentativa vencida);
 * - nunca reivindicada, entre 90 s e 30 min: a chamada do webhook pode ter sido cortada antes de a Anne começar.
 */
export function precisaRecuperar(c: Conversa, agora: number): boolean {
  // Áudio do cliente não conta (a Anne nunca o responde): o texto mandado antes dele continua recuperável.
  const m = ultimaParaAnne(c.mensagens);
  // Recebida com a Anne pausada (07/12/2026): fica com a equipe, nunca é respondida depois da retomada.
  if (c.agenteAna?.humano || c.agenteAna?.pausa || m?.de !== 'cliente' || m.canal !== 'ultramsg' || m.tipo === 'audio' || m.recebidaNaPausaAnne) return false;
  if (m.iaExecucao) return podeExecutarAna(m, agora);
  const t = Date.parse(m.dataHora ?? '');
  return !m.iaProcessada && Number.isFinite(t) && agora - t >= ESPERA_WEBHOOK_MS && agora - t <= JANELA_SEM_CLAIM_MS;
}

/**
 * A Anne desistiu sem avisar ninguém: três tentativas esgotadas (a mensagem ficava "em andamento" para sempre) ou
 * resposta em envio sem confirmação há 10 min. A conversa passa para a equipe com o motivo.
 */
export function motivoEsgotada(c: Conversa, agora: number): string | undefined {
  const m = ultimaParaAnne(c.mensagens);
  if (c.agenteAna?.humano || m?.de !== 'cliente' || !m.iaExecucao) return undefined;
  const e = m.iaExecucao;
  const desde = Date.parse(e.desde);
  if (!Number.isFinite(desde)) return undefined;
  // Estacionada pela pausa da IA (aguardando sem horário): espera a retomada, não é desistência.
  if (e.tentativas >= 3 && (e.estado === 'executando' || (e.estado === 'aguardando' && !!e.retryEm)) && agora - desde >= 90000)
    return 'A Anne não conseguiu responder depois de 3 tentativas. Responda o cliente.';
  if (e.estado === 'enviando' && agora - desde >= ENVIO_SEM_CONFIRMACAO_MS && !c.mensagens.some(x => x.respostaAnaDe === m.id))
    return 'A resposta da Anne não foi confirmada. Confira no WhatsApp se chegou antes de responder.';
  return undefined;
}

export async function recuperarAna(db: SupabaseClient<Database>, request: Request, agora = new Date()) {
  // Só conversas com mensagem nas últimas 24 h. Antes: todas as conversas liberadas, com o histórico inteiro, a cada
  // ciclo, e um filtro `in` com todos os ids (que passa do tamanho de URL aceito quando os contatos crescem).
  const desde = new Date(agora.getTime() - 24 * 3600000).toISOString();
  const rows = await db.from('casos').select('id,dados').gte('last_message_at', desde).order('last_message_at', { ascending: false }).limit(150);
  if (rows.error) throw new Error('Conversas indisponíveis.');
  const ids = (rows.data ?? []).map(r => r.id);
  if (!ids.length) return { processados: 0, devolvidas: 0 };
  const contatos = await db.from('atendimento_contatos_teste').select('conversa_id').eq('canal', 'ultramsg').eq('status', 'liberado').in('conversa_id', ids);
  if (contatos.error) throw new Error('Contatos indisponíveis.');
  const liberadas = new Set((contatos.data ?? []).map(c => c.conversa_id));
  const lista = (rows.data ?? []).filter(r => liberadas.has(r.id)).map(r => ({ id: r.id, c: r.dados as unknown as Conversa }));
  const t = agora.getTime();

  let devolvidas = 0;
  for (const { id, c } of lista) {
    const motivo = motivoEsgotada(c, t);
    const alvo = ultimaParaAnne(c.mensagens)?.id;
    if (!motivo || !alvo) continue;
    await atualizarConversa(db, id, x => {
      if (ultimaParaAnne(x.mensagens)?.id !== alvo || motivoEsgotada(x, t) !== motivo) return x;
      return {
        ...x,
        agenteAna: { ...x.agenteAna, humano: true, erro: motivo, proximoPasso: motivo },
        mensagens: x.mensagens.map(m => m.id === alvo && m.iaExecucao ? { ...m, iaExecucao: { ...m.iaExecucao, estado: m.iaExecucao.estado === 'enviando' ? 'incerta' as const : 'concluida' as const } } : m),
        timeline: [...x.timeline, { data: agora.toISOString(), evento: motivo }],
      };
    }).then(() => { devolvidas++; }, e => console.error('Conversa não devolvida à equipe', e));
  }

  const ordem = (c: Conversa) => { const m = ultimaParaAnne(c.mensagens); return String(m?.iaExecucao?.desde ?? m?.dataHora ?? ''); };
  const candidatos = lista.filter(({ c }) => precisaRecuperar(c, t)).sort((a, b) => ordem(a.c).localeCompare(ordem(b.c))).slice(0, 2);
  await Promise.all(candidatos.map(async ({ id, c }) => { const m = ultimaParaAnne(c.mensagens); if (m) await processarAna(db, id, m.id, request); }));
  return { processados: candidatos.length, devolvidas };
}
