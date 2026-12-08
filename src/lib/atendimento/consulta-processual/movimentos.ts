/**
 * Consulta processual da Anne (30/11/2026), camadas 3 e 4: leitura e validação das movimentações. Puro e testável.
 *
 * Nenhum texto do ProJuris vai ao cliente. Cada movimentação é classificada por um catálogo fechado:
 * - simples: ato processual comum que pode ser contado em linguagem simples com uma frase fixa;
 * - ruído: registro administrativo sem informação para o cliente (pulado ao escolher a última movimentação relevante);
 * - evento: audiência ou perícia (marcada, cancelada, realizada);
 * - complexa: decisão, sentença, despacho, intimação, recurso, acordo, valores ou qualquer coisa fora do catálogo.
 *   Só a existência e a data vão ao cliente; a explicação fica com o advogado responsável.
 * Na dúvida a classificação é "complexa": é preferível encaminhar a explicar errado.
 */
import { dataLegivel, type AndamentoPJ } from '../../projuris/processos';
import { tipoEventoProcessual, type TipoEvento } from '../acompanhamento';
import { cancelamentoDoMovimento, redesignacaoDoMovimento } from '../eventos-processuais';

const FUSO = 'America/Sao_Paulo';
const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export type CategoriaMovimento = 'simples' | 'ruido' | 'evento' | 'complexa';
export type AcaoEvento = 'designada' | 'cancelada' | 'realizada' | 'alterada_sem_data';

export interface Classificacao {
  categoria: CategoriaMovimento;
  /** "ocorreu em X, quando ___" (oração fixa do catálogo). */
  frase?: string | undefined;
  /** "referente ___" (já com a preposição contraída: "à juntada…", "ao envio…", "a uma sentença"). */
  resumo?: string | undefined;
  /** "houve ___ no seu processo" (complexa). */
  rotulo?: string | undefined;
  /** Situação que a movimentação sustenta quando ela é a mais recente de todas. */
  situacao?: string | undefined;
  evento?: { tipo: TipoEvento; acao: AcaoEvento; data?: string | undefined; hora?: string | undefined; modalidade?: string | undefined } | undefined;
}

export interface MovimentoValidado {
  codigo: number;
  /** AAAA-MM-DD (Brasília). */
  dia: string;
  /** dd/mm/aaaa. */
  data: string;
  /** HH:MM para ordenar; vazio quando o registro não tem hora. */
  hora: string;
  tipo?: string | undefined;
  descricao: string;
  classificacao: Classificacao;
}

// ---------- Catálogo ----------
const COMPLEXA = (rotulo: string): Classificacao => ({ categoria: 'complexa', rotulo, resumo: `a ${rotulo}` });
const SIMPLES = (frase: string, resumo: string, situacao?: string): Classificacao => ({ categoria: 'simples', frase, resumo, ...(situacao ? { situacao } : {}) });
const RUIDO: Classificacao = { categoria: 'ruido' };

const NOVA_MOVIMENTACAO = 'uma nova movimentação';
/** Termos que exigem leitura jurídica (decisão, valores, recurso, encerramento…): nunca explicados pela Anne. */
const TERMOS_COMPLEXOS: [RegExp, string][] = [
  [/\bsentenc|\bsentenciad/, 'uma sentença'],
  [/\bacordao\b/, 'um acórdão (decisão do tribunal)'],
  [/\bdecisao\b|\bdecisoes\b|\bdecido\b|\bdefiro\b|\bindefiro\b|\bdeferid|\bindeferid|\bhomolog|\btutela\b|\bliminar\b|\bjulg(?:o|ad|ament)/, 'uma decisão'],
  [/\bdespacho\b|\bdespachad/, 'um despacho do juiz'],
  [/\bintimac|\bintimad|\bintime-se/, 'uma intimação'],
  [/\bpublicad|\bpublicacao\b|\bdisponibilizad|\bdiario (?:oficial|da justica|eletronico)|\bdje\b|\bdejt\b/, 'uma publicação oficial'],
  [/\barquiv|\bbaixa\b|\btransit(?:o|ou) em julgado|\bextin(?:cao|to|ta)\b|\bacordo\b|\balvara|\bpenhora|\bbloqueio|\bsuspens|\bsobrest|\brecurs|\bapelac|\bagravo|\bembargos|\bcalculo|\bpagamento|\bdeposito|\bliquidac|\bexecuc|\bcumprimento de sentenca|\blaudo|\bcontestac|\bimpugnac|\breplica\b|\bcondenac|\bprecatorio|\brpv\b|\bperit[oa]\b|\bquesito|\bhonorari|\bato ordinatorio|\bmulta\b|\bcustas\b|\bvalor/, NOVA_MOVIMENTACAO],
];

