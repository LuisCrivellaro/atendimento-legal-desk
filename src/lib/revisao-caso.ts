import type { OfficeCase } from '@/lib/office';

/**
 * Revisão do advogado júnior (A16, 09/12/2026). Antes a Auditoria só tinha "Validação humana": não havia como devolver
 * o caso à Produção com instruções, pedir documentos novos nem ver o histórico das revisões.
 *
 * Cada passo fica em `revisoes` do caso (área de trabalho), gravado só pelo servidor com o nome de quem fez e o código da
 * versão do material (`revisionHash`, o mesmo que a validação confere). A situação do caso sai da fase e do último passo:
 * - "Em auditoria": aguardando a revisão;
 * - devolvido ou com documentos pedidos: volta para a Produção ("Em redação") até ser enviado de novo;
 * - "Revisão concluída": validado.
 * A etapa do caso (0 a 9) não volta: a devolução muda a fase, não a etapa (regra da A14).
 */
export type AcaoRevisao = 'enviada' | 'devolvida' | 'documentos' | 'validada';

export interface RevisaoCaso {
  id: string;
  em: string;
  acao: AcaoRevisao;
  porId: string;
  porNome: string;
  instrucoes?: string | undefined;
  documentos?: string[] | undefined;
  /** Código da versão do material nesse momento (revisionHash). */
  versao?: string | undefined;
}

export const ROTULO_ACAO: Record<AcaoRevisao, string> = {
  enviada: 'Enviado à auditoria',
  devolvida: 'Devolvido com instruções',
  documentos: 'Documentos pedidos',
  validada: 'Validação humana',
};

export type SituacaoRevisao = 'sem-revisao' | 'aguardando' | 'devolvida' | 'documentos' | 'validada';

export const ROTULO_SITUACAO: Record<SituacaoRevisao, string> = {
  'sem-revisao': 'Ainda não enviado à auditoria',
  aguardando: 'Aguardando revisão',
  devolvida: 'Devolvido para correção',
  documentos: 'Aguardando documentos pedidos',
  validada: 'Revisão validada',
};

/** Até onde o histórico vai dentro do caso (as mais antigas saem; o registro de auditoria guarda todas). */
export const LIMITE_REVISOES = 100;

export function ultimaRevisao(c: Pick<OfficeCase, 'revisoes'>): RevisaoCaso | undefined {
  return c.revisoes?.at(-1);
}

export function situacaoRevisao(c: Pick<OfficeCase, 'fase' | 'revisoes'>): SituacaoRevisao {
  if (c.fase === 'Em auditoria') return 'aguardando';
  if (c.fase === 'Revisão concluída') return 'validada';
  const ultima = ultimaRevisao(c);
  if (ultima?.acao === 'devolvida' || ultima?.acao === 'documentos') return ultima.acao;
  return 'sem-revisao';
}

/** Devolução em aberto (a mais recente), para a Produção mostrar o que corrigir. */
export function devolucaoAberta(c: Pick<OfficeCase, 'fase' | 'revisoes'>): RevisaoCaso | undefined {
  const s = situacaoRevisao(c);
  return s === 'devolvida' || s === 'documentos' ? ultimaRevisao(c) : undefined;
}

const FASE_DEPOIS: Record<AcaoRevisao, NonNullable<OfficeCase['fase']>> = {
  enviada: 'Em auditoria',
  devolvida: 'Em redação',
  documentos: 'Em redação',
  validada: 'Revisão concluída',
};

/** Caso com o passo acrescentado: fase, histórico do caso e lista de revisões. */
export function registrarRevisao(c: OfficeCase, r: RevisaoCaso): OfficeCase {
  const detalhe = [r.instrucoes?.trim(), r.documentos?.length ? `Documentos: ${r.documentos.join('; ')}` : ''].filter(Boolean).join(' · ');
  return {
    ...c,
    fase: FASE_DEPOIS[r.acao],
    revisoes: [...(c.revisoes ?? []), r].slice(-LIMITE_REVISOES),
    historico: [...(c.historico ?? []), { data: r.em, evento: `${ROTULO_ACAO[r.acao]} por ${r.porNome}${detalhe ? `: ${detalhe.slice(0, 300)}` : ''}` }],
  };
}

const chave = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();

/**
 * Nomes que entram no checklist do caso como documentos pendentes. Pedido repetido de um documento ainda não recebido
 * não duplica; documento já recebido e pedido de novo (ilegível, vencido) entra como "(novo pedido)".
 */
export function documentosParaChecklist(existentes: { nome: string; recebido: boolean }[], pedidos: string[]) {
  const pendentes = new Set(existentes.filter((i) => !i.recebido).map((i) => chave(i.nome)));
  const recebidos = new Set(existentes.filter((i) => i.recebido).map((i) => chave(i.nome)));
  const vistos = new Set<string>();
  const novos: string[] = [];
  for (const bruto of pedidos) {
    const nome = bruto.replace(/\s+/g, ' ').trim();
    const k = chave(nome);
    if (!k || vistos.has(k) || pendentes.has(k)) continue;
    vistos.add(k);
    novos.push(recebidos.has(k) ? `${nome} (novo pedido)` : nome);
  }
  return novos;
}

/** Lista digitada (uma linha por documento, ou separada por ";") em nomes. */
export function separarDocumentos(texto: string) {
  return texto.split(/[\n;]+/).map((s) => s.replace(/^\s*(?:[-•*]|\d+[.)])\s*/, '').trim()).filter((s) => s.length >= 2);
}
