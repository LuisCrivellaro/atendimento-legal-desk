import type { Conversa } from '../../mock-data';
import type { BibliotecaSalva } from '../biblioteca/renderizar';
import { JANELA_CONFIRMACAO, consultaNoDia, faseConfirmacao, textoConfirmacao40 } from '../confirmacao-consulta';
import { consultaSuspensa, situacaoConsulta } from '../situacao-consulta';

/**
 * Confirmação de consulta 40 minutos antes — camada OPERACIONAL (pedido da Dra. de 27/11/2026).
 *
 * Decide de forma determinística (sem IA) se a confirmação desta consulta sai agora, espera, é cancelada ou vira
 * aviso à equipe. Separação das camadas:
 * - NÃO impedem (são da camada conversacional): IA pausada (chave do modelo recusada), equipe/Fernando/Dra. atendendo
 *   (controle humano, modo Híbrido ou Humano), Anne pausada na conversa, mensagem recente da equipe;
 * - impedem (bloqueios específicos de envio, cancelamentos e permissões): consulta cancelada, realizada, ausência,
 *   remarcada (o horário atual é outro), agenda oficial em conferência, sem recibo da agenda oficial, contato não
 *   liberado/bloqueado ou não vinculado à conversa, modo de teste, instrução operacional suspendendo confirmações,
 *   automação desligada pelo escritório, permissão desligada ou "com aprovação", conversa colocada pela equipe no
 *   modo Bloqueado ("nenhuma automação"), cancelamento/remarcação em andamento ou falha de agenda registrada na
 *   conversa, canal do WhatsApp desligado, Anne pausada pelo botão geral (`agente_ativo` desligado;
 *   decisão da Dra. de 07/12/2026: a pausa para também esta confirmação, que não sai depois da retomada);
 * - regras antigas retiradas da confirmação (silenciavam o envio pedido): "lembrete do dia há menos de 90 min",
 *   "equipe falou da consulta nas últimas 3 h" e "presença já confirmada pelo lembrete".
 * Texto: modelo oficial da biblioteca (T02 de manhã, T08.2 à tarde; senão o texto aprovado /confirmar), só com as
 * variáveis autorizadas preenchidas pelo horário de São Paulo. Nunca reescrito por IA.
 */

export type MotivoBloqueioConfirmacao =
  | 'sem_recibo' | 'sem_vinculo' | 'pendencia_agenda' | 'bloqueio_equipe' | 'aprovacao' | 'canal_inativo' | 'anne_pausada' | 'perdida';

export type DecisaoConfirmacaoOperacional =
  | { tipo: 'ignorar'; motivo: string }
  | { tipo: 'aguardar'; motivo: string; previstaPara: string }
  | { tipo: 'cancelar'; inicio: string; motivo: string }
  | { tipo: 'bloquear'; inicio: string; motivo: MotivoBloqueioConfirmacao; texto: string }
  | { tipo: 'enviar'; inicio: string; texto: string; modelo?: { id: string; versao: number } | undefined };

export interface EntradaConfirmacaoOperacional {
  conversa: Pick<Conversa, 'consultaAgendada' | 'agenteAna' | 'telefone'>;
  antecedenciaMin: number;
  /** Chave do escritório para confirmações (`automations.lembreteConsulta`); false = desligada. */
  automacaoLigada: boolean;
  /** Matriz de permissões da administração para `confirmacao_consulta`. */
  permissao: 'automatico' | 'aprovacao' | 'desligado';
  suspensaPorInstrucao: boolean;
  /** Contato do WhatsApp liberado e vinculado a esta conversa (só os liberados chegam aqui). */
  contato?: string | undefined;
  bloqueadoPorTeste: boolean;
  canalAtivo: boolean;
  /** Anne pausada pelo botão geral ou pela chave "Agente de IA" (`atendimento_canal_config.agente_ativo` desligado). */
  annePausada?: boolean | undefined;
  biblioteca?: BibliotecaSalva | undefined;
}

export function previstaConfirmacao(inicio: string, antecedenciaMin: number) {
  return new Date(Date.parse(inicio) - antecedenciaMin * 60000).toISOString();
}
/** Último momento em que a confirmação ainda sai (mais de 30 min antes); depois vira aviso, nunca envio atrasado. */
export function limiteConfirmacao(inicio: string) {
  return new Date(Date.parse(inicio) - JANELA_CONFIRMACAO.minimo * 60000).toISOString();
}

/** Conversa colocada pela equipe no modo Bloqueado ("nenhuma automação"): bloqueio explícito de envio. */
export function bloqueioExplicitoDaEquipe(c: Pick<Conversa, 'agenteAna'>) {
  const m = c.agenteAna?.secretaria?.modo;
  return m?.modo === 'bloqueado' && m.definidoPor === 'equipe';
}

export function decidirConfirmacaoOperacional(e: EntradaConfirmacaoOperacional, agora = new Date()): DecisaoConfirmacaoOperacional {
  const c = e.conversa;
  const inicio = c.consultaAgendada;
  if (!inicio || !Number.isFinite(Date.parse(inicio)) || !consultaNoDia(inicio, agora)) return { tipo: 'ignorar', motivo: 'sem consulta hoje' };
  const fase = faseConfirmacao(inicio, agora, e.antecedenciaMin);
  if (fase === 'passada') return { tipo: 'ignorar', motivo: 'consulta já começou' };
  const c40 = c.agenteAna?.confirmacao40;
  // Idempotência na conversa: uma confirmação por ocorrência (início). Reserva de uma tarefa (com `tarefa`) segue a
  // máquina de estados da tarefa (nova tentativa, conferência); reserva antiga sem tarefa nunca é repetida.
  if (c40?.inicio === inicio && (c40.enviadoEm || (c40.reservadoEm && !c40.tarefa))) return { tipo: 'ignorar', motivo: 'confirmação já enviada para esta consulta' };
  if (fase === 'cedo') return { tipo: 'aguardar', motivo: 'antes de 40 min do horário', previstaPara: previstaConfirmacao(inicio, e.antecedenciaMin) };
  const impedimento = impedimentoConfirmacao(e, inicio, agora);
  if (impedimento?.tipo === 'cancelar') return { tipo: 'cancelar', inicio, motivo: impedimento.motivo };
  const { texto, modelo } = textoConfirmacao40(inicio, agora, e.biblioteca);
  if (impedimento) return { tipo: 'bloquear', inicio, motivo: impedimento.motivo, texto };
  if (fase === 'perdida') return { tipo: 'bloquear', inicio, motivo: 'perdida', texto };
  return { tipo: 'enviar', inicio, texto, ...(modelo ? { modelo } : {}) };
}

