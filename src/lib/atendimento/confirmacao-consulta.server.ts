import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';
import type { Conversa } from '../mock-data';
import type { OfficeState } from '../office';
import { defaultAutomations, newMessage } from '../atendimento';
import { chaveTelefone } from '../projuris/telefone';
import { atualizarConversa } from './ana.server';
import { hora } from './ana-scheduling';
import { registrarAviso } from './avisos-equipe';
import { consultaNoDia, faseConfirmacao } from './confirmacao-consulta';
import { automacaoSuspensa } from './instrucoes-operacionais';
import { lerBiblioteca } from './biblioteca/renderizar';
import { bloqueadoPorTeste, lerConfigSecretaria, nivelPermissao } from './secretaria/config';
import { concluirEnvioRotina, reservarEnvioRotina } from './secretaria/rotinas';
import { decidirConfirmacaoOperacional, limiteConfirmacao, previstaConfirmacao, textoAvisoBloqueio, type MotivoBloqueioConfirmacao } from './operacional/confirmacao';
import { aposConferencia, aposFalha, avancar, chaveConfirmacao, finalTelefone, novaTarefa, planoTarefa, type Conferencia, type TarefaOperacional } from './operacional/tarefas';
import { listarTarefas, obterOuCriarTarefa, salvarTarefa } from './operacional/tarefas.server';
import { conferirNaLista } from './operacional/provedor';

type Db = SupabaseClient<Database>;

/**
 * Confirmação de consulta 40 minutos antes (camada operacional, correção de 27/11/2026).
 *
 * Roda na camada operacional crítica (`operacional/camada.server.ts`), a cada execução do agendador (1 min; ou
 * 5 min pelo monitor), sem navegador aberto, sem mensagem nova e sem depender da Anne conversacional (mas para com a
 * pausa geral da Anne, decisão da Dra. de 07/12/2026: aviso com texto pronto, sem envio depois da retomada). Para cada
 * consulta de hoje: decide (`decidirConfirmacaoOperacional`), registra uma tarefa persistente com chave idempotente
 * (telefone + início: a mesma consulta no ProJuris e no Google, ou em duas conversas do mesmo número, sai uma vez),
 * reserva na conversa (CAS), envia pelo ponto único de envio (destino liberado e vinculado, conferência da reserva) e
 * grava o recibo. Falha temporária → nova tentativa com intervalo progressivo enquanto faltar mais de 30 min; sem
 * resposta do provedor → "incerta", conferida no UltraMsg antes de qualquer nova tentativa; prazo perdido → aviso à
 * equipe, nunca envio atrasado. Reagendada: a tarefa do horário antigo é cancelada na manutenção.
 */

export const LIMITE_ENVIOS_POR_CICLO = 8;
export const ORCAMENTO_CICLO_MS = 15000;
/** Intervalo entre envios da mesma execução (limite do WhatsApp; vários clientes no mesmo horário). */
export const INTERVALO_ENVIOS_MS = 1200;
const MAX_TENTATIVAS = 3;

export interface DepsConfirmacao {
  /** Conferência no provedor de uma tarefa incerta/interrompida (padrão: lista de mensagens do UltraMsg). */
  conferir?: (alvo: { numero: string; texto: string; desdeMs: number; referencia: string }) => Promise<Conferencia>;
  esperar?: (ms: number) => Promise<void>;
}

async function conferirNoUltramsg(alvo: { numero: string; texto: string; desdeMs: number; referencia: string }): Promise<Conferencia> {
  const { lerMensagensRecentesUltramsg } = await import('./canais/ultramsg');
  const r = await lerMensagensRecentesUltramsg();
  if (!r.ok) return { estado: 'indeterminado', motivo: r.erro };
  return conferirNaLista(r.corpo, alvo);
}

const automacaoIdDe = (inicio: string) => `confirmacao_consulta:${inicio}`;
/** Motivo da tarefa barrada pela pausa geral da Anne (07/12/2026). */
const MOTIVO_PAUSA = 'anne_pausada' satisfies MotivoBloqueioConfirmacao;
const idAviso = (inicio: string) => `confirmacao40:${inicio}`;

