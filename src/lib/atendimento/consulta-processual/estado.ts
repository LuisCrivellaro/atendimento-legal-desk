/**
 * Estado da consulta processual na conversa (`agenteAna.consultaProcessual`), gravado só pelo servidor (o salvamento
 * da tela preserva a cópia do banco). Puro e testável.
 * - emCurso: trava de uma consulta por conversa (mensagens simultâneas e webhooks repetidos não duplicam);
 * - selecao: lista enviada (opção → código real do processo, pessoa e conversa); vale só enquanto a lista for a última
 *   mensagem do escritório e por 24 h, então "2" respondendo a horários ou a outra pergunta nunca escolhe processo;
 * - informados: última movimentação já contada ao cliente por processo (base do "sem novas movimentações");
 * - respondidas: mensagens do cliente respondidas com informação conferida (a reconciliação da fila do Fernando não
 *   as transforma em pendência);
 * - registros: rastro curto de cada consulta (resultado e motivo; sem nome, telefone ou número de processo).
 */
import type { Conversa } from '../../mock-data';
import { ultimaMensagemEscritorio } from '../secretaria/origem';

export interface SelecaoProcesso {
  /** Opções na ordem enviada: posição + 1 = número que o cliente responde. */
  opcoes: number[];
  codigoPessoa: number;
  incluirEncerrados: boolean;
  origemId: string;
  /** Mensagem da lista gravada depois do envio com recibo. */
  listaMensagemId?: string | undefined;
  /** Modo revisão: a lista vale depois que a revisora aprovar exatamente este pedido e ele for entregue. */
  pedidoCodigo?: string | undefined;
  criadaEm: string;
  expiraEm: string;
  tentativasInvalidas: number;
}
export interface InformadoProcesso { codigo: number; andamento: number; data: string; em: string }
export interface RegistroConsulta { em: string; mensagemId: string; resultado: string; motivo?: string | undefined; processos: number; destinos?: string[] | undefined }
export interface EstadoConsultaProcessual {
  emCurso?: { mensagemId: string; desde: string } | undefined;
  selecao?: SelecaoProcesso | undefined;
  informados?: InformadoProcesso[] | undefined;
  respondidas?: string[] | undefined;
  registros?: RegistroConsulta[] | undefined;
}

export const TRAVA_CONSULTA_MS = 2 * 60000;
export const VALIDADE_SELECAO_MS = 24 * 3600000;

export function estadoConsulta(c: Pick<Conversa, 'agenteAna'>): EstadoConsultaProcessual {
  return c.agenteAna?.consultaProcessual ?? {};
}

export function comEstadoConsulta<T extends Conversa>(c: T, fn: (e: EstadoConsultaProcessual) => EstadoConsultaProcessual): T {
  return { ...c, agenteAna: { ...c.agenteAna, consultaProcessual: fn(estadoConsulta(c)) } };
}

/** Trava ativa de outra consulta (menos de 2 minutos). */
export function consultaEmCurso(c: Pick<Conversa, 'agenteAna'>, agora: Date): boolean {
  const t = estadoConsulta(c).emCurso;
  return !!t && agora.getTime() - Date.parse(t.desde) < TRAVA_CONSULTA_MS;
}

/** Reserva a consulta (dentro do CAS da conversa). */
export function reservarConsulta<T extends Conversa>(c: T, mensagemId: string, agora: Date): { conversa: T; ok: boolean } {
  if (consultaEmCurso(c, agora)) return { conversa: c, ok: false };
  return { conversa: comEstadoConsulta(c, e => ({ ...e, emCurso: { mensagemId, desde: agora.toISOString() } })), ok: true };
}

export function liberarConsulta<T extends Conversa>(c: T, mensagemId: string): T {
  return estadoConsulta(c).emCurso?.mensagemId === mensagemId ? comEstadoConsulta(c, e => ({ ...e, emCurso: undefined })) : c;
}

/**
 * Lista vigente: dentro da validade e ainda a última mensagem do escritório no canal. No modo revisão, depois que a
 * revisora aprovou o texto exato e ele foi entregue (a última mensagem do escritório é esse texto).
 */