const PALAVRA_EVENTO = /\baudiencia|\bpericia\b|\bpericial\b/;
const DESIGNACAO = /\b(?:designad[ao]s?|designo|designa-se|marcad[ao]s?|agendad[ao]s?|redesignad[ao]s?|redesigno|remarcad[ao]s?|reagendad[ao]s?|incluid[ao] em pauta|pautad[ao])\b/;
const SEM_DATA = /\b(?:adiad[ao]|suspens[ao]|sem data|data a (?:definir|designar)|aguardando (?:designacao|data))\b/;
const REALIZADA = /\brealizad[ao]\b|\brealizou-se\b|\btermo de audiencia\b|\bata de audiencia\b|\blaudo\b|\besclarecimentos? (?:do )?perit/;

/** Única data dd/mm/aaaa e única hora escritas no registro; mais de uma = não dá para afirmar qual vale. */
export function dataHoraUnicas(texto: string): { data?: string; hora?: string } {
  const datas = [...new Set([...texto.matchAll(/\b(\d{2})\/(\d{2})\/(\d{4})\b/g)].map(m => `${m[1]}/${m[2]}/${m[3]}`))];
  const horas = new Set<string>();
  for (const m of texto.matchAll(/(?:^|[\s,;(])(?:as|às|a partir das|horas?:?)\s*(\d{1,2})(?::|h)(\d{2})?(?!\d)/gi)) if (Number(m[1]) < 24) horas.add(`${Number(m[1])}h${m[2] && m[2] !== '00' ? m[2] : ''}`);
  for (const m of texto.matchAll(/\b(\d{1,2}):(\d{2})\b/g)) if (Number(m[1]) < 24) horas.add(`${Number(m[1])}h${m[2] !== '00' ? m[2] : ''}`);
  const hora = horas.size === 1 ? [...horas][0] : undefined;
  return { ...(datas.length === 1 ? { data: datas[0]! } : {}), ...(hora ? { hora } : {}) };
}

/** Modalidade só quando escrita sem ambiguidade. */
export function modalidadeEscrita(texto: string): string | undefined {
  const t = fold(texto).replace(/telepresencial/g, 'videoconferencia');
  if (/\bhibrid|semi-?presencial/.test(t)) return undefined;
  const virtual = /videoconfer|\bvirtual\b|\bonline\b|\bon-line\b|por video|\bzoom\b|\bteams\b|google meet|plataforma digital/.test(t);
  const presencial = /\bpresencial\b/.test(t);
  if (virtual && !presencial) return 'Por videoconferência';
  if (presencial && !virtual) return 'Presencial';
  return undefined;
}

/** Classificação conservadora de uma movimentação (descrição + tipo). */
export function classificarMovimento(a: Pick<AndamentoPJ, 'descricao' | 'tipo'>): Classificacao {
  const descricao = a.descricao ?? '';
  const corpo = fold(descricao).replace(/\s+/g, ' ').trim().slice(0, 400);
  const inicio = corpo.slice(0, 120);
  const tipo = fold(a.tipo ?? '');

  // 1) Audiência ou perícia marcada, cancelada ou realizada.
  const evento = PALAVRA_EVENTO.test(corpo) ? tipoEventoProcessual(corpo) : undefined;
  if (evento) {
    const nome = evento === 'audiencia' ? 'audiência' : 'perícia';
    // A21: "torno sem efeito… redesigno para" é remarcação, não cancelamento (segue para a regra da designação).
    if (cancelamentoDoMovimento(corpo) && !redesignacaoDoMovimento(corpo)) return { categoria: 'evento', frase: `foi registrado o cancelamento de uma ${nome}`, resumo: `ao cancelamento de uma ${nome}`, evento: { tipo: evento, acao: 'cancelada' } };
    if (REALIZADA.test(corpo)) return { ...COMPLEXA(evento === 'audiencia' ? 'o registro de uma audiência realizada' : 'o registro do resultado de uma perícia'), evento: { tipo: evento, acao: 'realizada' } };
    if (DESIGNACAO.test(corpo)) {
      const { data, hora } = dataHoraUnicas(descricao);
      if (!data || SEM_DATA.test(corpo)) return { ...COMPLEXA(`uma movimentação sobre a ${nome}`), evento: { tipo: evento, acao: 'alterada_sem_data' } };
      return { categoria: 'evento', frase: `foi marcada uma ${nome} no processo`, resumo: `à marcação de uma ${nome}`, evento: { tipo: evento, acao: 'designada', data, ...(hora ? { hora } : {}), ...(modalidadeEscrita(descricao) ? { modalidade: modalidadeEscrita(descricao) } : {}) } };
    }
    if (SEM_DATA.test(corpo)) return { ...COMPLEXA(`uma movimentação sobre a ${nome}`), evento: { tipo: evento, acao: 'alterada_sem_data' } };
  }

  // 2) Atos de trâmite que têm frase fixa e segura (antes dos termos complexos: "Conclusos para sentença" não é sentença).
  if (/^(?:autos )?conclus|^concluso|^faco (?:os autos )?conclus/.test(inicio) || /^conclus/.test(tipo)) return SIMPLES('o processo foi encaminhado ao juiz para análise', 'ao envio do processo ao juiz para análise', 'o processo aguarda a decisão do juiz');
  if (/^distribu/.test(inicio) || /^distribu/.test(tipo)) return SIMPLES('o processo foi distribuído, ou seja, registrado oficialmente na Justiça', 'à distribuição (registro oficial) do processo');

  // 3) Qualquer termo que exige leitura jurídica.
  for (const [re, rotulo] of TERMOS_COMPLEXOS) if (re.test(corpo) || re.test(tipo)) return COMPLEXA(rotulo);

  // 4) Catálogo de atos simples.
  if (/^juntad[ao]/.test(inicio)) {
    if (/^juntad[ao] (?:de )?(?:aviso de recebimento|ar\b|a\.r\.|mandado|carta)/.test(inicio)) return RUIDO;
    if (/peticao/.test(inicio)) return SIMPLES('foi juntada (anexada) uma nova petição', 'à juntada (anexação) de uma nova petição');
    return SIMPLES('foi juntado (anexado) um novo documento ao processo', 'à juntada (anexação) de um novo documento');
  }
  if (/^expedi(?:cao|do|da|r)|^expedid/.test(inicio)) {
    if (/citac/.test(inicio)) return SIMPLES('foi expedida uma carta de citação no processo', 'à expedição de uma carta de citação');
    if (/oficio/.test(inicio)) return SIMPLES('foi expedido um ofício (comunicação oficial do juízo)', 'à expedição de um ofício');
    if (/notificac/.test(inicio)) return SIMPLES('foi expedida uma notificação no processo', 'à expedição de uma notificação');
    return RUIDO;
  }
  if (/^(?:remessa|remetid|recebid|recebimento|redistribu)/.test(inicio)) {
    return /instancia superior|tribunal|\btrt\b|\btj\b|\btrf\b|\bstj\b|\bstf\b|\btst\b|turma recursal/.test(corpo) ? COMPLEXA(NOVA_MOVIMENTACAO) : RUIDO;
  }
  if (/^(?:decorrid|certid|retific|alterad[ao] (?:a |o )?(?:classe|parte|assunto|polo)|evoluid|mudanca de classe|processo (?:migrado|importado|reativado)|registrad|cadastr|atualizad|vista ao|carga|devolvid)/.test(inicio)) return RUIDO;

  // 5) Fora do catálogo: não dá para explicar com segurança.
  return COMPLEXA(NOVA_MOVIMENTACAO);
}

// ---------- Validação ----------
function partesSP(ms: number) {
  return Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: FUSO, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(ms)).map(x => [x.type, x.value]));
}
export function diaSP(ms: number): string {
  const p = partesSP(ms);
  return `${p['year']}-${p['month']}-${p['day']}`;
}
function horaDoRegistro(a: Pick<AndamentoPJ, 'data' | 'hora'>): string {
  const h = /^(\d{1,2}):(\d{2})/.exec(a.hora ?? '');
  if (h) return `${h[1]!.padStart(2, '0')}:${h[2]}`;
  const v = a.data ?? '';
  if (!v || /^\d{4}-\d{2}-\d{2}$/.test(v)) return '';
  const t = /^\d+$/.test(v) ? Number(v) : Date.parse(v);
  if (!Number.isFinite(t)) return '';
  const p = partesSP(t);
  return `${p['hour']}:${p['minute']}`;
}
const chave = (m: Pick<MovimentoValidado, 'dia' | 'hora' | 'codigo'>) => `${m.dia}T${m.hora || '00:00'}#${String(m.codigo).padStart(15, '0')}`;
/** Positivo quando `a` é mais recente que `b`. */
export function compararMovimentos(a: Pick<MovimentoValidado, 'dia' | 'hora' | 'codigo'>, b: Pick<MovimentoValidado, 'dia' | 'hora' | 'codigo'>) {
  return chave(a).localeCompare(chave(b));
}

