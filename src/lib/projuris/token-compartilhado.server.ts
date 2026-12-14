// Token do ProJuris compartilhado entre as instâncias do servidor (14/12/2026).
//
// Caso real: de 09 a 14/12/2026, todo pedido de token feito dentro do webhook do WhatsApp foi recusado pelo ProJuris
// (403), enquanto o monitor de 5 min lia a agenda normalmente, com a mesma credencial. Cada instância do servidor
// pedia o próprio token; agora a instância lê primeiro o token válido gravado por outra (o monitor renova antes de
// vencer) e só pede um novo se não houver.
//
// Onde fica: registro `projuris-token` da tabela interna `ana_monitoramento`, que só o servidor acessa (RLS ligada,
// sem política, permissão só para o papel de serviço; migração 0013). Nenhuma tela, função do navegador ou registro
// de log lê ou mostra este valor. A credencial (client id/secret) continua só nos segredos do ambiente.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, Json } from '@/integrations/supabase/types';
import type { PortaTokenCompartilhado, TokenProjuris } from './cliente.server';

export const ID_TOKEN_PROJURIS = 'projuris-token';

type Db = SupabaseClient<Database>;

/** Lê o registro gravado; qualquer formato diferente do esperado vale como "sem token". */
export function tokenDoRegistro(estado: unknown): TokenProjuris | null {
  const e = estado as { valor?: unknown; esquema?: unknown; expiraEm?: unknown } | null;
  if (!e || typeof e.valor !== 'string' || !e.valor || typeof e.expiraEm !== 'number' || !Number.isFinite(e.expiraEm)) return null;
  return { valor: e.valor, esquema: typeof e.esquema === 'string' && e.esquema ? e.esquema : undefined, expiraEm: e.expiraEm };
}

/**
 * Porta do token compartilhado no banco. `obterDb` só é chamado quando o token é lido ou gravado (nunca na importação):
 * em teste ou sem banco, a falha vira "sem token compartilhado" e o cliente pede o próprio, como antes.
 */
export function portaTokenBanco(obterDb: () => Promise<Db> = async () => (await import('@/integrations/supabase/client.server')).supabaseAdmin): PortaTokenCompartilhado {
  return {
    async ler() {
      const db = await obterDb();
      const r = await db.from('ana_monitoramento').select('estado').eq('id', ID_TOKEN_PROJURIS).maybeSingle();
      if (r.error || !r.data) return null;
      return tokenDoRegistro(r.data.estado);
    },
    async gravar(t) {
      const db = await obterDb();
      const estado = { valor: t.valor, esquema: t.esquema ?? null, expiraEm: t.expiraEm, gravadoEm: new Date().toISOString() };
      const r = await db.from('ana_monitoramento').upsert({ id: ID_TOKEN_PROJURIS, estado: estado as unknown as Json, verificado_em: new Date().toISOString() });
      if (r.error) throw new Error('Token compartilhado do ProJuris não gravado.');
    },
  };
}
