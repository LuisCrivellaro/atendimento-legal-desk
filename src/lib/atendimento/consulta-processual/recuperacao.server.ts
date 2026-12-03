/**
 * Etapa do monitor (03/12/2026): pedidos de andamento que ficaram sem resposta. Lê só as conversas com mensagem nas
 * últimas 3 h (filtro no banco, contatos em lotes), escolhe o pedido claro sem nenhuma resposta do escritório
 * (`recuperacao.ts`) e tenta uma vez por mensagem, com prazo curto (rota do agendador):
 * - consulta ligada: a consulta roda de novo (prazo de 12 s; passou, vai ao Fernando);
 * - consulta desligada: mensagem fixa de encaminhamento e pendência do Fernando;
 * - a consulta não pôde agir (equipe em atendimento, Anne pausada…): pendência do Fernando e aviso prioritário.
 * Nada é reenviado quando o envio anterior ficou incerto; o log não traz nome, telefone nem texto.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';
import { defaultAutomations, type AIMode } from '../../atendimento';
import type { Conversa } from '../../mock-data';
import { registrarAviso } from '../avisos-equipe';
import { contatosLiberados } from '../conversas-lote.server';
import { lerConfigSecretaria } from '../secretaria/config';
import { modoEfetivo } from '../secretaria/modos';
import { telefoneRemetenteAna } from '../telegram-intake';
import { registrarPendenciaConsulta } from './encaminhamento';
import { PRAZO_RECUPERACAO_MS, tentarConsultaProcessual } from './fluxo.server';
import { nomeDoContato, type PortasConsultaProcessual } from './fluxo';
import { marcarRecuperada, pedidoSemResposta, RECUPERAR_ATE_MS } from './recuperacao';

type Db = SupabaseClient<Database>;

/** No máximo duas tentativas por ciclo, e nenhuma nova depois de 5 s (o ciclo inteiro tem cerca de 22 s). */
const MAX_POR_CICLO = 2;
const INICIAR_ATE_MS = 5000;

export async function recuperarPedidosSemResposta(db: Db, agora = new Date(), opcoes: { portas?: PortasConsultaProcessual } = {}): Promise<Record<string, unknown>> {
  const inicio = Date.now();
  const canal = await db.from('atendimento_canal_config').select('canal_ativo,agente_ativo').eq('id', true).maybeSingle();
  if (canal.error) throw new Error('Configuração do canal indisponível.');
  if (!canal.data?.agente_ativo || canal.data.canal_ativo !== 'ultramsg') return { pulada: 'Anne ou WhatsApp desligados' };
  const desde = new Date(agora.getTime() - RECUPERAR_ATE_MS).toISOString();
  const rows = await db.from('casos').select('id,owner_id,dados').gte('last_message_at', desde).order('last_message_at', { ascending: false }).limit(150);
  if (rows.error) throw new Error('Conversas indisponíveis.');
  const candidatas = (rows.data ?? []).flatMap(r => { const p = pedidoSemResposta(r.dados as unknown as Conversa, agora); return p ? [{ id: r.id, owner: r.owner_id, pedido: p }] : []; });
  if (!candidatas.length) return { verificadas: rows.data?.length ?? 0, candidatas: 0 };
  const contatos = await contatosLiberados(db, candidatas.map(x => x.id));
  const { atualizarConversa } = await import('../ana.server');
  let recuperadas = 0, pendencias = 0, puladas = 0;
  for (const x of candidatas.filter(c => contatos.has(c.id)).slice(0, MAX_POR_CICLO)) {
    if (Date.now() - inicio > INICIAR_ATE_MS) break;
    const contato = contatos.get(x.id)!;
    const telefone = telefoneRemetenteAna('ultramsg', { contato_externo: contato }, x.pedido.mensagemId);
    if (!telefone) { puladas++; continue; }
    const ws = await db.from('office_workspace').select('dados').eq('owner_id', x.owner).maybeSingle();
    if (ws.error) { puladas++; continue; }
    const state = (ws.data?.dados ?? {}) as { secretaria?: unknown; automations?: { modoIA?: AIMode } };
    const modoPadrao = state.automations?.modoIA ?? defaultAutomations.modoIA;
    // Uma tentativa por mensagem (CAS): outra execução do monitor ou o webhook nunca repetem. Humano e Bloqueado
    // são decisão da equipe: nada a recuperar.
    let reivindicada = false;
    await atualizarConversa(db, x.id, c => {
      reivindicada = false;
      if (pedidoSemResposta(c, agora)?.mensagemId !== x.pedido.mensagemId) return c;
      if (['humano', 'bloqueado'].includes(modoEfetivo(c, modoPadrao).modo)) return c;
      reivindicada = true;
      return marcarRecuperada(c, x.pedido.mensagemId);
    });
    if (!reivindicada) { puladas++; continue; }
    const r = await tentarConsultaProcessual(db, {
      conversaId: x.id, owner: x.owner, mensagemId: x.pedido.mensagemId, telefone, contato, texto: x.pedido.texto, turnoIds: x.pedido.turnoIds,
      fase: 'recuperacao', state, marcarEfeito: async () => undefined, prazoMs: PRAZO_RECUPERACAO_MS, ...(opcoes.portas ? { portas: opcoes.portas } : {}),
    }).catch(() => 'erro' as const);
    if (r === 'tratada') { recuperadas++; continue; }
    // Não pôde responder: o pedido entra na fila do Fernando (relatório 09h/16h) com aviso prioritário na conversa.
    const responsavel = lerConfigSecretaria(state.secretaria).encaminhamento.responsavel || 'Fernando';
    await atualizarConversa(db, x.id, c => registrarAviso(registrarPendenciaConsulta(c, { conversaId: x.id, mensagemId: x.pedido.mensagemId, texto: x.pedido.texto, nomeCliente: nomeDoContato(c) ?? '', telefone, responsavelPadrao: responsavel }, { destino: 'fernando', motivo: 'pedido_sem_resposta', motivoRelatorio: 'Andamento do processo: pedido sem resposta automática' }, agora), {
      id: `consulta-processual:sem-resposta:${x.pedido.mensagemId}`, tipo: 'projuris', prioridade: true, criadoEm: agora.toISOString(),
      texto: 'Pedido de andamento do processo sem resposta automática há mais de 3 minutos. Está na fila do Fernando; conferir a conversa e responder ao cliente.',
    })).then(() => { pendencias++; }, () => undefined);
  }
  console.log(JSON.stringify({ evento: 'anne_consulta_recuperacao', candidatas: candidatas.length, recuperadas, pendencias, puladas, ms: Date.now() - inicio }));
  return { verificadas: rows.data?.length ?? 0, candidatas: candidatas.length, recuperadas, pendencias, puladas };
}
