// Cópia da última leitura bem-sucedida da agenda do ProJuris (07/12/2026).
// Guarda só os períodos ocupados (início e fim, em ms): nenhum título, nome, telefone ou descrição. É gravada a cada
// leitura bem-sucedida (da Anne e do monitor de 5 minutos, que já lê os compromissos em todo ciclo) e usada só quando a
// leitura ao vivo falha, enquanto é recente. A reserva continua relendo o ProJuris ao vivo, sob a trava, antes de gravar:
// um horário ocupado depois da cópia é recusado ali e a Anne oferece outros.
// Regras puras; a leitura e a gravação (tabela `ana_monitoramento`) ficam em `projuris-agenda.server.ts`.

export const ID_COPIA_AGENDA = 'agenda-projuris-copia';
/** Compromissos mais velhos que isso não valem (o monitor relê a cada 5 min: três ciclos seguidos sem leitura). */
export const VALIDADE_COPIA_COMPROMISSOS_MS = 15 * 60000;
/** Audiências mudam pouco no mesmo dia e só a Anne as lê; mais velhas que isso, a oferta segue sem elas (como na falha). */
export const VALIDADE_COPIA_AUDIENCIAS_MS = 2 * 3600000;
/** Limite de períodos guardados (a agenda tem dezenas; o limite só protege a linha de uma resposta anômala). */
const MAXIMO_PERIODOS = 3000;

export interface PeriodoCopia { inicioMs: number; fimMs: number }
export interface LeituraCopia { lidaEm: string; ateMs: number; periodos: PeriodoCopia[] }
export interface CopiaAgenda { versao: 1; compromissos?: LeituraCopia; audiencias?: LeituraCopia }

const numero = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function leitura(raw: unknown): LeituraCopia | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const o = raw as Record<string, unknown>;
  if (typeof o['lidaEm'] !== 'string' || !Number.isFinite(Date.parse(o['lidaEm'])) || !numero(o['ateMs']) || !Array.isArray(o['periodos'])) return undefined;
  const periodos = (o['periodos'] as unknown[]).filter((p): p is PeriodoCopia => !!p && typeof p === 'object' && numero((p as PeriodoCopia).inicioMs) && numero((p as PeriodoCopia).fimMs) && (p as PeriodoCopia).fimMs >= (p as PeriodoCopia).inicioMs);
  if (periodos.length !== (o['periodos'] as unknown[]).length) return undefined;
  return { lidaEm: o['lidaEm'], ateMs: o['ateMs'], periodos };
}

/** Lê a cópia gravada; formato desconhecido ou incompleto vale como "sem cópia". */
export function lerCopiaAgenda(raw: unknown): CopiaAgenda | undefined {
  if (!raw || typeof raw !== 'object' || (raw as { versao?: unknown }).versao !== 1) return undefined;
  const o = raw as Record<string, unknown>;
  const compromissos = o['compromissos'] === undefined ? undefined : leitura(o['compromissos']);
  const audiencias = o['audiencias'] === undefined ? undefined : leitura(o['audiencias']);
  if (o['compromissos'] !== undefined && !compromissos) return undefined;
  return { versao: 1, ...(compromissos ? { compromissos } : {}), ...(audiencias ? { audiencias } : {}) };
}

/** Leitura nova para gravar: só os períodos que ainda não terminaram no momento da leitura. */
export function leituraParaCopia(lidaEm: Date, ateMs: number, periodos: PeriodoCopia[]): LeituraCopia {
  const desde = lidaEm.getTime();
  return { lidaEm: lidaEm.toISOString(), ateMs, periodos: periodos.filter(p => p.fimMs > desde).sort((a, b) => a.inicioMs - b.inicioMs).slice(0, MAXIMO_PERIODOS) };
}

/** Junta a leitura nova à cópia anterior: cada parte (compromissos, audiências) é trocada só pela leitura nova dela. */
export function atualizarCopiaAgenda(anterior: CopiaAgenda | undefined, nova: { compromissos?: LeituraCopia; audiencias?: LeituraCopia }): CopiaAgenda {
  const compromissos = nova.compromissos ?? anterior?.compromissos;
  const audiencias = nova.audiencias ?? anterior?.audiencias;
  return { versao: 1, ...(compromissos ? { compromissos } : {}), ...(audiencias ? { audiencias } : {}) };
}

/**
 * Períodos ocupados da cópia para a janela pedida, ou undefined se a cópia não serve (sem compromissos, velha demais ou
 * lida "no futuro"). O trecho da janela além do que a cópia cobre entra como ocupado: nada é oferecido sem leitura.
 * `validade`: idades máximas (padrão 15 min e 2 h; a agenda de reserva da Anne aceita até 7 dias).
 */
export function ocupadosDaCopia(copia: CopiaAgenda | undefined, agora: Date, inicioMs: number, fimMs: number, validade: { compromissosMs?: number; audienciasMs?: number } = {}): { periodos: { start: string; end: string }[]; idadeMs: number; audiencias: boolean } | undefined {
  const c = copia?.compromissos;
  if (!c) return undefined;
  const idadeMs = agora.getTime() - Date.parse(c.lidaEm);
  if (!(idadeMs <= (validade.compromissosMs ?? VALIDADE_COPIA_COMPROMISSOS_MS)) || idadeMs < -60000) return undefined;
  const cruza = (p: PeriodoCopia) => p.inicioMs < fimMs && inicioMs < p.fimMs;
  const a = copia?.audiencias;
  const idadeAud = a ? agora.getTime() - Date.parse(a.lidaEm) : Infinity;
  const usarAudiencias = idadeAud <= (validade.audienciasMs ?? VALIDADE_COPIA_AUDIENCIAS_MS) && idadeAud >= -60000;
  const periodos = [...c.periodos.filter(cruza), ...(a && usarAudiencias ? a.periodos.filter(cruza) : [])];
  if (c.ateMs < fimMs) periodos.push({ inicioMs: Math.max(c.ateMs, inicioMs), fimMs });
  return { periodos: periodos.map(p => ({ start: new Date(p.inicioMs).toISOString(), end: new Date(p.fimMs).toISOString() })), idadeMs: Math.max(0, idadeMs), audiencias: usarAudiencias };
}
