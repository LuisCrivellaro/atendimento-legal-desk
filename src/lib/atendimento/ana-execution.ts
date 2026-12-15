import type { Conversa, Mensagem } from '../mock-data';
import { ultimaParaAnne } from './audio-anne';

/**
 * `adiadaAgenda` (14/12/2026): o turno foi adiado porque a agenda do ProJuris não pôde ser lida (tipo da falha). Só a
 * recuperação do monitor retoma esse turno; o webhook repetido não, para não gastar as tentativas no mesmo ponto de
 * execução que falhou.
 * `motivo` (15/12/2026): por que o turno terminou sem resposta, em palavra-chave (`sem-resposta.ts`).
 */
export type ExecucaoAna = { estado: 'executando' | 'aguardando' | 'enviando' | 'concluida' | 'incerta'; tentativas: number; desde: string; retryEm?: string; adiadaAgenda?: string; motivo?: string };

export function podeExecutarAna(m: Mensagem, agora = Date.now()) {
  // Apagada para todos (11/12/2026): a Anne nunca responde nem retoma o que o cliente apagou.
  if (m.apagadaParaTodos) return false;
  const e = m.iaExecucao;
  if (!e) return !m.iaProcessada;
  if (e.tentativas >= 3 || e.estado === 'enviando' || e.estado === 'incerta' || e.estado === 'concluida') return false;
  return e.estado === 'aguardando' ? Date.parse(e.retryEm ?? '') <= agora : Date.parse(e.desde) + 90000 <= agora;
}

export function autorizaEnvioAna(c: Conversa, origem: string, controle: string | undefined, encaminhamento = false) {
  // Áudio do cliente não tira a vez do texto: a Anne nunca responde áudio (07/12/2026, audio-anne.ts).
  return ultimaParaAnne(c.mensagens)?.id === origem && !c.agenteAna?.pausa &&
    c.agenteAna?.controleHumanoEm === controle && (!c.agenteAna?.humano || encaminhamento) &&
    !c.mensagens.some(m => m.respostaAnaDe === origem) && !excessoRespostasAna(c);
}
/** Proteção contra loop: no máximo 6 respostas da Ana em 10 minutos na mesma conversa. */
export function excessoRespostasAna(c: Conversa, agora = Date.now(), limite = 6) {
  return c.mensagens.filter(m => m.de === 'escritorio' && !!m.respostaAnaDe && agora - Date.parse(m.dataHora ?? '') < 600000).length >= limite;
}
