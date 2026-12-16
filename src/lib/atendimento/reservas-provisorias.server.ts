import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, Json } from '@/integrations/supabase/types';
import { comTravaAgenda } from '../projuris/agenda.server';

type Db = SupabaseClient<Database>;

/**
 * Reservas provisórias (A06 do plano de 08/12/2026). Com o ProJuris fora, a consulta fica só no evento do Meet no
 * Google e é lançada no ProJuris quando ele volta (`sincronizarReservasPendentes`). Antes, essa reserva não conferia
 * nada e dois clientes podiam ficar com o mesmo horário. Agora, sob a trava única da agenda, a reserva provisória
 * confere este registro (as outras provisórias ainda vivas), a cópia da agenda do ProJuris e os eventos do Google, e só
 * então entra no registro. O registro fica em `ana_monitoramento` (só o servidor lê e grava) e guarda só horários.
 */
export const ID_RESERVAS_PROVISORIAS = 'agenda-provisorias';

export interface ReservaProvisoria {
  codigoExterno: string;
  conversaId: string;
  inicioMs: number;
  fimMs: number;
  criadaEm: string;
}

export function lerProvisorias(estado: unknown): ReservaProvisoria[] {
  const itens = (estado as { itens?: unknown } | null | undefined)?.itens;
  if (!Array.isArray(itens)) return [];
  return itens.filter((x): x is ReservaProvisoria => {
    const r = x as Partial<ReservaProvisoria> | null;
    return !!r && typeof r.codigoExterno === 'string' && typeof r.conversaId === 'string'
      && Number.isFinite(r.inicioMs) && Number.isFinite(r.fimMs) && typeof r.criadaEm === 'string';
  });
}

/** Provisórias gravadas; null se a leitura falhar (quem chama não reserva sem conferir). */
async function provisoriasGravadas(db: Db): Promise<ReservaProvisoria[] | null> {
  try {
    const r = await db.from('ana_monitoramento').select('estado').eq('id', ID_RESERVAS_PROVISORIAS).maybeSingle();
    return r.error ? null : lerProvisorias(r.data?.estado);
  } catch {
    return null;
  }
}

/** Conversas com reserva provisória no registro, inclusive já começadas; null se a leitura falhar. */
export async function conversasProvisorias(db: Db): Promise<string[] | null> {
  const gravadas = await provisoriasGravadas(db);
  return gravadas && [...new Set(gravadas.map(p => p.conversaId))];
}

async function gravarProvisorias(db: Db, itens: ReservaProvisoria[]): Promise<boolean> {
  try {
    const r = await db.from('ana_monitoramento').upsert({ id: ID_RESERVAS_PROVISORIAS, estado: { itens } as unknown as Json, verificado_em: new Date().toISOString() });
    return !r.error;
  } catch {
    return false;
  }
}

export type ConferenciaProvisoria = 'livre' | 'ocupado' | 'sem_conferencia';

export interface ChecagensProvisoria {
  /** Períodos ocupados pela cópia da agenda do ProJuris; undefined sem cópia utilizável. */
  copia: () => Promise<{ start: string; end: string }[] | undefined>;
  /** Eventos do Google que cruzam o horário, sem o evento do próprio Meet; null se a leitura falhar. */
  google: () => Promise<number | null>;
}

/**
 * Confere e registra uma reserva provisória sob a trava única da agenda. 'ocupado': outra provisória, a cópia da
 * agenda ou um evento do Google já ocupa o horário. 'sem_conferencia': sem a trava, sem ler o registro ou o Google, ou
 * sem gravar o registro; nesses casos nada é reservado.
 */
export async function conferirProvisoria(db: Db, alvo: Omit<ReservaProvisoria, 'criadaEm'>, checagens: ChecagensProvisoria, agora = new Date()): Promise<ConferenciaProvisoria> {
  const cruza = (inicioMs: number, fimMs: number) => inicioMs < alvo.fimMs && alvo.inicioMs < fimMs;
  const r = await comTravaAgenda(db, async (): Promise<ConferenciaProvisoria> => {
    const gravadas = await provisoriasGravadas(db);
    if (!gravadas) return 'sem_conferencia';
    const vivas = gravadas.filter(p => p.fimMs > agora.getTime() && p.codigoExterno !== alvo.codigoExterno);
    if (vivas.some(p => cruza(p.inicioMs, p.fimMs))) return 'ocupado';
    const copia = await checagens.copia();
    if (copia?.some(p => cruza(Date.parse(p.start), Date.parse(p.end)))) return 'ocupado';
    const google = await checagens.google();
    if (google === null) return 'sem_conferencia';
    if (google > 0) return 'ocupado';
    return await gravarProvisorias(db, [...vivas, { ...alvo, criadaEm: agora.toISOString() }]) ? 'livre' : 'sem_conferencia';
  });
  return r.ok ? r.valor : 'sem_conferencia';
}

/** Tira a provisória do registro (lançada no ProJuris ou cancelada). Melhor esforço: falha não muda a operação. */
export async function removerProvisoria(db: Db, codigoExterno: string): Promise<void> {
  await comTravaAgenda(db, async () => {
    const gravadas = await provisoriasGravadas(db);
    if (!gravadas || !gravadas.some(p => p.codigoExterno === codigoExterno)) return;
    await gravarProvisorias(db, gravadas.filter(p => p.codigoExterno !== codigoExterno));
  }).catch(() => undefined);
}
