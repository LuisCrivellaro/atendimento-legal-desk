// Agenda do ProJuris — parte pura (sem rede nem banco): normalização, sobreposição e montagem de corpos.
// Os campos seguem a documentação oficial (docs.projurisadv.com.br): datas em milissegundos (epoch).

export interface CompromissoPJ {
  codigo: number;
  titulo: string;
  inicioMs: number;
  fimMs: number;
  concluido: boolean;
  codigoExterno?: string | undefined;
  /** Descrição do compromisso (campo `descricaoTarefa`, o mesmo usado na criação), quando vier na consulta. */
  descricao?: string | undefined;
  /** Compromisso de dia inteiro (campo `diaTodo` da consulta, Swagger oficial). */
  diaTodo?: boolean | undefined;
}

/** Verdadeiro quando os intervalos [aIni,aFim) e [bIni,bFim) se cruzam. */
export function sobrepoe(aIni: number, aFim: number, bIni: number, bFim: number): boolean {
  return aIni < bFim && bIni < aFim;
}

/** Tempo mínimo que um compromisso ocupa na agenda: o de uma consulta (30 min). */
export const OCUPACAO_MINIMA_MS = 30 * 60000;
const DIA_MS = 86400000;

/**
 * Período que o compromisso tira da agenda (07/12/2026). Antes, um compromisso sem hora de fim (fim = início) não
 * cruzava com nenhum horário que começasse na mesma hora, e o de dia inteiro (meia-noite a meia-noite) não ocupava
 * nada: a Anne oferecia exatamente esses horários. Agora o de dia inteiro ocupa os dias inteiros (São Paulo) e
 * qualquer outro ocupa pelo menos 30 minutos a partir do início.
 */
export function intervaloOcupado(c: { inicioMs: number; fimMs: number; diaTodo?: boolean | undefined }): { inicioMs: number; fimMs: number } {
  if (c.diaTodo) {
    const inicio = meiaNoiteSaoPaulo(c.inicioMs);
    // Fim exatamente à meia-noite já é o fim do dia anterior; senão, o dia do fim inteiro.
    const ultimo = Math.max(c.inicioMs, c.fimMs > c.inicioMs && meiaNoiteSaoPaulo(c.fimMs) === c.fimMs ? c.fimMs - 1 : c.fimMs);
    return { inicioMs: inicio, fimMs: meiaNoiteSaoPaulo(ultimo) + DIA_MS };
  }
  return { inicioMs: c.inicioMs, fimMs: Math.max(c.fimMs, c.inicioMs + OCUPACAO_MINIMA_MS) };
}

function numero(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : undefined;
}

/** Lê um item de tarefaConsultaWs da consulta de compromissos; devolve undefined quando incompleto. */
export function compromissoDe(item: unknown): CompromissoPJ | undefined {
  if (!item || typeof item !== 'object') return undefined;
  const o = item as Record<string, unknown>;
  const codigo = numero(o['codigoTarefaEvento']) ?? numero(o['codigoTarefa']);
  // Confirmado contra a API real (04/11/2026): dataInicioCompromisso/dataFimCompromisso já são o instante
  // completo em ms (horaInicioCompromisso repete o mesmo valor); nunca somar os campos.
  const inicioMs = numero(o['dataInicioCompromisso']);
  const fimMs = numero(o['dataFimCompromisso']) ?? inicioMs;
  if (codigo === undefined || inicioMs === undefined) return undefined;
  return {
    codigo,
    titulo: typeof o['titulo'] === 'string' ? o['titulo'] : '',
    inicioMs,
    fimMs: fimMs ?? inicioMs,
    concluido: o['flagCompromissoConcluido'] === true || o['flagSituacaoConcluida'] === true,
    codigoExterno: typeof o['codigoExterno'] === 'string' && o['codigoExterno'] ? o['codigoExterno'] : undefined,
    ...(typeof o['descricaoTarefa'] === 'string' && o['descricaoTarefa'] ? { descricao: o['descricaoTarefa'] } : {}),
    ...(o['diaTodo'] === true ? { diaTodo: true } : {}),
  };
}