export async function enviarConfirmacoesConsulta(db: Db, agora = new Date(), relogio: () => number = () => Date.now(), deps: DepsConfirmacao = {}) {
  const comeco = relogio();
  const resultado = { enviados: 0, avisos: 0, falhas: 0, adiados: 0, cancelados: 0, incertos: 0, motivos: {} as Record<string, number> };
  const contar = (motivo: string) => { resultado.motivos[motivo] = (resultado.motivos[motivo] ?? 0) + 1; };
  const conferir = deps.conferir ?? conferirNoUltramsg;
  const esperar = deps.esperar ?? ((ms: number) => new Promise<void>(r => setTimeout(r, ms)));
  // Canal e pausa geral da Anne (`agente_ativo`; decisão da Dra. de 07/12/2026: a pausa para também esta confirmação).
  const cfg = await db.from('atendimento_canal_config').select('canal_ativo,agente_ativo').eq('id', true).maybeSingle();
  if (cfg.error) throw new Error('Configuração indisponível.');
  // Sem a linha de configuração, o canal conta como desligado (nada sai; a equipe é avisada nas consultas devidas).
  const canalAtivo = cfg.data?.canal_ativo === 'ultramsg';
  const annePausada = cfg.data?.agente_ativo === false;

  // Só consultas de ontem em diante (datas em ISO: a comparação por texto vale). Sem o limite, a lista de todas as
  // consultas já marcadas cresce sem fim e o banco a corta em 1.000 linhas, deixando de fora as de hoje.
  const lista = await db.from('casos').select('id,consulta:dados->>consultaAgendada').gte('dados->>consultaAgendada', new Date(agora.getTime() - 36 * 3600000).toISOString());
  if (lista.error) throw new Error('Consultas indisponíveis.');
  const proximas = ((lista.data ?? []) as unknown as { id: string; consulta: string | null }[])
    .filter(r => !!r.consulta && consultaNoDia(r.consulta, agora) && faseConfirmacao(r.consulta, agora, 24 * 60) !== 'passada')
    .sort((a, b) => Date.parse(a.consulta ?? '') - Date.parse(b.consulta ?? ''));
  if (!proximas.length) return resultado;
  const ids = proximas.map(r => r.id);
  const [rows, contatos] = await Promise.all([
    db.from('casos').select('id,owner_id,dados').in('id', ids),
    db.from('atendimento_contatos_teste').select('conversa_id,contato_externo').eq('canal', 'ultramsg').eq('status', 'liberado').in('conversa_id', ids),
  ]);
  if (rows.error) throw new Error('Conversas indisponíveis.');
  if (contatos.error) throw new Error('Contatos indisponíveis.');
  const porConversa = new Map((contatos.data ?? []).filter(c => c.conversa_id).map(c => [c.conversa_id as string, c.contato_externo]));
  const donos = [...new Set(rows.data.map(r => r.owner_id))];
  const ws = await db.from('office_workspace').select('owner_id,dados').in('owner_id', donos);
  if (ws.error) throw new Error('Automações indisponíveis.');
  const estados = new Map((ws.data ?? []).map(w => [w.owner_id, w.dados as unknown as OfficeState]));
  const ordem = new Map(ids.map((id, i) => [id, i]));
  const { agenteConfirmacaoLigado } = await import('./secretaria/secretaria.server');
  let envios = 0;

  for (const row of [...rows.data].sort((a, b) => (ordem.get(a.id) ?? 0) - (ordem.get(b.id) ?? 0))) {
    if (envios >= LIMITE_ENVIOS_POR_CICLO || relogio() - comeco > ORCAMENTO_CICLO_MS) { resultado.adiados++; continue; }
    const c = row.dados as unknown as Conversa;
    const state = estados.get(row.owner_id);
    const configSec = lerConfigSecretaria((state as { secretaria?: unknown } | undefined)?.secretaria);
    // Agente de Confirmação ligado (15/12/2026): ele cuida desta consulta; o cliente nunca recebe os dois conjuntos.
    if (agenteConfirmacaoLigado(state)) { contar('com o Agente de Confirmação'); continue; }
    const contato = porConversa.get(row.id);
    const decisao = decidirConfirmacaoOperacional({
      conversa: c,
      antecedenciaMin: configSec.confirmacaoAntecedenciaMin,
      automacaoLigada: (state?.automations?.lembreteConsulta ?? defaultAutomations.lembreteConsulta) !== false,
      permissao: nivelPermissao(configSec, 'confirmacao_consulta'),
      suspensaPorInstrucao: !!automacaoSuspensa(state, 'confirmacoes', agora),
      contato,
      bloqueadoPorTeste: bloqueadoPorTeste(configSec, contato),
      canalAtivo,
      annePausada,
      biblioteca: lerBiblioteca((state as { bibliotecaMensagens?: unknown } | undefined)?.bibliotecaMensagens),
    }, agora);
    if (decisao.tipo === 'ignorar' || decisao.tipo === 'aguardar') { contar(decisao.motivo); continue; }
    const inicio = decisao.inicio;
    const destino = chaveTelefone(contato) ?? chaveTelefone(c.telefone) ?? row.id;
    const nova = novaTarefa({
      id: chaveConfirmacao(destino, inicio), tipo: 'confirmacao_consulta',
      previstaPara: previstaConfirmacao(inicio, configSec.confirmacaoAntecedenciaMin), validaAte: limiteConfirmacao(inicio), maxTentativas: MAX_TENTATIVAS,
      referencia: { conversaId: row.id, inicio, telefoneFinal: finalTelefone(contato ?? c.telefone) },
    }, agora);
    let tarefa = await obterOuCriarTarefa(db, nova);

    // Envio em dúvida (sem resposta do provedor) ou execução interrompida: resolve antes de qualquer outra decisão.
    if (tarefa.status === 'incerta' || tarefa.status === 'processando') {
      const p = planoTarefa(tarefa, agora);
      if (p.acao === 'conferir_provedor') {
        const r = await resolverIncerta(db, tarefa, contato, decisao.tipo === 'cancelar' ? c.agenteAna?.confirmacao40?.texto ?? '' : decisao.texto, agora, conferir);
        if (r === 'incerta') resultado.incertos++;
      } else contar('outra execução enviando');
      continue;
    }

    // Barrada pela pausa geral da Anne: fica com a equipe, que recebeu o aviso com o texto pronto. Não sai depois da
    // retomada (a equipe pode já ter confirmado à mão) nem vira "perdida" com um segundo registro. Cancelamento da
    // consulta continua sendo registrado.
    if (tarefa.status === 'bloqueada' && tarefa.motivo === MOTIVO_PAUSA && decisao.tipo !== 'cancelar') { contar('barrada pela pausa da Anne'); continue; }

    if (decisao.tipo === 'cancelar') {
      contar(decisao.motivo);
      if (await mudarSeAberta(db, tarefa, 'cancelada', agora, decisao.motivo)) {
        resultado.cancelados++;
        await db.rpc('registrar_audit_log', { p_ator: 'Anne', p_perfil: 'sistema', p_acao: 'confirmacaoConsulta', p_resumo: `Confirmação da consulta das ${hora(inicio)} não sai: ${decisao.motivo}`, p_status: 'bloqueado' });
      }
      continue;
    }
    if (decisao.tipo === 'bloquear') {
      contar(decisao.motivo);
      if (await bloquear(db, tarefa, row.id, inicio, decisao.motivo, decisao.texto, agora)) resultado.avisos++;
      continue;
    }

    // Enviar. Condição que bloqueava resolvida dentro do prazo (ex.: contato vinculado depois do aviso): reabre a tarefa.
    if ((tarefa.status === 'bloqueada' || tarefa.status === 'cancelada') && agora.getTime() <= Date.parse(tarefa.validaAte)) {
      const reaberta = avancar(tarefa, 'pendente', agora, { motivo: undefined }, 'condição resolvida; envio liberado');
      if (!(await salvarTarefa(db, tarefa, reaberta))) continue;
      tarefa = reaberta;
    }
    const plano = planoTarefa(tarefa, agora);
    if (plano.acao === 'nada') { contar('já tratada'); continue; }
    if (plano.acao === 'aguardar') { contar(plano.motivo); continue; }
    if (plano.acao === 'expirar') {
      if (await perder(db, tarefa, row.id, inicio, decisao.texto, agora)) resultado.avisos++;
      continue;
    }
    if (plano.acao === 'conferir_provedor') {
      const r = await resolverIncerta(db, tarefa, contato, decisao.texto, agora, conferir);
      if (r === 'incerta') resultado.incertos++;
      continue;
    }
    if (envios > 0) await esperar(INTERVALO_ENVIOS_MS);
    envios++;
    const r = await executarEnvio(db, tarefa, row.id, contato ?? '', decisao.texto, decisao.modelo, state, agora);
    if (r === 'enviada') resultado.enviados++; else if (r === 'incerta') resultado.incertos++; else if (r === 'falhou' || r === 'retentando') resultado.falhas++; else if (r === 'barrada') resultado.avisos++;
  }
  return resultado;
}

