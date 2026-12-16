import type { Conversa, Mensagem } from '../mock-data';
import { dataAgenda, partesAgenda } from './ana-scheduling';
import { TEXTOS_AGENTE, type AberturaRemarcacao, type EtapaAgente, type VersaoAgente } from './agente-confirmacao-textos';
import { diaDaSemana } from './biblioteca/selecao';
import { respostaConfirmacao40 } from './confirmacao-consulta';
import { lerMensagemComConsulta } from './intencao-consulta-agendada';
import { origemMensagem } from './secretaria/origem';
import { situacaoConsulta } from './situacao-consulta';

/**
 * Agente de Confirmação (15/12/2026): regras puras. É a rotina que a Dra. Carolina aprovou para o agente do Claude
 * (início do dia, 3 horas antes, 30 minutos antes com o link, remarcação e avisos no grupo EQUIPE CS), trazida para o
 * servidor do MANAGER ADV. Quem conduz é a Anne: lê a resposta do cliente, remarca na agenda oficial e avisa a equipe.
 *
 * - Textos só de `agente-confirmacao-textos.ts` (cópia exata do documento aprovado), trocando os campos entre chaves.
 *   Campo sem dado conferido = nada sai e a equipe é avisada.
 * - Versão A, B ou C pela data e pela ordem da consulta no dia; a mesma letra em tudo daquela consulta.
 * - Horários em `America/Sao_Paulo`. As janelas toleram o monitor de 5 min (não dependem do job de 1 min).
 * - Desligado por padrão (`secretaria.agenteConfirmacao`). Ligado, o lembrete das 08h e a confirmação de 40 min não saem
 *   para essa conta: o cliente nunca recebe os dois conjuntos.
 */

// ---------- Estado na conversa ----------
export interface EnvioAgente {
  reservadoEm?: string | undefined;
  enviadoEm?: string | undefined;
  idExterno?: string | undefined;
  texto?: string | undefined;
  /** Tarefa (chave idempotente) que reservou; nova tentativa só pela mesma tarefa. */
  tarefa?: string | undefined;
  falhouEm?: string | undefined;
  /** Eco do WhatsApp antes do recibo gravado: prova de que saiu (a execução pode ter caído no meio). */
  ecoEm?: string | undefined;
}

/** Estado desta consulta (`agenteAna.agenteConfirmacao`). Consulta em outro horário recomeça do zero. */
export interface EstadoAgenteConfirmacao {
  inicio: string;
  /** Fixada no primeiro envio: não muda se outra consulta entrar ou sair do dia. */
  versao: VersaoAgente;
  /** Primeiro nome usado nos envios (fonte confiável na hora): a oferta de remarcação usa o mesmo. */
  nome?: string | undefined;
  etapas: Partial<Record<EtapaAgente, EnvioAgente>>;
  confirmadoEm?: string | undefined;
  /** Uma oferta de remarcação por consulta. */
  remarcacao?: { em: string; abertura: AberturaRemarcacao } | undefined;
}

export function estadoAgente(c: Pick<Conversa, 'agenteAna'>, inicio: string | undefined): EstadoAgenteConfirmacao | undefined {
  const e = c.agenteAna?.agenteConfirmacao;
  return e && inicio && e.inicio === inicio ? e : undefined;
}

/** O texto é de uma etapa reservada e ainda sem recibo? Grava a prova de envio; undefined = nada a gravar. */
export function registrarEcoAgente<T extends Pick<Conversa, 'agenteAna'>>(c: T, texto: string, idWhatsApp: string, agora = new Date()): T | undefined {
  const e = c.agenteAna?.agenteConfirmacao;
  const limpo = (t: string) => t.normalize('NFC').replace(/\s+/g, ' ').trim();
  const etapa = e && ETAPAS_AGENTE.find(x => { const v = e.etapas[x]; return !!v?.tarefa && !!v.texto && !v.enviadoEm && !v.ecoEm && limpo(v.texto) === limpo(texto); });
  if (!e || !etapa) return undefined;
  return { ...c, agenteAna: { ...c.agenteAna, agenteConfirmacao: { ...e, etapas: { ...e.etapas, [etapa]: { ...e.etapas[etapa], ecoEm: agora.toISOString(), idExterno: idWhatsApp } } } } };
}

