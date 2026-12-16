import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import type { SupabaseClient } from '@supabase/supabase-js';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { contaDoEscritorio, conversaDoEscritorio } from '@/lib/escritorio';
import type { Database, Json } from '@/integrations/supabase/types';
import type { Conversa } from '../../mock-data';
import { lerConfigSecretaria } from './config';
import { esquemaConfigSecretaria } from './config-schema';

/**
 * Funções autenticadas da secretaria digital para o Atendimento e a configuração.
 * - Modo e automações: só o dono da conversa (mesma regra de `controlarAnaConversa`), com a flag ligada.
 * - Configuração (flag, permissões, janelas, modelos): só sênior/admin, gravada pelo servidor com CAS.
 * O modelo nunca chama estas funções e não há caminho para a IA alterar as próprias permissões.
 */

const MODOS = ['automatico', 'hibrido', 'humano', 'bloqueado'] as const;

type Db = SupabaseClient<Database>;

async function nomeDoUsuario(supabase: Db, userId: string) {
  const r = await supabase.from('profiles').select('nome').eq('id', userId).maybeSingle();
  return String(r.data?.nome ?? 'equipe').slice(0, 80);
}

async function exigirDono(context: { supabase: Db; userId: string }, conversaId: string) {
  // A11: conversa da conta do escritório; a configuração é a da dona do caso (a mesma que a Anne usa).
  const { ownerId } = await conversaDoEscritorio(context.supabase, context.userId, conversaId);
  const row = await context.supabase.from('casos').select('owner_id,dados').eq('id', conversaId).single();
  if (row.error) throw new Error('Conversa indisponível para esta conta.');
  const ws = await context.supabase.from('office_workspace').select('dados').eq('owner_id', ownerId).maybeSingle();
  if (ws.error) throw new Error('Configuração indisponível.');
  const { secretariaLigada } = await import('./secretaria.server');
  if (!secretariaLigada(ws.data?.dados)) throw new Error('Secretaria digital desligada. Ligue em Automações do Atendimento (sênior/admin).');
  return { conversa: row.data.dados as unknown as Conversa, state: ws.data?.dados as Record<string, unknown> | undefined };
}

async function auditar(supabase: Db, ator: string, acao: string, resumo: string, status: 'sucesso' | 'erro' | 'bloqueado' = 'sucesso') {
  const r = await supabase.rpc('registrar_audit_log', { p_ator: ator, p_perfil: 'equipe', p_acao: acao, p_resumo: resumo.slice(0, 300), p_status: status });
  if (r.error) throw new Error('Alteração salva; auditoria pendente. Atualize a conversa.');
}

/** Define o modo da Anne na conversa. Voltar ao Automático a partir de Humano/Bloqueado exige confirmação explícita. */
export const definirModoAnne = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ conversaId: z.string().uuid(), modo: z.enum(MODOS), confirmarAutomatico: z.boolean().optional() }))
  .handler(async ({ data, context }) => {
    const { conversa, state } = await exigirDono(context, data.conversaId);
    const { modoEfetivo, aplicarModo } = await import('./modos');
    const { defaultAutomations } = await import('../../atendimento');
    const modoPadrao = ((state?.['automations'] as { modoIA?: string } | undefined)?.modoIA ?? defaultAutomations.modoIA) as typeof defaultAutomations.modoIA;
    const atual = modoEfetivo(conversa, modoPadrao).modo;
    if (data.modo === 'automatico' && (atual === 'humano' || atual === 'bloqueado') && !data.confirmarAutomatico) throw new Error('Confirme a volta ao modo Automático: a Anne voltará a conduzir esta conversa.');
    const autor = await nomeDoUsuario(context.supabase, context.userId);
    const { atualizarConversa } = await import('../ana.server');
    await atualizarConversa(context.supabase, data.conversaId, c => aplicarModo(c, data.modo, { tipo: 'equipe', autor }));
    await auditar(context.supabase, autor, 'modoAnne', `Modo da Anne: ${data.modo} (antes: ${atual})`);
    return { ok: true as const, modo: data.modo };
  });

