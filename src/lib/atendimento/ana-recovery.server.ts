import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';
import type { Conversa } from '../mock-data';
import { podeExecutarAna } from './ana-execution';
import { ultimaParaAnne } from './audio-anne';
import { processarAna, atualizarConversa } from './ana.server';
import { rastrear } from './rastreio';
import { avisarSemResposta, PREFIXO_AVISO_SEM_RESPOSTA, situacaoSemResposta } from './sem-resposta';
import { limitesCicloRobo } from './triagem-mensagem';

/** Mensagem nunca reivindicada: espera o webhook terminar antes de assumir que ele foi cortado. */
export const ESPERA_WEBHOOK_MS = 90000;
/**
 * Até aqui, mensagem nunca reivindicada é sempre respondida. Depois disso vale a regra de `sem-resposta.ts`
 * (15/12/2026): cliente novo ou marcação em andamento ainda é respondido pela Anne (até 24 h, entre 8h e 20h); os
 * demais ficam com a equipe, com aviso prioritário. Antes, a mensagem era esquecida sem resposta e sem aviso.
 */
export const JANELA_SEM_CLAIM_MS = 30 * 60000;
/** Resposta em envio sem confirmação há mais que isto: a equipe confere. */
export const ENVIO_SEM_CONFIRMACAO_MS = 10 * 60000;

/**
 * A última mensagem do cliente precisa de nova tentativa da Anne:
 * - reivindicada antes e liberada para repetir (`podeExecutarAna`: execução parada há 90 s ou nova tentativa vencida);
 * - nunca reivindicada, entre 90 s e 30 min: a chamada do webhook pode ter sido cortada antes de a Anne começar.
 */
export function precisaRecuperar(c: Conversa, agora: number): boolean {
  // Áudio do cliente não conta (a Anne nunca o responde): o texto mandado antes dele continua recuperável.
  const m = ultimaParaAnne(c.mensagens);
  // Recebida com a Anne pausada (07/12/2026): fica com a equipe, nunca é respondida depois da retomada.
  if (c.agenteAna?.humano || c.agenteAna?.pausa || m?.de !== 'cliente' || m.canal !== 'ultramsg' || m.tipo === 'audio' || m.recebidaNaPausaAnne) return false;
  if (m.iaExecucao) return podeExecutarAna(m, agora);
  const t = Date.parse(m.dataHora ?? '');
  if (m.iaProcessada || !Number.isFinite(t) || agora - t < ESPERA_WEBHOOK_MS) return false;
  return agora - t <= JANELA_SEM_CLAIM_MS || respostaAtrasada(c, agora);
}

/** Mensagem nunca assumida há mais de 30 min que a Anne ainda responde (cliente novo ou marcação em andamento). */
export function respostaAtrasada(c: Conversa, agora: number): boolean {
  return situacaoSemResposta(c, agora).tipo === 'anne';
}

/**
 * A Anne desistiu sem avisar ninguém: três tentativas esgotadas (a mensagem ficava "em andamento" para sempre) ou
 * resposta em envio sem confirmação há 10 min. A conversa passa para a equipe com o motivo.
 */
export function motivoEsgotada(c: Conversa, agora: number): string | undefined {
  const m = ultimaParaAnne(c.mensagens);
  if (c.agenteAna?.humano || m?.de !== 'cliente' || !m.iaExecucao) return undefined;
  const e = m.iaExecucao;
  const desde = Date.parse(e.desde);
  if (!Number.isFinite(desde)) return undefined;
  // Estacionada pela pausa da IA (aguardando sem horário): espera a retomada, não é desistência.
  if (e.tentativas >= 3 && (e.estado === 'executando' || (e.estado === 'aguardando' && !!e.retryEm)) && agora - desde >= 90000)
    return 'A Anne não conseguiu responder depois de 3 tentativas. Responda o cliente.';
  if (e.estado === 'enviando' && agora - desde >= ENVIO_SEM_CONFIRMACAO_MS && !c.mensagens.some(x => x.respostaAnaDe === m.id))
    return 'A resposta da Anne não foi confirmada. Confira no WhatsApp se chegou antes de responder.';
  return undefined;
}

