// Pausa geral da Anne (07/12/2026, pedido da Dra. Carolina): um botão grande que para a Anne em todas as conversas de
// uma vez, para quando ela errar e não houver ninguém olhando.
//
// A pausa É a chave do servidor que já desligava a Anne do escritório inteiro: `atendimento_canal_config.agente_ativo`
// (conferida pelo webhook antes de qualquer resposta, pelas rotinas no começo e pela porta central de envio logo antes
// do WhatsApp). Nada fica só na tela. Este módulo puro guarda o que a chave não tem e decide o resto:
// - quem pausou, quando e por onde (linha `anne-pausa-geral` da tabela `ana_monitoramento`, gravada pelo servidor);
// - o estado que a tela mostra (ativa, pausada ou WhatsApp desligado);
// - quais envios do sistema são da Anne (param na pausa) e quais são da equipe (continuam);
// - o aviso à equipe quando um cliente escreve durante a pausa (nada fica em silêncio sem a equipe saber).
//
// A camada operacional crítica (confirmação 40 min antes e relatório do Fernando) também para: decisão da Dra. de
// 07/12/2026, que substitui a regra de 27–29/11/2026 só neste ponto. A confirmação barrada vira aviso com texto pronto
// e não sai depois da retomada.
import type { Conversa } from '../mock-data';
import type { AIMode } from '../atendimento';
import { registrarAviso } from './avisos-equipe';
import { modoEfetivo } from './secretaria/modos';

export const ID_PAUSA_GERAL = 'anne-pausa-geral';

/** Por onde a Anne foi pausada: o botão geral ou a chave "Agente de IA" de Canal e Agente. */
export type OrigemPausa = 'botao' | 'canal';

export interface RegistroPausaGeral {
  versao: 1;
  pausada: boolean;
  /** Início da pausa em vigor (ou da última, depois de retomada). */
  desde?: string | undefined;
  porId?: string | undefined;
  porNome?: string | undefined;
  origem?: OrigemPausa | undefined;
  retomadaEm?: string | undefined;
  retomadaPorId?: string | undefined;
  retomadaPorNome?: string | undefined;
}

export type EstadoPausaGeral =
  | { estado: 'ativa'; retomadaEm: string | null; retomadaPorNome: string | null }
  | { estado: 'pausada'; desde: string | null; porNome: string | null; origem: OrigemPausa | null }
  | { estado: 'sem_whatsapp' };

const texto = (v: unknown, max = 120) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined);
const data = (v: unknown) => (typeof v === 'string' && Number.isFinite(Date.parse(v)) ? v : undefined);

/** Lê o registro gravado; formato desconhecido vale como "sem registro" (o estado vem da chave do servidor). */
export function lerRegistroPausaGeral(raw: unknown): RegistroPausaGeral | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const o = raw as Record<string, unknown>;
  if (o['versao'] !== 1 || typeof o['pausada'] !== 'boolean') return undefined;
  const origem = o['origem'] === 'botao' || o['origem'] === 'canal' ? o['origem'] : undefined;
  return {
    versao: 1, pausada: o['pausada'],
    desde: data(o['desde']), porId: texto(o['porId'], 64), porNome: texto(o['porNome'], 80), origem,
    retomadaEm: data(o['retomadaEm']), retomadaPorId: texto(o['retomadaPorId'], 64), retomadaPorNome: texto(o['retomadaPorNome'], 80),
  };
}

export interface ConfigCanalPausa { canal_ativo?: string | null; agente_ativo?: boolean | null; atualizado_em?: string | null }

/**
 * Estado mostrado na tela. Quem manda é a chave do servidor (`agente_ativo`); o registro só diz quem e quando. Se a
 * chave mudou por outro caminho depois do registro (por exemplo, ligada em Canal e Agente), vale a chave.
 */
export function estadoPausaGeral(config: ConfigCanalPausa | null | undefined, registro: RegistroPausaGeral | undefined): EstadoPausaGeral {
  if (config?.canal_ativo !== 'ultramsg') return { estado: 'sem_whatsapp' };
  if (config.agente_ativo === true) {
    const valeRetomada = registro && !registro.pausada && registro.retomadaEm;
    return { estado: 'ativa', retomadaEm: valeRetomada ? registro.retomadaEm ?? null : null, retomadaPorNome: valeRetomada ? registro.retomadaPorNome ?? null : null };
  }
  const vale = registro?.pausada === true;
  return { estado: 'pausada', desde: (vale ? registro.desde : undefined) ?? data(config.atualizado_em) ?? null, porNome: vale ? registro.porNome ?? null : null, origem: vale ? registro.origem ?? null : null };
}

/** Início da pausa em vigor, para o aviso das conversas (um aviso por conversa em cada pausa). */
export function inicioDaPausa(config: ConfigCanalPausa | null | undefined, registro: RegistroPausaGeral | undefined): string | undefined {
  const e = estadoPausaGeral(config, registro);
  return e.estado === 'pausada' ? e.desde ?? undefined : undefined;
}

