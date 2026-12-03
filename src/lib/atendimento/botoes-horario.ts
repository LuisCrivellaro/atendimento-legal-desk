// Botões clicáveis de horário no Telegram. Regras puras: o clique só vira um pedido de horário já ofertado.
import { formatarHorarioCliente } from '../atendimento';
import type { Conversa } from '../mock-data';
import { selecaoVigente } from './consulta-processual/estado';

const PREFIXO = 'slot:';

export interface BotaoCanal { texto: string; dados: string }

/** Um botão por horário (máx. 8), com o horário de Brasília legível. */
export function botoesHorarios(isos: string[]): BotaoCanal[] {
  return [...new Set(isos)].filter(iso => Number.isFinite(Date.parse(iso))).slice(0, 8)
    .map(iso => ({ texto: `🗓️ ${formatarHorarioCliente(iso)}`, dados: `${PREFIXO}${new Date(iso).toISOString()}` }));
}

/** Lê o horário do clique; só aceita se ainda estiver entre os ofertados e no futuro. */
export function horarioDoClique(dados: string | undefined, ofertados: string[], agora = new Date()): string | undefined {
  if (!dados?.startsWith(PREFIXO)) return undefined;
  const t = Date.parse(dados.slice(PREFIXO.length));
  if (!Number.isFinite(t) || t <= agora.getTime()) return undefined;
  return ofertados.find(o => Date.parse(o) === t);
}

/** Texto registrado na conversa quando o cliente toca no botão. */
export function textoEscolhaHorario(iso: string) {
  return `Quero agendar a consulta para ${formatarHorarioCliente(iso)}.`;
}

/**
 * Resposta só com um número ("2") a uma lista de horários vira a escolha do horário correspondente (ainda no
 * futuro). Nunca quando a última mensagem do escritório é a lista de processos da consulta processual: em 03/12/2026
 * o "2" que escolhia o processo podia virar um pedido de horário antigo e o cliente ficava sem o andamento.
 */
export function horarioDaRespostaNumerica(c: Pick<Conversa, 'horariosOfertados' | 'agenteAna' | 'mensagens'>, texto: string, agora = new Date()): string | undefined {
  const n = /^\s*(\d{1,2})\s*$/.exec(texto)?.[1];
  if (!n || selecaoVigente(c, 'ultramsg', agora)) return undefined;
  const ofertados = c.agenteAna?.agendaReal && c.agenteAna.horariosTeste?.length ? c.agenteAna.horariosTeste : c.horariosOfertados ?? [];
  const escolhido = ofertados[Number(n) - 1];
  return escolhido && Date.parse(escolhido) > agora.getTime() ? escolhido : undefined;
}