/** Pausa, retoma ou cancela uma automação da conversa (estado final nunca reabre). */
export const controlarAutomacaoAnne = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ conversaId: z.string().uuid(), automacaoId: z.string().min(1).max(160), controle: z.enum(['pausar', 'retomar', 'cancelar']) }))
  .handler(async ({ data, context }) => {
    await exigirDono(context, data.conversaId);
    const autor = await nomeDoUsuario(context.supabase, context.userId);
    const { controlarAutomacao } = await import('./automacoes');
    const { registrarAcao } = await import('./estado');
    const { atualizarConversa } = await import('../ana.server');
    let ok = false;
    await atualizarConversa(context.supabase, data.conversaId, c => {
      const r = controlarAutomacao(c.agenteAna?.secretaria?.automacoes, data.automacaoId, data.controle, autor);
      ok = r.ok;
      if (!r.ok) return c;
      const agora = new Date().toISOString();
      return { ...c, agenteAna: { ...c.agenteAna, secretaria: { ...c.agenteAna?.secretaria, automacoes: r.lista, acoes: registrarAcao(c.agenteAna?.secretaria?.acoes, { id: `controle:${data.automacaoId}:${agora}`, em: agora, funcionalidade: 'mensagem_programada', resultado: 'executada', motivo: 'permitido', texto: `Automação ${data.controle === 'pausar' ? 'pausada' : data.controle === 'retomar' ? 'retomada' : 'cancelada'} por ${autor}.`, automacaoId: data.automacaoId }) } } };
    });
    if (!ok) throw new Error('Automação já encerrada ou alterada; atualize a conversa.');
    await auditar(context.supabase, autor, 'automacaoAnne', `${data.controle} · ${data.automacaoId.split(':')[0]}`);
    return { ok: true as const };
  });

/** A equipe delega à Anne o reagendamento da consulta (modo Híbrido): opções verificadas, confirmação e recibo. */
export const delegarReagendamentoAnne = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ conversaId: z.string().uuid() }))
  .handler(async ({ data, context }) => {
    await exigirDono(context, data.conversaId);
    const autor = await nomeDoUsuario(context.supabase, context.userId);
    const { contextoSecretaria, portasSupabase } = await import('./secretaria.server');
    const { iniciarReagendamentoDelegado } = await import('./operacional');
    const ctx = await contextoSecretaria(context.supabase, data.conversaId);
    const r = await iniciarReagendamentoDelegado(portasSupabase(context.supabase, ctx.ownerId, data.conversaId), ctx, data.conversaId, autor);
    await auditar(context.supabase, autor, 'reagendamentoAnne', r.ok ? 'Reagendamento delegado: opções verificadas enviadas' : `Reagendamento não iniciado: ${r.motivo}`, r.ok ? 'sucesso' : 'bloqueado');
    if (!r.ok) throw new Error(r.motivo);
    return { ok: true as const, motivo: r.motivo };
  });

/**
 * Registro da equipe: consulta realizada ou cliente faltou (nunca presumido pelo horário). A falta inicia o
 * reagendamento automático (modelo oficial 06 quando há dois horários hoje), se permitido e fora de Humano/Bloqueado.
 */
export const registrarSituacaoConsultaAnne = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ conversaId: z.string().uuid(), estado: z.enum(['realizada', 'ausente']) }))
  .handler(async ({ data, context }) => {
    await conversaDoEscritorio(context.supabase, context.userId, data.conversaId);
    const autor = await nomeDoUsuario(context.supabase, context.userId);
    const { registrarSituacao } = await import('../situacao-consulta');
    const { atualizarConversa } = await import('../ana.server');
    let erro: string | undefined;
    await atualizarConversa(context.supabase, data.conversaId, c => {
      const r = registrarSituacao(c, data.estado, autor);
      erro = r.ok ? undefined : r.erro;
      return r.ok ? r.conversa : c;
    });
    if (erro) throw new Error(erro === 'ainda_nao_comecou' ? 'A consulta ainda não começou.' : erro === 'ja_registrada' ? 'Esta consulta já foi registrada.' : 'Não há consulta marcada nesta conversa.');
    await auditar(context.supabase, autor, 'situacaoConsulta', `Consulta registrada como ${data.estado}`);
    if (data.estado !== 'ausente') return { ok: true as const, reagendamento: undefined };
    const { contextoSecretaria, portasSupabase } = await import('./secretaria.server');
    const { iniciarReagendamentoAutomatico } = await import('./operacional');
    const ctx = await contextoSecretaria(context.supabase, data.conversaId);
    const r = await iniciarReagendamentoAutomatico(portasSupabase(context.supabase, ctx.ownerId, data.conversaId), ctx, data.conversaId, 'ausencia', autor);
    return { ok: true as const, reagendamento: r };
  });