/** Leitura das conversas: 24 h de resposta atrasada, mais a espera até as 8h. */
export const JANELA_RECUPERACAO_MS = 36 * 3600000;
/** Avisos de mensagem sem resposta gravados por ciclo (o resto fica para o próximo). */
const AVISOS_POR_CICLO = 15;

export interface OpcoesRecuperacao {
  /** Leitura do chat antes de uma resposta atrasada; false = não deu para conferir, a resposta espera. */
  conferirNoWhatsApp?: (caso: { id: string; owner_id: string }, contato: string) => Promise<boolean>;
}

export async function recuperarAna(db: SupabaseClient<Database>, request: Request, agora = new Date(), o: OpcoesRecuperacao = {}) {
  // Só conversas com mensagem nas últimas 36 h. Antes: todas as conversas liberadas, com o histórico inteiro, a cada
  // ciclo, e um filtro `in` com todos os ids (que passa do tamanho de URL aceito quando os contatos crescem).
  const desde = new Date(agora.getTime() - JANELA_RECUPERACAO_MS).toISOString();
  const rows = await db.from('casos').select('id,owner_id,dados').gte('last_message_at', desde).order('last_message_at', { ascending: false }).limit(150);
  if (rows.error) throw new Error('Conversas indisponíveis.');
  const ids = (rows.data ?? []).map(r => r.id);
  if (!ids.length) return { processados: 0, devolvidas: 0 };
  const contatos = await db.from('atendimento_contatos_teste').select('conversa_id,contato_externo').eq('canal', 'ultramsg').eq('status', 'liberado').in('conversa_id', ids);
  if (contatos.error) throw new Error('Contatos indisponíveis.');
  const liberadas = new Map((contatos.data ?? []).map(c => [c.conversa_id, c.contato_externo]));
  const lista = (rows.data ?? []).filter(r => liberadas.has(r.id)).map(r => ({ id: r.id, owner: r.owner_id, c: r.dados as unknown as Conversa }));
  const t = agora.getTime();

  let devolvidas = 0;
  for (const { id, c } of lista) {
    const motivo = motivoEsgotada(c, t);
    const alvo = ultimaParaAnne(c.mensagens)?.id;
    if (!motivo || !alvo) continue;
    await atualizarConversa(db, id, x => {
      if (ultimaParaAnne(x.mensagens)?.id !== alvo || motivoEsgotada(x, t) !== motivo) return x;
      return {
        ...x,
        agenteAna: { ...x.agenteAna, humano: true, erro: motivo, proximoPasso: motivo },
        mensagens: x.mensagens.map(m => m.id === alvo && m.iaExecucao ? { ...m, iaExecucao: { ...m.iaExecucao, estado: m.iaExecucao.estado === 'enviando' ? 'incerta' as const : 'concluida' as const } } : m),
        timeline: [...x.timeline, { data: agora.toISOString(), evento: motivo }],
      };
    }).then(() => { devolvidas++; }, e => console.error('Conversa não devolvida à equipe', e));
  }

  const ordem = (c: Conversa) => { const m = ultimaParaAnne(c.mensagens); return String(m?.iaExecucao?.desde ?? m?.dataHora ?? ''); };
  const candidatos = lista.filter(({ c }) => precisaRecuperar(c, t)).sort((a, b) => ordem(a.c).localeCompare(ordem(b.c))).slice(0, 2);
  const conferir = o.conferirNoWhatsApp ?? (async (caso: { id: string; owner_id: string }, contato: string) => (await import('./resgate-mensagens.server')).conferirConversaNoWhatsApp(db, caso, contato, agora));
  let processados = 0, semConferencia = 0;
  await Promise.all(candidatos.map(async ({ id, owner, c }) => {
    let m = ultimaParaAnne(c.mensagens);
    if (!m) return;
    // Resposta atrasada: antes, o chat do WhatsApp é lido (a equipe pode ter respondido pelo celular, ou o cliente ter
    // escrito mais, enquanto o sistema não gravava). Sem essa leitura, espera o próximo ciclo.
    if (!m.iaExecucao && respostaAtrasada(c, t)) {
      if (!(await conferir({ id, owner_id: owner }, liberadas.get(id) ?? ''))) { semConferencia++; return; }
      const nova = await db.from('casos').select('dados').eq('id', id).single();
      if (nova.error) return;
      const atual = nova.data.dados as unknown as Conversa;
      if (!precisaRecuperar(atual, Math.max(t, Date.now()))) return;
      m = ultimaParaAnne(atual.mensagens)!;
      rastrear({ etapa: 'decisao', motivo: 'resposta_atrasada', mensagem: m.id, conversa: id, origem: 'recuperacao', detalhe: { atrasoMin: Math.round((t - Date.parse(m.dataHora ?? '')) / 60000) } });
    }
    processados++;
    await processarAna(db, id, m.id, request, { origem: 'recuperacao' });
  }));
  const avisadas = await avisarConversasSemResposta(db, lista, agora);
  return { processados, devolvidas, ...(avisadas ? { avisadas } : {}), ...(semConferencia ? { semConferencia } : {}) };
}

