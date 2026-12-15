// Conferência de acesso ao ProJuris antes de a Anne reservar, remarcar ou cancelar (14/12/2026). Garante um token válido
// (o compartilhado ou um novo) e, com uma consulta já marcada, lê o compromisso dela (15/12/2026: com o token valendo, o
// ProJuris também recusava a leitura feita dentro do webhook). Não grava nada. Sem acesso neste ponto de execução, a Anne adia o turno para a
// recuperação do monitor em vez de começar a reserva e falhar no meio (`agenda-adiada.ts`).
import { ErroProjuris, projuris } from './cliente.server';

export interface FalhaAcessoProjuris { tipo: string; status: number | null; diagnostico?: string }

/**
 * undefined = acesso garantido; senão o tipo da falha (sem mensagem, token nem credencial). `reciboId`: recibo da consulta
 * já marcada (`pj:<código>`); compromisso inexistente (404) conta como acesso garantido, quem decide é a operação.
 */
export async function conferirAcessoProjuris(
  garantir: () => Promise<unknown> = () => projuris.garantirToken(),
  reciboId?: string,
  ler: (codigo: number) => Promise<unknown> = codigo => projuris.chamar('tarefa.compromissoObter', { parametros: { codigo } }),
): Promise<FalhaAcessoProjuris | undefined> {
  try {
    await garantir();
    const codigo = Number(/^pj:(\d+)$/.exec(reciboId ?? '')?.[1]);
    if (Number.isSafeInteger(codigo) && codigo > 0) await ler(codigo);
    return undefined;
  } catch (e) {
    if (e instanceof ErroProjuris && e.status === 404) return undefined;
    if (e instanceof ErroProjuris) return { tipo: e.tipo, status: e.status ?? null, ...(e.diagnostico ? { diagnostico: e.diagnostico } : {}) };
    return { tipo: 'erro', status: null };
  }
}