export type ImpedimentoConfirmacao = { tipo: 'cancelar'; motivo: string } | { tipo: 'bloquear'; motivo: Exclude<MotivoBloqueioConfirmacao, 'perdida'> };

/**
 * O que impede uma mensagem operacional sobre esta consulta, fora o horário. Usado pela confirmação de 40 min e pelo
 * Agente de Confirmação (15/12/2026), para as duas rotinas terem sempre os mesmos bloqueios.
 */
export function impedimentoConfirmacao(e: Omit<EntradaConfirmacaoOperacional, 'antecedenciaMin' | 'biblioteca'>, inicio: string, agora: Date): ImpedimentoConfirmacao | undefined {
  const c = e.conversa;
  const cancelar = (motivo: string) => ({ tipo: 'cancelar' as const, motivo });
  const bloquear = (motivo: Exclude<MotivoBloqueioConfirmacao, 'perdida'>) => ({ tipo: 'bloquear' as const, motivo });
  const situacao = situacaoConsulta(c).estado;
  if (situacao === 'cancelada' || situacao === 'realizada' || situacao === 'ausente') return cancelar(`consulta ${situacao === 'ausente' ? 'com ausência registrada' : situacao}`);
  if (consultaSuspensa(c as Conversa)) return cancelar('agenda oficial em conferência (compromisso concluído ou não encontrado no ProJuris)');
  if (!e.automacaoLigada) return cancelar('confirmação desligada nas automações do escritório');
  if (e.permissao === 'desligado') return cancelar('confirmação desligada pela administração');
  if (e.suspensaPorInstrucao) return cancelar('suspensa por instrução operacional vigente');
  if (e.bloqueadoPorTeste) return cancelar('modo de teste: só o número autorizado recebe');
  // Consulta conferida na agenda oficial: recibo da reserva (ProJuris `pj:<código>` ou reserva da Anne) com o mesmo início.
  if (c.agenteAna?.reservaCalendar?.inicio !== inicio) return bloquear('sem_recibo');
  if (!e.contato) return bloquear('sem_vinculo');
  // Cancelamento/remarcação em andamento ou falha de agenda registrada (ex.: cancelamento não confirmado): "passando
  // para confirmar" poderia contradizer o que o cliente pediu. A equipe confere.
  const a = c.agenteAna;
  if (a?.erro || a?.alteracaoConsulta === 'remarcar' || (a?.confirmacaoCancelamento && Date.parse(a.confirmacaoCancelamento.expira) > agora.getTime())) return bloquear('pendencia_agenda');
  // Cliente certo: o destino é sempre o contato liberado e VINCULADO a esta conversa (`atendimento_contatos_teste`),
  // conferido de novo pelo ponto único de envio no instante da chamada (`contatoEsperado`). O telefone do cadastro pode
  // ser outro número do mesmo cliente, por isso não serve para bloquear.
  if (bloqueioExplicitoDaEquipe(c)) return bloquear('bloqueio_equipe');
  if (e.permissao === 'aprovacao') return bloquear('aprovacao');
  if (!e.canalAtivo) return bloquear('canal_inativo');
  if (e.annePausada) return bloquear('anne_pausada');
  return undefined;
}

/** Texto do aviso à equipe (Atendimento e Assessor). Nunca inclui dado de outro cliente. */
export function textoAvisoBloqueio(motivo: MotivoBloqueioConfirmacao, hora: string) {
  switch (motivo) {
    case 'sem_recibo': return `Consulta de hoje às ${hora} sem recibo da agenda oficial nesta conversa: confirmação não enviada; conferir a agenda e confirmar por telefone.`;
    case 'sem_vinculo': return `Consulta de hoje às ${hora} sem contato de WhatsApp liberado e vinculado: confirmação não enviada; confirmar por telefone.`;
    case 'pendencia_agenda': return `Consulta de hoje às ${hora}: cancelamento/remarcação em andamento ou falha de agenda registrada nesta conversa. Confirmação não enviada; conferir antes.`;
    case 'bloqueio_equipe': return `Consulta de hoje às ${hora}: conversa no modo Bloqueado definido pela equipe (nenhuma automação). Confirmação não enviada; texto pronto para enviar com um clique.`;
    case 'aprovacao': return `Confirmação da consulta das ${hora} exige aprovação (permissão da administração). Texto pronto para enviar com um clique.`;
    case 'canal_inativo': return `Consulta de hoje às ${hora}: WhatsApp desligado no Manager. Confirmação não enviada; confirmar por telefone.`;
    case 'anne_pausada': return `Consulta de hoje às ${hora}: Anne pausada, confirmação não enviada (não sai depois da retomada). Texto pronto para enviar com um clique, ou confirmar por telefone.`;
    case 'perdida': return `Confirmação da consulta das ${hora} não saiu até 30 min antes: não será enviada atrasada. Confirmar por telefone.`;
  }
}
