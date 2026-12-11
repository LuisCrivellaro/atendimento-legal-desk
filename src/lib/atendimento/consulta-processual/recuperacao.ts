/**
 * Recuperação de pedidos de andamento sem resposta (03/12/2026). Puro: escolhe, numa conversa, o pedido claro do
 * cliente que ficou sem nenhuma mensagem do escritório depois dele (webhook perdido, execução cortada, mensagem
 * devolvida à camada operacional sem resposta). O monitor tenta uma vez por mensagem (`recuperadas`).
 *
 * Nunca recupera: pedido com resposta, encaminhamento, lista ou CPF já registrados (estado final do pedido);
 * mensagem em execução ou com envio em andamento (envio ambíguo nunca se repete); conversa com a Anne pausada ou com a
 * equipe no controle; áudio; pedido com menos de 3 min (o webhook ainda pode estar no agrupamento) ou mais de 3 h.
 */
import type { Conversa, Mensagem } from '../../mock-data';
import { comEstadoConsulta, consultaEmCurso, estadoConsulta, pedidoResolvido, respondidaPelaConsulta } from './estado';
import { pedidoAndamentoForte } from './intencao';

export const RECUPERAR_DEPOIS_MS = 3 * 60000;
export const RECUPERAR_ATE_MS = 3 * 3600000;
const MAX_RECUPERADAS = 30;

export interface PedidoSemResposta {
  /** Última mensagem do turno (a que recebe a resposta). */
  mensagemId: string;
  /** Texto do turno do cliente desde a última resposta do escritório. */
  texto: string;
  turnoIds: string[];
  desde: string;
}

/** Mensagem do escritório que chegou ao cliente (simulada ou com falha no envio não conta como resposta). */
function respostaDoEscritorio(m: Mensagem, canal: string): boolean {
  return m.de === 'escritorio' && (!m.canal || m.canal === canal) && m.envio?.estado !== 'falhou' && m.status !== 'simulada';
}

export function pedidoSemResposta(c: Conversa, agora: Date, canal = 'ultramsg'): PedidoSemResposta | undefined {
  if (c.agenteAna?.pausa || c.agenteAna?.humano) return undefined;
  const msgs = c.mensagens ?? [];
  let i = msgs.length - 1;
  while (i >= 0 && !respostaDoEscritorio(msgs[i]!, canal)) i--;
  // Apagada para todos pelo cliente (11/12/2026) não é pedido: o que ele apagou nunca é respondido.
  const turno = msgs.slice(i + 1).filter(m => m.de === 'cliente' && m.id.startsWith(`${canal}:`) && m.tipo !== 'audio' && !m.apagadaParaTodos);
  const alvo = turno.at(-1);
  // Chegou com a Anne pausada (07/12/2026): ficou com a equipe, com aviso; a volta da Anne não a responde depois.
  if (!alvo?.dataHora || alvo.recebidaNaPausaAnne) return undefined;
  const idade = agora.getTime() - Date.parse(alvo.dataHora);
  if (!Number.isFinite(idade) || idade < RECUPERAR_DEPOIS_MS || idade > RECUPERAR_ATE_MS) return undefined;
  // Em execução, aguardando nova tentativa (a recuperação da Anne cuida) ou com envio ambíguo: nunca aqui.
  if (turno.some(m => m.iaExecucao && m.iaExecucao.estado !== 'concluida')) return undefined;
  if (consultaEmCurso(c, agora)) return undefined;
  const ids = turno.map(m => m.id);
  const recuperadas = estadoConsulta(c).recuperadas ?? [];
  if (ids.some(id => recuperadas.includes(id) || pedidoResolvido(c, id) || respondidaPelaConsulta(c, id))) return undefined;
  const texto = turno.map(m => m.texto ?? '').filter(t => t.trim()).join('\n');
  if (!pedidoAndamentoForte(texto)) return undefined;
  return { mensagemId: alvo.id, texto, turnoIds: ids.filter(id => id !== alvo.id), desde: alvo.dataHora };
}

/** Registra a tentativa (dentro do CAS): a mesma mensagem nunca é recuperada duas vezes. */
export function marcarRecuperada<T extends Conversa>(c: T, mensagemId: string): T {
  return comEstadoConsulta(c, e => ({ ...e, recuperadas: [...new Set([...(e.recuperadas ?? []), mensagemId])].slice(-MAX_RECUPERADAS) }));
}
