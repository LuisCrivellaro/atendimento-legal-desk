import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';
import { aplicarInstrucoesAgenda, ERRO_HORARIO_BLOQUEADO, horarioBloqueado, lerInstrucoes, type InstrucaoOperacional } from './instrucoes-operacionais';
import type { TipoCliente } from './intake-rules';
import type { FonteReservaAgenda } from './projuris-agenda.server';

type Db = SupabaseClient<Database>;

/**
 * Leitura das instruções operacionais para a Anne e as rotinas. Sempre do banco, no momento da ação (efeito imediato,
 * sem cache nem republicação); falha de leitura fecha — nenhum horário é oferecido ou reservado sem conferir.
 */
export async function instrucoesDoDono(db: Db, owner: string): Promise<InstrucaoOperacional[]> {
  const ws = await db.from('office_workspace').select('dados').eq('owner_id', owner).maybeSingle();
  if (ws.error) throw new Error('Instruções operacionais indisponíveis; nenhum horário oferecido.');
  return lerInstrucoes(ws.data?.dados);
}

/**
 * Ocupados da agenda oficial + bloqueios das instruções vigentes (suspensão = horizonte inteiro).
 * ProJuris fora: cópia recente da agenda ou, como a Anne sempre oferece 2 horários, a agenda de reserva (cópia de até
 * 7 dias + Google Agenda), informada em `aoUsarReserva`; sem nenhuma fonte, null e nenhum horário é oferecido.
 */
export async function ocupadosAgendaAnne(db: Db, owner: string, agora: Date, dias: number, tipo?: TipoCliente, aoUsarReserva?: (f: FonteReservaAgenda) => void): Promise<{ start: string; end: string }[] | null> {
  const { ocupadosAgenda } = await import('./projuris-agenda.server');
  const [busy, instrucoes] = await Promise.all([ocupadosAgenda(db, owner, agora, dias, { fonteReserva: f => aoUsarReserva?.(f) }), instrucoesDoDono(db, owner)]);
  return aplicarInstrucoesAgenda(busy, instrucoes, agora, dias, tipo);
}

/** Revalidação imediatamente antes de reservar/remarcar (porta `revalidar` da agenda): relê as instruções. */
export function revalidarInstrucoes(db: Db, owner: string, tipo?: TipoCliente) {
  return async (inicio: string) => {
    if (horarioBloqueado(await instrucoesDoDono(db, owner), inicio, new Date(), tipo)) throw new Error(ERRO_HORARIO_BLOQUEADO);
  };
}