export function registroAoPausar(por: { id: string; nome: string }, agora: Date, origem: OrigemPausa, anterior?: RegistroPausaGeral): RegistroPausaGeral {
  return { ...(anterior ?? {}), versao: 1, pausada: true, desde: agora.toISOString(), porId: por.id, porNome: por.nome.slice(0, 80), origem };
}

export function registroAoRetomar(por: { id: string; nome: string }, agora: Date, anterior?: RegistroPausaGeral): RegistroPausaGeral {
  return { ...(anterior ?? {}), versao: 1, pausada: false, retomadaEm: agora.toISOString(), retomadaPorId: por.id, retomadaPorNome: por.nome.slice(0, 80) };
}

/** Duração legível para a auditoria e a tela ("menos de 1 min", "8 min", "2 h 15 min"). */
export function duracaoPausa(desde: string | null | undefined, agora: Date): string | undefined {
  const t = Date.parse(desde ?? '');
  if (!Number.isFinite(t)) return undefined;
  const min = Math.max(0, Math.floor((agora.getTime() - t) / 60000));
  if (min < 1) return 'menos de 1 min';
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60), resto = min % 60;
  if (h < 24) return resto ? `${h} h ${resto} min` : `${h} h`;
  const d = Math.floor(h / 24), horas = h % 24;
  return horas ? `${d} d ${horas} h` : `${d} d`;
}

/**
 * Envios do sistema feitos a pedido de alguém da equipe: continuam com a Anne pausada (a equipe segue trabalhando).
 * Reserva e alteração de consulta pela equipe, checklist trabalhista enviado pela equipe, pagamento do funil
 * confirmado pela equipe e notícia processual aprovada pela revisora.
 */
export const MOTIVOS_DA_EQUIPE: ReadonlySet<string> = new Set([
  'reservaEquipe', 'alteracaoConsultaEquipe', 'checklist_trabalhista', 'funil-pagamento-confirmado', 'consulta_processo_revisora',
]);

/**
 * O envio é da Anne (e para com ela pausada)? Todo envio do sistema (`sistema:*`) é, salvo os pedidos da equipe acima,
 * inclusive a camada operacional crítica (confirmação 40 min antes; decisão da Dra. de 07/12/2026). Mensagem escrita
 * pela equipe nunca passa por aqui como `sistema:` e sai normalmente.
 */
export function envioDaAnne(acao: string): boolean {
  if (!acao.startsWith('sistema:')) return false;
  return !MOTIVOS_DA_EQUIPE.has(acao.slice('sistema:'.length));
}

export const TEXTO_AVISO_PAUSA = 'A Anne está pausada: este cliente escreveu e não recebeu resposta automática. Responda pela conversa.';
export const idAvisoPausa = (desde: string) => `anne-pausada:${desde}`;

/**
 * Mensagem do cliente recebida com a Anne pausada (pura, dentro do CAS da conversa):
 * - a mensagem fica marcada (`recebidaNaPausaAnne`) e processada: nem a recuperação do monitor nem a volta da Anne a
 *   respondem depois (decisão registrada em docs/ANNE_PAUSA_GERAL_2026-12-07.md: o que chegou na pausa é da equipe);
 * - um aviso prioritário por conversa em cada pausa, salvo quando a equipe já tem a conversa (Humano, Bloqueado,
 *   equipe no controle) ou já respondeu depois desta mensagem.
 * Execução em andamento ou envio pendente não é tocado aqui (quem os iniciou encerra).
 */
export function registrarMensagemNaPausa<T extends Conversa>(c: T, messageId: string, pausa: { desde: string; modoPadrao: AIMode }, agora: Date): T {
  const i = c.mensagens.findIndex(m => m.id === messageId);
  const m = c.mensagens[i];
  // Áudio já é sempre da equipe (a Anne nunca responde áudio): nada muda com a pausa.
  if (!m || m.de !== 'cliente' || m.tipo === 'audio') return c;
  const marcada = {
    ...m, iaProcessada: true, recebidaNaPausaAnne: m.recebidaNaPausaAnne ?? pausa.desde,
    ...(m.iaExecucao?.estado === 'aguardando' ? { iaExecucao: { ...m.iaExecucao, estado: 'concluida' as const } } : {}),
  };
  const proxima: T = { ...c, mensagens: c.mensagens.map((x, j) => (j === i ? marcada : x)) };
  const equipeRespondeu = c.mensagens.slice(i + 1).some(x => x.de === 'escritorio');
  const comEquipe = !!c.agenteAna?.humano || !!c.agenteAna?.pausa || ['humano', 'bloqueado'].includes(modoEfetivo(c, pausa.modoPadrao).modo);
  if (equipeRespondeu || comEquipe) return proxima;
  return registrarAviso(proxima, { id: idAvisoPausa(pausa.desde), tipo: 'pausa', prioridade: true, criadoEm: agora.toISOString(), texto: TEXTO_AVISO_PAUSA });
}

/** Mensagem do cliente que chegou com a Anne pausada: nunca recuperada nem respondida depois pela Anne. */
export const recebidaNaPausa = (m: { recebidaNaPausaAnne?: string | undefined } | undefined) => !!m?.recebidaNaPausaAnne;
