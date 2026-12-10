import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';
import type { Conversa } from '../mock-data';
import { newMessage } from '../atendimento';
import { ultimaParaAnne } from './audio-anne';
import { inserirRespostaAna } from './turno-cliente';
import { PREFIXO_AVISO_CONSULTA_EQUIPE, registrarPassagemConsulta, type DecisaoConsulta } from './intencao-consulta-agendada';

/**
 * Resposta do servidor para quem tem consulta marcada (10/12/2026, docs/ANNE_INTENCAO_CONSULTA_2026-12-10.md), sem
 * modelo e sem tocar na agenda. Duas saídas:
 * - `equipe`: passagem de fato. Primeiro grava (conversa com a equipe, Anne sem responder nesta conversa, aviso
 *   prioritário único com a consulta mantida e o pedido do cliente, linha do tempo); só depois envia o texto fixo.
 *   Se o envio não sai, o aviso diz isso e a equipe responde; envio incerto nunca é repetido sozinho.
 * - `dados`, `manter`, `cortesia`: texto determinístico com os dados conferidos (horário e link do recibo).
 * Nada aqui cancela, remarca, oferece horário ou reabre o agendamento.
 */

type Db = SupabaseClient<Database>;

export interface EntradaConsultaAgendada {
  conversaId: string;
  messageId: string;
  canal: 'ultramsg' | 'telegram';
  contato: string;
  controleHumanoEm: string | undefined;
  /** Horário da consulta marcada (recibo); a gravação confere que continua o mesmo. */
  inicio: string;
  decisao: DecisaoConsulta;
  /** Texto do turno do cliente, só para o aviso interno da equipe. */
  textoCliente: string;
  /** Marca a mensagem como "enviando" antes do canal (a recuperação nunca reenvia). */
  marcarEfeito: () => Promise<unknown>;
}

export type ResultadoConsultaAgendada = 'enviado' | 'nao_enviado' | 'incerto' | 'conversa_mudou';

/** Acrescenta ao aviso desta passagem o que aconteceu com o envio (só quando ele não saiu). */
function anotarEnvio(c: Conversa, messageId: string, nota: string): Conversa {
  const id = `${PREFIXO_AVISO_CONSULTA_EQUIPE}${messageId}`;
  return {
    ...c,
    avisosEquipe: (c.avisosEquipe ?? []).map(a => a.id === id && !a.texto.includes(nota) ? { ...a, texto: `${a.texto} ${nota}` } : a),
    timeline: [...c.timeline, { data: new Date().toISOString(), evento: `Anne: ${nota}` }],
  };
}

const concluir = (ids: string[], estado: 'concluida' | 'incerta' = 'concluida') => (c: Conversa): Conversa => ({
  ...c,
  mensagens: c.mensagens.map(m => ids.includes(m.id) && m.iaExecucao ? { ...m, iaProcessada: true, iaExecucao: { ...m.iaExecucao, estado } } : m),
});