export const ROTULO_ETAPA: Record<EtapaAgente, string> = {
  inicio_dia: 'início do dia', tres_horas: '3 horas antes', trinta_min: '30 minutos antes, com o link',
};
export const ETAPAS_AGENTE = Object.keys(ROTULO_ETAPA) as EtapaAgente[];

export const automacaoAgenteId = (etapa: EtapaAgente, inicio: string) => `agente_confirmacao:${etapa}:${inicio}`;
export function etapaDaAutomacao(id: string): EtapaAgente | undefined {
  const e = id.split(':')[1];
  return id.startsWith('agente_confirmacao:') ? ETAPAS_AGENTE.find(x => x === e) : undefined;
}

// ---------- Versão ----------
/** (dia do mês + ordem da consulta no dia, a partir de 1) mod 3 → 0 = A, 1 = B, 2 = C. */
export function versaoAgente(inicio: string, ordem: number): VersaoAgente {
  const dia = Number(partesAgenda(inicio)['day']);
  return (['A', 'B', 'C'] as const)[(dia + ordem) % 3] ?? 'A';
}

/** Ordem (a partir de 1) de cada consulta no dia dela, pelo horário; no mesmo horário, pelo id da conversa. */
export function ordensDoDia(consultas: { id: string; inicio: string }[]): Map<string, number> {
  const porDia = new Map<string, number>();
  const ordem = new Map<string, number>();
  for (const c of [...consultas].sort((a, b) => Date.parse(a.inicio) - Date.parse(b.inicio) || a.id.localeCompare(b.id))) {
    const dia = dataAgenda(c.inicio);
    const n = (porDia.get(dia) ?? 0) + 1;
    porDia.set(dia, n);
    ordem.set(c.id, n);
  }
  return ordem;
}

// ---------- Textos ----------
/** "18h00" (sempre com os minutos, como no documento aprovado). */
export function horaAgente(iso: string) { const p = partesAgenda(iso); return `${p['hour']}h${p['minute']}`; }
/** "15/12". */
export function dataCurtaAgente(iso: string) { const p = partesAgenda(iso); return `${p['day']}/${p['month']}`; }
/** "quinta-feira, 17/12, às 11h00". */
export function opcaoAgente(iso: string) { return `${diaDaSemana(iso)}, ${dataCurtaAgente(iso)}, às ${horaAgente(iso)}`; }

/** Troca os campos. Campo sem valor ou que sobrou no texto = undefined: nada sai incompleto. */
export function preencherAgente(texto: string, campos: Record<string, string | undefined>): string | undefined {
  let faltou = false;
  const pronto = texto.replace(/\{([A-Z0-9_]+)\}/g, (_, campo: string) => {
    const v = campos[campo]?.trim();
    if (!v) faltou = true;
    return v ?? '';
  });
  return faltou ? undefined : pronto;
}

export function textoEtapaAgente(etapa: EtapaAgente, versao: VersaoAgente, d: { nome?: string | undefined; inicio: string; link?: string | undefined }) {
  return preencherAgente(TEXTOS_AGENTE.etapas[etapa][versao], { NOME: d.nome, HORA: horaAgente(d.inicio), LINK: d.link });
}

export function textoRemarcacaoAgente(d: { versao: VersaoAgente; abertura: AberturaRemarcacao; nome?: string | undefined; inicio: string; opcoes: string[] }) {
  const [a, b] = d.opcoes;
  const abertura = preencherAgente(TEXTOS_AGENTE.abertura[d.abertura], { NOME: d.nome, HORA: horaAgente(d.inicio) });
  return preencherAgente(TEXTOS_AGENTE.remarcacao[d.versao], { NOME: d.nome, ABERTURA: abertura, OPCAO1: a && opcaoAgente(a), OPCAO2: b && opcaoAgente(b) });
}

export function textoRemarcadaAgente(d: { nome?: string | undefined; inicio: string; link?: string | undefined }) {
  return preencherAgente(TEXTOS_AGENTE.remarcada, { NOME: d.nome, DIA_SEMANA: diaDaSemana(d.inicio), DATA: dataCurtaAgente(d.inicio), HORA: horaAgente(d.inicio), LINK: d.link });
}

