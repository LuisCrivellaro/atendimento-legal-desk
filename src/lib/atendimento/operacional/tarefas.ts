/**
 * Registro persistente das tarefas da camada operacional (relatório do Fernando, confirmação de consulta e, desde
 * 15/12/2026, Agente de Confirmação: mensagens ao cliente e avisos no grupo EQUIPE CS).
 * Módulo puro: estados, chaves idempotentes, política de novas tentativas e classificação de falhas. A gravação
 * fica em `tarefas.server.ts` (linhas `tarefa:*` em `ana_monitoramento`, chave primária = chave idempotente).
 *
 * Estados:
 * - pendente: criada, ainda não enviada (aguardando o horário, a verificação da fila ou a vez no ciclo);
 * - processando: reservada por uma execução (token), chamada ao provedor em curso;
 * - enviada: o UltraMsg aceitou a mensagem (recibo com id). NÃO é "entregue";
 * - entregue: há evidência de entrega no aparelho (recibo `message_ack` do WhatsApp);
 * - retentando: falha temporária; nova tentativa programada (`proximaTentativaEm`), com limite;
 * - incerta: a chamada caiu sem resposta (pode ter saído). Só volta a tentar depois de conferir no provedor;
 * - falhou: falha definitiva ou tentativas esgotadas (equipe avisada);
 * - bloqueada: regra impediu o envio (sem vínculo, sem recibo, bloqueio do contato...); equipe avisada;
 * - cancelada: não é mais necessária (consulta cancelada, remarcada, desligada pela administração...);
 * - perdida: o prazo útil passou sem envio (nunca sai atrasada); equipe avisada.
 */

export type TipoTarefa = 'relatorio_fernando' | 'confirmacao_consulta' | 'agente_confirmacao' | 'agente_grupo';
export type StatusTarefa = 'pendente' | 'processando' | 'enviada' | 'entregue' | 'retentando' | 'incerta' | 'falhou' | 'bloqueada' | 'cancelada' | 'perdida';
export type TipoFalha = 'temporaria' | 'permanente' | 'ambigua';

export const STATUS_FINAIS: StatusTarefa[] = ['enviada', 'entregue', 'falhou', 'bloqueada', 'cancelada', 'perdida'];
export const ROTULO_STATUS_TAREFA: Record<StatusTarefa, string> = {
  pendente: 'Pendente', processando: 'Enviando', enviada: 'Aceita pelo WhatsApp', entregue: 'Entregue', retentando: 'Nova tentativa programada',
  incerta: 'Envio não confirmado (conferindo)', falhou: 'Falhou', bloqueada: 'Não enviada (regra)', cancelada: 'Cancelada', perdida: 'Prazo perdido',
};

export interface ReferenciaTarefa {
  conversaId?: string | undefined;
  /** Início da consulta (ISO) ou horário do relatório (HH:MM). */
  inicio?: string | undefined;
  dia?: string | undefined;
  horario?: string | undefined;
  /** Só os 4 últimos dígitos (privacidade nos registros). */
  telefoneFinal?: string | undefined;
  /** Quem recebe (relatório): nome do responsável, nunca dado de cliente. */
  destinatario?: string | undefined;
  /** Relatório: quantos clientes aguardando foram listados. */
  pendentes?: number | undefined;
  /** Relatório: situação da verificação da fila no envio. */
  verificacao?: 'completa' | 'com_falhas' | 'incompleta' | undefined;
  /** Modelo oficial usado (confirmação). */
  modelo?: string | undefined;
  /** Agente de Confirmação: etapa (`inicio_dia`, `tres_horas`, `trinta_min`, `remarcacao`). */
  etapa?: string | undefined;
  /** Aviso no grupo: evento (`nao_confirmou`, `pediu_remarcacao`, `remarcada`, `lista`), dona da conta e horário novo. */
  evento?: string | undefined;
  ownerId?: string | undefined;
  novoInicio?: string | undefined;
}

export interface EventoTarefa { em: string; status: StatusTarefa; detalhe?: string | undefined }

export interface TarefaOperacional {
  id: string;
  tipo: TipoTarefa;
  status: StatusTarefa;
  /** Contador de versão para a troca condicional (CAS) no banco. */
  versao: number;
  criadaEm: string;
  atualizadaEm: string;
  /** Quando deve sair (horário do relatório; 40 min antes da consulta). */
  previstaPara: string;
  /** Depois disto não sai mais (nunca atrasada): vira "perdida". */
  validaAte: string;
  tentativas: number;
  maxTentativas: number;
  proximaTentativaEm?: string | undefined;
  /** Reserva da execução que está enviando (token) e desde quando. */
  token?: string | undefined;
  processandoDesde?: string | undefined;
  /** Aceita pelo provedor (recibo do UltraMsg). */
  aceitaEm?: string | undefined;
  idExterno?: string | undefined;
  /** Só com evidência (recibo do WhatsApp). */
  entregueEm?: string | undefined;
  erro?: string | undefined;
  tipoFalha?: TipoFalha | undefined;
  motivo?: string | undefined;
  equipeAvisada?: boolean | undefined;
  referencia: ReferenciaTarefa;
  historico: EventoTarefa[];
  /** Envio de teste pelo painel (destinatário autorizado, texto marcado como teste). */
  teste?: boolean | undefined;
}

