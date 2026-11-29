import type { Conferencia } from './tarefas';

/**
 * Leituras do UltraMsg usadas pela camada operacional (puras: recebem o JSON já lido).
 * Documentação oficial conferida em 27/11/2026: GET /{instance}/messages (token, page, limit ≤ 100, status
 * sent/queue/unsent/invalid/all, sort asc/desc) e GET /{instance}/instance/status (initialize, qr, retrying,
 * loading, authenticated, disconnected, standby). O formato dos itens da lista não está documentado: a leitura é
 * tolerante e, se não der para ter certeza, o resultado é "indeterminado" (nunca autoriza reenvio).
 */

const digitos = (t: unknown) => String(t ?? '').replace(/@.*$/, '').replace(/\D/g, '');
const normalizar = (t: unknown) => String(t ?? '').normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();

function quando(item: Record<string, unknown>): number | undefined {
  for (const k of ['created_at', 'sent_at', 'timestamp', 'createdAt']) {
    const v = item[k];
    if (typeof v === 'number' && Number.isFinite(v)) return v < 1e12 ? v * 1000 : v;
    if (typeof v === 'string' && v.trim()) {
      const n = Number(v);
      if (Number.isFinite(n) && n > 0) return n < 1e12 ? n * 1000 : n;
      const t = Date.parse(v);
      if (Number.isFinite(t)) return t;
    }
  }
  return undefined;
}

/**
 * Procura, na lista de mensagens do provedor (mais recentes primeiro), a mensagem desta tarefa: mesma referência ou
 * mesmo destino + mesmo texto, criada a partir de `desdeMs` (com 2 min de folga). "ausente" só quando a página cobre
 * todo o período desde a reserva (ou a lista acabou) e nada combina.
 */
export function conferirNaLista(corpo: unknown, alvo: { numero: string; texto: string; desdeMs: number; referencia?: string | undefined }, limite = 100): Conferencia {
  const lista = Array.isArray(corpo) ? corpo : Array.isArray((corpo as { messages?: unknown } | null)?.messages) ? (corpo as { messages: unknown[] }).messages : undefined;
  if (!lista) return { estado: 'indeterminado', motivo: 'resposta do provedor em formato desconhecido' };
  const numero = digitos(alvo.numero).slice(-11);
  const texto = normalizar(alvo.texto);
  const inicio = alvo.desdeMs - 2 * 60000;
  let maisAntiga = Infinity;
  let semData = false;
  for (const bruto of lista) {
    if (!bruto || typeof bruto !== 'object') continue;
    const item = bruto as Record<string, unknown>;
    const t = quando(item);
    if (t === undefined) semData = true; else maisAntiga = Math.min(maisAntiga, t);
    if (t !== undefined && t < inicio) continue;
    const status = normalizar(item['status']);
    const mesmaRef = !!alvo.referencia && String(item['referenceId'] ?? '') === alvo.referencia;
    const mesmoDestino = !!numero && digitos(item['to']).endsWith(numero);
    const corpoItem = normalizar(item['body']);
    const mesmoTexto = !!texto && (corpoItem === texto || corpoItem.startsWith(texto));
    if (mesmaRef || (mesmoDestino && mesmoTexto)) {
      // Recusada pelo provedor (inválida, não enviada, expirada): não saiu.
      if (status === 'invalid' || status === 'unsent' || status === 'expired') return { estado: 'ausente' };
      const id = item['id'];
      return { estado: 'encontrada', ...(id !== undefined && id !== null && String(id) ? { idExterno: String(id) } : {}) };
    }
  }
  if (semData) return { estado: 'indeterminado', motivo: 'lista do provedor sem data das mensagens' };
  const cobre = lista.length < limite || maisAntiga < inicio;
  return cobre ? { estado: 'ausente' } : { estado: 'indeterminado', motivo: 'muitas mensagens desde a reserva; conferência manual' };
}

export type EstadoInstancia = 'conectado' | 'desconectado' | 'carregando' | 'desconhecido';

/** GET /instance/status → conectado só com "authenticated" (formato usado também em `verificarUltramsg`). */
export function estadoDaInstancia(corpo: unknown): { estado: EstadoInstancia; bruto: string } {
  const s = (corpo as { status?: { accountStatus?: { status?: unknown } } } | null)?.status?.accountStatus?.status;
  const bruto = typeof s === 'string' ? s.trim().toLowerCase() : '';
  if (bruto === 'authenticated') return { estado: 'conectado', bruto };
  if (['disconnected', 'qr', 'standby'].includes(bruto)) return { estado: 'desconectado', bruto };
  if (['initialize', 'loading', 'retrying'].includes(bruto)) return { estado: 'carregando', bruto };
  return { estado: 'desconhecido', bruto: bruto || 'sem resposta' };
}
