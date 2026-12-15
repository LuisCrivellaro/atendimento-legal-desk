// Leitura do canal ativo com prazo e segunda tentativa (15/12/2026).
//
// Causa do defeito: o webhook lia `canal_ativo` e, quando a leitura falhava (banco fora do ar), o valor vazio era tratado
// como "WhatsApp desligado": a resposta era 200, o UltraMsg dava a mensagem por entregue e ela sumia sem registro. Foi o
// que aconteceu em 14–15/12/2026, com o banco pausado pelo Lovable por falta de créditos. Falha de leitura nunca é
// "desligado": quem chama responde 503 e avisa.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';

type Db = SupabaseClient<Database>;

export type LeituraCanal = { ok: true; canal: string | undefined } | { ok: false; motivo: 'erro' | 'tempo' };

export const PRAZO_LEITURA_CANAL_MS = 6000;
export const ESPERA_RELEITURA_CANAL_MS = 1000;

async function umaLeitura(db: Db, prazoMs: number): Promise<LeituraCanal> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const prazo = new Promise<LeituraCanal>(res => { timer = setTimeout(() => res({ ok: false, motivo: 'tempo' }), prazoMs); });
  const leitura: Promise<LeituraCanal> = Promise.resolve(db.from('atendimento_canal_config').select('canal_ativo').eq('id', true).maybeSingle())
    .then((r): LeituraCanal => (r.error ? { ok: false, motivo: 'erro' } : { ok: true, canal: r.data?.canal_ativo }), (): LeituraCanal => ({ ok: false, motivo: 'erro' }));
  return Promise.race([leitura, prazo]).finally(() => { if (timer) clearTimeout(timer); });
}

/** Duas leituras, com 1 s entre elas (uma oscilação do banco não derruba a mensagem). */
export async function lerCanalAtivo(db: Db, o: { tentativas?: number; esperaMs?: number; prazoMs?: number } = {}): Promise<LeituraCanal> {
  const tentativas = Math.max(1, o.tentativas ?? 2);
  let ultima: LeituraCanal = { ok: false, motivo: 'erro' };
  for (let i = 0; i < tentativas; i++) {
    if (i > 0) await new Promise(r => setTimeout(r, o.esperaMs ?? ESPERA_RELEITURA_CANAL_MS));
    ultima = await umaLeitura(db, o.prazoMs ?? PRAZO_LEITURA_CANAL_MS);
    if (ultima.ok) return ultima;
  }
  return ultima;
}