/** Sem marcação possível pela API, o documento aprovado manda escrever o nome em negrito. */
const MARCACAO = '*Dra. Carolina Santos*';
export type EventoGrupo = 'nao_confirmou' | 'pediu_remarcacao' | 'remarcada';

export function textoGrupoAgente(evento: EventoGrupo, d: { nome: string; inicio: string; novoInicio?: string | undefined }) {
  if (evento !== 'remarcada') return preencherAgente(TEXTOS_AGENTE.grupo[evento], { MARCACAO, NOME: d.nome, HORA: horaAgente(d.inicio) });
  if (!d.novoInicio) return undefined;
  // A última linha do texto pede para lançar a consulta no ProJuris à mão. Aqui quem lança é o próprio sistema (reserva
  // o horário novo e conclui o antigo): mandá-la faria a equipe lançar a consulta duas vezes.
  const semLancamento = TEXTOS_AGENTE.grupo.remarcada.split('\n').filter(l => !/lançar no ProJuris/.test(l)).join('\n');
  return preencherAgente(semLancamento, { MARCACAO, NOME: d.nome, DIA_SEMANA: diaDaSemana(d.novoInicio), DATA: dataCurtaAgente(d.novoInicio), HORA: horaAgente(d.novoInicio) });
}

export interface ListaDoDia { confirmados: ItemLista[]; aguardando: ItemLista[]; remarcacao: ItemLista[] }
export interface ItemLista { inicio: string; nome: string }

/** Lista do grupo, montada com os blocos do texto aprovado. Seção sem nome não entra; sem consulta, nada sai. */
export function textoListaAgente(lista: ListaDoDia, agora: Date): string | undefined {
  const [cabecalho, ...resto] = TEXTOS_AGENTE.grupo.lista.split('\n\n');
  const fecho = resto.pop();
  const secoes = [lista.confirmados, lista.aguardando, lista.remarcacao];
  const blocos = resto.flatMap((bloco, i) => {
    const [titulo, modelo] = bloco.split('\n');
    const itens = [...(secoes[i] ?? [])].sort((a, b) => Date.parse(a.inicio) - Date.parse(b.inicio)).map(x => preencherAgente(modelo ?? '', { HORA: horaAgente(x.inicio), NOME: x.nome })).filter((x): x is string => !!x);
    return itens.length ? [[titulo, ...itens].join('\n')] : [];
  });
  const topo = preencherAgente(cabecalho ?? '', { DATA: dataCurtaAgente(agora.toISOString()), MARCACAO });
  return blocos.length && topo && fecho ? [topo, ...blocos, fecho].join('\n\n') : undefined;
}

// ---------- Quando a consulta foi marcada ----------
const EVENTO_MARCACAO = /^(?:Consulta (?:confirmada na agenda|remarcada|marcada no ProJuris)|Horário da consulta alterado|(?:Consulta|Retorno) reservad[oa])/;

/** Última marcação ou remarcação registrada na linha do tempo. Sem registro: undefined (tratada como de dia anterior). */
export function marcadaEm(c: Pick<Conversa, 'timeline'>): string | undefined {
  let ultima: number | undefined;
  for (const t of c.timeline ?? []) {
    if (!EVENTO_MARCACAO.test(t.evento)) continue;
    const em = Date.parse(t.data);
    if (Number.isFinite(em) && (ultima === undefined || em > ultima)) ultima = em;
  }
  return ultima === undefined ? undefined : new Date(ultima).toISOString();
}

// ---------- O que é devido agora ----------
const MIN = 60000;
/** Início do dia: de 07h23 (horário do agente anterior) até antes das 09h00. */
const JANELA_INICIO_DIA = { de: 7 * 60 + 23, ate: 9 * 60 } as const;
/** Lista da manhã no grupo: a partir das 08h07 e até 09h00. */
export const JANELA_LISTA_MANHA = { de: 8 * 60 + 7, ate: 9 * 60 } as const;
export const minutosDoDia = (agora: Date) => { const p = partesAgenda(agora.toISOString()); return Number(p['hour']) * 60 + Number(p['minute']); };

export interface EtapaDevida { etapa: EtapaAgente; previstaPara: string; validaAte: string }