/**
 * Mensagem legítima sem resposta, sem equipe e sem aviso (`sem-resposta.ts`): aviso prioritário na conversa e registro
 * do motivo. Com a Anne pausada ou desligada, o aviso é o da pausa (`pausa-geral.ts`), não este.
 */
export async function avisarConversasSemResposta(db: SupabaseClient<Database>, lista: { id: string; owner: string; c: Conversa }[], agora: Date): Promise<number> {
  const t = agora.getTime();
  const alvo = lista.filter(x => situacaoSemResposta(x.c, t).tipo === 'equipe').slice(0, AVISOS_POR_CICLO);
  if (!alvo.length) return 0;
  const cfg = await db.from('atendimento_canal_config').select('canal_ativo,agente_ativo').eq('id', true).maybeSingle();
  if (cfg.error) throw new Error('Configuração do canal indisponível.');
  if (cfg.data?.canal_ativo !== 'ultramsg' || cfg.data.agente_ativo === false) return 0;
  const { modoPadraoDoDono } = await import('./resgate-mensagens.server');
  const limites = limitesCicloRobo(process.env);
  let avisadas = 0;
  for (const { id, owner } of alvo) {
    const modo = await modoPadraoDoDono(db, owner);
    let aviso: { mensagem: string; motivo: string } | undefined;
    await atualizarConversa(db, id, x => {
      aviso = undefined;
      const s = situacaoSemResposta(x, t, modo);
      const y = avisarSemResposta(x, agora, modo, limites);
      if (s.tipo === 'equipe' && y !== x && (y.avisosEquipe ?? []).some(a => a.id === `${PREFIXO_AVISO_SEM_RESPOSTA}${s.mensagemId}`)) aviso = { mensagem: s.mensagemId, motivo: s.motivo };
      return y;
    }).catch(e => { aviso = undefined; console.error('Aviso de mensagem sem resposta não gravado', e instanceof Error ? e.message : 'erro'); });
    const feito = aviso as { mensagem: string; motivo: string } | undefined;
    if (!feito) continue;
    avisadas++;
    rastrear({ etapa: 'sem_resposta', motivo: feito.motivo, mensagem: feito.mensagem, conversa: id, origem: 'monitor' });
    await db.rpc('registrar_audit_log', { p_ator: 'Anne', p_perfil: 'sistema', p_acao: 'anneSemResposta', p_resumo: feito.motivo === 'turno_sem_resposta' ? 'Mensagem lida pela Anne e sem resposta; equipe avisada' : 'Mensagem que a Anne não chegou a atender; equipe avisada', p_status: 'erro' }).then(() => undefined, () => undefined);
  }
  return avisadas;
}

/** Turnos adiados por falta de leitura da agenda são retomados se a última mensagem chegou nos últimos 30 min. */
export const JANELA_AGENDA_ADIADA_MS = 30 * 60000;
/** O monitor renova o token compartilhado do ProJuris que venceria antes da próxima verificação (5 min + folga). */
export const MARGEM_TOKEN_PROJURIS_MS = 6 * 60000;

