// Prazos, audiências, perícias e compromissos da agenda do ProJuris para o Assessor (A22, plano de 08/12/2026).
// Parte pura (sem rede nem banco). A leitura é a consulta geral da agenda (tarefa.calendario), só leitura, feita pelo
// monitor de 5 min a cada 30 min; o Painel lê a cópia gravada, nunca o ProJuris a cada atualização da tela.
//
// Campos: os de data e de conclusão são os mesmos da leitura de audiências da Anne (agenda.ts). Os do processo
// (`codigoProcesso`, `processo`, `numeroProcesso`) vêm do Swagger oficial e ainda não foram conferidos numa resposta
// real: sem eles a tarefa continua aparecendo, só sem o processo. Nada aqui marca prazo como fatal: o ProJuris não
// tem esse campo conferido, e "fatal" continua sendo só a marcação feita no MANAGER ADV.
import { itensDaResposta, meiaNoiteSaoPaulo } from './agenda';

const DIA_MS = 86400000;

export type CategoriaAgenda = 'prazo' | 'audiencia' | 'pericia' | 'compromisso' | 'tarefa';

export interface ItemAgendaPJ {
  codigo: number;
  categoria: CategoriaAgenda;
  /** Nome do tipo exatamente como está no ProJuris ("Prazo", "Audiência de instrução"...). */
  tipo: string;
  titulo: string;
  inicioMs: number;
  /** Sem hora conhecida (só o dia). */
  diaTodo: boolean;
  processo?: { codigo?: number; numero?: string };
}

/** Cópia gravada pelo monitor (ana_monitoramento, id ID_COPIA_ASSESSOR). */
export interface CopiaAssessorPJ {
  lidoEm: string;
  deMs: number;
  ateMs: number;
  itens: ItemAgendaPJ[];
  /** Itens lidos na resposta (com os concluídos e os sem data), para conferir a leitura. */
  lidos: number;
}

export const ID_COPIA_ASSESSOR = 'assessor-projuris-copia';
/** Janela lida: 7 dias para trás (prazo vencido e ainda aberto) e 45 dias para a frente. */
export const ASSESSOR_DIAS_ANTES = 7;
export const ASSESSOR_DIAS_DEPOIS = 45;
/** Acima disto a cópia é mostrada como antiga (o monitor lê a cada 30 min; um ciclo pode pular a vez). */
export const COPIA_ASSESSOR_ANTIGA_MS = 75 * 60000;

/** Corpo da consulta geral da agenda: tarefas e compromissos em aberto do período. */
export function corpoConsultaAssessor(inicioMs: number, fimMs: number) {
  return { dataInicio: inicioMs, dataFim: fimMs, flagSituacaoConcluida: false, tipoFiltroTarefaConsulta: 'TODOS' };
}

const numero = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : undefined);
const texto = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const sem = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

function categoriaDe(o: Record<string, unknown>, tipo: string, titulo: string): CategoriaAgenda {
  const classe = sem(texto(o['tarefaTipoClassificacao']));
  const t = sem(tipo);
  if (classe === 'audiencia' || /audiencia/.test(t)) return 'audiencia';
  if (/pericia/.test(t) || (!t && /pericia/.test(sem(titulo)))) return 'pericia';
  if (/prazo/.test(t)) return 'prazo';
  if (o['flagTarefaCompromisso'] === true || o['flagTarefaCompromisso'] === 'COMPROMISSO' || numero(o['dataInicioCompromisso']) !== undefined) return 'compromisso';
  return 'tarefa';
}

function processoDe(o: Record<string, unknown>): ItemAgendaPJ['processo'] {
  const p = o['processo'] && typeof o['processo'] === 'object' ? (o['processo'] as Record<string, unknown>) : undefined;
  const codigo = numero(o['codigoProcesso']) ?? numero(p?.['codigo']) ?? numero(p?.['chave']);
  const num = texto(o['numeroProcesso']) || texto(p?.['numeroProcesso']) || texto(p?.['numero']) || texto(p?.['valor']);
  const numeroCnj = /\d{7}-?\d{2}\.?\d{4}\.?\d\.?\d{2}\.?\d{4}/.test(num) ? num : '';
  if (codigo === undefined && !numeroCnj) return undefined;
  return { ...(codigo !== undefined ? { codigo } : {}), ...(numeroCnj ? { numero: numeroCnj } : {}) };
}