export function selecaoVigente(c: Pick<Conversa, 'agenteAna' | 'mensagens'>, canal: string, agora: Date): SelecaoProcesso | undefined {
  const s = estadoConsulta(c).selecao;
  if (!s || !s.opcoes.length || Date.parse(s.expiraEm) <= agora.getTime()) return undefined;
  const ultima = ultimaMensagemEscritorio(c, canal);
  if (!ultima) return undefined;
  if (s.listaMensagemId) return ultima.id === s.listaMensagemId ? s : undefined;
  if (!s.pedidoCodigo) return undefined;
  const p = c.agenteAna?.pedidosProcesso?.find(x => x.codigo === s.pedidoCodigo);
  if (!p || p.status !== 'aprovado' || !p.decisao?.textoEnviado || ultima.texto !== p.decisao.textoEnviado) return undefined;
  return Date.parse(p.decisao.em) + VALIDADE_SELECAO_MS > agora.getTime() ? { ...s, listaMensagemId: ultima.id } : undefined;
}

/** Última movimentação já contada ao cliente sobre este processo. */
export function referenciaInformada(c: Pick<Conversa, 'agenteAna'>, codigoProcesso: number): { andamento: number } | undefined {
  const i = [...(estadoConsulta(c).informados ?? [])].reverse().find(x => x.codigo === codigoProcesso);
  return i ? { andamento: i.andamento } : undefined;
}

/** A mensagem do cliente foi respondida por este fluxo com informação conferida. */
export function respondidaPelaConsulta(c: Pick<Conversa, 'agenteAna'>, mensagemId: string): boolean {
  return (estadoConsulta(c).respondidas ?? []).includes(mensagemId);
}

export interface ResultadoRegistrado {
  mensagemId: string;
  turnoIds: string[];
  resultado: string;
  motivo?: string | undefined;
  processos: number;
  destinos?: string[] | undefined;
  /** Resposta entregue com informação conferida (vale para "respondidas"). */
  respondida: boolean;
  informados?: { codigo: number; andamento: number; data: string }[] | undefined;
  selecao?: { opcoes: number[]; codigoPessoa: number; incluirEncerrados: boolean; listaMensagemId?: string | undefined; pedidoCodigo?: string | undefined } | 'manter_invalida' | 'limpar' | undefined;
}

/** Grava o resultado (dentro do CAS): listas limitadas para o JSON da conversa não crescer sem fim. */
export function registrarResultadoConsulta<T extends Conversa>(c: T, r: ResultadoRegistrado, agora: Date): T {
  const em = agora.toISOString();
  return comEstadoConsulta(c, e => {
    const informados = [...(e.informados ?? []).filter(x => !r.informados?.some(n => n.codigo === x.codigo)), ...(r.informados ?? []).map(x => ({ ...x, em }))].slice(-30);
    const selecao = r.selecao === 'limpar' ? undefined
      : r.selecao === 'manter_invalida' ? (e.selecao ? { ...e.selecao, tentativasInvalidas: e.selecao.tentativasInvalidas + 1 } : undefined)
        : r.selecao ? { opcoes: r.selecao.opcoes, codigoPessoa: r.selecao.codigoPessoa, incluirEncerrados: r.selecao.incluirEncerrados, origemId: r.mensagemId, ...(r.selecao.listaMensagemId ? { listaMensagemId: r.selecao.listaMensagemId } : {}), ...(r.selecao.pedidoCodigo ? { pedidoCodigo: r.selecao.pedidoCodigo } : {}), criadaEm: em, expiraEm: new Date(agora.getTime() + VALIDADE_SELECAO_MS).toISOString(), tentativasInvalidas: 0 }
          : e.selecao;
    return {
      ...e,
      selecao,
      informados,
      respondidas: r.respondida ? [...new Set([...(e.respondidas ?? []), ...r.turnoIds, r.mensagemId])].slice(-60) : e.respondidas,
      registros: [...(e.registros ?? []), { em, mensagemId: r.mensagemId, resultado: r.resultado, ...(r.motivo ? { motivo: r.motivo } : {}), processos: r.processos, ...(r.destinos?.length ? { destinos: r.destinos } : {}) }].slice(-30),
    };
  });
}