/** Muda o estado só se a tarefa ainda não estiver encerrada com envio (nunca desfaz uma enviada). */
async function mudarSeAberta(db: Db, t: TarefaOperacional, status: 'cancelada' | 'bloqueada', agora: Date, motivo: string): Promise<boolean> {
  if (['enviada', 'entregue', 'processando', 'incerta', 'falhou', 'perdida'].includes(t.status)) return false;
  if (t.status === status && t.motivo === motivo) return false;
  return salvarTarefa(db, t, avancar(t, status, agora, { motivo }, motivo));
}

async function avisar(db: Db, conversaId: string, inicio: string, texto: string, textoPronto: string | undefined, agora: Date) {
  let criado = false;
  await atualizarConversa(db, conversaId, x => {
    criado = false;
    if (x.consultaAgendada !== inicio) return x;
    const y = registrarAviso(x, { id: idAviso(inicio), tipo: 'confirmacao40', prioridade: true, criadoEm: agora.toISOString(), texto, ...(textoPronto ? { textoPronto } : {}) });
    criado = y !== x;
    return y;
  });
  return criado;
}

async function bloquear(db: Db, t: TarefaOperacional, conversaId: string, inicio: string, motivo: MotivoBloqueioConfirmacao, texto: string, agora: Date) {
  const status = motivo === 'perdida' ? 'perdida' : 'bloqueada';
  if (status === 'perdida') return perder(db, t, conversaId, inicio, texto, agora);
  if (!(await mudarSeAberta(db, t, 'bloqueada', agora, motivo))) return false;
  const aviso = textoAvisoBloqueio(motivo, hora(inicio));
  const pronto = motivo === 'bloqueio_equipe' || motivo === 'aprovacao' || motivo === MOTIVO_PAUSA ? texto : undefined;
  await avisar(db, conversaId, inicio, aviso, pronto, agora).catch(() => undefined);
  await db.rpc('registrar_audit_log', { p_ator: 'Anne', p_perfil: 'sistema', p_acao: 'confirmacaoConsulta', p_resumo: aviso.slice(0, 160), p_status: 'bloqueado' });
  return true;
}