/** Extrai a lista plana de compromissos da resposta agrupada da consulta de compromissos. */
export function compromissosDaResposta(raw: unknown): CompromissoPJ[] {
  return itensDaResposta(raw).map(compromissoDe).filter((c): c is CompromissoPJ => !!c);
}

/**
 * Leitura conferida da consulta de compromissos (11/12/2026). Formato conhecido: corpo vazio ou {} (nenhum
 * compromisso), objeto com `tarefasAgrupadasDataTipoWs` (lista ou null) ou objeto com `tarefaConsultaWs`. Até
 * 11/12/2026 qualquer outro formato (texto, lista solta, objeto de erro) virava agenda vazia e todos os horários
 * pareciam livres, na oferta e na releitura antes de gravar. Agora devolve `formato: false`, e quem lê trata como
 * falha. `ilegiveis`: itens que não viraram compromisso (sem código ou sem data).
 */
export function lerRespostaCompromissos(raw: unknown): { formato: boolean; compromissos: CompromissoPJ[]; itens: number; ilegiveis: number } {
  const vazia = raw === null || raw === undefined || (typeof raw === 'object' && !Array.isArray(raw) && Object.keys(raw as object).length === 0);
  const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : undefined;
  const grupos = r?.['tarefasAgrupadasDataTipoWs'];
  const formato = vazia || (!!r && ((('tarefasAgrupadasDataTipoWs' in r) && (grupos === null || Array.isArray(grupos))) || 'tarefaConsultaWs' in r));
  if (!formato) return { formato: false, compromissos: [], itens: 0, ilegiveis: 0 };
  const itens = itensDaResposta(raw);
  const compromissos = itens.map(compromissoDe).filter((c): c is CompromissoPJ => !!c);
  return { formato: true, compromissos, itens: itens.length, ilegiveis: itens.length - compromissos.length };
}

/** Corpo da consulta de compromissos entre dois instantes (ms).
 *  Confirmado contra a API real (04/11/2026): o filtro de período é dataInicio/dataFim;
 *  dataTarefaInicio/dataTarefaFim existe na especificação mas devolve lista vazia. */
export function corpoConsultaCompromissos(inicioMs: number, fimMs: number) {
  return {
    dataInicio: inicioMs,
    dataFim: fimMs,
    flagCompromisso: true,
    flagCompromissoConcluido: false,
  };
}

/**
 * Audiências da agenda do ProJuris (07/12/2026). No ProJuris a audiência é uma TAREFA cujo tipo tem a classificação
 * AUDIENCIA (`tarefaTipoClassificacao`, enum TAREFA|AUDIENCIA do Swagger oficial); não vem na consulta de
 * compromissos, então a Anne oferecia horários em cima de audiências. Campos do Swagger oficial, ainda não conferidos
 * numa resposta real: `dataLimite`/`horaLimite` (ms), `flagSituacaoConcluida`, `diaTodo`.
 */
export interface AudienciaPJ {
  codigo: number;
  inicioMs: number;
  fimMs: number;
  /** Sem hora conhecida: ocupa o dia inteiro (São Paulo). */
  diaTodo: boolean;
}

/** Tempo que uma audiência com hora tira da agenda quando a consulta não traz o fim. */
export const DURACAO_AUDIENCIA_MS = 60 * 60000;

/** Corpo da consulta geral da agenda (tarefa.calendario) pedindo só audiências em aberto do período. */
export function corpoConsultaAudiencias(inicioMs: number, fimMs: number) {
  return {
    dataInicio: inicioMs,
    dataFim: fimMs,
    filtroTarefaCompromisso: 'TAREFA',
    flagClassificacaoAudiencia: true,
    flagSituacaoConcluida: false,
    tipoFiltroTarefaConsulta: 'TODOS',
  };
}

const ehAudiencia = (o: Record<string, unknown>) => {
  const classe = typeof o['tarefaTipoClassificacao'] === 'string' ? o['tarefaTipoClassificacao'].normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase() : '';
  return classe === 'AUDIENCIA' || typeof o['nomeTarefaTipo'] === 'string' && /audi[eê]ncia/i.test(o['nomeTarefaTipo']);
};

