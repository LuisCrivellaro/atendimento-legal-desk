/** Estado do monitor operacional (gravado pelo servidor em `ana_monitoramento`, id `monitor-operacional`). Puro: usado também pela tela. */

export const ID_MONITOR = 'monitor-operacional';
export const INTERVALO_MONITOR_MIN = 5;
/** Sem execução há mais que isto: alerta de rotina parada. */
export const ATRASO_ALERTA_MIN = 15;

/** Resumo serializável de uma etapa: contagens, textos curtos e contagem de motivos (nada de dado de cliente). */
export type ValorResumo = string | number | boolean | Record<string, number>;

/** Converte o retorno de uma rotina em resumo seguro (descarta o que não for contagem ou texto curto). */
export function resumoSeguro(obj: unknown): Record<string, ValorResumo> {
  const saida: Record<string, ValorResumo> = {};
  if (!obj || typeof obj !== 'object') return saida;
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    if (typeof v === 'number' || typeof v === 'boolean') saida[k] = v;
    else if (typeof v === 'string') saida[k] = v.slice(0, 120);
    else if (v && typeof v === 'object' && !Array.isArray(v)) {
      const contagens = Object.fromEntries(Object.entries(v as Record<string, unknown>).filter((e): e is [string, number] => typeof e[1] === 'number').slice(0, 20));
      if (Object.keys(contagens).length) saida[k] = contagens;
    }
  }
  return saida;
}

export interface ResultadoEtapa {
  ok: boolean;
  executadoEm: string;
  duracaoMs: number;
  resumo?: Record<string, ValorResumo> | undefined;
  erro?: string | undefined;
  pulada?: string | undefined;
  /** Não executada por falta de tempo no ciclo: roda primeiro no próximo (os demais campos são da última execução real). */
  adiada?: boolean | undefined;
}

export interface EstadoMonitor {
  ultimaExecucao: string;
  proximaPrevista: string;
  duracaoMs: number;
  ok: boolean;
  etapas: Record<string, ResultadoEtapa>;
  /** Etapas adiadas neste ciclo por falta de tempo (rodam primeiro no próximo). */
  adiadas?: string[] | undefined;
  integracoes: { projuris: 'ok' | 'falha' | 'nao_verificado'; whatsapp: 'ativo' | 'desligado' | 'desconhecido' };
  pendenciasAgenda: { quando: string; titulo: string; motivo: string }[];
  historico: { em: string; ok: boolean; duracaoMs: number; falhas: string[]; adiadas?: string[] | undefined }[];
}

export const ROTULOS_ETAPA: Record<string, string> = {
  'pausa-ia': 'IA da Anne (teste da chave do Claude durante a pausa)',
  'agenda-adiada': 'Acesso ao ProJuris e respostas da Anne que esperavam a agenda',
  'resgate-whatsapp': 'Mensagens que o sistema não gravou, buscadas no WhatsApp (a cada 10 min)',
  'agenda-projuris': 'Agenda do ProJuris (consultas marcadas, alteradas e canceladas)',
  confirmacoes: 'Confirmação de presença',
  lembretes: 'Lembrete das 08h',
  'registro-consultas': 'Registro de consultas realizadas/faltas',
  'eventos-processuais': 'Audiências e perícias comunicadas (T04, T11.2, T12.2, T12.3)',
  'andamentos-projuris': 'Andamentos do ProJuris (sincronização automática por prioridade)',
  'agenda-assessor': 'Prazos e compromissos do ProJuris para o Assessor (leitura a cada 30 min)',
  'pendencias-processo': 'Notícias processuais pendentes',
  'exclusoes-whatsapp': 'Mensagens apagadas para todos no WhatsApp (conversas das últimas 72 h)',
  'arquivos-recebidos': 'Arquivos do cliente que a chegada não guardou (busca no WhatsApp, até 3 vezes)',
  'recuperar-ana': 'Recuperação de respostas da Anne',
  'consulta-processual-pendentes': 'Pedidos de andamento sem resposta (consulta processual)',
  coleta: 'Contrato e documentos pendentes',
  vendedor: 'Follow-up comercial',
  'reservas-pendentes': 'Reservas provisórias lançadas no ProJuris',
  'arquivos-drive': 'Arquivos do caso copiados ao Google Drive (pasta 1- Start)',
  'relatorio-diario': 'Relatório diário',
  'reconciliar-advogado': 'Verificação da fila do advogado (todas as conversas)',
  'indice-telefones': 'Índice dos telefones do ProJuris para a Anne identificar clientes',
  'relatorio-advogado': 'Relatório de pendências do advogado (09h/16h)',
};

/** Rotina parada: última execução há mais de 15 minutos (ou nunca executou). */
export function monitorAtrasado(estado: Pick<EstadoMonitor, 'ultimaExecucao'> | null | undefined, agora = new Date()) {
  const t = Date.parse(estado?.ultimaExecucao ?? '');
  return !Number.isFinite(t) || agora.getTime() - t > ATRASO_ALERTA_MIN * 60000;
}