/** Lê uma tarefa ou compromisso em aberto; devolve undefined quando concluído, inativo ou sem data. */
export function itemAgendaDe(item: unknown): ItemAgendaPJ | undefined {
  if (!item || typeof item !== 'object') return undefined;
  const o = item as Record<string, unknown>;
  if (o['flagSituacaoConcluida'] === true || o['flagCompromissoConcluido'] === true || o['ativo'] === false) return undefined;
  const codigo = numero(o['codigoTarefaEvento']) ?? numero(o['codigoTarefa']);
  if (codigo === undefined) return undefined;
  const tipo = texto(o['nomeTarefaTipo']);
  const titulo = texto(o['titulo']) || tipo;
  const base = { codigo, categoria: categoriaDe(o, tipo, titulo), tipo, titulo };
  const processo = processoDe(o);
  const comProcesso = processo ? { processo } : {};
  // Compromisso (ou audiência lançada como evento): instante completo em ms, como na consulta de compromissos.
  const inicioEvento = numero(o['dataInicioCompromisso']);
  if (inicioEvento !== undefined) {
    const diaTodo = o['diaTodo'] === true;
    return { ...base, inicioMs: diaTodo ? meiaNoiteSaoPaulo(inicioEvento) : inicioEvento, diaTodo, ...comProcesso };
  }
  const data = numero(o['dataLimite']);
  if (data === undefined) return undefined;
  const hora = typeof o['horaLimite'] === 'number' && Number.isFinite(o['horaLimite']) ? o['horaLimite'] : undefined;
  const inicio = hora !== undefined && hora > 1e11 ? hora : hora !== undefined && hora > 0 && hora < DIA_MS ? meiaNoiteSaoPaulo(data) + hora : data;
  const diaTodo = o['diaTodo'] === true || meiaNoiteSaoPaulo(inicio) === inicio;
  return { ...base, inicioMs: diaTodo ? meiaNoiteSaoPaulo(inicio) : inicio, diaTodo, ...comProcesso };
}

/** Itens em aberto da resposta, sem repetição de código, em ordem de data. */
export function itensAgendaDaResposta(raw: unknown): { itens: ItemAgendaPJ[]; lidos: number } {
  const brutos = itensDaResposta(raw);
  const porCodigo = new Map<number, ItemAgendaPJ>();
  for (const b of brutos) {
    const i = itemAgendaDe(b);
    if (i && !porCodigo.has(i.codigo)) porCodigo.set(i.codigo, i);
  }
  return { itens: [...porCodigo.values()].sort((a, b) => a.inicioMs - b.inicioMs || a.codigo - b.codigo), lidos: brutos.length };
}

const CATEGORIAS: readonly CategoriaAgenda[] = ['prazo', 'audiencia', 'pericia', 'compromisso', 'tarefa'];

/** Confere a cópia lida do banco; formato inesperado vale como sem cópia (nunca mostra dado pela metade). */
export function lerCopiaAssessor(estado: unknown): CopiaAssessorPJ | undefined {
  if (!estado || typeof estado !== 'object') return undefined;
  const e = estado as Record<string, unknown>;
  if (typeof e['lidoEm'] !== 'string' || !Number.isFinite(Date.parse(e['lidoEm'])) || !Array.isArray(e['itens'])) return undefined;
  const deMs = numero(e['deMs']), ateMs = numero(e['ateMs']);
  if (deMs === undefined || ateMs === undefined) return undefined;
  const itens: ItemAgendaPJ[] = [];
  for (const x of e['itens']) {
    if (!x || typeof x !== 'object') return undefined;
    const i = x as Record<string, unknown>;
    const codigo = numero(i['codigo']), inicioMs = numero(i['inicioMs']);
    if (codigo === undefined || inicioMs === undefined || !CATEGORIAS.includes(i['categoria'] as CategoriaAgenda)) return undefined;
    const p = i['processo'] && typeof i['processo'] === 'object' ? (i['processo'] as Record<string, unknown>) : undefined;
    const pc = numero(p?.['codigo']), pn = texto(p?.['numero']);
    itens.push({
      codigo, inicioMs, categoria: i['categoria'] as CategoriaAgenda, tipo: texto(i['tipo']), titulo: texto(i['titulo']), diaTodo: i['diaTodo'] === true,
      ...(pc !== undefined || pn ? { processo: { ...(pc !== undefined ? { codigo: pc } : {}), ...(pn ? { numero: pn } : {}) } } : {}),
    });
  }
  return { lidoEm: e['lidoEm'], deMs, ateMs, itens, lidos: numero(e['lidos']) ?? itens.length };
}

/** Período de leitura a partir de agora (início do dia de 7 dias atrás até o fim do dia daqui a 45 dias). */
export function periodoAssessor(agora: Date): { deMs: number; ateMs: number } {
  const hoje = meiaNoiteSaoPaulo(agora.getTime());
  return { deMs: hoje - ASSESSOR_DIAS_ANTES * DIA_MS, ateMs: hoje + (ASSESSOR_DIAS_DEPOIS + 1) * DIA_MS - 1 };
}

/** Dia (AAAA-MM-DD, São Paulo) de um instante. */
export function diaSaoPaulo(ms: number): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
}

/** Hora (HH:MM, São Paulo) de um item com hora; vazio para o de dia inteiro. */
export function horaSaoPaulo(i: Pick<ItemAgendaPJ, 'inicioMs' | 'diaTodo'>): string {
  if (i.diaTodo) return '';
  return new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' }).format(new Date(i.inicioMs));
}