/** Lê uma audiência em aberto; devolve undefined quando não é audiência, está concluída ou não tem data. */
export function audienciaDe(item: unknown): AudienciaPJ | undefined {
  if (!item || typeof item !== 'object') return undefined;
  const o = item as Record<string, unknown>;
  if (!ehAudiencia(o) || o['flagSituacaoConcluida'] === true || o['flagCompromissoConcluido'] === true || o['ativo'] === false) return undefined;
  const codigo = numero(o['codigoTarefaEvento']) ?? numero(o['codigoTarefa']);
  if (codigo === undefined) return undefined;
  // Audiência lançada como evento: mesmos campos (instante completo) dos compromissos.
  const inicioEvento = numero(o['dataInicioCompromisso']);
  if (inicioEvento !== undefined) {
    const fimEvento = numero(o['dataFimCompromisso']);
    return { codigo, inicioMs: inicioEvento, fimMs: fimEvento && fimEvento > inicioEvento ? fimEvento : inicioEvento + DURACAO_AUDIENCIA_MS, diaTodo: o['diaTodo'] === true };
  }
  const data = numero(o['dataLimite']);
  if (data === undefined) return undefined;
  const horaCampo = typeof o['horaLimite'] === 'number' && Number.isFinite(o['horaLimite']) ? o['horaLimite'] : undefined;
  // horaLimite pode ser o instante completo (como horaInicioCompromisso) ou os milissegundos do dia.
  const inicio = horaCampo !== undefined && horaCampo > 1e11 ? horaCampo
    : horaCampo !== undefined && horaCampo > 0 && horaCampo < DIA_MS ? meiaNoiteSaoPaulo(data) + horaCampo
    : data;
  // Sem hora (meia-noite) ou marcada como dia inteiro: a Dra. pode estar em audiência o dia todo.
  if (o['diaTodo'] === true || meiaNoiteSaoPaulo(inicio) === inicio) return { codigo, inicioMs: meiaNoiteSaoPaulo(inicio), fimMs: meiaNoiteSaoPaulo(inicio) + DIA_MS, diaTodo: true };
  return { codigo, inicioMs: inicio, fimMs: inicio + DURACAO_AUDIENCIA_MS, diaTodo: false };
}

/** Itens da resposta agrupada da agenda (mesmo envelope da consulta de compromissos). */
export function itensDaResposta(raw: unknown): unknown[] {
  if (!raw || typeof raw !== 'object') return [];
  const grupos = (raw as Record<string, unknown>)['tarefasAgrupadasDataTipoWs'];
  const lista = Array.isArray(grupos) ? grupos : [raw];
  const saida: unknown[] = [];
  for (const g of lista) {
    const itens = g && typeof g === 'object' ? (g as Record<string, unknown>)['tarefaConsultaWs'] : undefined;
    saida.push(...(Array.isArray(itens) ? itens : itens ? [itens] : []));
  }
  return saida;
}

/** Audiências em aberto da resposta da consulta geral da agenda, com a contagem de itens lidos (para o log). */
export function audienciasDaResposta(raw: unknown): { audiencias: AudienciaPJ[]; itens: number } {
  const itens = itensDaResposta(raw);
  return { audiencias: itens.map(audienciaDe).filter((a): a is AudienciaPJ => !!a), itens: itens.length };
}

/** Tipo de compromisso das consultas criadas pela Anne: "Atendimento inicial" (escolha da Dra. em 04/11/2026). */
export const TIPO_COMPROMISSO_CONSULTA = 6683563;

/** Responsável padrão dos compromissos criados pela integração: Dra. Carolina (confirmado em compromisso real). */
export const RESPONSAVEL_PADRAO = { chave: 176189, valor: 'CAROLINA RIBEIRO ALVES DOS SANTOS ' };

