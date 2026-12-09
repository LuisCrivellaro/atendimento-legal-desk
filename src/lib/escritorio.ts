import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';

/**
 * Conta do escritório (A11, plano de 08/12/2026; decisão D01 da Dra.: login próprio para cada pessoa).
 *
 * Os casos, a área de trabalho, o checklist, os arquivos, as aprovações, a cópia do ProJuris e as configurações do
 * escritório (treinamento, mensagens prontas, biblioteca, automações) ficam numa conta só, a dona da entrada do
 * WhatsApp. Cada pessoa entra com o próprio login e trabalha nos dados dessa conta conforme o papel; quem fez cada ação
 * continua sendo a própria pessoa (aprovação, auditoria, envio).
 *
 * A conta vem da função `conta_escritorio()` do banco (docs/sql/A11_equipe_nos_casos.sql). Antes desse SQL ser
 * aplicado a função não existe, e cada login continua usando a própria conta, exatamente como antes. Qualquer outra
 * falha na consulta para a ação, para nunca gravar dado do escritório na conta pessoal de alguém por engano.
 */
type Db = SupabaseClient<Database>;
type Rpc = (fn: string) => PromiseLike<{ data: unknown; error: { code?: string; message?: string } | null }>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Erro do PostgREST para função inexistente (SQL da A11 ainda não aplicado). */
export function funcaoAusente(e: { code?: string; message?: string } | null | undefined) {
  return !!e && (e.code === 'PGRST202' || e.code === '42883' || /could not find the function|function .* does not exist/i.test(e.message ?? ''));
}

export async function contaDoEscritorio(db: Db, userId: string): Promise<string> {
  const r = await (db as unknown as { rpc: Rpc }).rpc('conta_escritorio');
  if (r.error) {
    if (funcaoAusente(r.error)) return userId;
    throw new Error('Não foi possível conferir a conta do escritório. Tente de novo.');
  }
  // Sem papel na equipe a função devolve nada: a pessoa fica só com os próprios dados.
  return typeof r.data === 'string' && UUID.test(r.data) ? r.data : userId;
}

/**
 * Confere que a conversa (caso) é da conta do escritório ou da própria pessoa e devolve a dona. Substitui a regra
 * antiga "só a dona da conta", que barrava o júnior e a atendente nos casos do escritório.
 */
export async function conversaDoEscritorio(db: Db, userId: string, conversaId: string): Promise<{ ownerId: string; conta: string }> {
  const [conta, row] = await Promise.all([contaDoEscritorio(db, userId), db.from('casos').select('owner_id').eq('id', conversaId).maybeSingle()]);
  if (row.error || !row.data || (row.data.owner_id !== userId && row.data.owner_id !== conta)) throw new Error('Conversa indisponível para esta conta.');
  return { ownerId: row.data.owner_id, conta };
}

/* Papéis ------------------------------------------------------------------------------------------------------------ */

export type Papel = Database['public']['Enums']['app_role'];

/** Papéis que trabalham no caso inteiro (Produção, Auditoria, Protocolo, Andamentos, Painel, Clientes). */
export const PAPEIS_CASOS: readonly Papel[] = ['advogada_senior', 'advogado_junior', 'admin', 'operacoes'];

/**
 * Só o Atendimento (decisão da Dra. em 08/12/2026): quem tem só o papel de atendente vê as conversas do WhatsApp e a
 * ficha do cliente na conversa, e não vê Produção, Auditoria, Protocolo, Andamentos nem a carteira do ProJuris.
 * Toda conta nasce com "atendente"; quem também tem um papel de caso continua com tudo.
 */
export function soAtendimento(papeis: readonly string[]) {
  return !papeis.some((p) => (PAPEIS_CASOS as readonly string[]).includes(p));
}

/** Páginas abertas a quem é só do Atendimento. */
export const PAGINAS_ATENDIMENTO = ['/atendimento'] as const;

export function paginaPermitida(url: string, papeis: readonly string[]) {
  if (!soAtendimento(papeis)) return true;
  return PAGINAS_ATENDIMENTO.some((p) => url === p || url.startsWith(`${p}/`) || url.startsWith(`${p}?`));
}

export async function papeisDe(db: Db, userId: string): Promise<Papel[]> {
  const r = await db.from('user_roles').select('role').eq('user_id', userId);
  if (r.error) throw new Error('Não foi possível conferir o perfil.');
  return (r.data ?? []).map((x) => x.role);
}

/** Barra quem é só do Atendimento nas funções do caso (minuta, auditoria, protocolo, documentos, ProJuris). */
export async function exigirEquipeDosCasos(db: Db, userId: string): Promise<Papel[]> {
  const papeis = await papeisDe(db, userId);
  if (soAtendimento(papeis)) throw new Error('Ação reservada à equipe jurídica e de operações.');
  return papeis;
}