/**
 * Movimentações públicas (privado = false explícito), com data válida, da mais recente para a mais antiga.
 * Data futura (mais de um dia à frente) é dado inconsistente: nada é divulgado.
 */
export function validarMovimentos(andamentos: AndamentoPJ[], agora: Date): { ok: true; lista: MovimentoValidado[] } | { ok: false; motivo: string } {
  const amanha = diaSP(agora.getTime() + 86400000);
  const unicos = new Map<number, MovimentoValidado>();
  for (const a of andamentos) {
    if (!a || a.privado !== false || !Number.isSafeInteger(a.codigo) || a.codigo <= 0 || typeof a.descricao !== 'string' || !a.descricao.trim()) continue;
    const data = dataLegivel(a.data);
    if (!data) continue;
    const dia = `${data.slice(6, 10)}-${data.slice(3, 5)}-${data.slice(0, 2)}`;
    if (dia > amanha) return { ok: false, motivo: 'movimentacao_com_data_futura' };
    unicos.set(a.codigo, { codigo: a.codigo, dia, data, hora: horaDoRegistro(a), ...(a.tipo ? { tipo: a.tipo } : {}), descricao: a.descricao.trim(), classificacao: classificarMovimento(a) });
  }
  return { ok: true, lista: [...unicos.values()].sort((x, y) => compararMovimentos(y, x)) };
}

