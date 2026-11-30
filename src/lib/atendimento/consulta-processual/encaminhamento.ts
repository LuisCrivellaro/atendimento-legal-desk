/**
 * Encaminhamentos da consulta processual (30/11/2026) na fila que já existe (`conversa.encaminhamentos`): uma
 * pendência aberta por conversa, como antes. Pedido novo com pendência aberta só a atualiza (sem duplicar); o destino
 * é acrescentado (Fernando, Dra. Carolina, advogado responsável). Registro interno: nome, pedido (mensagens do
 * cliente), processo relacionado, motivo, responsável, data/hora e situação — os campos que a fila já tem, mais o
 * destino e o motivo curto. Dúvida para a Dra. também vira aviso prioritário na conversa (Atendimento), porque ela
 * fica fora do relatório do Fernando. Puro.
 */
import type { Conversa } from '../../mock-data';
import { registrarAviso } from '../avisos-equipe';
import { registrarEncaminhamento, type EncaminhamentoAdvogado, type EstadoAvisoEncaminhamento } from '../encaminhamento-advogado';
import type { EncaminhamentoConsulta } from './fluxo';

export const RESPONSAVEL_DRA = 'Dra. Carolina';

export interface DadosPendenciaConsulta {
  conversaId: string;
  mensagemId: string;
  /** Texto do cliente (o pedido). */
  texto: string;
  nomeCliente: string;
  telefone: string;
  /** Responsável configurado para o Fernando (`encaminhamento.responsavel`). */
  responsavelPadrao: string;
  /** Resultado da mensagem ao cliente, quando já conhecido. */
  aviso?: { estado: EstadoAvisoEncaminhamento; mensagemId: string; idExterno?: string | undefined } | undefined;
}

/** Só a Dra. Carolina responde (fica fora do relatório do Fernando). */
export function somenteDra(e: Pick<EncaminhamentoAdvogado, 'destinos'>): boolean {
  return !!e.destinos?.length && e.destinos.every(d => d === 'dra_carolina');
}

export function registrarPendenciaConsulta<T extends Conversa>(c: T, d: DadosPendenciaConsulta, enc: EncaminhamentoConsulta, agora: Date): T {
  const responsavel = enc.destino === 'dra_carolina' ? RESPONSAVEL_DRA : d.responsavelPadrao;
  const r = registrarEncaminhamento(c, { conversaId: d.conversaId, mensagemId: d.mensagemId, texto: d.texto, responsavel, nomeCliente: d.nomeCliente, telefone: d.telefone, processo: enc.processo ?? '', aviso: 'fora_horario' }, 'ultramsg', agora);
  const id = r.encaminhamento.id;
  const stamp = agora.toISOString();
  const encaminhamentos = (r.conversa.encaminhamentos ?? []).map(e => {
    if (e.id !== id) return e;
    // Pendência anterior sem destino gravado é a fila de sempre (Fernando): nunca sai do relatório por causa da Dra.
    const destinos = [...new Set([...(r.novo ? [] : e.destinos ?? ['fernando' as const]), enc.destino])];
    // Dúvida da Dra. que passa a precisar também do Fernando: o responsável da fila vira o Fernando (entra no relatório).
    const ficaComFernando = r.novo ? enc.destino !== 'dra_carolina' : !somenteDra({ destinos }) && e.responsavel === RESPONSAVEL_DRA;
    return {
      ...e,
      destinos,
      ...(ficaComFernando ? { responsavel: d.responsavelPadrao } : {}),
      motivoRelatorio: r.novo || !e.motivoRelatorio || (somenteDra(e) && enc.destino !== 'dra_carolina') ? enc.motivoRelatorio : e.motivoRelatorio,
      motivosInternos: [...new Set([...(e.motivosInternos ?? []), enc.motivo])].slice(-10),
      origemFluxo: 'consulta_processual' as const,
      ...(r.novo ? { aviso: d.aviso ? { estado: d.aviso.estado, mensagemId: d.aviso.mensagemId, em: stamp, ...(d.aviso.idExterno ? { idExterno: d.aviso.idExterno } : {}) } : { estado: 'sem_aviso' as const, mensagemId: d.mensagemId, em: stamp } } : {}),
    } satisfies EncaminhamentoAdvogado;
  });
  let saida = { ...r.conversa, encaminhamentos } as T;
  if (enc.destino === 'dra_carolina') {
    saida = registrarAviso(saida, { id: `consulta-dra:${d.conversaId}:${d.mensagemId}`, tipo: 'triagem', prioridade: true, criadoEm: stamp, texto: 'Dúvida jurídica de cliente encaminhada à Dra. Carolina (consulta processual). Ver a conversa e responder.' });
  }
  return saida;
}
