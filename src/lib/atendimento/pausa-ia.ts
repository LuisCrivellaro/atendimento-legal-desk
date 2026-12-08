import type { Conversa } from '../mock-data';
import type { AnaResult } from './ana-rules';
import { ultimaParaAnne } from './audio-anne';

/**
 * Pausa da IA da Anne (`OfficeState.anaPausa`). O servidor liga sozinho quando o provedor do modelo recusa a chave ou
 * a conta (401/402/403/404). Ela suspende só as respostas escritas pelo modelo. Confirmações, lembretes, cobrança de
 * documentos, reagendamento, textos oficiais e envios da equipe continuam, porque nada disso usa o modelo.
 * O monitor de 5 minutos testa a chave e retoma sozinho; sênior/admin também retomam pela tela do Atendimento.
 * Na retomada, a última mensagem de cada cliente recebida durante a pausa volta para a fila da Anne.
 *
 * Limite diário de chamadas à IA (`limite_consumo`, A05 do plano de 08/12/2026): também pausa, com `tipo: 'limite'`
 * e `ate` na meia-noite de São Paulo, quando o contador do banco volta a zero. Antes, cada conversa que batia no
 * limite passava para a equipe sem aviso, e a Anne não voltava a ela sozinha.
 */
export interface PausaIA {
  ativa: boolean;
  motivo: string;
  desde?: string | undefined;
  /** Sem tipo: chave ou conta recusada (o comportamento de antes). */
  tipo?: 'limite' | undefined;
  /** Pausa por limite: a retomada automática só acontece a partir daqui (ou antes, se o limite for aumentado). */
  ate?: string | undefined;
}

export function iaPausada(state: { anaPausa?: { ativa?: boolean } | undefined } | null | undefined) {
  return state?.anaPausa?.ativa === true;
}

/** Falha de chave/conta do provedor (não temporária) ou limite diário de chamadas atingido: pausa a IA do escritório. */
export function falhaPausaIA(e: { code?: string | undefined; statusCode?: number | undefined }) {
  return e.code === 'limite_consumo' || e.code === 'chave_invalida' || e.code === 'credito_insuficiente' || [401, 402, 403, 404].includes(e.statusCode ?? 0);
}

/** Meia-noite seguinte em São Paulo (sem horário de verão desde 2019), em ISO: quando o limite do dia volta a zero. */
export function proximaMeiaNoiteSP(agora: Date): string {
  const dia = agora.toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
  return new Date(Date.parse(`${dia}T00:00:00-03:00`) + 86400000).toISOString();
}

/** A pausa gravada a partir desta falha. Uma pausa de chave já ativa não vira pausa de limite. */
export function novaPausaIA(e: { code?: string | undefined; statusCode?: number | undefined }, salva: PausaIA | undefined, agora: Date): PausaIA {
  const desde = salva?.ativa && salva.desde ? salva.desde : agora.toISOString();
  if (e.code !== 'limite_consumo') return { ativa: true, motivo: motivoPausaIA(e), desde };
  if (salva?.ativa && salva.tipo !== 'limite') return salva;
  return { ativa: true, motivo: motivoPausaIA(e), desde, tipo: 'limite', ate: proximaMeiaNoiteSP(agora) };
}

/** Pausa que a retomada automática já pode testar: a de chave sempre; a de limite, depois da virada do dia. */
export function pausaVencida(p: Pick<PausaIA, 'tipo' | 'ate'>, agora: number): boolean {
  if (p.tipo !== 'limite') return true;
  const ate = Date.parse(p.ate ?? '');
  return !Number.isFinite(ate) || ate <= agora;
}

/** Texto curto da pausa para a tela (nunca o corpo do erro do provedor). */
export function motivoPausaIA(e: { code?: string | undefined; statusCode?: number | undefined }) {
  if (e.code === 'limite_consumo') return 'A Anne chegou ao limite diário de chamadas à IA (ANA_LIMITE_CHAMADAS_DIA).';
  if (e.code === 'chave_invalida' || e.statusCode === 401 || e.statusCode === 403) return 'O Claude recusou a chave de acesso (ANTHROPIC_API_KEY).';
  if (e.code === 'credito_insuficiente' || e.statusCode === 402) return 'A conta da API do Claude está sem crédito.';
  if (e.statusCode === 404) return 'O modelo da IA configurado (ANA_MODELO) não foi encontrado.';
  return `O provedor da IA recusou o acesso (HTTP ${e.statusCode ?? '?'}).`;
}

