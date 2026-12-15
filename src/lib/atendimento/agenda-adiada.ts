// Agenda do ProJuris sem leitura no turno da Anne: adiar em vez de passar o cliente para a equipe (14/12/2026).
//
// Caso real (14/12/2026, 11h29): "Olá Dra. Carolina, gostaria de agendar uma consulta gratuita." recebeu a saudação
// com "Seu atendimento foi direcionado à nossa equipe, que vai continuar com você por aqui." A leitura da agenda tinha
// falhado (o ProJuris recusou o pedido de token feito dentro do webhook, 403) e, desde 11/12/2026, toda falha de
// leitura virava passagem para a equipe na hora. O monitor de 5 min lia a mesma agenda sem erro.
//
// Regra: falha de leitura que pode passar (acesso recusado neste ponto de execução, tempo, ProJuris fora, limite) não
// encerra o atendimento. Antes de qualquer envio, o turno fica guardado ("aguardando") e a recuperação do monitor o
// retoma com uma nova leitura ao vivo. Nada vai ao cliente enquanto isso (nem "vou verificar"). Só na última tentativa,
// ou com falha que não passa sozinha (credencial não configurada, resposta em formato desconhecido), a conversa vai
// para a equipe, com o motivo registrado. Regras puras, usadas pelo servidor (`ana.server.ts`) e pelos testes.

import { ErroProjuris } from '../projuris/erros';

/** Tentativas do turno da Anne (a mesma conta de `podeExecutarAna`: na terceira, a decisão é final). */
export const TENTATIVAS_TURNO_ANA = 3;
/** Espera mínima antes de a recuperação retomar o turno adiado (quem retoma é o monitor de 5 min). */
export const ESPERA_AGENDA_ADIADA_MS = 10000;
/** Código do erro que adia o turno (tratado no `catch` de `processarMensagemAna`). */
export const CODIGO_AGENDA_ADIADA = 'agenda_adiada';

export interface FalhaAgenda { tipo: string; status?: number | null; diagnostico?: string | undefined }

/** Onde a falha aconteceu: oferta de horários, reserva (antes de gravar) ou cancelamento (antes de concluir). */
export type MomentoAgendaAdiada = 'oferta' | 'reserva' | 'cancelamento';

/**
 * Falhas que podem passar em outra tentativa (outro ponto de execução ou alguns minutos depois). Fora delas:
 * `configuracao` (credencial ausente) e `resposta` (formato desconhecido), que precisam da equipe.
 */
const PASSAGEIRAS = new Set(['autenticacao', 'sem_permissao', 'tempo', 'prazo', 'indisponivel', 'limite', 'em_uso', 'erro']);

/** Outra reserva ou alteração segurava a trava da agenda: nada foi gravado. */
export const ERRO_AGENDA_EM_USO = 'A agenda está em uso por outra operação. Tente novamente em instantes.';
const ANTES_DE_GRAVAR = new Set<string>(['autenticacao', 'sem_permissao', 'tempo', 'indisponivel', 'limite']);

/**
 * Reserva que falhou antes de qualquer gravação no ProJuris (15/12/2026). Caso real, 15h03: a cliente escolheu 11h30 e
 * disse o nome; o token valia, mas o ProJuris recusou a leitura feita dentro do webhook, e ela recebeu "Não consegui
 * concluir a reserva na agenda". `reservarCompromisso` só lança `ErroProjuris` destes tipos quando nada foi gravado
 * (gravação sem resposta volta como "inconclusivo" e continua com a equipe), então o turno pode ser repetido.
 */
export function falhaAntesDeGravar(e: unknown): FalhaAgenda | undefined {
  if (e instanceof ErroProjuris) return ANTES_DE_GRAVAR.has(e.tipo) ? { tipo: e.tipo, status: e.status ?? null, diagnostico: e.diagnostico } : undefined;
  return e instanceof Error && e.message === ERRO_AGENDA_EM_USO ? { tipo: 'em_uso', status: null } : undefined;
}

export function falhaAgendaPassageira(falha: FalhaAgenda | undefined): boolean {
  return PASSAGEIRAS.has(falha?.tipo ?? 'erro');
}

