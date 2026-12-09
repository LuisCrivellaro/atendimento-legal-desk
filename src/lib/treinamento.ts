import type { OfficeState, TrainingVersion } from '@/lib/office';

/**
 * Governança do Treinamento de IA (A28, 09/12/2026).
 *
 * Antes, "Salvar versão" gravava pelo navegador e valia na hora, sem autor, e o histórico podia ser regravado pela tela.
 * Agora as orientações da Anne (instruções, "Não pode dizer" e exemplos revisados) só mudam pelo servidor:
 * - qualquer pessoa da equipe dos casos propõe uma versão;
 * - a advogada sênior ou a administração aprova ou recusa; o que ela mesma salva já entra aprovado, em nome dela;
 * - a Anne lê só a versão aprovada (`training.instrucoes`, `proibidos`, `exemplos`, como antes);
 * - cada versão guarda quem propôs, quem decidiu e quando. Versões antigas (antes de 09/12/2026) ficam como estavam,
 *   marcadas "sem registro de autor".
 */

export type Exemplo = OfficeState['training']['exemplos'][number];
export type SituacaoVersao = 'proposta' | 'aprovada' | 'recusada';

export interface VersaoTreinamento extends TrainingVersion {
  situacao?: SituacaoVersao | undefined;
  exemplos?: Exemplo[] | undefined;
  autorId?: string | undefined;
  autorNome?: string | undefined;
  /** O que mudou, nas palavras de quem propôs. */
  nota?: string | undefined;
  /** Versão em vigor de que a proposta partiu ('' antes da primeira versão com autor). */
  base?: string | undefined;
  decididaPorId?: string | undefined;
  decididaPorNome?: string | undefined;
  decididaEm?: string | undefined;
  motivo?: string | undefined;
}

export type Treinamento = OfficeState['training'];

export const LIMITES_TREINAMENTO = { instrucoes: 20_000, proibidos: 200, termo: 120, exemplos: 100, texto: 4_000, nota: 300, versoes: 100 } as const;

export class ErroTreinamento extends Error {
  constructor(
    message: string,
    readonly codigo: 'desatualizada' | 'invalida' | 'inexistente' | 'decidida',
  ) {
    super(message);
    this.name = 'ErroTreinamento';
  }
}

/** Código curto da versão, o mesmo que aparece na resposta da Anne (`geracaoIA.treinamento`). */
export const codigoVersao = (id: string) => (/^[0-9a-f]{8}-/i.test(id) ? id.slice(0, 8) : id);

/** Versão sem situação é anterior à A28: estava valendo quando foi salva. */
export const situacaoVersao = (v: VersaoTreinamento): SituacaoVersao => v.situacao ?? 'aprovada';
export const semAutor = (v: VersaoTreinamento) => !v.autorId && !v.autorNome;

/** Id da versão em vigor; '' quando nenhuma versão com autor foi aprovada ainda (orientações de antes da A28). */
export const idEmVigor = (t: Pick<Treinamento, 'versaoAtual'>) => t.versaoAtual ?? '';

/** A proposta partiu de outra versão: aprovar trocaria orientações que ela não viu. */
export const desatualizada = (t: Treinamento, v: VersaoTreinamento) => situacaoVersao(v) === 'proposta' && (v.base ?? '') !== idEmVigor(t);

export const pendentes = (t: Treinamento) => t.versoes.filter((v) => situacaoVersao(v) === 'proposta');

export interface Rascunho {
  instrucoes: string;
  proibidos: string[];
  exemplos: Exemplo[];
}

export function validarRascunho(r: Rascunho): Rascunho {
  const instrucoes = r.instrucoes.trim();
  if (!instrucoes) throw new ErroTreinamento('As instruções não podem ficar vazias.', 'invalida');
  if (instrucoes.length > LIMITES_TREINAMENTO.instrucoes) throw new ErroTreinamento('As instruções passaram do tamanho máximo.', 'invalida');
  const proibidos = [...new Set(r.proibidos.map((p) => p.trim()).filter(Boolean))];
  if (proibidos.length > LIMITES_TREINAMENTO.proibidos || proibidos.some((p) => p.length > LIMITES_TREINAMENTO.termo)) throw new ErroTreinamento('A lista "Não pode dizer" passou do tamanho máximo.', 'invalida');
  const exemplos = r.exemplos.map((e) => ({ pergunta: e.pergunta.trim(), resposta: e.resposta.trim() })).filter((e) => e.pergunta && e.resposta);
  if (exemplos.length > LIMITES_TREINAMENTO.exemplos || exemplos.some((e) => e.pergunta.length > LIMITES_TREINAMENTO.texto || e.resposta.length > LIMITES_TREINAMENTO.texto)) throw new ErroTreinamento('Os exemplos passaram do tamanho máximo.', 'invalida');
  return { instrucoes, proibidos, exemplos };
}

