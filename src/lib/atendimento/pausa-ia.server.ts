import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, Json } from '@/integrations/supabase/types';
import type { Conversa } from '../mock-data';
import { JANELA_RETOMADA_MS, mensagemParaRetomar, pausaVencida, reenfileirar, type PausaIA } from './pausa-ia';

type Db = SupabaseClient<Database>;
export type TesteChave = { ok: true } | { ok: false; motivo: string };

/**
 * Testa o mesmo caminho que falhou: uma chamada de 1 token com a chave e o modelo da Anne. Não leva dado de cliente
 * e não ativa nada. Só roda enquanto a IA estiver pausada.
 */
export async function testarChaveClaude(f: typeof fetch = fetch): Promise<TesteChave> {
  const key = process.env['ANTHROPIC_API_KEY']?.trim();
  if (!key) return { ok: false, motivo: 'A chave do Claude (ANTHROPIC_API_KEY) não está configurada no servidor.' };
  const { MODELO_PADRAO_ANA } = await import('@/lib/ana-claude/claude.server');
  try {
    const r = await f('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model: process.env['ANA_MODELO'] || MODELO_PADRAO_ANA, max_tokens: 1, messages: [{ role: 'user', content: 'ok' }] }),
      signal: AbortSignal.timeout(10000),
    });
    if (r.ok) return { ok: true };
    return { ok: false, motivo: r.status === 401 || r.status === 403 ? 'O Claude ainda recusa a chave de acesso.' : `O Claude respondeu ${r.status}; novo teste no próximo ciclo.` };
  } catch {
    return { ok: false, motivo: 'Não foi possível falar com o Claude; novo teste no próximo ciclo.' };
  }
}

/** Áreas de trabalho com a IA pausada (só o campo da pausa; nunca o restante da área de trabalho). */
export async function pausasIA(db: Db): Promise<{ ownerId: string; pausa: PausaIA }[]> {
  const r = await db.from('office_workspace').select('owner_id,pausa:dados->anaPausa').eq('dados->anaPausa->>ativa', 'true');
  if (r.error) throw new Error('Área de trabalho indisponível.');
  return ((r.data ?? []) as unknown as { owner_id: string; pausa: PausaIA }[]).map(x => ({ ownerId: x.owner_id, pausa: x.pausa }));
}

/** Chamadas de hoje (dia de São Paulo) abaixo do limite configurado? Falha na leitura conta como "não". */
export async function limiteDoDiaLivre(db: Db, agora = new Date()): Promise<boolean> {
  const { limiteDiarioIA } = await import('./ia-orcamento.server');
  const dia = agora.toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
  const r = await db.from('ana_consumo_ia').select('chamadas').eq('dia', dia).maybeSingle();
  if (r.error) return false;
  return (r.data?.chamadas ?? 0) < limiteDiarioIA();
}

export const MOTIVO_LIMITE_ATINGIDO = 'O limite de chamadas à IA de hoje continua atingido. A Anne volta sozinha à meia-noite; para retomar antes, aumente ANA_LIMITE_CHAMADAS_DIA nos segredos do Lovable Cloud.';

/**
 * Pausas que já podem ser retomadas: a de chave sempre (a chave ainda é testada); a de limite depois da meia-noite ou,
 * antes disso, só se o limite tiver sido aumentado e houver folga hoje.
 */
export async function pausasProntas(db: Db, pausas: { ownerId: string; pausa: PausaIA }[], agora = new Date()) {
  const antesDaHora = pausas.filter(p => !pausaVencida(p.pausa, agora.getTime()));
  const livre = antesDaHora.length ? await limiteDoDiaLivre(db, agora) : false;
  return pausas.filter(p => pausaVencida(p.pausa, agora.getTime()) || livre);
}