const saiu = (e: EnvioAgente | undefined) => !!e && !!e.enviadoEm;

/** Etapa devida neste instante, da mais urgente para a menos urgente. Só uma por vez. */
export function etapaDevida(e: { inicio: string; marcadaEm?: string | undefined; estado?: EstadoAgenteConfirmacao | undefined; confirmada: boolean }, agora: Date): EtapaDevida | undefined {
  const inicio = Date.parse(e.inicio);
  const falta = (inicio - agora.getTime()) / MIN;
  if (!Number.isFinite(falta) || falta <= 0) return undefined;
  const marcadaHa = e.marcadaEm ? (agora.getTime() - Date.parse(e.marcadaEm)) / MIN : Infinity;
  const etapas = e.estado?.etapas ?? {};
  const em = (antes: number) => new Date(inicio - antes * MIN).toISOString();
  if (falta <= 35 && falta >= 10) return saiu(etapas.trinta_min) || marcadaHa < 45 ? undefined : { etapa: 'trinta_min', previstaPara: em(35), validaAte: em(10) };
  if (e.confirmada) return undefined;
  if (saiu(etapas.tres_horas)) return undefined;
  const agoraMin = minutosDoDia(agora);
  const deDiaAnterior = !e.marcadaEm || dataAgenda(e.marcadaEm) < dataAgenda(agora.toISOString());
  if (agoraMin >= JANELA_INICIO_DIA.de && agoraMin < JANELA_INICIO_DIA.ate && falta >= 60 && deDiaAnterior && !saiu(etapas.inicio_dia)) {
    const fim = new Date(agora.getTime() + (JANELA_INICIO_DIA.ate - agoraMin) * MIN);
    fim.setUTCSeconds(0, 0);
    return { etapa: 'inicio_dia', previstaPara: agora.toISOString(), validaAte: fim.toISOString() };
  }
  if (falta <= 190 && falta >= 120 && marcadaHa >= 180) {
    const manha = Date.parse(etapas.inicio_dia?.enviadoEm ?? '');
    const recente = Number.isFinite(manha) && agora.getTime() - manha < 120 * MIN;
    if (!recente) return { etapa: 'tres_horas', previstaPara: em(190), validaAte: em(120) };
  }
  return undefined;
}

/** Consulta a menos de 10 minutos sem a mensagem do link: a janela passou sem nenhuma execução da rotina. */
export function linkPerdido(e: { inicio: string; marcadaEm?: string | undefined; estado?: EstadoAgenteConfirmacao | undefined }, agora: Date): EtapaDevida | undefined {
  const inicio = Date.parse(e.inicio), falta = (inicio - agora.getTime()) / MIN;
  if (!(falta > 0 && falta < 10) || saiu(e.estado?.etapas.trinta_min)) return undefined;
  if (e.marcadaEm && agora.getTime() - Date.parse(e.marcadaEm) < 45 * MIN) return undefined;
  return { etapa: 'trinta_min', previstaPara: new Date(inicio - 35 * MIN).toISOString(), validaAte: new Date(inicio - 10 * MIN).toISOString() };
}

/** As três mensagens do dia para o painel: a partir de quando cada uma pode sair e quando saiu. */
export function etapasDoPainel(c: Pick<Conversa, 'consultaAgendada' | 'agenteAna'>) {
  const inicio = c.consultaAgendada ?? '', ms = Date.parse(inicio);
  if (!Number.isFinite(ms)) return [];
  const manha = new Date(`${dataAgenda(inicio)}T${String(Math.floor(JANELA_INICIO_DIA.de / 60)).padStart(2, '0')}:${String(JANELA_INICIO_DIA.de % 60).padStart(2, '0')}:00-03:00`).toISOString();
  const etapas = estadoAgente(c, inicio)?.etapas ?? {};
  const desde: Record<EtapaAgente, string> = { inicio_dia: manha, tres_horas: new Date(ms - 190 * MIN).toISOString(), trinta_min: new Date(ms - 35 * MIN).toISOString() };
  return ETAPAS_AGENTE.map(etapa => ({ etapa, rotulo: ROTULO_ETAPA[etapa], desde: desde[etapa], enviadaEm: etapas[etapa]?.enviadoEm ?? null }));
}