/** Mantém as propostas abertas e as versões mais recentes (o histórico não cresce sem fim). */
function limitar(versoes: VersaoTreinamento[], emVigor: string) {
  let resto = LIMITES_TREINAMENTO.versoes;
  return versoes.filter((v) => {
    if (situacaoVersao(v) === 'proposta' || v.id === emVigor) return true;
    return resto-- > 0;
  });
}

const aplicar = (t: Treinamento, v: VersaoTreinamento): Treinamento => ({
  ...t,
  instrucoes: v.instrucoes,
  proibidos: v.proibidos,
  exemplos: v.exemplos ?? t.exemplos,
  versaoAtual: v.id,
});

export interface NovaVersao extends Rascunho {
  id: string;
  em: string;
  autorId: string;
  autorNome: string;
  nota?: string | undefined;
  /** Versão em vigor que a tela tinha quando a pessoa começou a editar. */
  base: string;
  /** Quem salva é sênior/admin: a versão já entra aprovada, em nome dela. */
  aprovar: boolean;
}

export function registrarVersao(t: Treinamento, p: NovaVersao): Treinamento {
  const r = validarRascunho(p);
  if (p.aprovar && p.base !== idEmVigor(t)) throw new ErroTreinamento('As orientações mudaram enquanto você editava. Recarregue a tela e confira antes de salvar.', 'desatualizada');
  const nota = p.nota?.trim().slice(0, LIMITES_TREINAMENTO.nota) || undefined;
  const v: VersaoTreinamento = {
    id: p.id,
    data: p.em,
    ...r,
    situacao: p.aprovar ? 'aprovada' : 'proposta',
    autorId: p.autorId,
    autorNome: p.autorNome,
    nota,
    base: p.base,
    ...(p.aprovar ? { decididaPorId: p.autorId, decididaPorNome: p.autorNome, decididaEm: p.em } : {}),
  };
  const comNova = { ...t, versoes: [v, ...t.versoes] };
  const final = p.aprovar ? aplicar(comNova, v) : comNova;
  return { ...final, versoes: limitar(final.versoes, idEmVigor(final)) };
}

export interface Decisao {
  versaoId: string;
  decisao: 'aprovar' | 'recusar';
  porId: string;
  porNome: string;
  em: string;
  motivo?: string | undefined;
}

export function decidirVersao(t: Treinamento, d: Decisao): Treinamento {
  const v = t.versoes.find((x) => x.id === d.versaoId);
  if (!v) throw new ErroTreinamento('Versão não encontrada. Recarregue a tela.', 'inexistente');
  if (situacaoVersao(v) !== 'proposta') throw new ErroTreinamento('Esta versão já foi decidida.', 'decidida');
  const motivo = d.motivo?.trim().slice(0, LIMITES_TREINAMENTO.nota) || undefined;
  if (d.decisao === 'recusar') {
    const versoes = t.versoes.map((x) => (x.id === v.id ? { ...x, situacao: 'recusada' as const, decididaPorId: d.porId, decididaPorNome: d.porNome, decididaEm: d.em, motivo } : x));
    return { ...t, versoes };
  }
  if (desatualizada(t, v)) throw new ErroTreinamento('Esta proposta partiu de uma versão que não está mais em vigor. Abra-a como rascunho, confira com a versão atual e proponha de novo.', 'desatualizada');
  const aprovada: VersaoTreinamento = { ...v, situacao: 'aprovada', decididaPorId: d.porId, decididaPorNome: d.porNome, decididaEm: d.em, motivo };
  return aplicar({ ...t, versoes: t.versoes.map((x) => (x.id === v.id ? aprovada : x)) }, aprovada);
}

/** Versão em vigor para a tela: a marcada, ou (antes da A28) a mais recente com o mesmo texto das orientações. */
export function versaoEmVigor(t: Treinamento): VersaoTreinamento | undefined {
  if (t.versaoAtual) return t.versoes.find((v) => v.id === t.versaoAtual);
  const primeira = t.versoes.find((v) => situacaoVersao(v) === 'aprovada');
  return primeira && primeira.instrucoes === t.instrucoes && primeira.proibidos.join('\n') === t.proibidos.join('\n') ? primeira : undefined;
}
