import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, Json } from '@/integrations/supabase/types';

/**
 * Cota diária da IA jurídica (Gerar minuta, Auditoria IA e teste do Treinamento), para o escritório inteiro (A25,
 * 08/12/2026). Fica separada da cota da Anne: uma não gasta a outra. O limite vem do segredo
 * IA_JURIDICA_LIMITE_DIARIO (número inteiro); sem ele, 80 chamadas por dia, contadas no dia de São Paulo.
 * A contagem fica em ana_monitoramento (`ia-juridica:AAAA-MM-DD`) com reserva atômica. Se o banco não responde, a
 * chamada segue e o erro fica no log: a cota não pode travar o trabalho jurídico por falha dela mesma.
 */
export const LIMITE_PADRAO_IA_JURIDICA = 80;

export function limiteDiarioIAJuridica(env: Record<string, string | undefined> = process.env) {
  const n = Number(env['IA_JURIDICA_LIMITE_DIARIO']);
  return Number.isInteger(n) && n > 0 ? n : LIMITE_PADRAO_IA_JURIDICA;
}

export function diaSaoPaulo(agora: Date) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(agora);
}

export type ReservaIAJuridica = { ok: true; usadas: number; limite: number } | { ok: false; usadas: number; limite: number };

export async function reservarChamadaIAJuridica(db: SupabaseClient<Database>, agora = new Date(), limite = limiteDiarioIAJuridica()): Promise<ReservaIAJuridica> {
  const id = `ia-juridica:${diaSaoPaulo(agora)}`;
  try {
    for (let tentativa = 0; tentativa < 6; tentativa++) {
      const lido = await db.from('ana_monitoramento').select('estado').eq('id', id).maybeSingle();
      if (lido.error) throw lido.error;
      if (!lido.data) {
        const novo = await db.from('ana_monitoramento').insert({ id, estado: { chamadas: 1 }, verificado_em: agora.toISOString() }).select('id');
        if (!novo.error && novo.data?.length) return { ok: true, usadas: 1, limite };
        continue;
      }
      const estado = (lido.data.estado ?? {}) as Record<string, Json>;
      const usadas = Number(estado['chamadas']) || 0;
      if (usadas >= limite) return { ok: false, usadas, limite };
      const salvo = await db.from('ana_monitoramento').update({ estado: { ...estado, chamadas: usadas + 1 }, verificado_em: agora.toISOString() })
        .eq('id', id).eq('estado->>chamadas', String(usadas)).select('id');
      if (salvo.error) throw salvo.error;
      if (salvo.data?.length) return { ok: true, usadas: usadas + 1, limite };
    }
    console.error(JSON.stringify({ evento: 'ia_juridica_cota', fase: 'disputa', id }));
  } catch (e) {
    console.error(JSON.stringify({ evento: 'ia_juridica_cota', fase: 'erro', id, erro: e instanceof Error ? e.message : 'erro' }));
  }
  return { ok: true, usadas: 0, limite };
}
