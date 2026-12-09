import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, Json } from '@/integrations/supabase/types';
import { revisionHash, type OfficeCase, type OfficeState } from '@/lib/office';
import { registrarRevisao, type AcaoRevisao, type RevisaoCaso } from '@/lib/revisao-caso';

type Db = SupabaseClient<Database>;

export async function nomeDaPessoa(db: Db, userId: string) {
  const p = await db.from('profiles').select('nome').eq('id', userId).maybeSingle();
  return p.data?.nome?.trim() || 'Equipe';
}

interface Passo {
  acao: AcaoRevisao;
  porId: string;
  porNome: string;
  instrucoes?: string | undefined;
  documentos?: string[] | undefined;
  /** Confere o caso relido antes de gravar (a fase pode ter mudado entre a leitura e a gravação). */
  conferir?: ((c: OfficeCase) => void) | undefined;
}

/**
 * Grava o passo da revisão no caso, na área de trabalho da dona do caso (A16). Lê, monta e grava com a conferência de
 * `updated_at`, como o salvamento da tela, para não apagar o que outra pessoa salvou nesse meio-tempo. O código da
 * versão é calculado sobre o caso relido.
 */
export async function gravarPassoRevisao(db: Db, ownerId: string, casoId: string, passo: Passo, agora = new Date()) {
  for (let tentativa = 0; tentativa < 5; tentativa++) {
    const w = await db.from('office_workspace').select('dados,updated_at').eq('owner_id', ownerId).maybeSingle();
    if (w.error || !w.data) throw new Error('Caso indisponível.');
    const dados = w.data.dados as unknown as OfficeState;
    const atual = dados.casos?.[casoId];
    if (!atual) throw new Error('Caso indisponível.');
    passo.conferir?.(atual);
    const revisao: RevisaoCaso = {
      id: crypto.randomUUID(),
      em: agora.toISOString(),
      acao: passo.acao,
      porId: passo.porId,
      porNome: passo.porNome,
      versao: await revisionHash(atual),
      ...(passo.instrucoes ? { instrucoes: passo.instrucoes } : {}),
      ...(passo.documentos?.length ? { documentos: passo.documentos } : {}),
    };
    const caso = registrarRevisao(atual, revisao);
    const next = { ...dados, casos: { ...dados.casos, [casoId]: caso } };
    const u = await db
      .from('office_workspace')
      .update({ dados: next as unknown as Json, updated_at: new Date().toISOString() })
      .eq('owner_id', ownerId)
      .eq('updated_at', w.data.updated_at)
      .select('owner_id');
    if (u.error) throw new Error('Não foi possível gravar a revisão.');
    if (u.data?.length) return { revisao, caso };
  }
  throw new Error('O caso foi alterado ao mesmo tempo por outra pessoa. Atualize a tela e tente de novo.');
}