const presencaRegistrada = (c: Pick<Conversa, 'consultaAgendada' | 'agenteAna'>) => situacaoConsulta(c).estado === 'confirmada' || !!estadoAgente(c, c.consultaAgendada)?.confirmadoEm;
const primeiroEnvio = (e: EstadoAgenteConfirmacao) => Math.min(...ETAPAS_AGENTE.map(x => Date.parse(e.etapas[x]?.enviadoEm ?? '')).filter(Number.isFinite));

/**
 * O cliente confirmou? Vale a presença registrada ou, quando a resposta não chegou a ser tratada (conversa no modo
 * Humano, Anne pausada), a última resposta clara dele depois do primeiro lembrete.
 */
export function consultaConfirmada(c: Pick<Conversa, 'consultaAgendada' | 'agenteAna'> & { mensagens?: Mensagem[] | undefined }) {
  if (presencaRegistrada(c)) return true;
  const e = estadoAgente(c, c.consultaAgendada);
  if (!e || e.remarcacao) return false;
  const desde = primeiroEnvio(e), link = Date.parse(e.etapas.trinta_min?.enviadoEm ?? '');
  let ultima: RespostaAgente | undefined;
  for (const m of c.mensagens ?? []) {
    const t = Date.parse(m.dataHora ?? '');
    if (m.de !== 'cliente' || !(t > desde)) continue;
    const r = lerRespostaAgente(m.texto, !(t > link));
    if (r === 'confirmar' || r === 'remarcar' || r === 'cancelar') ultima = r;
  }
  return ultima === 'confirmar';
}

/** Intervalo entre o último lembrete e a oferta por falta de confirmação (o cliente precisa ter tempo de responder). */
const ESPERA_RESPOSTA_MIN = 4;

/**
 * Oferta de remarcação por falta de confirmação (30 min antes, abertura R1). Não sai se o cliente escreveu ou se a
 * equipe assumiu depois de um lembrete: aí quem decide é uma pessoa, com aviso.
 */
export function remarcacaoPorSilencio(c: Pick<Conversa, 'consultaAgendada' | 'agenteAna' | 'mensagens'>, agora: Date): { tipo: 'nada' } | { tipo: 'oferecer' } | { tipo: 'avisar'; motivo: string } {
  const inicio = c.consultaAgendada;
  const estado = estadoAgente(c, inicio);
  if (!inicio || !estado || estado.remarcacao || consultaConfirmada(c)) return { tipo: 'nada' };
  const falta = (Date.parse(inicio) - agora.getTime()) / MIN;
  if (falta > 30 || falta < 10) return { tipo: 'nada' };
  const envios = ETAPAS_AGENTE.map(e => Date.parse(estado.etapas[e]?.enviadoEm ?? '')).filter(Number.isFinite).sort((a, b) => a - b);
  const primeiro = envios[0], ultimo = envios.at(-1);
  if (primeiro === undefined || ultimo === undefined || agora.getTime() - ultimo < ESPERA_RESPOSTA_MIN * MIN) return { tipo: 'nada' };
  const depois = (m: Mensagem) => { const t = Date.parse(m.dataHora ?? ''); return Number.isFinite(t) && t > primeiro; };
  const doCliente = c.mensagens.filter(m => m.de === 'cliente' && depois(m));
  if (doCliente.length) return { tipo: 'avisar', motivo: 'o cliente escreveu depois do lembrete e a mensagem precisa ser lida' };
  if (c.mensagens.some(m => origemMensagem(m) === 'equipe' && depois(m))) return { tipo: 'avisar', motivo: 'a equipe falou com o cliente depois do lembrete' };
  return { tipo: 'oferecer' };
}