/** Meia-noite do dia em São Paulo (ms UTC) — campo dataBase exigido pela API de criação. */
export function meiaNoiteSaoPaulo(ms: number): number {
  const partes = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
  const [a, m, d] = partes.split('-').map(Number);
  if (a === undefined || m === undefined || d === undefined) throw new Error('Data inválida.');
  return Date.UTC(a, m - 1, d, 3); // sem horário de verão no Brasil: meia-noite SP = 03:00 UTC
}

/** Corpo de criação (json_TarefaWs) no formato comprovado contra a API real em 04/11/2026:
 *  dataHoraInicio/dataHoraFim + dataBase (meia-noite SP) + responsável com chave e valor;
 *  sem tipoEvento e sem dataConclusao (a API recusa com 500 quando o formato diverge).
 *  codigoExterno garante idempotência: prefixo fixo do Manager ADV. */
export function corpoCriacaoCompromisso(d: {
  titulo: string;
  inicioMs: number;
  fimMs: number;
  codigoExterno: string;
  descricao?: string;
  responsavel?: { chave: number; valor: string };
  codigoTarefaTipo?: number;
}) {
  return {
    compromisso: true,
    codigoExterno: d.codigoExterno,
    tarefaCompromissoEventoWs: {
      titulo: d.titulo,
      descricaoTarefa: d.descricao ?? '',
      tipoTarefa: { chave: d.codigoTarefaTipo ?? TIPO_COMPROMISSO_CONSULTA, valor: 'Atendimento inicial' },
      usuariosResponsaveis: [d.responsavel ?? RESPONSAVEL_PADRAO],
      dataHoraInicio: d.inicioMs,
      dataHoraFim: d.fimMs,
      dataBase: meiaNoiteSaoPaulo(d.inicioMs),
      concluido: false,
      privado: false,
      tarefaPrivada: false,
      kanban: false,
      notificaClienteCriacao: false,
      notificaResponsavelCriacao: false,
      notificaTerceirosCriacao: false,
      notificaClienteConclusao: false,
      notificaResponsavelConclusao: false,
      notificaTerceirosConclusao: false,
    },
  };
}

/** Prefixo dos códigos externos criados pelo Manager ADV — nunca colide com lançamentos manuais. */
export const PREFIXO_EXTERNO_MANAGER = 'manageradv:';

export function codigoExternoConsulta(casoId: string, inicioMs: number): string {
  return `${PREFIXO_EXTERNO_MANAGER}consulta:${casoId}:${inicioMs}`;
}

/** Extrai o objeto do compromisso (json_TarefaCompromissoEventoWs) do DTO completo de leitura. */
export function eventoDeDto(raw: unknown): Record<string, unknown> | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const e = (raw as Record<string, unknown>)['tarefaCompromissoEventoWs'];
  return e && typeof e === 'object' && !Array.isArray(e) ? (e as Record<string, unknown>) : undefined;
}

/** Corpo da alteração (PUT tarefa-compromisso): o objeto do compromisso DIRETO, sem o envelope da criação.
 *  Formato confirmado contra a API real em 04/11/2026 (com envelope a API responde 500).
 *  Parte sempre do DTO recém-lido: campos não alterados são preservados. */
export function corpoAlteracaoCompromisso(dto: unknown, alteracoes: { inicioMs?: number; fimMs?: number; descricao?: string }): Record<string, unknown> {
  const evento = eventoDeDto(dto);
  if (!evento) throw new Error('Leitura do compromisso incompleta; alteração não montada.');
  const inicioMs = alteracoes.inicioMs ?? (evento['dataHoraInicio'] as number);
  return {
    ...evento,
    ...(alteracoes.inicioMs !== undefined ? { dataHoraInicio: alteracoes.inicioMs } : {}),
    ...(alteracoes.fimMs !== undefined ? { dataHoraFim: alteracoes.fimMs } : {}),
    ...(alteracoes.inicioMs !== undefined || alteracoes.fimMs !== undefined ? { dataBase: meiaNoiteSaoPaulo(inicioMs) } : {}),
    ...(alteracoes.descricao !== undefined ? { descricaoTarefa: alteracoes.descricao } : {}),
  };
}