// ---------- Audiências e perícias futuras ----------
export interface EventoConfirmado { tipo: TipoEvento; data: string; hora?: string | undefined; modalidade?: string | undefined; instante: number; movimento: number }

/** "10/12/2026" + "14h30" → instante (Brasília, sem horário de verão). Sem hora, o fim do dia. */
export function instanteDe(data: string, hora?: string): number | undefined {
  const d = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(data);
  if (!d) return undefined;
  const h = /^(\d{1,2})h(\d{2})?$/.exec(hora ?? '');
  const t = Date.parse(`${d[3]}-${d[2]}-${d[1]}T${h ? `${String(Number(h[1])).padStart(2, '0')}:${h[2] ?? '00'}` : '23:59'}:00-03:00`);
  return Number.isFinite(t) && diaSP(t) === `${d[3]}-${d[2]}-${d[1]}` ? t : undefined;
}

/**
 * Audiência/perícia futura confirmada: a marcação mais recente de cada tipo, sem cancelamento, realização ou
 * alteração sem data registrados depois dela. Redesignação com nova data substitui a anterior. `incerto` quando a
 * situação do evento não pode ser afirmada (alteração sem data, data anterior ao próprio registro, data impossível).
 */
export function eventosFuturos(lista: MovimentoValidado[], agora: Date, janelaIncertoDias = 180): { eventos: EventoConfirmado[]; incerto: boolean; movimentoIncerto?: MovimentoValidado | undefined } {
  const asc = [...lista].sort(compararMovimentos);
  const eventos: EventoConfirmado[] = [];
  let movimentoIncerto: MovimentoValidado | undefined;
  for (const tipo of ['audiencia', 'pericia'] as const) {
    let atual: EventoConfirmado | 'incerto' | undefined;
    let ultimo: MovimentoValidado | undefined;
    for (const m of asc) {
      const e = m.classificacao.evento;
      if (!e || e.tipo !== tipo) continue;
      ultimo = m;
      if (e.acao === 'cancelada' || e.acao === 'realizada') { atual = undefined; continue; }
      if (e.acao === 'alterada_sem_data' || !e.data) { atual = 'incerto'; continue; }
      const instante = instanteDe(e.data, e.hora);
      const registro = Date.parse(`${m.dia}T00:00:00-03:00`);
      atual = instante === undefined || instante < registro ? 'incerto' : { tipo, data: e.data, ...(e.hora ? { hora: e.hora } : {}), ...(e.modalidade ? { modalidade: e.modalidade } : {}), instante, movimento: m.codigo };
    }
    if (atual === 'incerto') {
      if (ultimo && agora.getTime() - Date.parse(`${ultimo.dia}T00:00:00-03:00`) <= janelaIncertoDias * 86400000) movimentoIncerto = ultimo;
    } else if (atual && atual.instante > agora.getTime()) eventos.push(atual);
  }
  return { eventos: eventos.sort((a, b) => a.instante - b.instante), incerto: !!movimentoIncerto, ...(movimentoIncerto ? { movimentoIncerto } : {}) };
}