const PREFIXO = 'tarefa:';
const digitos = (t: string) => t.replace(/\D/g, '');

/** Chave do relatório: destinatário + dia + horário programado (um por horário). */
export function chaveRelatorio(numero: string, dia: string, horario: string) {
  return `${PREFIXO}relatorio:${digitos(numero)}:${dia}T${horario}`;
}

/**
 * Chave da confirmação: telefone de destino + início da consulta. A mesma consulta nas duas agendas (ProJuris e
 * Google) ou em duas conversas do mesmo telefone gera a mesma chave, então sai uma confirmação só.
 */
export function chaveConfirmacao(chaveDestino: string, inicioIso: string) {
  return `${PREFIXO}confirmacao:${chaveDestino}:${new Date(inicioIso).toISOString()}`;
}

/** Agente de Confirmação: uma mensagem por telefone, consulta (início) e etapa. */
export function chaveAgente(etapa: string, chaveDestino: string, inicioIso: string) {
  return `${PREFIXO}agente:${etapa}:${chaveDestino}:${new Date(inicioIso).toISOString()}`;
}

/** Aviso no grupo EQUIPE CS: um por evento e referência (conversa + início, ou conta + dia da lista). */
export function chaveAgenteGrupo(evento: string, referencia: string) {
  return `${PREFIXO}agente-grupo:${evento}:${referencia}`;
}

export function chaveTeste(tipo: TipoTarefa, agora: Date) {
  return `${PREFIXO}teste:${tipo}:${agora.toISOString()}`;
}

export const ehChaveTarefa = (id: string) => id.startsWith(PREFIXO);
export const finalTelefone = (t: string | undefined) => { const d = digitos(t ?? ''); return d ? `••••${d.slice(-4)}` : undefined; };

export function novaTarefa(d: { id: string; tipo: TipoTarefa; previstaPara: string; validaAte: string; maxTentativas: number; referencia: ReferenciaTarefa; teste?: boolean }, agora: Date): TarefaOperacional {
  const em = agora.toISOString();
  return { id: d.id, tipo: d.tipo, status: 'pendente', versao: 0, criadaEm: em, atualizadaEm: em, previstaPara: d.previstaPara, validaAte: d.validaAte, tentativas: 0, maxTentativas: d.maxTentativas, referencia: d.referencia, historico: [{ em, status: 'pendente' }], ...(d.teste ? { teste: true } : {}) };
}

/** Nova versão da tarefa (histórico curto, sem dado de cliente). */
export function avancar(t: TarefaOperacional, status: StatusTarefa, agora: Date, patch: Partial<TarefaOperacional> = {}, detalhe?: string): TarefaOperacional {
  const em = agora.toISOString();
  const mudou = status !== t.status || !!detalhe;
  return {
    ...t, ...patch, status, versao: t.versao + 1, atualizadaEm: em,
    historico: mudou ? [...t.historico, { em, status, ...(detalhe ? { detalhe: detalhe.slice(0, 160) } : {}) }].slice(-12) : t.historico,
  };
}

/** Reserva vencida: a execução caiu no meio (reinício, tempo limite da plataforma). */
export const PROCESSANDO_VENCIDO_MS = 2 * 60000;
/** Intervalos progressivos entre tentativas (min). */
export const ESPERAS_TENTATIVA_MIN = [1, 2, 4, 8];

export function esperaTentativaMs(tentativas: number) {
  const i = Math.max(0, Math.min(ESPERAS_TENTATIVA_MIN.length - 1, tentativas - 1));
  return (ESPERAS_TENTATIVA_MIN[i] ?? 8) * 60000;
}

export type PlanoTarefa =
  | { acao: 'executar' }
  | { acao: 'aguardar'; motivo: string }
  | { acao: 'conferir_provedor' }
  | { acao: 'expirar' }
  | { acao: 'nada' };

/** O que a execução atual faz com a tarefa (puro). */
export function planoTarefa(t: TarefaOperacional, agora: Date): PlanoTarefa {
  if (STATUS_FINAIS.includes(t.status)) return { acao: 'nada' };
  const vencida = agora.getTime() > Date.parse(t.validaAte);
  if (t.status === 'processando') {
    // Outra execução está enviando; reserva antiga = execução interrompida: confere no provedor, nunca reenvia às cegas.
    const desde = Date.parse(t.processandoDesde ?? t.atualizadaEm);
    return agora.getTime() - desde >= PROCESSANDO_VENCIDO_MS ? { acao: 'conferir_provedor' } : { acao: 'aguardar', motivo: 'outra execução enviando' };
  }
  if (t.status === 'incerta') return { acao: 'conferir_provedor' };
  if (vencida) return { acao: 'expirar' };
  if (agora.getTime() < Date.parse(t.previstaPara)) return { acao: 'aguardar', motivo: 'antes do horário' };
  if (t.status === 'retentando') {
    if (t.tentativas >= t.maxTentativas) return { acao: 'expirar' };
    if (t.proximaTentativaEm && agora.getTime() < Date.parse(t.proximaTentativaEm)) return { acao: 'aguardar', motivo: 'aguardando a próxima tentativa' };
  }
  return { acao: 'executar' };
}