/** Prazo útil encerrado sem envio: nunca sai atrasada; equipe avisada (uma vez). */
async function perder(db: Db, t: TarefaOperacional, conversaId: string, inicio: string, texto: string, agora: Date) {
  if (['enviada', 'entregue', 'perdida', 'processando', 'incerta'].includes(t.status)) return false;
  if (!(await salvarTarefa(db, t, avancar(t, 'perdida', agora, { motivo: 'prazo de envio encerrado (30 min antes)', equipeAvisada: true }, 'prazo encerrado sem envio')))) return false;
  const aviso = textoAvisoBloqueio('perdida', hora(inicio));
  await avisar(db, conversaId, inicio, aviso, texto, agora).catch(() => undefined);
  await db.rpc('registrar_audit_log', { p_ator: 'Anne', p_perfil: 'sistema', p_acao: 'confirmacaoConsulta', p_resumo: aviso.slice(0, 160), p_status: 'erro', p_erro: 'Confirmação não enviada dentro do prazo.' });
  return true;
}

type Desfecho = 'enviada' | 'retentando' | 'incerta' | 'falhou' | 'cancelada' | 'ocupada' | 'barrada';

async function executarEnvio(db: Db, tarefa: TarefaOperacional, conversaId: string, contato: string, texto: string, modelo: { id: string; versao: number } | undefined, state: OfficeState | undefined, agora: Date): Promise<Desfecho> {
  const token = `${agora.getTime()}-${Math.random().toString(36).slice(2, 10)}`;
  const inicio = tarefa.referencia.inicio ?? '';
  const automacaoId = automacaoIdDe(inicio);
  // 1. Reserva da tarefa (CAS na versão): só uma execução envia.
  const reservada = avancar(tarefa, 'processando', agora, { token, processandoDesde: agora.toISOString(), tentativas: tarefa.tentativas + 1, proximaTentativaEm: undefined }, `tentativa ${tarefa.tentativas + 1}`);
  if (!(await salvarTarefa(db, tarefa, reservada))) return 'ocupada';
  // 2. Reserva na conversa (CAS): a consulta ainda é esta, com recibo, e nenhuma outra rotina reservou.
  let ok = false;
  await atualizarConversa(db, conversaId, x => {
    ok = false;
    const c40 = x.agenteAna?.confirmacao40;
    if (x.consultaAgendada !== inicio || x.agenteAna?.reservaCalendar?.inicio !== inicio) return x;
    if (c40?.inicio === inicio && (c40.enviadoEm || (c40.reservadoEm && c40.tarefa !== tarefa.id))) return x;
    ok = true;
    const comReserva: Conversa = { ...x, agenteAna: { ...x.agenteAna, confirmacao40: { ...(c40?.inicio === inicio ? c40 : {}), inicio, reservadoEm: agora.toISOString(), texto, tarefa: tarefa.id, falhouEm: undefined }, envioAna: { mensagemId: `confirmacao40:${tarefa.id}`, texto, desde: agora.toISOString() } } };
    return reservarEnvioRotina(comReserva, automacaoId, texto, agora);
  }).catch(() => { ok = false; });
  if (!ok) {
    await salvarTarefa(db, reservada, avancar(reservada, 'cancelada', agora, { token: undefined, processandoDesde: undefined, motivo: 'consulta alterada ou já tratada por outra rotina' }, 'reserva na conversa recusada'));
    return 'cancelada';
  }
  // 3. Envio pelo ponto único (destino liberado e vinculado, conferência só da reserva desta automação).
  try {
    const { enviarMensagemSistema } = await import('./envio.functions');
    const sent = await enviarMensagemSistema({ supabase: db, conversaId, texto, motivo: 'confirmacao', contatoEsperado: contato, automacaoId, operacional: true, referenceId: tarefa.id });
    if (sent.simulado) throw Object.assign(new Error('Canal desligado.'), { erroProvedor: 'WhatsApp desligado no Manager' });
    const { secretariaLigada } = await import('./secretaria/secretaria.server');
    const comAutomacao = secretariaLigada(state);
    await atualizarConversa(db, conversaId, x => {
      const enviada: Conversa = {
        ...x,
        agenteAna: { ...x.agenteAna, confirmacao40: { ...(x.agenteAna?.confirmacao40 ?? { inicio }), inicio, enviadoEm: agora.toISOString(), idExterno: sent.idExterno, texto, tarefa: tarefa.id, ...(modelo ? { modelo } : {}) } },
        mensagens: [...x.mensagens, newMessage(texto, { autor: 'Ana · assistente virtual', canal: 'ultramsg', idExterno: sent.idExterno, status: 'enviada', automacaoKey: automacaoId, ...(modelo ? { modeloOficial: modelo } : {}) })],
        timeline: [...x.timeline, { data: agora.toISOString(), evento: 'Confirmação de presença enviada pela Anne (40 min antes)' }],
      };
      // Resposta do cliente ("ok", "não posso", "remarcar") segue os fluxos existentes: com a secretaria ligada, a
      // automação fica registrada até 1 h depois do início; sem ela, vale `confirmacao40Respondivel`.
      if (comAutomacao) return concluirEnvioRotina(enviada, { tipo: 'confirmacao_consulta', id: automacaoId, referencia: { inicio, eventoId: x.agenteAna?.reservaCalendar?.id ?? '' }, expiraEm: new Date(Date.parse(inicio) + 3600000).toISOString(), idExterno: sent.idExterno, texto }, agora);
      const s = enviada.agenteAna?.secretaria;
      return s?.envio?.automacaoId === automacaoId ? { ...enviada, agenteAna: { ...enviada.agenteAna, secretaria: { ...s, envio: undefined } } } : enviada;
    }).catch(e => console.error('Recibo da confirmação não gravado na conversa (envio feito)', e));
    await salvarTarefa(db, reservada, avancar(reservada, 'enviada', agora, { token: undefined, processandoDesde: undefined, aceitaEm: agora.toISOString(), ...(sent.idExterno ? { idExterno: sent.idExterno } : {}), erro: undefined, tipoFalha: undefined, referencia: { ...reservada.referencia, ...(modelo ? { modelo: `${modelo.id} v${modelo.versao}` } : {}) } }, 'aceita pelo WhatsApp'));
    await db.rpc('registrar_audit_log', { p_ator: 'Anne', p_perfil: 'sistema', p_acao: 'confirmacaoConsulta', p_resumo: `Confirmação da consulta das ${hora(inicio)} aceita pelo WhatsApp (${tarefa.referencia.telefoneFinal ?? 'contato'})`, p_status: 'sucesso' });
    return 'enviada';
  } catch (error) {
    const e = error as { message?: string; ambiguo?: boolean; erroProvedor?: string; code?: string };
    // Anne pausada entre a decisão e o envio (a porta central relê a chave logo antes do WhatsApp): nada saiu. A tarefa
    // fica barrada pela pausa, com o mesmo aviso e o texto pronto, e não volta a tentar depois da retomada.
    if (e.code === 'ana_envio_bloqueado' && /Anne pausada/.test(e.message ?? '')) {
      await salvarTarefa(db, reservada, avancar(reservada, 'bloqueada', agora, { token: undefined, processandoDesde: undefined, motivo: MOTIVO_PAUSA }, 'Anne pausada no instante do envio'));
      const aviso = textoAvisoBloqueio(MOTIVO_PAUSA, hora(inicio));
      await avisar(db, conversaId, inicio, aviso, texto, agora).catch(() => undefined);
      await db.rpc('registrar_audit_log', { p_ator: 'Anne', p_perfil: 'sistema', p_acao: 'confirmacaoConsulta', p_resumo: aviso.slice(0, 160), p_status: 'bloqueado' });
      return 'barrada';
    }
    const provedor =e.code === 'envio_canal_falhou' || e.erroProvedor !== undefined;
    const falha = provedor ? { erro: e.erroProvedor || e.message, ambiguo: e.ambiguo === true }
      : { erro: e.message ?? 'Envio não concluído.', ambiguo: false };
    // Antes do provedor (leitura indisponível, conversa alterada): temporária; regra do destino: definitiva.
    const definitiva = !provedor && /não liberado|não autorizado|não configurado|vínculo do contato|barrada/i.test(falha.erro ?? '');
    const depois = provedor ? aposFalha(reservada, falha, agora)
      : aposFalha(reservada, { erro: definitiva ? falha.erro : `indisponível: ${falha.erro}`, ambiguo: false }, agora);
    await salvarTarefa(db, reservada, depois);
    await atualizarConversa(db, conversaId, x => {
      const c40 = x.agenteAna?.confirmacao40;
      const base: Conversa = { ...x, agenteAna: { ...x.agenteAna, confirmacao40: { ...(c40 ?? { inicio }), inicio, falhouEm: agora.toISOString() } } };
      if (depois.status !== 'falhou') return base;
      return registrarAviso(base, { id: idAviso(inicio), tipo: 'confirmacao40', prioridade: true, criadoEm: agora.toISOString(), texto: `Confirmação de presença (consulta às ${hora(inicio)}) não foi enviada pelo WhatsApp (${(depois.erro ?? 'falha').slice(0, 80)}): confirmar por telefone.`, textoPronto: texto });
    }).catch(() => undefined);
    await db.rpc('registrar_audit_log', { p_ator: 'Anne', p_perfil: 'sistema', p_acao: 'confirmacaoConsulta', p_resumo: `Confirmação da consulta das ${hora(inicio)}: ${depois.status} (tentativa ${reservada.tentativas})`, p_status: 'erro', p_erro: (depois.erro ?? 'Envio não concluído.').slice(0, 160) });
    return depois.status === 'retentando' ? 'retentando' : depois.status === 'incerta' ? 'incerta' : 'falhou';
  }
}

