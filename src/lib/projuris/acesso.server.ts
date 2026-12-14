// Conferência de acesso ao ProJuris antes de a Anne reservar (14/12/2026). Só garante um token válido (o compartilhado
// ou um novo); não lê nem grava dado nenhum. Sem acesso neste ponto de execução, a Anne adia o turno para a
// recuperação do monitor em vez de começar a reserva e falhar no meio (`agenda-adiada.ts`).
import { ErroProjuris, projuris } from './cliente.server';

export interface FalhaAcessoProjuris { tipo: string; status: number | null }

/** undefined = acesso garantido; senão o tipo da falha (sem mensagem, token nem credencial). */
export async function conferirAcessoProjuris(garantir: () => Promise<unknown> = () => projuris.garantirToken()): Promise<FalhaAcessoProjuris | undefined> {
  try {
    await garantir();
    return undefined;
  } catch (e) {
    if (e instanceof ErroProjuris) return { tipo: e.tipo, status: e.status ?? null };
    return { tipo: 'erro', status: null };
  }
}
