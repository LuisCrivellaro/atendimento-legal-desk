import { monitorAtrasado, type EstadoMonitor } from '@/lib/atendimento/monitor-estado';
import type { EstadoCamada } from '@/lib/atendimento/operacional/camada-estado';
import { whatsappResponsavelValido } from '@/lib/atendimento/secretaria/encaminhamento-config';

/**
 * Aviso de rotina parada fora da tela (A04 do plano de 08/12/2026). Antes, quando um job agendado parava, só a tela do
 * Atendimento mostrava o alerta, e quem não estava com o sistema aberto não ficava sabendo. Agora as rotinas se
 * conferem e o webhook confere as duas:
 * - o job de 1 min (`automacoes-operacionais`) confere o monitor de 5 min (`monitorar-ana`);
 * - o monitor de 5 min confere o job de 1 min;
 * - o webhook do WhatsApp, a cada mensagem e no máximo uma vez a cada 5 min por instância, confere os dois. É o que
 *   pega a parada das duas rotinas juntas, desde que chegue alguma mensagem.
 * O aviso vai pelo WhatsApp do escritório para o número da equipe no segredo `MANAGER_AVISO_ROTINAS_WHATSAPP` (até 3,
 * separados por vírgula). Sem ele, a parada fica só no registro de auditoria e na tela, como antes. Uma mensagem por
 * parada e por número, e outra quando a rotina volta. Nenhum dado de cliente vai no texto.
 * Este arquivo é puro (regras e textos); a leitura, a reserva e o envio ficam em `aviso-rotinas.server.ts`.
 */
export type RotinaAgendada = 'monitor' | 'minuto';
export type QuemConfere = 'monitor' | 'minuto' | 'webhook';

export const SEGREDO_AVISO_ROTINAS = 'MANAGER_AVISO_ROTINAS_WHATSAPP';
/** Registro das paradas já avisadas (para mandar o "voltou"), em `ana_monitoramento`. */
export const ID_PARADAS_AVISADAS = 'aviso-rotinas';
/** Reserva de cada aviso: `aviso-rotina:<rotina>:<última execução>:<número>[:volta]`. */
export const PREFIXO_AVISO_ROTINA = 'aviso-rotina:';
/** O job de 1 min (que já rodou alguma vez) sem execução há mais que isto: parado. */
export const ATRASO_JOB_MINUTO_MIN = 5;
/** Novas tentativas só em falha temporária do UltraMsg, com espera entre elas; falha incerta nunca é repetida. */
export const MAX_TENTATIVAS_AVISO = 3;
export const ESPERA_TENTATIVA_AVISO_MS = 5 * 60000;
/** O webhook confere as rotinas no máximo uma vez neste intervalo (por instância do servidor). */
export const INTERVALO_CONFERENCIA_WEBHOOK_MS = 5 * 60000;

export const NOME_ROTINA: Record<RotinaAgendada, string> = {
  monitor: 'o monitor de 5 minutos (monitorar-ana)',
  minuto: 'o job de 1 minuto (automacoes-operacionais)',
};

/** Quais rotinas cada um confere: nenhuma rotina confere a si mesma. */
export function rotinasConferidasPor(quem: QuemConfere): RotinaAgendada[] {
  return quem === 'monitor' ? ['minuto'] : quem === 'minuto' ? ['monitor'] : ['monitor', 'minuto'];
}

/** Números da equipe que recebem o aviso (só celular brasileiro válido; até 3, sem repetição). */
export function numerosAvisoRotinas(env: Record<string, string | undefined>): string[] {
  const bruto = env[SEGREDO_AVISO_ROTINAS] ?? '';
  return [...new Set(bruto.split(/[,;]/).map(whatsappResponsavelValido).filter((n): n is string => !!n))].slice(0, 3);
}

export interface SituacaoRotina { rotina: RotinaAgendada; parada: boolean; ultima: string }

/**
 * Situação de cada rotina que já rodou alguma vez. Rotina sem nenhuma execução registrada fica de fora: o job de 1 min
 * só é criado com autorização, e o monitor sem registro é instalação nova (a tela já mostra "nunca executaram").
 */