/** Estado do monitor operacional e mensagens programadas desta conta (próximas 36 h). */
export const lerMonitorOperacionalAnne = createServerFn({ method: 'GET' })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const { ID_MONITOR } = await import('../monitor-estado');
    const conta = await contaDoEscritorio(context.supabase, context.userId);
    const [monitor, ws, casos] = await Promise.all([
      supabaseAdmin.from('ana_monitoramento').select('estado,verificado_em').eq('id', ID_MONITOR).maybeSingle(),
      context.supabase.from('office_workspace').select('dados').eq('owner_id', conta).maybeSingle(),
      context.supabase.from('casos').select('id,nome,dados').eq('owner_id', conta),
    ]);
    const { programadasDaConta } = await import('../monitor-programadas');
    const config = lerConfigSecretaria((ws.data?.dados as { secretaria?: unknown } | null)?.secretaria);
    // Nome do contato como no Atendimento (10/12/2026): salvo na agenda do WhatsApp do escritório ou o número.
    const { exibidorDaAgenda } = await import('../nomes-contatos');
    const exibir = exibidorDaAgenda((ws.data?.dados as { agendaWhatsApp?: import('../nomes-contatos').AgendaWhatsApp } | null)?.agendaWhatsApp);
    const lista = ((casos.data ?? []) as unknown as { id: string; nome: string; dados: Conversa }[]).map(r => ({ ...r, nome: exibir({ ...r.dados, nome: r.nome }) }));
    const gestor = await ehGestor(context.supabase, context.userId);
    const estado = (monitor.data?.estado ?? null) as unknown as import('../monitor-estado').EstadoMonitor | null;
    // A04: só o final de cada número que recebe o aviso de rotina parada (nunca o número inteiro).
    const { numerosAvisoRotinas } = await import('@/lib/monitoramento/aviso-rotinas');
    const { finalTelefone } = await import('../operacional/tarefas');
    return {
      estado: estado ? { ...estado, pendenciasAgenda: gestor ? estado.pendenciasAgenda : estado.pendenciasAgenda.map(p => ({ ...p, titulo: '' })) } : null,
      avisoRotinas: numerosAvisoRotinas(process.env).map(n => finalTelefone(n) ?? ''),
      ...programadasDaConta(lista, config, new Date()),
      testeAutomacoes: config.testeAutomacoes,
      antecedenciaMin: config.confirmacaoAntecedenciaMin,
    };
  });

/**
 * Leitura leve para os alertas do Atendimento: rotina parada (horário da última execução) e pausa da IA (início e
 * motivo curto, sem dado de cliente). `podeRetomar` só para sênior/admin.
 */
export const lerSaudeMonitorAnne = createServerFn({ method: 'GET' })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const { ID_MONITOR } = await import('../monitor-estado');
    const { pausasIA } = await import('../pausa-ia.server');
    const { ID_CAMADA } = await import('../operacional/camada-estado');
    const [r, pausas, camada] = await Promise.all([
      supabaseAdmin.from('ana_monitoramento').select('estado').eq('id', ID_MONITOR).maybeSingle(),
      pausasIA(supabaseAdmin).catch(() => []),
      supabaseAdmin.from('ana_monitoramento').select('estado').eq('id', ID_CAMADA).maybeSingle(),
    ]);
    const e = r.data?.estado as { ultimaExecucao?: string; ok?: boolean } | null | undefined;
    const k = camada.data?.estado as { ultimaExecucao?: string; porOrigem?: Record<string, string>; whatsapp?: { estado?: string } } | null | undefined;
    const primeira = pausas.map(p => p.pausa).sort((a, b) => String(a.desde ?? '').localeCompare(String(b.desde ?? '')))[0];
    return {
      ultimaExecucao: e?.ultimaExecucao ?? null, ok: e?.ok ?? null,
      // Automações críticas (confirmação 40 min e relatório do Fernando): só horários e estado da conexão.
      critica: { ultimaExecucao: k?.ultimaExecucao ?? null, porOrigem: k?.porOrigem ?? {}, whatsapp: k?.whatsapp?.estado ?? null },
      pausaIA: primeira ? { desde: primeira.desde ?? null, motivo: String(primeira.motivo ?? '').slice(0, 160), limite: primeira.tipo === 'limite', ate: primeira.ate ?? null } : null,
      podeRetomar: !!primeira && (await ehGestor(context.supabase, context.userId)),
    };
  });

