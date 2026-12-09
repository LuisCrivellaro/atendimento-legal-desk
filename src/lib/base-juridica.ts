import type { Area } from './office';

/**
 * Base de teses, provas e conferência por área (A27, 09/12/2026).
 *
 * - O conteúdo é do escritório: nada vem pronto. A única fonte de partida é o prompt de Civil / alimentos que já existe
 *   (`legal/prompts/civil.txt`): a lista de provas (seção 17) e a auditoria final (seção 29), copiadas como estão, só
 *   para a sênior revisar e salvar. Teses ficam vazias até a Dra. escrever.
 * - Mesma regra das versões do Treinamento (A28): equipe propõe; sênior ou administração aprova (o que ela salva entra
 *   aprovado); proposta feita sobre versão que saiu de vigor não é aprovada. Grava só o servidor.
 * - A IA jurídica recebe a versão em vigor da área do caso: indica teses e provas na minuta e confere os itens da área
 *   na auditoria. Os itens da área não travam a validação (as 16 categorias fixas continuam sendo a trava).
 */

export const AREAS_BASE: readonly Area[] = ['Previdenciário', 'Trabalhista', 'Civil / alimentos'];

export interface TeseBase {
  id: string;
  titulo: string;
  /** Em que situação do caso a tese cabe. */
  quando: string;
  /** Normas e jurisprudência já conferidas pelo escritório. */
  fundamento: string;
}

export interface ConteudoArea {
  teses: TeseBase[];
  provas: string[];
  conferencia: string[];
}

/** O que a IA indica na minuta (A27). `origem` diz se a tese veio da base aprovada ou é sugestão para a advogada avaliar. */
export interface TeseIndicada {
  titulo: string;
  origem: 'base' | 'sugerida';
  fatos: string;
  provas: string;
  fundamento: string;
  pedido: string;
}
export const SITUACOES_PROVA = ['no caso', 'pedir ao cliente', 'conferir'] as const;
export interface ProvaIndicada {
  prova: string;
  tese: string;
  situacao: (typeof SITUACOES_PROVA)[number];
}

export type SituacaoBase = 'proposta' | 'aprovada' | 'recusada';

export interface VersaoBase {
  id: string;
  area: Area;
  conteudo: ConteudoArea;
  situacao: SituacaoBase;
  em: string;
  autorId: string;
  autorNome: string;
  nota?: string | undefined;
  /** Versão em vigor quando a pessoa começou a editar ('' = nenhuma). */
  base: string;
  decididaPorId?: string | undefined;
  decididaPorNome?: string | undefined;
  decididaEm?: string | undefined;
  motivo?: string | undefined;
}

export interface BaseJuridica {
  areas: Partial<Record<Area, ConteudoArea>>;
  emVigor: Partial<Record<Area, string>>;
  versoes: VersaoBase[];
}

export const BASE_VAZIA: BaseJuridica = { areas: {}, emVigor: {}, versoes: [] };
export const CONTEUDO_VAZIO: ConteudoArea = { teses: [], provas: [], conferencia: [] };

export const LIMITES_BASE = { teses: 60, titulo: 200, quando: 2000, fundamento: 6000, itens: 120, item: 400, nota: 300, versoesPorArea: 40 } as const;

export class ErroBase extends Error {
  constructor(
    message: string,
    readonly codigo: 'desatualizada' | 'invalida' | 'inexistente' | 'decidida',
  ) {
    super(message);
    this.name = 'ErroBase';
  }
}

/** Lê o que está gravado aceitando dado ausente ou de formato antigo. */
export function lerBase(valor: unknown): BaseJuridica {
  const b = (valor ?? {}) as Partial<BaseJuridica>;
  return {
    areas: b.areas && typeof b.areas === 'object' ? b.areas : {},
    emVigor: b.emVigor && typeof b.emVigor === 'object' ? b.emVigor : {},
    versoes: Array.isArray(b.versoes) ? b.versoes : [],
  };
}

export const conteudoEmVigor = (b: BaseJuridica, area: Area): ConteudoArea => b.areas[area] ?? CONTEUDO_VAZIO;
export const idEmVigorArea = (b: BaseJuridica, area: Area) => b.emVigor[area] ?? '';
export const versoesDaArea = (b: BaseJuridica, area: Area) => b.versoes.filter((v) => v.area === area);
export const pendentesBase = (b: BaseJuridica, area?: Area) => b.versoes.filter((v) => v.situacao === 'proposta' && (!area || v.area === area));
export const baseDesatualizada = (b: BaseJuridica, v: VersaoBase) => v.situacao === 'proposta' && v.base !== idEmVigorArea(b, v.area);
export const areaVazia = (c: ConteudoArea) => !c.teses.length && !c.provas.length && !c.conferencia.length;

/** Tira espaços, linhas vazias e repetições (a ordem de quem escreveu fica). */
export function limparConteudo(c: ConteudoArea): ConteudoArea {
  const lista = (itens: string[]) => [...new Set(itens.map((i) => i.trim()).filter(Boolean))];
  return {
    teses: c.teses.map((t) => ({ id: t.id, titulo: t.titulo.trim(), quando: t.quando.trim(), fundamento: t.fundamento.trim() })).filter((t) => t.titulo || t.quando || t.fundamento),
    provas: lista(c.provas),
    conferencia: lista(c.conferencia),
  };
}