/**
 * Tarefa incerta ou interrompida (execução caiu entre a reserva e o recibo): primeiro a evidência na conversa (recibo
 * gravado, mensagem da automação ou eco do webhook), depois a lista do UltraMsg. Só "ausente" confirmado libera nova
 * tentativa; sem certeza, continua incerta e, no fim do prazo, a equipe é avisada. Nunca reenvio às cegas.
 */
async function resolverIncerta(db: Db, t: TarefaOperacional, contato: string | undefined, texto: string, agora: Date, conferir: NonNullable<DepsConfirmacao['conferir']>): Promise<'enviada' | 'incerta' | 'liberada' | 'falhou'> {
  const conversaId = t.referencia.conversaId ?? '';
  const inicio = t.referencia.inicio ?? '';
  const row = await db.from('casos').select('dados').eq('id', conversaId).maybeSingle();
  const c = row.data?.dados as unknown as Conversa | undefined;
  const c40 = c?.agenteAna?.confirmacao40;
  const msg = c?.mensagens.find(m => m.automacaoKey === automacaoIdDe(inicio) && m.de === 'escritorio');
  let conferencia: Conferencia;
  if (c40?.inicio === inicio && c40.tarefa === t.id && (c40.enviadoEm || c40.ecoEm)) conferencia = { estado: 'encontrada', idExterno: c40.idExterno ?? c40.idWhatsApp };
  else if (msg) conferencia = { estado: 'encontrada', idExterno: msg.idExterno };
  else if (!contato) conferencia = { estado: 'indeterminado', motivo: 'sem contato para conferir' };
  else conferencia = await conferir({ numero: contato, texto: c40?.texto ?? texto, desdeMs: Date.parse(t.processandoDesde ?? t.atualizadaEm), referencia: t.id }).catch(() => ({ estado: 'indeterminado' as const, motivo: 'conferência indisponível' }));
  const depois = aposConferencia(t, conferencia, agora);
  if (depois === t) return 'incerta';
  if (!(await salvarTarefa(db, t, depois))) return 'incerta';
  if (depois.status === 'enviada' && c && !(c40?.enviadoEm)) {
    await atualizarConversa(db, conversaId, x => ({ ...x, agenteAna: { ...x.agenteAna, confirmacao40: { ...(x.agenteAna?.confirmacao40 ?? { inicio }), inicio, enviadoEm: agora.toISOString(), ...(depois.idExterno ? { idExterno: depois.idExterno } : {}) } }, timeline: [...x.timeline, { data: agora.toISOString(), evento: 'Confirmação de presença localizada no WhatsApp depois de uma falha de comunicação' }] })).catch(() => undefined);
  }
  if (depois.status === 'falhou' || depois.status === 'perdida') {
    await avisar(db, conversaId, inicio, `Confirmação da consulta das ${hora(inicio)} não pôde ser confirmada no WhatsApp: conferir a conversa e confirmar por telefone. Não reenviar sem conferir.`, undefined, agora).catch(() => undefined);
    await db.rpc('registrar_audit_log', { p_ator: 'Anne', p_perfil: 'sistema', p_acao: 'confirmacaoConsulta', p_resumo: `Confirmação da consulta das ${hora(inicio)}: envio não confirmado`, p_status: 'erro', p_erro: 'Equipe deve conferir o WhatsApp.' });
    return 'falhou';
  }
  return depois.status === 'enviada' ? 'enviada' : depois.status === 'retentando' ? 'liberada' : 'incerta';
}

