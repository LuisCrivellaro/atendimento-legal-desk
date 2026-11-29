import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, Json } from '@/integrations/supabase/types';
import { ehChaveTarefa, type TarefaOperacional } from './tarefas';

type Db = SupabaseClient<Database>;

/**
 * Gravação das tarefas operacionais em `ana_monitoramento` (tabela existente, só service role, sem migração):
 * id = chave idempotente (`tarefa:...`), estado = a tarefa. A chave primária garante uma tarefa por relatório/consulta
 * mesmo com duas execuções simultâneas; toda mudança é condicional à versão lida (CAS), então só uma execução reserva.
 */

const json = (t: TarefaOperacional) => JSON.parse(JSON.stringify(t)) as Json;

export async function lerTarefa(db: Db, id: string): Promise<TarefaOperacional | undefined> {
  const r = await db.from('ana_monitoramento').select('estado').eq('id', id).maybeSingle();
  if (r.error) throw new Error('Registro das tarefas indisponível.');
  const t = r.data?.estado as unknown as TarefaOperacional | undefined;
  return t && typeof t === 'object' && t.id === id ? t : undefined;
}

/** Cria a tarefa se não existir; devolve a gravada (a nova ou a de outra execução). */
export async function obterOuCriarTarefa(db: Db, nova: TarefaOperacional): Promise<TarefaOperacional> {
  const ins = await db.from('ana_monitoramento').insert({ id: nova.id, estado: json(nova), verificado_em: nova.atualizadaEm });
  if (!ins.error) return nova;
  const atual = await lerTarefa(db, nova.id);
  if (!atual) throw new Error('Registro das tarefas indisponível.');
  return atual;
}

/**
 * Troca condicional: só grava se a versão no banco ainda for a lida. false = outra execução mudou antes
 * (quem perdeu não envia nada).
 */
export async function salvarTarefa(db: Db, anterior: TarefaOperacional, nova: TarefaOperacional): Promise<boolean> {
  if (nova.versao !== anterior.versao + 1) throw new Error('Versão da tarefa inconsistente.');
  const r = await db.from('ana_monitoramento').update({ estado: json(nova), verificado_em: nova.atualizadaEm })
    .eq('id', anterior.id).eq('estado->>versao', String(anterior.versao)).select('id');
  return !r.error && !!r.data?.length;
}

/** Tarefas alteradas desde `desdeIso` (painel e manutenção). Limite fixo: o painel mostra as mais recentes. */
export async function listarTarefas(db: Db, desdeIso: string, limite = 200): Promise<TarefaOperacional[]> {
  const r = await db.from('ana_monitoramento').select('id,estado').like('id', 'tarefa:%').gte('verificado_em', desdeIso).order('verificado_em', { ascending: false }).limit(limite);
  if (r.error) throw new Error('Registro das tarefas indisponível.');
  return ((r.data ?? []) as { id: string; estado: unknown }[]).filter(x => ehChaveTarefa(x.id)).map(x => x.estado as TarefaOperacional).filter(t => t && typeof t === 'object' && typeof t.id === 'string');
}