// ---------- Análise de um processo ----------
export type AnaliseProcesso =
  | { tipo: 'informar'; movimento: MovimentoValidado; semNovidade: boolean; situacao?: string | undefined; eventos: EventoConfirmado[] }
  | { tipo: 'complexa'; movimento: MovimentoValidado; semNovidade: boolean; eventos: EventoConfirmado[] }
  | { tipo: 'falha'; motivo: string };

export const JANELA_NOVIDADE_DIAS = 30;

/**
 * Decide o que pode ser dito sobre um processo, lendo a sequência inteira (nunca só a última linha):
 * - última movimentação relevante (ruído é pulado); a situação atual só quando ela é também a mais recente de todas;
 * - com referência do que o cliente já recebeu: sem nada mais novo → "sem novas movimentações"; com novidades, se
 *   qualquer uma for complexa, a resposta é a da movimentação complexa (decisão não fica escondida atrás de uma
 *   juntada posterior);
 * - sem referência: decisão/movimentação complexa nos últimos 30 dias prevalece sobre a última simples;
 * - evento com situação incerta (alterado sem data) vira movimentação complexa.
 */
export function analisarProcesso(andamentos: AndamentoPJ[], agora: Date, referencia?: { andamento: number } | undefined): AnaliseProcesso {
  const v = validarMovimentos(andamentos, agora);
  if (!v.ok) return { tipo: 'falha', motivo: v.motivo };
  if (!v.lista.length) return { tipo: 'falha', motivo: 'sem_movimentacao_publica' };
  const { eventos, movimentoIncerto } = eventosFuturos(v.lista, agora);
  const lista = movimentoIncerto
    ? v.lista.map(m => m.codigo === movimentoIncerto.codigo && m.classificacao.categoria !== 'complexa' ? { ...m, classificacao: { ...COMPLEXA(`uma movimentação sobre a ${m.classificacao.evento?.tipo === 'pericia' ? 'perícia' : 'audiência'}`), evento: m.classificacao.evento } } : m)
    : v.lista;
  const relevantes = lista.filter(m => m.classificacao.categoria !== 'ruido');
  const ultima = relevantes[0];
  if (!ultima) return { tipo: 'complexa', movimento: { ...lista[0]!, classificacao: COMPLEXA(NOVA_MOVIMENTACAO) }, semNovidade: false, eventos };
  const ref = referencia ? lista.find(m => m.codigo === referencia.andamento) : undefined;
  const semNovidade = !!ref && compararMovimentos(ultima, ref) <= 0;
  const limite = diaSP(agora.getTime() - JANELA_NOVIDADE_DIAS * 86400000);
  const novidades = semNovidade ? [ultima] : ref ? relevantes.filter(m => compararMovimentos(m, ref) > 0) : relevantes.filter(m => m.dia >= limite);
  const incertoNovo = movimentoIncerto && relevantes.some(m => m.codigo === movimentoIncerto.codigo) ? lista.find(m => m.codigo === movimentoIncerto.codigo) : undefined;
  const complexa = incertoNovo ?? novidades.find(m => m.classificacao.categoria === 'complexa');
  if (complexa) return { tipo: 'complexa', movimento: complexa, semNovidade: semNovidade && complexa.codigo === ultima.codigo, eventos };
  if (ultima.classificacao.categoria === 'complexa') return { tipo: 'complexa', movimento: ultima, semNovidade, eventos };
  const situacao = lista[0]?.codigo === ultima.codigo ? ultima.classificacao.situacao : undefined;
  return { tipo: 'informar', movimento: ultima, semNovidade, ...(situacao ? { situacao } : {}), eventos };
}
