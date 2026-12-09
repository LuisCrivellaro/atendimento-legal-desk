// Agenda do ProJuris para o Assessor (A22): leitura só de consulta, feita pelo monitor de 5 min a cada 30 min, e
// cópia gravada em ana_monitoramento (id ID_COPIA_ASSESSOR), que só o servidor lê. Falha na leitura nunca apaga a
// cópia anterior: o Painel mostra a hora da última leitura boa e avisa quando ela ficou antiga.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, Json } from '@/integrations/supabase/types';
import { projuris } from './cliente.server';
import type { ClienteAgenda } from './agenda.server';
import { corpoConsultaAssessor, ID_COPIA_ASSESSOR, itensAgendaDaResposta, lerCopiaAssessor, periodoAssessor, type CopiaAssessorPJ } from './prazos';

type Db = SupabaseClient<Database>;

/** Espera pela resposta (a agenda do ProJuris volta sem paginação e passa dos 15 s padrão em dia cheio). */
export const PRAZO_LEITURA_ASSESSOR_MS = 20000;

/** Lê a agenda do período e grava a cópia. Lança erro na falha (o monitor registra); a cópia anterior fica. */
export async function sincronizarAgendaAssessor(db: Db, agora: Date, cliente: ClienteAgenda = projuris, prazoMs = PRAZO_LEITURA_ASSESSOR_MS): Promise<{ itens: number; lidos: number }> {
  const { deMs, ateMs } = periodoAssessor(agora);
  const raw = await cliente.chamar('tarefa.calendario', { corpo: corpoConsultaAssessor(deMs, ateMs), timeoutMs: prazoMs, tentativas: 1 });
  const lidos = itensAgendaDaResposta(raw);
  // A API pode ignorar o filtro de período (acontece na consulta de compromissos): o recorte é feito aqui também.
  const itens = lidos.itens.filter((i) => i.inicioMs >= deMs && i.inicioMs <= ateMs);
  const copia: CopiaAssessorPJ = { lidoEm: agora.toISOString(), deMs, ateMs, itens, lidos: lidos.lidos };
  const r = await db.from('ana_monitoramento').upsert({ id: ID_COPIA_ASSESSOR, estado: copia as unknown as Json, verificado_em: agora.toISOString() });
  if (r.error) throw new Error('Não foi possível gravar a cópia da agenda do ProJuris.');
  return { itens: itens.length, lidos: lidos.lidos };
}

/** Cópia gravada (ou undefined, sem cópia ou com o banco fora). Só com o acesso do servidor. */
/**
 * Cópia gravada para o Painel. `copia: null` sem erro = o monitor ainda não leu; `erro` = a leitura da cópia falhou
 * (o Painel diz isso, em vez de mostrar uma agenda vazia).
 */
export async function lerCopiaAssessorGravada(db: Db): Promise<{ copia: CopiaAssessorPJ | null; erro: boolean }> {
  try {
    const r = await db.from('ana_monitoramento').select('estado').eq('id', ID_COPIA_ASSESSOR).maybeSingle();
    if (r.error) return { copia: null, erro: true };
    return { copia: lerCopiaAssessor(r.data?.estado) ?? null, erro: false };
  } catch {
    return { copia: null, erro: true };
  }
}