/** Turno adiado por falta de leitura da agenda (`agenda-adiada.ts`) e pronto para a nova tentativa. */
export function agendaAdiadaPronta(c: Conversa, agora: number): boolean {
  const m = ultimaParaAnne(c.mensagens);
  return !!m?.iaExecucao?.adiadaAgenda && precisaRecuperar(c, agora);
}

export interface OpcoesAgendaAdiada {
  /** Renovação do token compartilhado do ProJuris (padrão: cliente do servidor, margem de 6 min). */
  renovarToken?: () => Promise<string>;
  /** Leitura curta do chat antes da Anne (mensagem apagada para todos), como no webhook. */
  conferirExclusoes?: (conversaId: string) => Promise<unknown>;
  processar?: (conversaId: string, mensagemId: string) => Promise<void>;
}

/**
 * Primeira etapa do monitor de 5 min (14/12/2026):
 * 1. mantém válido o token compartilhado do ProJuris (o webhook usa o token obtido aqui, onde o ProJuris aceita o
 *    pedido; ver `projuris/token-compartilhado.server.ts`);
 * 2. retoma, antes das etapas pesadas, os turnos da Anne adiados por falta de leitura da agenda: a leitura ao vivo é
 *    feita de novo aqui e o cliente recebe os horários reais. Até 2 por ciclo; a mensagem apagada é conferida antes.
 * Só conversas com mensagem nos últimos 30 min e contato liberado (a leitura é pequena: nunca todas as conversas).
 */
export async function recuperarAgendaAdiada(db: SupabaseClient<Database>, request: Request, agora = new Date(), o: OpcoesAgendaAdiada = {}) {
  let token: string;
  try {
    token = await (o.renovarToken ?? (async () => (await import('../projuris/cliente.server')).projuris.garantirToken(MARGEM_TOKEN_PROJURIS_MS)))();
  } catch (e) {
    token = `falha: ${(e as { tipo?: string }).tipo ?? 'erro'}`;
  }
  const desde = new Date(agora.getTime() - JANELA_AGENDA_ADIADA_MS).toISOString();
  const rows = await db.from('casos').select('id,dados').gte('last_message_at', desde).order('last_message_at', { ascending: false }).limit(40);
  if (rows.error) throw new Error('Conversas indisponíveis.');
  const t = agora.getTime();
  const prontas = (rows.data ?? []).map(r => ({ id: r.id, c: r.dados as unknown as Conversa })).filter(({ c }) => agendaAdiadaPronta(c, t));
  if (!prontas.length) return { token, adiadas: 0, retomadas: 0 };
  const contatos = await db.from('atendimento_contatos_teste').select('conversa_id,contato_externo').eq('canal', 'ultramsg').eq('status', 'liberado').in('conversa_id', prontas.map(p => p.id));
  if (contatos.error) throw new Error('Contatos indisponíveis.');
  const contato = new Map((contatos.data ?? []).map(x => [x.conversa_id, x.contato_externo]));
  const ordem = (c: Conversa) => String(ultimaParaAnne(c.mensagens)?.iaExecucao?.desde ?? '');
  const alvo = prontas.filter(p => contato.has(p.id)).sort((a, b) => ordem(a.c).localeCompare(ordem(b.c))).slice(0, 2);
  const conferir = o.conferirExclusoes ?? (async (conversaId: string) => {
    const { conferirExclusoesConversa } = await import('./exclusao-whatsapp.server');
    return conferirExclusoesConversa(db, conversaId, { contato: contato.get(conversaId) ?? undefined, limite: 20, timeoutMs: 2500, origem: 'antes da Anne (agenda adiada)' });
  });
  const processar = o.processar ?? (async (conversaId: string, mensagemId: string) => {
    const { protegerTurno } = await import('./turno-tempo');
    await protegerTurno(request, () => processarAna(db, conversaId, mensagemId, request, { origem: 'recuperacao' }));
  });
  await Promise.all(alvo.map(async ({ id, c }) => {
    const m = ultimaParaAnne(c.mensagens);
    if (!m) return;
    await conferir(id).catch(() => undefined);
    await processar(id, m.id);
  }));
  return { token, adiadas: prontas.length, retomadas: alvo.length };
}
