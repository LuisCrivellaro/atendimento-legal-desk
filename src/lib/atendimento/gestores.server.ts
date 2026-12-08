import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';

type Db = SupabaseClient<Database>;

/** Papéis que gravam o que vale para o escritório inteiro (secretaria da Anne, chave da consulta, relatório). */
export const PAPEIS_GESTOR: readonly string[] = ['advogada_senior', 'admin'];

/**
 * Entre os donos informados, os que são advogada sênior ou admin (plano de 08/12/2026, A02).
 *
 * A tabela `office_workspace` aceita gravação do próprio dono direto do navegador, e as telas do servidor só conferem o
 * papel de quem salva pelo caminho normal. Por isso o que vale para o escritório inteiro (a chave da consulta
 * processual, os números do responsável e as suspensões do relatório) só é lido das áreas de trabalho de gestor: uma
 * conta atendente que grave esses campos por fora não muda nada.
 *
 * Precisa do cliente do servidor (os papéis de outras contas não aparecem para o login de uma pessoa). Devolve null
 * quando a leitura dos papéis falha; quem chama decide se mantém o comportamento anterior ou para.
 */
export async function gestoresEntre(db: Db, donos: Iterable<string>): Promise<Set<string> | null> {
  const lista = [...new Set([...donos].filter(d => typeof d === 'string' && d.length > 0))];
  if (!lista.length) return new Set();
  try {
    const r = await db.from('user_roles').select('user_id,role').in('user_id', lista);
    if (r.error || !Array.isArray(r.data)) return null;
    return new Set(r.data.filter(p => PAPEIS_GESTOR.includes(p.role)).map(p => p.user_id));
  } catch {
    return null;
  }
}