export function validarConteudo(c: ConteudoArea) {
  const semTitulo = c.teses.findIndex((t) => !t.titulo);
  if (semTitulo >= 0) throw new ErroBase(`A tese ${semTitulo + 1} está sem título.`, 'invalida');
  if (c.teses.length > LIMITES_BASE.teses || c.provas.length > LIMITES_BASE.itens || c.conferencia.length > LIMITES_BASE.itens) throw new ErroBase('Itens demais para uma área.', 'invalida');
}

/** Mantém propostas abertas e a versão em vigor; das outras, as mais recentes até o limite por área. */
function limitar(versoes: VersaoBase[], emVigor: BaseJuridica['emVigor']): VersaoBase[] {
  const porArea = new Map<string, number>();
  return versoes.filter((v) => {
    if (v.situacao === 'proposta' || emVigor[v.area] === v.id) return true;
    const n = (porArea.get(v.area) ?? 0) + 1;
    porArea.set(v.area, n);
    return n <= LIMITES_BASE.versoesPorArea;
  });
}

function aplicar(b: BaseJuridica, v: VersaoBase): BaseJuridica {
  return { ...b, areas: { ...b.areas, [v.area]: v.conteudo }, emVigor: { ...b.emVigor, [v.area]: v.id } };
}

export interface NovaVersaoBase {
  id: string;
  area: Area;
  em: string;
  autorId: string;
  autorNome: string;
  nota?: string | undefined;
  base: string;
  aprovar: boolean;
  conteudo: ConteudoArea;
}

export function registrarVersaoBase(b: BaseJuridica, n: NovaVersaoBase): BaseJuridica {
  const conteudo = limparConteudo(n.conteudo);
  validarConteudo(conteudo);
  if (n.aprovar && n.base !== idEmVigorArea(b, n.area)) throw new ErroBase('A base desta área mudou enquanto você editava. Abra a versão em vigor e refaça a alteração.', 'desatualizada');
  const versao: VersaoBase = {
    id: n.id,
    area: n.area,
    conteudo,
    situacao: n.aprovar ? 'aprovada' : 'proposta',
    em: n.em,
    autorId: n.autorId,
    autorNome: n.autorNome,
    nota: n.nota?.trim() || undefined,
    base: n.base,
    ...(n.aprovar ? { decididaPorId: n.autorId, decididaPorNome: n.autorNome, decididaEm: n.em } : {}),
  };
  const proxima = n.aprovar ? aplicar(b, versao) : b;
  return { ...proxima, versoes: limitar([versao, ...b.versoes], proxima.emVigor) };
}

export interface DecisaoBase {
  versaoId: string;
  decisao: 'aprovar' | 'recusar';
  porId: string;
  porNome: string;
  em: string;
  motivo?: string | undefined;
}

export function decidirVersaoBase(b: BaseJuridica, d: DecisaoBase): BaseJuridica {
  const v = b.versoes.find((x) => x.id === d.versaoId);
  if (!v) throw new ErroBase('Versão não encontrada.', 'inexistente');
  if (v.situacao !== 'proposta') throw new ErroBase('Esta versão já foi decidida.', 'decidida');
  if (d.decisao === 'aprovar' && baseDesatualizada(b, v)) throw new ErroBase('A proposta foi feita sobre uma versão que não está mais em vigor. Abra a proposta, revise e salve de novo.', 'desatualizada');
  const decidida: VersaoBase = { ...v, situacao: d.decisao === 'aprovar' ? 'aprovada' : 'recusada', decididaPorId: d.porId, decididaPorNome: d.porNome, decididaEm: d.em, motivo: d.motivo?.trim() || undefined };
  const proxima = d.decisao === 'aprovar' ? aplicar(b, decidida) : b;
  return { ...proxima, versoes: limitar(b.versoes.map((x) => (x.id === v.id ? decidida : x)), proxima.emVigor) };
}

/** Itens de lista ("- texto;") de uma seção de nível 1 do prompt, até a próxima seção de nível 1. */
function secao(texto: string, titulo: RegExp) {
  const linhas = texto.split(/\r?\n/);
  const inicio = linhas.findIndex((l) => titulo.test(l));
  if (inicio < 0) return [];
  const fim = linhas.findIndex((l, i) => i > inicio && /^# /.test(l));
  return linhas.slice(inicio + 1, fim < 0 ? undefined : fim);
}
const item = (l: string) => l.replace(/^-\s+/, '').replace(/[;.]\s*$/, '').trim();

/**
 * Ponto de partida de Civil / alimentos tirado do prompt que já existe: provas da seção "17. MELHORES PROVAS" e itens da
 * seção "29. AUDITORIA FINAL OBRIGATÓRIA" (com o grupo na frente). Nenhuma tese: o prompt traz a estrutura de uma tese,
 * não teses prontas. Fica como rascunho na tela; só vale depois de salvo e aprovado.
 */
export function pontoDePartidaCivil(texto: string): ConteudoArea {
  const provas = secao(texto, /^# 17\. MELHORES PROVAS/).filter((l) => /^-\s+/.test(l)).map(item);
  const conferencia: string[] = [];
  let grupo = '';
  for (const l of secao(texto, /^# 29\. AUDITORIA FINAL OBRIGATÓRIA/)) {
    if (/^## /.test(l)) grupo = l.replace(/^##\s+/, '').split(' — ')[0]!.trim();
    else if (/^-\s+/.test(l)) conferencia.push(grupo ? `${grupo}: ${item(l)}` : item(l));
  }
  return { teses: [], provas, conferencia };
}