async function reenfileirarPendentes(db: Db, ownerId: string, pausa: PausaIA | undefined, agora: Date) {
  // Só conversas com mensagem dentro da janela da retomada (24 h); antes eram todas as liberadas, num filtro `in` com
  // todos os ids (que falha quando os contatos crescem) e num corte de 1.000 contatos.
  const recentes = await db.from('casos').select('id').eq('owner_id', ownerId).gte('last_message_at', new Date(agora.getTime() - JANELA_RETOMADA_MS - 3600000).toISOString());
  if (recentes.error) return { reenfileiradas: 0, falhas: 1 };
  const { contatosLiberados, conversasPorIds } = await import('./conversas-lote.server');
  let rows: { data: { id: string; dados: unknown }[] };
  try {
    const liberadas = await contatosLiberados(db, (recentes.data ?? []).map(r => r.id));
    if (!liberadas.size) return { reenfileiradas: 0, falhas: 0 };
    rows = { data: await conversasPorIds(db, [...liberadas.keys()], 'id,dados') };
  } catch { return { reenfileiradas: 0, falhas: 1 }; }
  const { atualizarConversa } = await import('./ana.server');
  let reenfileiradas = 0, falhas = 0;
  for (const row of rows.data ?? []) {
    const alvo = mensagemParaRetomar(row.dados as unknown as Conversa, pausa, agora.getTime());
    if (!alvo) continue;
    let feito = false;
    try {
      await atualizarConversa(db, row.id, x => {
        feito = mensagemParaRetomar(x, pausa, agora.getTime()) === alvo;
        return feito ? reenfileirar(x, alvo, agora) : x;
      });
      if (feito) reenfileiradas++;
    } catch { falhas++; }
  }
  return { reenfileiradas, falhas };
}

/**
 * Desliga a pausa da IA de uma área de trabalho (CAS, preservando o restante) e devolve à fila as mensagens recebidas
 * durante ela. Quem chama já testou a chave.
 */
export async function retomarIA(db: Db, ownerId: string, autor: { nome: string; sistema: boolean }, agora = new Date()) {
  let pausa: PausaIA | undefined;
  for (let tentativa = 0; tentativa < 5; tentativa++) {
    const row = await db.from('office_workspace').select('dados,updated_at').eq('owner_id', ownerId).maybeSingle();
    if (row.error) throw new Error('Área de trabalho indisponível.');
    const dados = (row.data?.dados ?? {}) as Record<string, unknown> & { anaPausa?: PausaIA };
    if (!row.data || !dados.anaPausa?.ativa) return { retomada: false, reenfileiradas: 0, falhas: 0 };
    pausa = dados.anaPausa;
    const { anaPausa: _pausa, ...resto } = dados;
    const r = await db.from('office_workspace').update({ dados: resto as unknown as Json, updated_at: new Date().toISOString() }).eq('owner_id', ownerId).eq('updated_at', row.data.updated_at).select('owner_id');
    if (r.error) throw new Error('Não foi possível retomar a IA da Anne.');
    if (r.data?.length) break;
    if (tentativa === 4) throw new Error('Área de trabalho alterada ao mesmo tempo; tente de novo.');
  }
  const fila = await reenfileirarPendentes(db, ownerId, pausa, agora);
  await db.rpc('registrar_audit_log', {
    p_ator: autor.nome, p_perfil: autor.sistema ? 'sistema' : 'equipe', p_acao: 'pausaIA',
    p_resumo: `IA da Anne retomada: ${pausa?.tipo === 'limite' ? 'o limite diário de chamadas voltou a ter folga' : 'o Claude aceitou a chave'}. ${fila.reenfileiradas} mensagem(ns) recebida(s) na pausa voltaram para a fila${fila.falhas ? `; ${fila.falhas} não puderam ser conferidas` : ''}.`,
    p_status: 'sucesso',
  });
  return { retomada: true, ...fila };
}

/**
 * Etapa do monitor de 5 minutos: sem pausa, não faz nada (nem testa a chave). Com pausa, testa a chave e, se o Claude
 * aceitar, retoma. Chave ainda recusada vira falha da etapa, visível no painel de Automações. Pausa por limite diário
 * espera a meia-noite (ou um limite maior) sem contar como falha: ela é esperada e já aparece no Atendimento.
 */
export async function verificarPausaIA(db: Db, agora = new Date(), testar: () => Promise<TesteChave> = testarChaveClaude) {
  const pausas = await pausasIA(db);
  if (!pausas.length) return { pausadas: 0 };
  const prontas = await pausasProntas(db, pausas, agora);
  if (!prontas.length) return { pausadas: pausas.length, retomadas: 0, reenfileiradas: 0 };
  const teste = await testar();
  if (!teste.ok) throw new Error(`IA pausada: ${teste.motivo}`);
  let retomadas = 0, reenfileiradas = 0;
  for (const p of prontas) {
    const r = await retomarIA(db, p.ownerId, { nome: 'Monitor', sistema: true }, agora);
    if (r.retomada) { retomadas++; reenfileiradas += r.reenfileiradas; }
  }
  return { pausadas: pausas.length, retomadas, reenfileiradas };
}
