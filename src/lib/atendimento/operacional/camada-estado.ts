import type { EstadoInstancia } from './provedor';

/** Formato do estado da camada operacional crítica (puro: usado pelo servidor e pelo painel). Sem dado de cliente. */
export const ID_CAMADA = 'operacional-critico';
export const ID_TRAVA_CAMADA = 'operacional-critico-trava';
/** Marca de início de cada execução (gravada antes do trabalho): revela execuções cortadas pelo agendador. */
export const ID_INICIO_CAMADA = 'operacional-critico-inicio';
export interface InicioCamada { em: string; origem: OrigemCamada; segundoPlano: boolean }

/**
 * Execuções começam e não terminam: o último início está mais de 6 min à frente da última execução concluída (ou
 * nenhuma terminou, 1 min depois de começar). Sinal de que o agendador corta a chamada antes do fim. A folga de
 * 6 min evita alarme durante uma execução normal em andamento (inclusive com o monitor de 5 min).
 */
export function execucaoCortada(inicio: Pick<InicioCamada, 'em'> | undefined | null, e: Pick<EstadoCamada, 'ultimaExecucao'> | undefined | null, agora = new Date()): boolean {
  const i = Date.parse(inicio?.em ?? '');
  if (!Number.isFinite(i)) return false;
  const fim = Date.parse(e?.ultimaExecucao ?? '');
  if (!Number.isFinite(fim)) return agora.getTime() - i > 60000;
  return i - fim > 6 * 60000;
}

export type OrigemCamada = 'minuto' | 'monitor' | 'manual';
export type ValorResumo = string | number | boolean | Record<string, number>;
export interface ResultadoParte { ok: boolean; duracaoMs: number; resumo?: Record<string, ValorResumo> | undefined; erro?: string | undefined }
export interface EstadoCamada {
  ultimaExecucao: string;
  origem: OrigemCamada;
  /** A última execução rodou em segundo plano (`waitUntil`) ou dentro da chamada do agendador. */
  segundoPlano?: boolean | undefined;
  duracaoMs: number;
  ok: boolean;
  partes: Record<string, ResultadoParte>;
  /** Última execução por origem: mostra se o job de 1 min existe ou se só o monitor de 5 min está rodando. */
  porOrigem: Partial<Record<OrigemCamada, string>>;
  whatsapp?: { estado: EstadoInstancia; bruto: string; verificadoEm: string } | undefined;
  historico: { em: string; origem: OrigemCamada; ok: boolean; duracaoMs: number; falhas: string[] }[];
}

export const ROTULO_PARTE: Record<string, string> = {
  confirmacoes: 'Confirmações 40 min antes', lembretes: 'Lembrete das 08h', 'agente-confirmacao': 'Agente de Confirmação', 'relatorio-fernando': 'Relatório do Fernando', manutencao: 'Recibos e remarcações', 'fila-fernando': 'Verificação da fila do Fernando', whatsapp: 'Conexão do WhatsApp',
};

/** Intervalo esperado entre execuções: 1 min com o job dedicado; 5 min só com o monitor. */
export function intervaloEsperadoMin(e: Pick<EstadoCamada, 'porOrigem'> | undefined | null, agora = new Date()): 1 | 5 {
  const minuto = Date.parse(e?.porOrigem?.minuto ?? '');
  return Number.isFinite(minuto) && agora.getTime() - minuto < 10 * 60000 ? 1 : 5;
}

/** Última execução disparada por um agendador (job de 1 min ou monitor de 5 min); a manual não conta. */
export function ultimaAgendada(e: Pick<EstadoCamada, 'porOrigem'> | undefined | null): string | undefined {
  const t = Math.max(Date.parse(e?.porOrigem?.minuto ?? '') || 0, Date.parse(e?.porOrigem?.monitor ?? '') || 0);
  return t > 0 ? new Date(t).toISOString() : undefined;
}

/**
 * A camada não rodou pelo agendador no intervalo esperado (com folga): job parado, inexistente ou rotas falhando.
 * Execução manual pelo painel não prova que o agendador existe.
 */
export function camadaAtrasada(e: Pick<EstadoCamada, 'ultimaExecucao' | 'porOrigem'> | undefined | null, agora = new Date()): boolean {
  const ultima = Date.parse(ultimaAgendada(e) ?? '');
  if (!Number.isFinite(ultima)) return true;
  return agora.getTime() - ultima > (intervaloEsperadoMin(e, agora) === 1 ? 4 : 12) * 60000;
}

export function proximaExecucao(e: Pick<EstadoCamada, 'ultimaExecucao' | 'porOrigem'> | undefined | null, agora = new Date()): string | undefined {
  const ultima = Date.parse(ultimaAgendada(e) ?? '');
  return Number.isFinite(ultima) ? new Date(ultima + intervaloEsperadoMin(e, agora) * 60000).toISOString() : undefined;
}