/**
 * Classificação da falha do envio. Sem resposta do provedor (rede, tempo) = ambígua (pode ter saído). HTTP 5xx,
 * 408 e 429, instância desconectada ou fila cheia = temporária. Número inválido, não autorizado, credencial ausente,
 * texto recusado = permanente (repetir não resolve).
 */
export function classificarFalha(r: { erro?: string | undefined; ambiguo?: boolean | undefined }): TipoFalha {
  if (r.ambiguo) return 'ambigua';
  const e = (r.erro ?? '').toLowerCase();
  const http = /http (\d{3})/.exec(e)?.[1];
  if (http) {
    const n = Number(http);
    if (n >= 500 || n === 408 || n === 429) return 'temporaria';
    if (n === 200) return 'temporaria'; // HTTP 200 sem "sent": instância ocupada ou desconectada
    return 'permanente';
  }
  if (/desconect|disconnect|tempor|indispon|timeout|tempo limite|fila|queue|rate|limite de envio/.test(e)) return 'temporaria';
  return 'permanente';
}

/** Depois de uma falha: nova tentativa (se cabe no prazo e no limite) ou falha definitiva. */
export function aposFalha(t: TarefaOperacional, r: { erro?: string | undefined; ambiguo?: boolean | undefined }, agora: Date): TarefaOperacional {
  const tipo = classificarFalha(r);
  const erro = (r.erro ?? 'Envio não concluído.').slice(0, 160);
  const base = { token: undefined, processandoDesde: undefined, erro, tipoFalha: tipo };
  if (tipo === 'ambigua') return avancar(t, 'incerta', agora, base, 'sem resposta do provedor; conferir antes de tentar de novo');
  const proxima = agora.getTime() + esperaTentativaMs(t.tentativas);
  if (tipo === 'temporaria' && t.tentativas < t.maxTentativas && proxima < Date.parse(t.validaAte)) {
    return avancar(t, 'retentando', agora, { ...base, proximaTentativaEm: new Date(proxima).toISOString() }, `falha temporária (${erro})`);
  }
  return avancar(t, 'falhou', agora, base, tipo === 'temporaria' ? 'tentativas esgotadas ou prazo encerrado' : `falha definitiva (${erro})`);
}

/** Resultado da conferência no provedor de uma tarefa incerta ou interrompida. */
export type Conferencia = { estado: 'encontrada'; idExterno?: string | undefined } | { estado: 'ausente' } | { estado: 'indeterminado'; motivo: string };

export function aposConferencia(t: TarefaOperacional, c: Conferencia, agora: Date): TarefaOperacional {
  const limpa = { token: undefined, processandoDesde: undefined };
  if (c.estado === 'encontrada') return avancar(t, 'enviada', agora, { ...limpa, aceitaEm: t.aceitaEm ?? agora.toISOString(), ...(c.idExterno ? { idExterno: c.idExterno } : {}), erro: undefined, tipoFalha: undefined }, 'mensagem localizada no provedor');
  const vencida = agora.getTime() > Date.parse(t.validaAte);
  if (c.estado === 'ausente') {
    // Confirmado que não saiu: pode tentar de novo (dentro do prazo e do limite). Nunca reenvio às cegas.
    if (!vencida && t.tentativas < t.maxTentativas) return avancar(t, 'retentando', agora, { ...limpa, proximaTentativaEm: agora.toISOString() }, 'provedor confirma que não saiu; nova tentativa');
    return avancar(t, vencida ? 'perdida' : 'falhou', agora, limpa, 'provedor confirma que não saiu; prazo ou tentativas esgotados');
  }
  // Não deu para conferir: continua incerta até o fim do prazo; depois vira falha para a equipe conferir.
  if (vencida) return avancar(t, 'falhou', agora, limpa, `envio não confirmado (${c.motivo}); equipe deve conferir o WhatsApp`);
  return t.status === 'incerta' ? t : avancar(t, 'incerta', agora, limpa, `envio não confirmado (${c.motivo})`);
}

/** Resumo para o painel e para a auditoria: só contagens por estado (sem dado de cliente). */
export function contarPorStatus(tarefas: TarefaOperacional[]): Partial<Record<StatusTarefa, number>> {
  const r: Partial<Record<StatusTarefa, number>> = {};
  for (const t of tarefas) r[t.status] = (r[t.status] ?? 0) + 1;
  return r;
}