// ---------- Resposta do cliente ----------
export type RespostaAgente = 'confirmar' | 'remarcar' | 'ajuda' | 'atraso' | 'cancelar';
const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const SALA = '(?:link|sala|meet|reuniao|video|audio|som|camera|microfone|aplicativo|app)';
const PROBLEMA = '(?:nao|erro|problema|travou|travando|caiu|fechad[oa]|invalid[oa]|expirad[oa])';
const AJUDA = new RegExp(`\\bnao (?:consigo|estou conseguindo|to conseguindo|consegui|da|deu) (?:para |pra )?(?:entrar|acessar|abrir|ouvir|ver|conectar|baixar|instalar|ligar)\\b|\\b${SALA}\\b.{0,40}\\b${PROBLEMA}\\b|\\b${PROBLEMA}\\b.{0,25}\\b${SALA}\\b|\\b(?:como|onde) (?:eu )?(?:entro|acesso|abro|clico)\\b|\\bdificuldade\\b.{0,30}\\b(?:entrar|acessar|${SALA})\\b`);
const CONFIRMA_EXTRA = /^(?:pode deixar|com certeza|confirmadissimo|(?:sim )?estarei (?:la|presente|ai)|vou estar (?:la|presente|ai)|vou comparecer|eu vou)(?: (?:obrigad[oa]|sim))?$/;
const REMARCA_EXTRA = /\b(?:remarc\w*|reagend\w*|(?:outro|novo|mudar (?:o|de)|trocar (?:o|de)) horario|outr[oa] dia)\b|^(?:hoje )?nao (?:posso|vou|vai dar|vou poder|vou conseguir|consigo|da)(?: hoje| ir| comparecer| participar)*$/;

/**
 * Resposta a uma mensagem do Agente. `perguntou`: a mensagem pedia confirmação (início do dia e 3 horas); só aí "1", "2"
 * e um "não" solto valem. Na de 30 min, que traz o link, só conta o que o cliente escreve por extenso. Dúvida ou outro
 * assunto = undefined: segue com a Anne ou com a equipe.
 */
export function lerRespostaAgente(texto: string, perguntou: boolean): RespostaAgente | undefined {
  const t = fold(texto).replace(/\uFE0F|\u20E3/g, '').replace(/[.!,;]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!t || t.length > 200) return undefined;
  if (AJUDA.test(t)) return 'ajuda';
  const numero = /^(?:opcao |numero )?([12])$/.exec(t)?.[1];
  if (numero) return !perguntou ? undefined : numero === '1' ? 'confirmar' : 'remarcar';
  const leitura = lerMensagemComConsulta([texto]);
  if (leitura.remarcar || (REMARCA_EXTRA.test(t) && !leitura.manter)) return 'remarcar';
  if (leitura.cancelar) return 'cancelar';
  if (leitura.atraso) return 'atraso';
  if (leitura.naoComparecer) return 'remarcar';
  if (/^(?:nao|n|nao confirmo)$/.test(t)) return perguntou ? 'remarcar' : undefined;
  if (CONFIRMA_EXTRA.test(t) || respostaConfirmacao40(texto) === 'sim') return 'confirmar';
  return undefined;
}

/** A etapa pede confirmação? A de 30 min traz o link e não pergunta nada. */
export const etapaPergunta = (etapa: EtapaAgente | undefined) => etapa !== 'trinta_min';

/** Presença confirmada pelo cliente: vale para o painel, a lista do grupo e as próximas etapas. */
export function registrarPresencaAgente<T extends Conversa>(c: T, inicio: string, agora: Date): T {
  const estado = estadoAgente(c, inicio);
  if (c.consultaAgendada !== inicio || presencaRegistrada(c)) return c;
  const em = agora.toISOString();
  return {
    ...c,
    agenteAna: {
      ...c.agenteAna, situacaoConsulta: { inicio, estado: 'confirmada', em, por: 'cliente (Agente de Confirmação)' },
      ...(estado ? { agenteConfirmacao: { ...estado, confirmadoEm: em } } : {}),
    },
    timeline: [...c.timeline, { data: em, evento: 'Presença confirmada pelo cliente (Agente de Confirmação)' }],
  };
}

/** Em que seção da lista do grupo a consulta entra; undefined = fora da lista. */
export function secaoDaLista(c: Pick<Conversa, 'consultaAgendada' | 'agenteAna' | 'mensagens'>): keyof ListaDoDia | undefined {
  const s = situacaoConsulta(c).estado;
  if (s !== 'agendada' && s !== 'confirmada') return undefined;
  if (estadoAgente(c, c.consultaAgendada)?.remarcacao) return 'remarcacao';
  return consultaConfirmada(c) ? 'confirmados' : 'aguardando';
}