/** Mensagens mais antigas que isto não são respondidas na retomada (a equipe atende). */
export const JANELA_RETOMADA_MS = 24 * 3600000;
/** Pausa sem data de início (gravada antes desta regra): só as mensagens das últimas 6 h voltam para a fila. */
export const JANELA_SEM_INICIO_MS = 6 * 3600000;
/** A mensagem que causou a pausa chega um pouco antes de ela ser gravada. */
const MARGEM_INICIO_MS = 5 * 60000;

/**
 * Estaciona a mensagem durante a pausa: `aguardando` sem horário de nova tentativa, então a recuperação não a pega
 * até a retomada. A tentativa não conta, porque o modelo não chegou a responder.
 */
export function estacionarMensagem(c: Conversa, messageId: string): Conversa {
  return {
    ...c,
    mensagens: c.mensagens.map(m => m.id === messageId
      ? { ...m, iaProcessada: true, iaExecucao: { estado: 'aguardando' as const, tentativas: Math.max(0, (m.iaExecucao?.tentativas ?? 1) - 1), desde: m.iaExecucao?.desde ?? new Date().toISOString() } }
      : m),
  };
}

/**
 * Mensagem que a retomada devolve à fila: a última da conversa, do cliente, no WhatsApp, sem equipe no controle,
 * estacionada pela pausa ou recebida depois do início dela sem ter sido processada, e com menos de 24 h.
 */
export function mensagemParaRetomar(c: Conversa, pausa: Pick<PausaIA, 'desde'> | undefined, agora: number): string | undefined {
  if (c.agenteAna?.humano || c.agenteAna?.pausa) return undefined;
  // Áudio do cliente não conta: a Anne nunca o responde, e o texto mandado antes dele continua na vez.
  const m = ultimaParaAnne(c.mensagens);
  // Recebida com a Anne pausada pelo botão geral: é da equipe (pausa-geral.ts), a volta da IA não a responde.
  if (!m || m.de !== 'cliente' || m.canal !== 'ultramsg' || m.tipo === 'audio' || m.recebidaNaPausaAnne) return undefined;
  const quando = Date.parse(m.dataHora ?? '');
  if (!Number.isFinite(quando) || quando < agora - JANELA_RETOMADA_MS) return undefined;
  const e = m.iaExecucao;
  if (e) return e.estado === 'aguardando' && !e.retryEm ? m.id : undefined;
  if (m.iaProcessada) return undefined;
  const desde = Date.parse(pausa?.desde ?? '');
  const inicio = Number.isFinite(desde) ? desde - MARGEM_INICIO_MS : agora - JANELA_SEM_INICIO_MS;
  return quando >= inicio ? m.id : undefined;
}

/**
 * Resultado neutro no lugar do modelo, usado com a IA pausada só quando o servidor substitui o texto por um fixo
 * (presença confirmada). Nunca chega ao cliente como está.
 */
export function resultadoSemModelo(dados: Partial<AnaResult['dados_coletados']> | undefined): AnaResult {
  return {
    acao: 'enviar', mensagem: '', motivo_aprovacao: '', intencao: 'duvida_geral', urgente: false, encaminhar_humano: false,
    dados_coletados: { nome: dados?.nome ?? '', cpf: dados?.cpf ?? '', assunto: dados?.assunto ?? '', email: dados?.email ?? '' },
    proximo_passo: '',
  };
}

/** Devolve a mensagem à fila: a recuperação do monitor a processa no mesmo ciclo. */
export function reenfileirar(c: Conversa, messageId: string, agora: Date): Conversa {
  const iso = agora.toISOString();
  return {
    ...c,
    mensagens: c.mensagens.map(m => m.id === messageId
      ? { ...m, iaProcessada: true, iaExecucao: { estado: 'aguardando' as const, tentativas: m.iaExecucao?.tentativas ?? 0, desde: iso, retryEm: iso } }
      : m),
  };
}