/**
 * O turno é adiado (e não passado para a equipe): nada saiu ainda, ainda há tentativa depois desta e a falha pode
 * passar. `tentativa`: número desta execução (1 = primeira).
 */
export function deveAdiarTurnoSemAgenda(e: { tentativa: number; efeitosIniciados: boolean; falha?: FalhaAgenda | undefined }): boolean {
  return !e.efeitosIniciados && e.tentativa < TENTATIVAS_TURNO_ANA && falhaAgendaPassageira(e.falha);
}

/** Erro que adia o turno: o `catch` da Anne o guarda como "aguardando" para a recuperação, sem aviso ao cliente. */
export class ErroAgendaAdiada extends Error {
  readonly retryable = true;
  readonly code = CODIGO_AGENDA_ADIADA;
  readonly falha: FalhaAgenda;
  readonly momento: MomentoAgendaAdiada;
  constructor(falha: FalhaAgenda | undefined, momento: MomentoAgendaAdiada = 'oferta') {
    super('Agenda do ProJuris sem leitura neste turno; nova tentativa pela recuperação.');
    this.name = 'ErroAgendaAdiada';
    this.falha = { tipo: falha?.tipo ?? 'erro', status: falha?.status ?? null, ...(falha?.diagnostico ? { diagnostico: falha.diagnostico } : {}) };
    this.momento = momento;
  }
}

export function erroAgendaAdiada(e: unknown): e is ErroAgendaAdiada {
  return (e as { code?: unknown } | null)?.code === CODIGO_AGENDA_ADIADA;
}

/** Texto curto do estado da conversa enquanto o turno espera a nova leitura (só para a equipe, nunca ao cliente). */
export const ERRO_AGENDA_ADIADA = 'Agenda do ProJuris sem leitura neste turno; a Anne tenta de novo na próxima verificação (até 3 tentativas).';

/**
 * Complemento do registro em Configurações → Log de auditoria (15/12/2026): status devolvido pelo ProJuris e onde o
 * servidor rodou. O painel do Lovable não mostra os logs; é por aqui que se confirma se o ProJuris recusa por local.
 */
export function detalheFalhaAgenda(falha: FalhaAgenda, request: Request | undefined, origem: string): string {
  const { colo, pais } = pontoExecucao(request);
  return [falha.status ? `HTTP ${falha.status}` : '', falha.diagnostico ?? '', origem, colo ? `servidor ${colo}${pais ? `/${pais}` : ''}` : ''].filter(Boolean).join(' · ');
}

/** Dados do ponto de execução para o registro (datacenter e país de entrada da chamada), sem dado de cliente. */
export function pontoExecucao(request: Request | undefined): { colo: string | null; pais: string | null } {
  const cf = (request as { cf?: { colo?: unknown; country?: unknown } } | undefined)?.cf;
  return { colo: typeof cf?.colo === 'string' ? cf.colo : null, pais: typeof cf?.country === 'string' ? cf.country : null };
}

/** Motivo da falha em palavras simples, para o aviso da equipe (sem detalhe técnico, credencial ou dado do cliente). */
export function motivoFalhaAgenda(falha: FalhaAgenda | undefined): string {
  switch (falha?.tipo) {
    case 'autenticacao': return 'o ProJuris recusou o acesso da integração';
    case 'sem_permissao': return 'a integração ficou sem permissão de leitura no ProJuris';
    case 'tempo': case 'prazo': return 'o ProJuris não respondeu a tempo';
    case 'indisponivel': return 'o ProJuris estava fora do ar';
    case 'limite': return 'o limite de consultas do ProJuris foi atingido';
    case 'configuracao': return 'a credencial do ProJuris não está configurada';
    case 'resposta': return 'o ProJuris respondeu em formato desconhecido';
    default: return 'falha na leitura';
  }
}

/** Aviso prioritário da equipe quando a Anne desiste da oferta por falta de leitura (sempre com o motivo). */
export function textoAvisoAgendaIndisponivel(falha: FalhaAgenda | undefined, tentativas: number): string {
  return `A agenda do ProJuris não pôde ser lida${tentativas > 1 ? ` em ${tentativas} tentativas` : ''} (${motivoFalhaAgenda(falha)}): a Anne não ofereceu horário e passou o atendimento para a equipe. Oferecer horários conferidos no ProJuris.`;
}
