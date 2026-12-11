import type { Conversa, Mensagem } from '../mock-data';
import { audioDoCliente, ultimaParaAnne } from './audio-anne';

/**
 * Turno do cliente e agrupamento de mensagens consecutivas (regras puras, usadas no webhook, na Anne e no simulador).
 *
 * Causa raiz do erro de 30/11/2026: a cliente respondeu "14h" e, logo depois, "Hoje". Cada mensagem era tratada
 * sozinha. A resposta à primeira era descartada porque chegou outra mensagem (regra certa, para não responder
 * duas vezes), e a leitura determinística do horário só olhava a última ("Hoje", sem hora). O modelo, que via o
 * histórico, entendeu a escolha e pediu o nome; o servidor não tinha gravado nada e, com o nome, voltou a perguntar
 * o horário. Aqui o turno passa a ser a unidade: tudo o que o cliente mandou desde a última mensagem do escritório.
 */

/** Silêncio que encerra o agrupamento (renovado a cada nova mensagem do cliente). */
export const JANELA_AGRUPAMENTO_MS = 4000;
/** Limite do agrupamento a partir da primeira mensagem do turno, para uma conversa longa não atrasar a resposta. */
export const MAXIMO_AGRUPAMENTO_MS = 12000;
/** Mensagens sem resposta mais antigas que isto (em relação à mais nova) já não fazem parte do mesmo turno. */
export const IDADE_MAXIMA_TURNO_MS = 30 * 60000;
export const LIMITE_MENSAGENS_TURNO = 8;

export interface TurnoCliente {
  /** Mensagens do turno em ordem cronológica (a mais nova por último). */
  mensagens: Mensagem[];
  ids: string[];
  /** Textos não vazios do turno, em ordem cronológica. */
  textos: string[];
  /** Texto do turno: igual ao da mensagem quando ela está sozinha; senão, uma mensagem por linha. */
  texto: string;
}

/** Instante em que a mensagem chegou ao servidor (ou, nas antigas, o horário do WhatsApp). */
export function instanteMensagem(m: Pick<Mensagem, 'recebidaEm' | 'dataHora'>): number {
  const t = Date.parse(m.recebidaEm ?? m.dataHora ?? '');
  return Number.isFinite(t) ? t : Number.NaN;
}

const VAZIO: TurnoCliente = { mensagens: [], ids: [], textos: [], texto: '' };

/**
 * Mensagens do cliente ainda sem resposta do escritório neste canal, até `ateId` (inclusive), em ordem cronológica.
 * Áudio (sem resposta automática), mensagens apagadas e as separadas pelo filtro comercial ficam de fora; notas do
 * sistema não interrompem o turno.
 */
export function turnoDoCliente(c: Pick<Conversa, 'mensagens'>, canal: string, ateId?: string): TurnoCliente {
  const msgs = c.mensagens ?? [];
  const fim = ateId ? msgs.findIndex(m => m.id === ateId) : msgs.length - 1;
  if (fim < 0) return VAZIO;
  const coletadas: { m: Mensagem; i: number }[] = [];
  for (let i = fim; i >= 0; i--) {
    const m = msgs[i]!;
    if (m.canal && m.canal !== canal) continue;
    if (m.de === 'escritorio') break;
    // Propaganda/robô já separado pelo filtro comercial não contamina o pedido real que vem depois.
    if (m.de !== 'cliente' || m.tipo === 'audio' || m.apagadaParaTodos || m.filtroComercial) continue;
    coletadas.push({ m, i });
  }
  if (!coletadas.length) return VAZIO;
  coletadas.sort((a, b) => {
    const ta = instanteMensagem(a.m), tb = instanteMensagem(b.m);
    return ((Number.isFinite(ta) && Number.isFinite(tb)) ? ta - tb : 0) || a.i - b.i;
  });
  const tUltima = instanteMensagem(coletadas.at(-1)!.m);
  const dentro = coletadas
    .filter(x => { const t = instanteMensagem(x.m); return !Number.isFinite(tUltima) || !Number.isFinite(t) || tUltima - t <= IDADE_MAXIMA_TURNO_MS; })
    .slice(-LIMITE_MENSAGENS_TURNO)
    .map(x => x.m);
  const textos = dentro.map(m => (m.texto ?? '').trim()).filter(Boolean);
  return { mensagens: dentro, ids: dentro.map(m => m.id), textos, texto: dentro.length === 1 ? dentro[0]!.texto ?? '' : textos.join('\n') };
}

/**
 * Turno do cliente que veio antes da última mensagem do escritório (a que a Anne respondeu por último): por exemplo
 * "14h" + "Hoje" antes de "pode me informar seu nome completo?". Vazio se o escritório falou duas vezes seguidas.
 */