export function situacaoRotinas(
  monitor: Pick<EstadoMonitor, 'ultimaExecucao'> | null | undefined,
  camada: Pick<EstadoCamada, 'porOrigem'> | null | undefined,
  agora = new Date(),
): SituacaoRotina[] {
  const s: SituacaoRotina[] = [];
  const m = Date.parse(monitor?.ultimaExecucao ?? '');
  if (Number.isFinite(m)) s.push({ rotina: 'monitor', parada: monitorAtrasado({ ultimaExecucao: new Date(m).toISOString() }, agora), ultima: new Date(m).toISOString() });
  const u = Date.parse(camada?.porOrigem?.minuto ?? '');
  if (Number.isFinite(u)) s.push({ rotina: 'minuto', parada: agora.getTime() - u > ATRASO_JOB_MINUTO_MIN * 60000, ultima: new Date(u).toISOString() });
  return s;
}

export function idAvisoRotina(rotina: RotinaAgendada, ultima: string, numero: string, volta = false) {
  return `${PREFIXO_AVISO_ROTINA}${rotina}:${ultima}:${numero}${volta ? ':volta' : ''}`;
}

/** "08/12 às 14:05", no horário de São Paulo. */
export function diaHoraSP(iso: string): string {
  const p = Object.fromEntries(new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date(iso)).map(x => [x.type, x.value]));
  return `${p['day']}/${p['month']} às ${p['hour']}:${p['minute']}`;
}

/** Texto do aviso. `outraParada`: a outra rotina também está parada (muda o que deixa de sair). */
export function textoAvisoRotina(rotina: RotinaAgendada, ultima: string, outraParada: boolean): string {
  const efeito = rotina === 'monitor'
    ? 'Enquanto ele estiver parado, lembretes, recuperação de respostas da Anne, cópias ao Drive e sincronização com o ProJuris não acontecem.'
      + (outraParada ? ' O job de 1 minuto também está parado: as confirmações de consulta e o relatório do Fernando não estão saindo.' : '')
    : outraParada
      ? 'O monitor de 5 minutos também está parado: as confirmações de consulta e o relatório do Fernando não estão saindo.'
      : 'O monitor de 5 minutos continua enviando as confirmações de consulta e o relatório do Fernando, com até 5 minutos de atraso.';
  return `Aviso do MANAGER ADV: ${NOME_ROTINA[rotina]} não roda desde ${diaHoraSP(ultima)}. ${efeito} Confira os jobs no Lovable (Database → Jobs). Este aviso é enviado uma vez por parada.`;
}

export function textoVoltaRotina(rotina: RotinaAgendada, ultima: string): string {
  return `Aviso do MANAGER ADV: ${NOME_ROTINA[rotina]} voltou a rodar (última execução ${diaHoraSP(ultima)}).`;
}

/** Reserva de um aviso. "incerto" (sem resposta do UltraMsg) nunca é repetido: pode ter saído. */
export interface EstadoAvisoRotina {
  estado: 'enviando' | 'enviado' | 'falhou' | 'incerto';
  tentativas: number;
  reservadoEm: string;
  ultimaTentativa: string;
  enviadoEm?: string | undefined;
  idExterno?: string | undefined;
  erro?: string | undefined;
  definitiva?: boolean | undefined;
}

/** Nova tentativa só depois de falha temporária, dentro do limite e com espera. */
export function podeTentarDeNovo(r: EstadoAvisoRotina, agora = new Date()): boolean {
  return r.estado === 'falhou' && !r.definitiva && r.tentativas < MAX_TENTATIVAS_AVISO
    && agora.getTime() - Date.parse(r.ultimaTentativa) >= ESPERA_TENTATIVA_AVISO_MS;
}

/** Paradas avisadas, por rotina: a última execução antes da parada e os números que receberam o aviso. */
export type ParadasAvisadas = Partial<Record<RotinaAgendada, { ultima: string; numeros: string[] }>>;

export function lerParadasAvisadas(estado: unknown): ParadasAvisadas {
  const saida: ParadasAvisadas = {};
  const e = (estado && typeof estado === 'object' ? estado : {}) as Record<string, unknown>;
  for (const rotina of ['monitor', 'minuto'] as const) {
    const v = e[rotina] as { ultima?: unknown; numeros?: unknown } | undefined;
    if (v && typeof v.ultima === 'string' && Array.isArray(v.numeros)) saida[rotina] = { ultima: v.ultima, numeros: v.numeros.filter((n): n is string => typeof n === 'string') };
  }
  return saida;
}