/**
 * Sênior/admin: testa a chave do Claude e, se aceita, desliga a pausa da IA e devolve à fila as mensagens recebidas
 * durante ela. Chave ainda recusada: nada muda (retomar não faria a Anne responder). Pausa por limite diário antes da
 * meia-noite só volta se o limite tiver sido aumentado; sem folga, nada muda e a tela diz como aumentar.
 */
export const retomarIAAnne = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    if (!(await ehGestor(context.supabase, context.userId))) throw new Error('Seu perfil não permite retomar a IA da Anne.');
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const { MOTIVO_LIMITE_ATINGIDO, pausasIA, pausasProntas, retomarIA, testarChaveClaude } = await import('../pausa-ia.server');
    const pausas = await pausasIA(supabaseAdmin);
    if (!pausas.length) return { ok: true as const, reenfileiradas: 0 };
    const prontas = await pausasProntas(supabaseAdmin, pausas);
    if (!prontas.length) return { ok: false as const, motivo: MOTIVO_LIMITE_ATINGIDO };
    const teste = await testarChaveClaude();
    if (!teste.ok) return { ok: false as const, motivo: teste.motivo };
    const autor = await nomeDoUsuario(context.supabase, context.userId);
    let reenfileiradas = 0;
    for (const p of prontas) reenfileiradas += (await retomarIA(supabaseAdmin, p.ownerId, { nome: autor, sistema: false })).reenfileiradas;
    return { ok: true as const, reenfileiradas };
  });

async function ehGestor(supabase: Db, userId: string) {
  const [senior, admin] = await Promise.all([
    supabase.rpc('has_role', { _user_id: userId, _role: 'advogada_senior' }),
    supabase.rpc('has_role', { _user_id: userId, _role: 'admin' }),
  ]);
  return !!senior.data || !!admin.data;
}

/** Configuração da secretaria da própria área de trabalho; `podeEditar` só para sênior/admin. */
export const lerConfigSecretariaAnne = createServerFn({ method: 'GET' })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const conta = await contaDoEscritorio(context.supabase, context.userId);
    const ws = await context.supabase.from('office_workspace').select('dados').eq('owner_id', conta).maybeSingle();
    if (ws.error) throw new Error('Configuração indisponível.');
    const config = lerConfigSecretaria((ws.data?.dados as { secretaria?: unknown } | null)?.secretaria);
    // Consulta processual: vale para o escritório a última escolha salva em qualquer conta (03/12/2026). A tela mostra
    // essa escolha (e de onde veio), para nunca exibir "desligada" enquanto outra conta a ligou.
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const { configConsultaEscritorio } = await import('../consulta-processual/fluxo.server');
    const { origem: consultaProcessualOrigem, ...consultaProcessual } = await configConsultaEscritorio(supabaseAdmin, ws.data?.dados ?? {}, conta);
    return { config: { ...config, consultaProcessual }, consultaProcessualOrigem, podeEditar: await ehGestor(context.supabase, context.userId), chaveMestraDesligada: ['1', 'true'].includes(process.env['ANNE_SECRETARIA_DESLIGADA'] ?? ''), consultaProcessualDesligadaServidor: ['1', 'true'].includes(process.env['ANNE_CONSULTA_PROCESSUAL_DESLIGADA'] ?? ''), agenteConfirmacaoDesligadoServidor: ['1', 'true'].includes(process.env['ANNE_AGENTE_CONFIRMACAO_DESLIGADA'] ?? '') };
  });