export function turnoAnteriorDoCliente(c: Pick<Conversa, 'mensagens'>, canal: string, ateId?: string): TurnoCliente {
  const msgs = c.mensagens ?? [];
  const mesmoCanal = (m: Mensagem) => !m.canal || m.canal === canal;
  let i = ateId ? msgs.findIndex(m => m.id === ateId) : msgs.length - 1;
  if (i < 0) return VAZIO;
  while (i >= 0 && !(msgs[i]!.de === 'escritorio' && mesmoCanal(msgs[i]!))) i--;
  for (let j = i - 1; j >= 0; j--) {
    const m = msgs[j]!;
    if (!mesmoCanal(m)) continue;
    if (m.de === 'escritorio') return VAZIO;
    if (m.de === 'cliente') return turnoDoCliente(c, canal, m.id);
  }
  return VAZIO;
}

export type DecisaoAgrupamento =
  | { acao: 'processar'; mensagemId: string; mensagens: number }
  | { acao: 'esperar'; ms: number }
  | { acao: 'encerrar'; motivo: 'mais_nova' | 'respondida' | 'audio' | 'apagada' };

export interface OpcoesAgrupamento { janelaMs?: number; maximoMs?: number }

/** Janela configurável no servidor (`ANNE_AGRUPAMENTO_MS`; 0 desliga o agrupamento, como nos testes do webhook). */
export function janelaAgrupamento(env: Record<string, string | undefined> = process.env): OpcoesAgrupamento {
  const bruto = env['ANNE_AGRUPAMENTO_MS'];
  const janela = bruto === undefined || bruto === '' ? JANELA_AGRUPAMENTO_MS : Number(bruto);
  if (!Number.isFinite(janela) || janela <= 0) return { janelaMs: 0, maximoMs: 0 };
  return { janelaMs: janela, maximoMs: Math.max(janela, Math.round(janela * (MAXIMO_AGRUPAMENTO_MS / JANELA_AGRUPAMENTO_MS))) };
}

/**
 * Decide, para a mensagem recebida por este webhook, se espera mais um pouco, se processa o turno ou se deixa
 * para o webhook da mensagem mais nova. Só a mensagem mais nova processa (a Anne responde ao turno inteiro);
 * o limite máximo força o processamento quando o cliente não para de escrever e nada está em andamento.
 */
export function decidirAgrupamento(c: Pick<Conversa, 'mensagens'>, canal: string, mensagemId: string, agora: number, o: OpcoesAgrupamento = {}): DecisaoAgrupamento {
  const janela = o.janelaMs ?? JANELA_AGRUPAMENTO_MS;
  const maximo = o.maximoMs ?? MAXIMO_AGRUPAMENTO_MS;
  const msgs = c.mensagens ?? [];
  const alvo = msgs.find(m => m.id === mensagemId);
  // Gravada mas não lida de volta: processa assim mesmo (a Anne confere tudo de novo e nunca responde duas vezes).
  if (!alvo) return { acao: 'processar', mensagemId, mensagens: 1 };
  // Áudio do cliente nunca chama a Anne; e, para ela, não é a mensagem mais nova (o texto antes dele continua na vez).
  if (audioDoCliente(alvo)) return { acao: 'encerrar', motivo: 'audio' };
  const ultima = ultimaParaAnne(msgs);
  // Apagada para todos (11/12/2026): nunca é respondida. O webhook dela cuida da mensagem real mais nova do cliente,
  // ainda sem resposta, cujo próprio webhook pode já ter terminado esperando por esta.
  if (alvo.apagadaParaTodos) {
    if (!ultima || ultima.de !== 'cliente' || (ultima.canal && ultima.canal !== canal) || ultima.iaProcessada || ultima.iaExecucao) return { acao: 'encerrar', motivo: 'apagada' };
    return decidirAgrupamento(c, canal, ultima.id, agora, o);
  }
  if (!ultima) return { acao: 'encerrar', motivo: 'respondida' };
  if (ultima.id !== mensagemId) {
    if (ultima.de !== 'cliente' || (ultima.canal && ultima.canal !== canal)) return { acao: 'encerrar', motivo: 'respondida' };
    const turno = turnoDoCliente(c, canal);
    const primeira = turno.mensagens[0];
    const andamento = turno.mensagens.some(m => m.iaExecucao && (m.iaExecucao.estado === 'executando' || m.iaExecucao.estado === 'enviando'));
    const idade = primeira ? agora - instanteMensagem(primeira) : 0;
    if (!andamento && !ultima.iaProcessada && !ultima.iaExecucao && Number.isFinite(idade) && idade >= maximo) return { acao: 'processar', mensagemId: ultima.id, mensagens: turno.ids.length };
    return { acao: 'encerrar', motivo: 'mais_nova' };
  }
  const turno = turnoDoCliente(c, canal, mensagemId);
  const n = Math.max(1, turno.ids.length);
  if (janela <= 0) return { acao: 'processar', mensagemId, mensagens: n };
  const quieto = agora - instanteMensagem(alvo);
  if (!Number.isFinite(quieto) || quieto >= janela) return { acao: 'processar', mensagemId, mensagens: n };
  const idade = agora - instanteMensagem(turno.mensagens[0] ?? alvo);
  if (Number.isFinite(idade) && idade >= maximo) return { acao: 'processar', mensagemId, mensagens: n };
  const restante = Math.min(janela - Math.max(0, quieto), Number.isFinite(idade) ? maximo - idade : janela);
  return { acao: 'esperar', ms: Math.max(100, Math.min(janela, restante)) };
}