export { automacaoIdDe };

/**
 * Manutenção das tarefas de confirmação (a cada execução da camada): "entregue" só com o recibo do WhatsApp gravado
 * na mensagem; tarefa ainda aberta de um horário que mudou (remarcada/desmarcada) é cancelada; envio incerto cujo prazo
 * já passou continua sendo conferido no provedor (registro e aviso), nunca reenviado.
 */
export async function manterTarefasConfirmacao(db: Db, agora = new Date(), deps: DepsConfirmacao = {}) {
  const r = { entregues: 0, canceladas: 0, conferidas: 0 };
  const tarefas = (await listarTarefas(db, new Date(agora.getTime() - 36 * 3600000).toISOString()))
    .filter(t => t.tipo === 'confirmacao_consulta' && !t.teste && !!t.referencia.conversaId && ['enviada', 'pendente', 'retentando', 'incerta', 'processando'].includes(t.status));
  if (!tarefas.length) return r;
  const ids = [...new Set(tarefas.map(t => t.referencia.conversaId as string))];
  const rows = await db.from('casos').select('id,dados').in('id', ids);
  if (rows.error) throw new Error('Conversas indisponíveis.');
  const porId = new Map((rows.data ?? []).map(x => [x.id, x.dados as unknown as Conversa]));
  const conferir = deps.conferir ?? conferirNoUltramsg;
  for (const t of tarefas) {
    const c = porId.get(t.referencia.conversaId as string);
    const inicio = t.referencia.inicio ?? '';
    if (t.status === 'enviada') {
      const m = c?.mensagens.find(x => x.de === 'escritorio' && ((!!t.idExterno && x.idExterno === t.idExterno) || x.automacaoKey === automacaoIdDe(inicio)));
      if (m && (m.status === 'entregue' || m.status === 'lida') && await salvarTarefa(db, t, avancar(t, 'entregue', agora, { entregueEm: agora.toISOString() }, m.status === 'lida' ? 'lida pelo cliente (recibo do WhatsApp)' : 'entregue no aparelho (recibo do WhatsApp)'))) r.entregues++;
      continue;
    }
    if ((t.status === 'pendente' || t.status === 'retentando') && c && c.consultaAgendada !== inicio) {
      if (await salvarTarefa(db, t, avancar(t, 'cancelada', agora, { motivo: 'consulta remarcada ou desmarcada' }, 'horário da consulta mudou'))) r.canceladas++;
      continue;
    }
    const prazoEncerrado = agora.getTime() > Date.parse(t.validaAte);
    if ((t.status === 'incerta' || t.status === 'processando') && prazoEncerrado && planoTarefa(t, agora).acao === 'conferir_provedor') {
      const contato = await db.from('atendimento_contatos_teste').select('contato_externo').eq('canal', 'ultramsg').eq('status', 'liberado').eq('conversa_id', t.referencia.conversaId as string).maybeSingle();
      await resolverIncerta(db, t, contato.data?.contato_externo ?? undefined, c?.agenteAna?.confirmacao40?.texto ?? '', agora, conferir);
      r.conferidas++;
    }
  }
  return r;
}
