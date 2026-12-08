import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';

type Db = SupabaseClient<Database>;

/** O banco devolve no máximo 1.000 linhas por leitura: acima disso, lê em páginas. */
const PAGINA = 1000;
/**
 * Ids por filtro `in`: cada id ocupa ~37 caracteres na URL, e centenas deles passam do tamanho aceito pelo gateway
 * (a leitura falhava inteira, e a rotina parava com "Conversas indisponíveis").
 */
export const LOTE_IDS = 80;

export function emLotes<T>(itens: readonly T[], tamanho = LOTE_IDS): T[][] {
  const lotes: T[][] = [];
  for (let i = 0; i < itens.length; i += tamanho) lotes.push(itens.slice(i, i + tamanho));
  return lotes;
}

/**
 * Contatos WhatsApp liberados com conversa: conversa_id → contato_externo. Lê em páginas (antes: uma leitura só,
 * cortada em 1.000 linhas pelo banco, e os contatos além disso sumiam das rotinas sem aviso).
 */
export async function contatosLiberados(db: Db, conversas?: readonly string[]): Promise<Map<string, string>> {
  const mapa = new Map<string, string>();
  if (conversas) {
    for (const lote of emLotes([...new Set(conversas)])) {
      const r = await db.from('atendimento_contatos_teste').select('conversa_id,contato_externo').eq('canal', 'ultramsg').eq('status', 'liberado').in('conversa_id', lote);
      if (r.error) throw new Error('Contatos indisponíveis.');
      for (const c of r.data ?? []) if (c.conversa_id) mapa.set(c.conversa_id, c.contato_externo);
    }
    return mapa;
  }
  for (let de = 0; ; de += PAGINA) {
    const r = await db.from('atendimento_contatos_teste').select('conversa_id,contato_externo').eq('canal', 'ultramsg').eq('status', 'liberado').order('id').range(de, de + PAGINA - 1);
    if (r.error) throw new Error('Contatos indisponíveis.');
    for (const c of r.data ?? []) if (c.conversa_id) mapa.set(c.conversa_id, c.contato_externo);
    if ((r.data ?? []).length < PAGINA) return mapa;
  }
}

/**
 * Todas as linhas de uma leitura, em páginas (A21, 08/12/2026). `ler(de, ate)` monta a consulta com ordem fixa e
 * `.range(de, ate)`. As rotinas liam tudo de uma vez e ficavam presas ao limite de 1.000 linhas do banco.
 */
export async function emPaginas<T>(ler: (de: number, ate: number) => PromiseLike<{ data: T[] | null; error: unknown }>, erro: string, tamanho = 200): Promise<T[]> {
  const saida: T[] = [];
  for (let de = 0; ; de += tamanho) {
    const r = await ler(de, de + tamanho - 1);
    if (r.error) throw new Error(erro);
    const linhas = r.data ?? [];
    saida.push(...linhas);
    if (linhas.length < tamanho) return saida;
  }
}

/** Conversas por id, em lotes de `LOTE_IDS`. `colunas` é o select do Supabase (ex.: 'id,owner_id,dados'). */
export async function conversasPorIds<T = { id: string; dados: unknown }>(db: Db, ids: readonly string[], colunas: string): Promise<T[]> {
  const saida: T[] = [];
  for (const lote of emLotes([...new Set(ids)])) {
    const r = await db.from('casos').select(colunas).in('id', lote);
    if (r.error) throw new Error('Conversas indisponíveis.');
    saida.push(...((r.data ?? []) as unknown as T[]));
  }
  return saida;
}