export interface ResultadoAgrupamento { mensagemId?: string; motivo: 'processar' | 'mais_nova' | 'respondida' | 'audio' | 'apagada' | 'leitura_falhou' | 'limite'; esperouMs: number; mensagens: number }

/**
 * Espera o cliente terminar de escrever (janela renovada a cada nova mensagem, com limite) e devolve a mensagem
 * cujo turno deve ser processado, ou nada quando o webhook de uma mensagem mais nova cuida dele.
 */
export async function aguardarAgrupamento(p: {
  ler: () => Promise<Pick<Conversa, 'mensagens'> | undefined>;
  canal: string;
  mensagemId: string;
  agora?: () => number;
  dormir?: (ms: number) => Promise<void>;
  opcoes?: OpcoesAgrupamento;
}): Promise<ResultadoAgrupamento> {
  const agora = p.agora ?? Date.now;
  const dormir = p.dormir ?? (ms => new Promise<void>(r => setTimeout(r, ms)));
  const inicio = agora();
  for (let i = 0; i < 12; i++) {
    let c: Pick<Conversa, 'mensagens'> | undefined;
    try { c = await p.ler(); } catch { c = undefined; }
    if (!c) return { mensagemId: p.mensagemId, motivo: 'leitura_falhou', esperouMs: agora() - inicio, mensagens: 1 };
    const d = decidirAgrupamento(c, p.canal, p.mensagemId, agora(), p.opcoes);
    if (d.acao === 'processar') return { mensagemId: d.mensagemId, motivo: 'processar', esperouMs: agora() - inicio, mensagens: d.mensagens };
    if (d.acao === 'encerrar') return { motivo: d.motivo, esperouMs: agora() - inicio, mensagens: 0 };
    await dormir(d.ms);
  }
  return { mensagemId: p.mensagemId, motivo: 'limite', esperouMs: agora() - inicio, mensagens: 1 };
}

/**
 * Mensagem do cliente apagada para todos antes da resposta (11/12/2026): a mensagem real mais nova do cliente que
 * sobrou no turno, ainda sem resposta (livre ou só agrupada com a apagada), para a Anne responder ao que ficou.
 * Nada quando não há o que responder (o escritório já falou depois, outra resposta está em andamento).
 */
export function substitutaDaApagada(c: Pick<Conversa, 'mensagens'>, canal: string, apagadaId: string): string | undefined {
  const apagada = c.mensagens.find(m => m.id === apagadaId);
  if (!apagada?.apagadaParaTodos || apagada.de !== 'cliente') return undefined;
  const ultima = ultimaParaAnne(c.mensagens);
  if (!ultima || ultima.id === apagadaId || ultima.de !== 'cliente' || (ultima.canal && ultima.canal !== canal) || ultima.tipo === 'audio') return undefined;
  if (ultima.iaExecucao || (ultima.iaProcessada && ultima.agrupadaCom !== apagadaId)) return undefined;
  return ultima.id;
}

/** Devolve à vez as mensagens do turno que estavam agrupadas com a apagada (elas voltam a ser respondidas). */
export function soltarAgrupadasCom<T extends Pick<Conversa, 'mensagens'>>(c: T, apagadaId: string): T {
  if (!c.mensagens.some(m => m.agrupadaCom === apagadaId && !m.iaExecucao)) return c;
  return { ...c, mensagens: c.mensagens.map(m => { if (m.agrupadaCom !== apagadaId || m.iaExecucao) return m; const { iaProcessada: _p, agrupadaCom: _a, ...livre } = m; return livre; }) };
}

/**
 * Lugar da resposta da Anne na conversa: logo depois da mensagem respondida. Se o cliente escreveu de novo entre o
 * envio e a gravação, a mensagem nova continua por último e é atendida como um novo turno (antes ela ficava antes da
 * resposta, como se já respondida, e nunca era processada).
 */
export function inserirRespostaAna(mensagens: Mensagem[], resposta: Mensagem, origemId: string): Mensagem[] {
  const i = mensagens.findIndex(m => m.id === origemId);
  if (i < 0) return [...mensagens, resposta];
  const depois = mensagens.slice(i + 1).findIndex(m => m.de === 'cliente' && (!m.canal || !resposta.canal || m.canal === resposta.canal));
  if (depois < 0) return [...mensagens, resposta];
  const pos = i + 1 + depois;
  return [...mensagens.slice(0, pos), resposta, ...mensagens.slice(pos)];
}