export async function responderComConsultaAgendada(db: Db, e: EntradaConsultaAgendada): Promise<ResultadoConsultaAgendada> {
  const { atualizarConversa } = await import('./ana.server');
  const d = e.decisao;
  const texto = d.resposta ?? '';
  const equipe = d.fluxo === 'equipe';
  const auditar = (resumo: string, status: 'sucesso' | 'erro' | 'bloqueado' = 'sucesso') =>
    db.rpc('registrar_audit_log', { p_ator: 'Anne', p_perfil: 'sistema', p_acao: equipe ? 'consultaAgendadaEquipe' : 'consultaAgendadaResposta', p_resumo: resumo.slice(0, 300), p_status: status });
  // 1. Grava antes de enviar: a passagem vale mesmo que o envio falhe (a equipe nunca fica sem saber).
  let gravou = false;
  await atualizarConversa(db, e.conversaId, x => {
    gravou = false;
    const livre = ultimaParaAnne(x.mensagens)?.id === e.messageId && !x.agenteAna?.humano && !x.agenteAna?.pausa
      && x.agenteAna?.controleHumanoEm === e.controleHumanoEm && x.consultaAgendada === e.inicio;
    if (!livre) return x;
    gravou = true;
    return equipe
      ? registrarPassagemConsulta(x, { messageId: e.messageId, inicio: e.inicio, motivo: d.motivoEquipe ?? 'pergunta', textoCliente: e.textoCliente })
      : { ...x, agenteAna: { ...x.agenteAna, humano: false, proximoPasso: `Consulta marcada mantida; resposta do servidor (${d.motivo}).` } };
  });
  if (!gravou) {
    await atualizarConversa(db, e.conversaId, concluir([e.messageId])).catch(() => undefined);
    return 'conversa_mudou';
  }
  if (equipe) await auditar(`Cliente com consulta marcada passado para a equipe (${d.motivo}); consulta mantida`);
  if (!texto) { await atualizarConversa(db, e.conversaId, concluir([e.messageId])); return 'nao_enviado'; }
  // 2. Envio pela porta central. Com a passagem gravada, só o texto fixo dela pode sair (`permitirEncaminhamento`).
  const { enviarMensagemSistema } = await import('./envio.functions');
  await e.marcarEfeito();
  let origem = e.messageId;
  for (let tentativa = 0; tentativa < 3; tentativa++) {
    try {
      const sent = await enviarMensagemSistema({ supabase: db, conversaId: e.conversaId, texto, motivo: 'ana', contatoEsperado: e.contato, mensagemOrigem: origem, controleHumanoEm: e.controleHumanoEm, permitirEncaminhamento: equipe });
      if (sent.simulado) {
        await atualizarConversa(db, e.conversaId, x => { const y = concluir([e.messageId])(x); return equipe ? anotarEnvio(y, e.messageId, 'A mensagem de passagem não saiu (canal desligado): responder ao cliente.') : y; });
        await auditar('Resposta não enviada: canal desligado.', 'bloqueado');
        return 'nao_enviado';
      }
      await atualizarConversa(db, e.conversaId, x => {
        const y = concluir([e.messageId, origem])(x);
        return { ...y, agenteAna: { ...y.agenteAna, envioAna: undefined }, mensagens: inserirRespostaAna(y.mensagens, newMessage(texto, { autor: 'Ana · assistente virtual', canal: e.canal, idExterno: sent.idExterno, respostaAnaDe: origem, status: 'enviada' }), origem) };
      });
      await auditar(equipe ? 'Mensagem de passagem para a equipe enviada; consulta mantida.' : `Resposta com a consulta marcada enviada (${d.motivo}).`);
      return 'enviado';
    } catch (erro) {
      if ((erro as { code?: string })?.code !== 'ana_envio_bloqueado') {
        // Falha do canal depois de autorizado: pode ter saído. Nunca reenviar sozinho; a equipe confere no WhatsApp.
        if (!equipe) throw erro;
        await atualizarConversa(db, e.conversaId, x => anotarEnvio(concluir([e.messageId], 'incerta')(x), e.messageId, 'O envio da mensagem de passagem ficou incerto: conferir no WhatsApp antes de responder ou reenviar.')).catch(() => undefined);
        await auditar(`Envio incerto da mensagem de passagem: ${erro instanceof Error ? erro.message.slice(0, 120) : 'erro'}`, 'erro');
        return 'incerto';
      }
      // Bloqueado antes de sair. Mensagem nova do mesmo cliente, sem equipe no meio: a passagem sai por ela (uma vez).
      if (!equipe) { await atualizarConversa(db, e.conversaId, concluir([e.messageId])); return 'conversa_mudou'; }
      const fresh = await db.from('casos').select('dados').eq('id', e.conversaId).single();
      const c = fresh.data?.dados as unknown as Conversa | undefined;
      const ultima = ultimaParaAnne(c?.mensagens);
      const desde = c?.mensagens.findIndex(m => m.id === origem) ?? -1;
      const livre = !!c && !!ultima && ultima.de === 'cliente' && ultima.id !== origem && ultima.id.startsWith(`${e.canal}:${e.contato}:`)
        && !c.agenteAna?.pausa && c.agenteAna?.controleHumanoEm === e.controleHumanoEm
        && !c.mensagens.some(m => m.respostaAnaDe === ultima.id) && desde >= 0 && !c.mensagens.slice(desde + 1).some(m => m.de === 'escritorio');
      if (!livre || !ultima) break;
      origem = ultima.id;
    }
  }
  await atualizarConversa(db, e.conversaId, x => anotarEnvio(concluir([e.messageId])(x), e.messageId, 'A mensagem de passagem não saiu (a conversa mudou antes do envio): responder ao cliente.'));
  await auditar('Mensagem de passagem não enviada: a conversa mudou antes do envio.', 'bloqueado');
  return 'nao_enviado';
}