export const salvarConfigSecretariaAnne = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator(esquemaConfigSecretaria)
  .handler(async ({ data, context }) => {
    if (!(await ehGestor(context.supabase, context.userId))) throw new Error('Seu perfil não permite alterar as permissões da Anne.');
    const autor = await nomeDoUsuario(context.supabase, context.userId);
    const conta = await contaDoEscritorio(context.supabase, context.userId);
    for (let tentativa = 0; tentativa < 5; tentativa++) {
      const row = await context.supabase.from('office_workspace').select('dados,updated_at').eq('owner_id', conta).maybeSingle();
      if (row.error) throw new Error('Não foi possível salvar a configuração.');
      // Aprovação de texto: autor e data vêm do servidor; texto igual ao já aprovado preserva a aprovação original.
      const anterior = lerConfigSecretaria((row.data?.dados as { secretaria?: unknown } | null)?.secretaria);
      const agoraIso = new Date().toISOString();
      const aprovacoesTexto = Object.fromEntries(Object.entries(data.aprovacoesTexto ?? {}).flatMap(([k, v]) => {
        if (!v) return [];
        const antes = anterior.aprovacoesTexto[k as keyof typeof anterior.aprovacoesTexto];
        return [[k, antes?.texto === v.texto ? antes : { texto: v.texto, por: autor, em: agoraIso }]];
      }));
      // Normaliza com as mesmas regras da leitura (ex.: andamento processual nunca automático).
      // Encaminhamento ao advogado: tela antiga (sem o campo) preserva o que já estava gravado.
      // Antecedência da confirmação: só uma escolha nova na tela grava a data (valor antigo de 120 min não volta).
      const antecedenciaNova = data.confirmacaoAntecedenciaMin !== undefined && data.confirmacaoAntecedenciaMin !== anterior.confirmacaoAntecedenciaMin;
      const confirmacaoAntecedenciaDefinidaEm = antecedenciaNova ? agoraIso : anterior.confirmacaoAntecedenciaDefinidaEm;
      // Consulta processual: autor e data da mudança vêm do servidor; tela antiga (sem o campo) preserva o gravado.
      const cp = data.consultaProcessual;
      const cpMudou = !!cp && (cp.modo !== anterior.consultaProcessual.modo || JSON.stringify(cp.telefonesTeste) !== JSON.stringify(anterior.consultaProcessual.telefonesTeste) || cp.janelaEquipeHoras !== anterior.consultaProcessual.janelaEquipeHoras);
      const consultaProcessual = cp ? { ...cp, ...(cpMudou ? { alteradoPor: autor, alteradoEm: agoraIso } : { alteradoPor: anterior.consultaProcessual.alteradoPor, alteradoEm: anterior.consultaProcessual.alteradoEm }) } : anterior.consultaProcessual;
      // Agente de Confirmação: autor e data da mudança vêm do servidor; tela antiga (sem o campo) preserva o gravado.
      const ac = data.agenteConfirmacao;
      const agenteConfirmacao = ac && ac.ativo !== anterior.agenteConfirmacao.ativo ? { ativo: ac.ativo, alteradoPor: autor, alteradoEm: agoraIso } : anterior.agenteConfirmacao;
      const config = lerConfigSecretaria({ ...data, ...(confirmacaoAntecedenciaDefinidaEm ? { confirmacaoAntecedenciaDefinidaEm } : {}), encaminhamento: data.encaminhamento ?? anterior.encaminhamento, consultaProcessual, agenteConfirmacao, aprovacoesTexto, atualizadoEm: agoraIso, atualizadoPor: autor });
      const dados = { ...((row.data?.dados as Record<string, unknown> | null) ?? {}), secretaria: config };
      const r = row.data
        ? await context.supabase.from('office_workspace').update({ dados: dados as unknown as Json, updated_at: new Date().toISOString() }).eq('owner_id', conta).eq('updated_at', row.data.updated_at).select('owner_id')
        : await context.supabase.from('office_workspace').insert({ owner_id: conta, dados: dados as unknown as Json }).select('owner_id');
      if (r.error) throw new Error('Não foi possível salvar a configuração.');
      if (r.data?.length) {
        await auditar(context.supabase, autor, 'configSecretariaAnne', `Secretaria ${config.ativa ? 'ligada' : 'desligada'} · janela humana ${config.janelaPrioridadeHumanaMin} min · encaminhamento a ${config.encaminhamento.responsavel} ${config.encaminhamento.ativo ? 'ligado' : 'desligado'}, relatório ${config.encaminhamento.relatorioAtivo ? config.encaminhamento.horarios.join('/') : 'desligado'} · consulta processual ${config.consultaProcessual.modo}${config.consultaProcessual.telefonesTeste.length ? ` (+${config.consultaProcessual.telefonesTeste.length} número(s) de teste)` : ''} · Agente de Confirmação ${config.agenteConfirmacao.ativo ? 'ligado' : 'desligado'}`);
        return config;
      }
    }
    throw new Error('Área de trabalho alterada ao mesmo tempo. Tente de novo.');
  });
