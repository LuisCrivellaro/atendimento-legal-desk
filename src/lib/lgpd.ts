/**
 * A07 (09/12/2026), parte do sistema: registro do aviso de gravação e exportação dos dados de um cliente.
 * A exclusão a pedido do cliente espera a regra da Dra. (o que a guarda profissional obriga a manter) e não existe aqui.
 */

/** Frase que acompanha o link da videochamada (ação "Enviar link da videochamada" do Atendimento). */
export const TEXTO_AVISO_GRAVACAO = 'A chamada será gravada e transcrita.';
export const temAvisoGravacao = (texto: string) => /gravada.*transcrita/i.test(texto);

/** Aviso de gravação que saiu pelo WhatsApp com recibo do canal (gravado só pelo servidor). */
export interface AvisoGravacao {
  em: string;
  porId: string;
  porNome: string;
  canal: string;
  idExterno?: string | undefined;
  /** Início da consulta marcada quando o aviso saiu. */
  consulta?: string | undefined;
}

const MAX_AVISOS = 20;

export function comAvisoGravacao<T extends { avisosGravacao?: AvisoGravacao[] | undefined }>(c: T, aviso: AvisoGravacao): T {
  return { ...c, avisosGravacao: [...(c.avisosGravacao ?? []), aviso].slice(-MAX_AVISOS) };
}

export const ultimoAvisoGravacao = (c: { avisosGravacao?: AvisoGravacao[] | undefined }) => c.avisosGravacao?.at(-1);

export const FORMATO_EXPORTACAO = 'manager-adv-exportacao-cliente/1';

/** Nome do arquivo baixado: só letras sem acento, números e hífen, mais a data. */
export function nomeArquivoExportacao(nome: string, agora: Date) {
  const base = nome.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase().slice(0, 60) || 'cliente';
  return `dados-${base}-${agora.toISOString().slice(0, 10)}.json`;
}
