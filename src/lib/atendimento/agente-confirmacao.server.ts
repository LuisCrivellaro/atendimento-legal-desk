import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';
import type { Conversa } from '../mock-data';
import type { OfficeState } from '../office';
import { defaultAutomations, newMessage } from '../atendimento';
import { chaveTelefone } from '../projuris/telefone';
import { dataAgenda, hora } from './ana-scheduling';
import { atualizarConversa } from './ana.server';
import { JANELA_LISTA_MANHA, ROTULO_ETAPA, automacaoAgenteId, consultaConfirmada, estadoAgente, etapaDevida, linkPerdido, marcadaEm, minutosDoDia, ordensDoDia, remarcacaoPorSilencio, secaoDaLista, textoEtapaAgente, textoGrupoAgente, textoListaAgente, versaoAgente, type EtapaDevida, type EventoGrupo, type ListaDoDia } from './agente-confirmacao';
import type { EtapaAgente, VersaoAgente } from './agente-confirmacao-textos';
import { registrarAviso } from './avisos-equipe';
import { nomeVerificado } from './biblioteca/selecao';
import type { ResultadoEnvio } from './canais/tipos';
import { contatosLiberados, conversasPorIds } from './conversas-lote.server';
import { automacaoSuspensa } from './instrucoes-operacionais';
import { linkEntregavel } from './intencao-consulta-agendada';
import { chaveContatoConversa, exibidorDaAgenda, nomeSalvoContato, type AgendaWhatsApp } from './nomes-contatos';
import { bloqueioExplicitoDaEquipe, impedimentoConfirmacao, textoAvisoBloqueio, type ImpedimentoConfirmacao } from './operacional/confirmacao';
import { conferirNaLista } from './operacional/provedor';
import { aposConferencia, aposFalha, avancar, chaveAgente, chaveAgenteGrupo, finalTelefone, novaTarefa, planoTarefa, type Conferencia, type TarefaOperacional } from './operacional/tarefas';
import { listarTarefas, obterOuCriarTarefa, salvarTarefa } from './operacional/tarefas.server';
import { PRESENCA_CONFIRMADA, automacoesAtivas } from './secretaria/automacoes';
import { bloqueadoPorTeste, nivelPermissao } from './secretaria/config';
import { encerrarLembretesAgente, iniciarReagendamentoAutomatico, type AvisoGrupo } from './secretaria/operacional';
import { concluirEnvioRotina, reservarEnvioRotina } from './secretaria/rotinas';
import { agenteConfirmacaoLigado, configDoEstado, contextoSecretaria, portasSupabase } from './secretaria/secretaria.server';

type Db = SupabaseClient<Database>;

/**
 * Agente de Confirmação no servidor (15/12/2026). Roda na camada operacional crítica, a cada execução do agendador
 * (1 min, ou 5 min pelo monitor), sem computador ligado nem navegador aberto. As regras estão em
 * `agente-confirmacao.ts`; aqui ficam o banco, o WhatsApp e o grupo EQUIPE CS.
 *
 * - Uma tarefa persistente por telefone, consulta e etapa (chave idempotente + troca condicional de versão), e a mesma
 *   reserva dentro da conversa: execução repetida, simultânea ou interrompida nunca manda duas vezes.
 * - Falha temporária: nova tentativa dentro da janela da etapa. Sem resposta do provedor: conferida no UltraMsg antes de
 *   qualquer nova tentativa. Janela encerrada: aviso à equipe, nunca envio atrasado.
 * - Os bloqueios são os mesmos da confirmação de 40 min (`impedimentoConfirmacao`).
 * - Aviso no grupo nunca é repetido quando o resultado é incerto: a lista do provedor não identifica o grupo com
 *   segurança.
 */
const LIMITE_ENVIOS_POR_CICLO = 8;
const ORCAMENTO_CICLO_MS = 15000;
const INTERVALO_ENVIOS_MS = 1200;
const MAX_TENTATIVAS = 3;
const MIN = 60000;

export interface DepsAgente {
  conferir?: (alvo: { numero: string; texto: string; desdeMs: number; referencia: string }) => Promise<Conferencia>;
  esperar?: (ms: number) => Promise<void>;
  enviarGrupo?: (texto: string, referencia: string) => Promise<ResultadoEnvio>;
  /** Oferta de remarcação (padrão: portas reais da secretaria). */
  oferecerRemarcacao?: (conversaId: string, versao: VersaoAgente) => Promise<{ ok: boolean; motivo: string }>;
}

async function conferirNoUltramsg(alvo: { numero: string; texto: string; desdeMs: number; referencia: string }): Promise<Conferencia> {
  const { lerMensagensRecentesUltramsg } = await import('./canais/ultramsg');
  const r = await lerMensagensRecentesUltramsg();
  return r.ok ? conferirNaLista(r.corpo, alvo) : { estado: 'indeterminado', motivo: r.erro };
}

async function enviarNoGrupo(texto: string, referencia: string) {
  const { enviarTextoGrupoEquipe } = await import('./canais/ultramsg');
  return enviarTextoGrupoEquipe(texto, process.env, referencia);
}

/** Registro sem dado de cliente: etapa, horário e os quatro últimos dígitos do telefone. */
async function auditar(db: Db, resumo: string, status: 'sucesso' | 'erro' | 'bloqueado', erro?: string) {
  await db.rpc('registrar_audit_log', { p_ator: 'Anne', p_perfil: 'sistema', p_acao: 'agenteConfirmacao', p_resumo: resumo.slice(0, 160), p_status: status, ...(erro ? { p_erro: erro.slice(0, 160) } : {}) });
}

// ---------- Leitura do dia ----------
interface ConsultaDoDia { id: string; ownerId: string; inicio: string; c: Conversa; state: OfficeState | undefined; contato: string | undefined; ordem: number }
interface Canal { canalAtivo: boolean; annePausada: boolean }

async function lerCanal(db: Db): Promise<Canal> {
  const cfg = await db.from('atendimento_canal_config').select('canal_ativo,agente_ativo').eq('id', true).maybeSingle();
  if (cfg.error) throw new Error('Configuração indisponível.');
  return { canalAtivo: cfg.data?.canal_ativo === 'ultramsg', annePausada: cfg.data?.agente_ativo === false };
}

async function lerConversa(db: Db, id: string): Promise<Conversa | undefined> {
  const r = await db.from('casos').select('dados').eq('id', id).maybeSingle();
  if (r.error) throw new Error('Conversa indisponível.');
  return r.data?.dados as unknown as Conversa | undefined;
}

/** Consultas de hoje das contas com o Agente ligado, com a ordem no dia (a que define a versão dos textos). */
async function consultasDoDia(db: Db, agora: Date): Promise<ConsultaDoDia[]> {
  // Desligado em todas as contas (padrão): sai sem ler as conversas.
  const chaves = await db.from('office_workspace').select('owner_id,secretaria:dados->secretaria');
  if (chaves.error) throw new Error('Automações indisponíveis.');
  if (!(chaves.data ?? []).some(x => agenteConfirmacaoLigado(x))) return [];
  const lista = await db.from('casos').select('id,consulta:dados->>consultaAgendada').gte('dados->>consultaAgendada', new Date(agora.getTime() - 36 * 3600000).toISOString());
  if (lista.error) throw new Error('Consultas indisponíveis.');
  const hoje = dataAgenda(agora.toISOString());
  const ehHoje = (iso: string | null | undefined): iso is string => !!iso && Number.isFinite(Date.parse(iso)) && dataAgenda(iso) === hoje;
  const ids = ((lista.data ?? []) as unknown as { id: string; consulta: string | null }[]).filter(r => ehHoje(r.consulta)).map(r => r.id);
  if (!ids.length) return [];
  const rows = await conversasPorIds<{ id: string; owner_id: string; dados: unknown }>(db, ids, 'id,owner_id,dados');
  const ws = await db.from('office_workspace').select('owner_id,dados').in('owner_id', [...new Set(rows.map(r => r.owner_id))]);
  if (ws.error) throw new Error('Automações indisponíveis.');
  const estados = new Map((ws.data ?? []).map(w => [w.owner_id, w.dados as unknown as OfficeState]));
  const ligadas = rows.filter(r => agenteConfirmacaoLigado(estados.get(r.owner_id)));
  if (!ligadas.length) return [];
  const contatos = await contatosLiberados(db, ligadas.map(r => r.id));
  const validas = ligadas.flatMap(r => {
    const c = r.dados as Conversa;
    return ehHoje(c.consultaAgendada) ? [{ id: r.id, ownerId: r.owner_id, inicio: c.consultaAgendada, c, state: estados.get(r.owner_id), contato: contatos.get(r.id) }] : [];
  });
  const ordem = new Map([...new Set(validas.map(v => v.ownerId))].flatMap(dono => [...ordensDoDia(validas.filter(v => v.ownerId === dono))]));
  return validas.map(v => ({ ...v, ordem: ordem.get(v.id) ?? 1 })).sort((a, b) => Date.parse(a.inicio) - Date.parse(b.inicio));
}

const agendaDe = (state: OfficeState | undefined) => (state as { agendaWhatsApp?: AgendaWhatsApp } | undefined)?.agendaWhatsApp;
/** Primeiro nome para o texto ao cliente: só de fonte confiável; nunca o perfil do WhatsApp. */
const nomeCliente = (x: Pick<ConsultaDoDia, 'c' | 'state'>) => nomeVerificado(x.c, nomeSalvoContato(agendaDe(x.state)?.contatos[chaveContatoConversa(x.c)]));
const remarcando = (c: Conversa, agora: Date) => automacoesAtivas(c.agenteAna?.secretaria?.automacoes, agora).some(a => a.tipo === 'reagendamento');

function impedimento(x: ConsultaDoDia, canal: Canal, agora: Date): ImpedimentoConfirmacao | undefined {
  const config = configDoEstado(x.state);
  return impedimentoConfirmacao({
    conversa: x.c,
    automacaoLigada: (x.state?.automations?.lembreteConsulta ?? defaultAutomations.lembreteConsulta) !== false,
    permissao: nivelPermissao(config, 'confirmacao_consulta'),
    suspensaPorInstrucao: !!automacaoSuspensa(x.state, 'confirmacoes', agora),
    contato: x.contato, bloqueadoPorTeste: bloqueadoPorTeste(config, x.contato), canalAtivo: canal.canalAtivo, annePausada: canal.annePausada,
  }, x.inicio, agora);
}

// ---------- Avisos à equipe ----------
async function avisar(db: Db, conversaId: string, inicio: string, id: string, texto: string, agora: Date, textoPronto?: string): Promise<boolean> {
  let criado = false;
  await atualizarConversa(db, conversaId, x => {
    criado = false;
    if (x.consultaAgendada !== inicio) return x;
    const y = registrarAviso(x, { id, tipo: 'confirmacao40', prioridade: true, criadoEm: agora.toISOString(), texto: texto.slice(0, 300), ...(textoPronto ? { textoPronto } : {}) });
    criado = y !== x;
    return y;
  }).catch(() => { criado = false; });
  if (criado) await auditar(db, texto, 'bloqueado');
  return criado;
}

/** Só estes bloqueios deixam a equipe mandar o texto com um clique; nos outros, há algo a conferir antes. */
const COM_TEXTO_PRONTO = ['bloqueio_equipe', 'aprovacao', 'anne_pausada'];

// ---------- Ciclo ----------
export async function executarAgenteConfirmacao(db: Db, agora = new Date(), relogio: () => number = () => Date.now(), deps: DepsAgente = {}) {
  const comeco = relogio();
  const r = { enviados: 0, avisos: 0, falhas: 0, adiados: 0, incertos: 0, ofertas: 0, grupo: 0, entregues: 0, motivos: {} as Record<string, number> };
  const contar = (m: string) => { r.motivos[m] = (r.motivos[m] ?? 0) + 1; };
  const esperar = deps.esperar ?? ((ms: number) => new Promise<void>(ok => setTimeout(ok, ms)));
  const conferir = deps.conferir ?? conferirNoUltramsg;
  const canal = await lerCanal(db);
  const consultas = await consultasDoDia(db, agora);
  const rodadas = new Map<string, string>();
  let envios = 0;
  const intervalo = async () => { if (envios++ > 0) await esperar(INTERVALO_ENVIOS_MS); };

  for (const x of consultas) {
    if (Date.parse(x.inicio) <= agora.getTime()) continue;
    if (envios >= LIMITE_ENVIOS_POR_CICLO || relogio() - comeco > ORCAMENTO_CICLO_MS) { r.adiados++; continue; }
    const estado = estadoAgente(x.c, x.inicio);
    if (remarcando(x.c, agora) || estado?.remarcacao) { contar('remarcação em andamento'); continue; }
    const marcada = marcadaEm(x.c);
    const devida = etapaDevida({ inicio: x.inicio, marcadaEm: marcada, estado, confirmada: consultaConfirmada(x.c) }, agora);
    if (!devida) {
      const perdido = linkPerdido({ inicio: x.inicio, marcadaEm: marcada, estado }, agora);
      if (perdido) {
        if (impedimento(x, canal, agora)?.tipo === 'cancelar') continue;
        const t = await obterOuCriarTarefa(db, tarefaDaEtapa(x, perdido, agora));
        if (t.status === 'pendente' && await perder(db, t, agora)) r.avisos++;
        continue;
      }
      const s = remarcacaoPorSilencio(x.c, agora);
      if (s.tipo === 'nada') continue;
      await intervalo();
      const o = await ofertaPorSilencio(db, x, s, impedimento(x, canal, agora), agora, deps);
      if (o === 'enviada') r.ofertas++; else if (o === 'avisada') r.avisos++;
      continue;
    }
    const barrado = impedimento(x, canal, agora);
    if (barrado?.tipo === 'cancelar') { contar(barrado.motivo); continue; }
    const versao = estado?.versao ?? versaoAgente(x.inicio, x.ordem);
    const nome = nomeCliente(x) ?? estado?.nome;
    const link = linkEntregavel(x.c);
    const texto = textoEtapaAgente(devida.etapa, versao, { nome, inicio: x.inicio, link });
    if (barrado) {
      contar(barrado.motivo);
      const pronto = COM_TEXTO_PRONTO.includes(barrado.motivo) ? texto : undefined;
      if (await bloquear(db, x, devida, barrado.motivo, textoAvisoBloqueio(barrado.motivo, hora(x.inicio)), agora, pronto)) r.avisos++;
      continue;
    }
    if (!texto) {
      const falta = [...(nome ? [] : ['o nome confirmado do cliente']), ...(devida.etapa === 'trinta_min' && !link ? ['o link do Google Meet'] : [])].join(' e ');
      contar('faltam dados');
      if (await bloquear(db, x, devida, 'faltam dados', `Consulta de hoje às ${hora(x.inicio)}: mensagem do Agente de Confirmação (${ROTULO_ETAPA[devida.etapa]}) não enviada porque falta ${falta}. Falar com o cliente.`, agora)) r.avisos++;
      continue;
    }
    let tarefa = await obterOuCriarTarefa(db, tarefaDaEtapa(x, devida, agora));
    // Condição resolvida dentro da janela (contato vinculado, link criado): volta a valer. A pausa da Anne, não: a equipe
    // recebeu o texto pronto e pode já ter mandado.
    if (tarefa.status === 'cancelada' || (tarefa.status === 'bloqueada' && tarefa.motivo !== 'anne_pausada')) {
      const reaberta = avancar(tarefa, 'pendente', agora, { motivo: undefined }, 'condição resolvida; envio liberado');
      if (!(await salvarTarefa(db, tarefa, reaberta))) continue;
      tarefa = reaberta;
    }
    const plano = planoTarefa(tarefa, agora);
    if (plano.acao === 'nada') { contar('já tratada'); continue; }
    if (plano.acao === 'aguardar') { contar(plano.motivo); continue; }
    if (plano.acao === 'expirar') { if (await perder(db, tarefa, agora)) r.avisos++; continue; }
    if (plano.acao === 'conferir_provedor') { if (await resolverIncerta(db, tarefa, x.contato, agora, conferir) === 'incerta') r.incertos++; continue; }
    await intervalo();
    const d = await enviarEtapa(db, tarefa, x, devida.etapa, versao, nome ?? '', texto, agora);
    if (d === 'enviada') {
      r.enviados++;
      if (devida.etapa === 'tres_horas' && !rodadas.has(x.ownerId)) rodadas.set(x.ownerId, `tres_horas:${new Date(x.inicio).toISOString()}`);
    } else if (d === 'incerta') r.incertos++; else if (d === 'falhou' || d === 'retentando') r.falhas++; else if (d === 'barrada') r.avisos++;
  }

  // Lista da agenda no grupo: de manhã e junto com cada rodada de 3 horas.
  const agoraMin = minutosDoDia(agora);
  if (agoraMin >= JANELA_LISTA_MANHA.de && agoraMin < JANELA_LISTA_MANHA.ate) for (const dono of new Set(consultas.map(c => c.ownerId))) await enfileirarLista(db, dono, 'manha', agora);
  for (const [dono, rodada] of rodadas) await enfileirarLista(db, dono, rodada, agora);
  const tarefas = (await listarTarefas(db, new Date(agora.getTime() - 36 * 3600000).toISOString())).filter(t => !t.teste);
  r.entregues = await manterTarefas(db, tarefas.filter(t => t.tipo === 'agente_confirmacao'), agora, conferir);
  r.grupo = await enviarAvisosGrupo(db, tarefas.filter(t => t.tipo === 'agente_grupo'), canal, agora, deps);
  return r;
}

// ---------- Mensagens ao cliente ----------
function tarefaDaEtapa(x: ConsultaDoDia, devida: EtapaDevida, agora: Date) {
  const destino = chaveTelefone(x.contato) ?? chaveTelefone(x.c.telefone) ?? x.id;
  return novaTarefa({
    id: chaveAgente(devida.etapa, destino, x.inicio), tipo: 'agente_confirmacao', previstaPara: devida.previstaPara, validaAte: devida.validaAte, maxTentativas: MAX_TENTATIVAS,
    referencia: { conversaId: x.id, inicio: x.inicio, etapa: devida.etapa, telefoneFinal: finalTelefone(x.contato ?? x.c.telefone) },
  }, agora);
}

async function bloquear(db: Db, x: ConsultaDoDia, devida: EtapaDevida, motivo: string, aviso: string, agora: Date, textoPronto?: string) {
  const t = await obterOuCriarTarefa(db, tarefaDaEtapa(x, devida, agora));
  if (['enviada', 'entregue', 'processando', 'incerta', 'falhou', 'perdida'].includes(t.status) || (t.status === 'bloqueada' && t.motivo === motivo)) return false;
  if (!(await salvarTarefa(db, t, avancar(t, 'bloqueada', agora, { motivo }, motivo)))) return false;
  // Com texto pronto, um aviso por etapa; sem ele, um por motivo (a equipe não recebe três vezes o mesmo alerta).
  return avisar(db, x.id, x.inicio, `agente:${textoPronto ? devida.etapa : motivo}:${x.inicio}`, aviso, agora, textoPronto);
}

async function perder(db: Db, t: TarefaOperacional, agora: Date) {
  if (!(await salvarTarefa(db, t, avancar(t, 'perdida', agora, { motivo: 'janela da etapa encerrada', equipeAvisada: true }, 'janela encerrada sem envio')))) return false;
  const { conversaId = '', inicio = '', etapa } = t.referencia;
  return avisar(db, conversaId, inicio, `agente:perdida:${etapa}:${inicio}`, `Consulta de hoje às ${hora(inicio)}: a mensagem do Agente de Confirmação (${ROTULO_ETAPA[etapa as EtapaAgente]}) não saiu no horário e não será enviada atrasada. Falar com o cliente.`, agora);
}

type Desfecho = 'enviada' | 'retentando' | 'incerta' | 'falhou' | 'cancelada' | 'ocupada' | 'barrada';

async function enviarEtapa(db: Db, tarefa: TarefaOperacional, x: ConsultaDoDia, etapa: EtapaAgente, versao: VersaoAgente, nome: string, texto: string, agora: Date): Promise<Desfecho> {
  const inicio = x.inicio, em = agora.toISOString(), automacaoId = automacaoAgenteId(etapa, inicio);
  // 1. Reserva da tarefa: só uma execução envia.
  const reservada = avancar(tarefa, 'processando', agora, { token: `${agora.getTime()}-${Math.random().toString(36).slice(2, 10)}`, processandoDesde: em, tentativas: tarefa.tentativas + 1, proximaTentativaEm: undefined }, `tentativa ${tarefa.tentativas + 1}`);
  if (!(await salvarTarefa(db, tarefa, reservada))) return 'ocupada';
  const soltar = { token: undefined, processandoDesde: undefined };
  // 2. Reserva na conversa, com tudo conferido de novo: a consulta ainda é esta, tem recibo e nada mudou desde a leitura.
  let ok = false;
  await atualizarConversa(db, x.id, c => {
    ok = false;
    const e = estadoAgente(c, inicio), v = e?.etapas[etapa];
    if (c.consultaAgendada !== inicio || c.agenteAna?.reservaCalendar?.inicio !== inicio || e?.remarcacao) return c;
    if (v?.enviadoEm || v?.ecoEm || (v?.reservadoEm && v.tarefa !== tarefa.id)) return c;
    if (etapa !== 'trinta_min' && consultaConfirmada(c)) return c;
    if (bloqueioExplicitoDaEquipe(c) || remarcando(c, agora)) return c;
    ok = true;
    return reservarEnvioRotina({ ...c, agenteAna: { ...c.agenteAna, agenteConfirmacao: { inicio, versao, ...e, nome, etapas: { ...e?.etapas, [etapa]: { reservadoEm: em, texto, tarefa: tarefa.id } } } } }, automacaoId, texto, agora);
  }).catch(() => { ok = false; });
  if (!ok) {
    await salvarTarefa(db, reservada, avancar(reservada, 'cancelada', agora, { ...soltar, motivo: 'a conversa mudou antes do envio' }, 'reserva na conversa recusada'));
    return 'cancelada';
  }
  const gravarEtapa = (c: Conversa, patch: Record<string, string | undefined>): Conversa => {
    const e = estadoAgente(c, inicio) ?? { inicio, versao, etapas: {} };
    return { ...c, agenteAna: { ...c.agenteAna, agenteConfirmacao: { ...e, etapas: { ...e.etapas, [etapa]: { ...e.etapas[etapa], texto, tarefa: tarefa.id, ...patch } } } } };
  };
  // 3. Envio pelo ponto único do sistema.
  try {
    const { enviarMensagemSistema } = await import('./envio.functions');
    const sent = await enviarMensagemSistema({ supabase: db, conversaId: x.id, texto, motivo: 'confirmacao', contatoEsperado: x.contato ?? '', automacaoId, operacional: true, referenceId: tarefa.id });
    if (sent.simulado) throw Object.assign(new Error('Canal desligado.'), { erroProvedor: 'WhatsApp desligado no Manager' });
    await atualizarConversa(db, x.id, c => registrarEnviada(gravarEtapa(c, { enviadoEm: em, falhouEm: undefined, ...(sent.idExterno ? { idExterno: sent.idExterno } : {}) }), etapa, inicio, texto, sent.idExterno, agora))
      .catch(e => console.error('Recibo do Agente de Confirmação não gravado na conversa (envio feito)', e));
    await salvarTarefa(db, reservada, avancar(reservada, 'enviada', agora, { ...soltar, aceitaEm: em, ...(sent.idExterno ? { idExterno: sent.idExterno } : {}), erro: undefined, tipoFalha: undefined, referencia: { ...reservada.referencia, modelo: `versão ${versao}` } }, 'aceita pelo WhatsApp'));
    await auditar(db, `Agente de Confirmação: ${ROTULO_ETAPA[etapa]}, consulta das ${hora(inicio)}, aceita pelo WhatsApp (${tarefa.referencia.telefoneFinal ?? 'contato'})`, 'sucesso');
    return 'enviada';
  } catch (error) {
    const e = error as { message?: string; ambiguo?: boolean; erroProvedor?: string; code?: string };
    if (e.code === 'ana_envio_bloqueado' && /Anne pausada/.test(e.message ?? '')) {
      await salvarTarefa(db, reservada, avancar(reservada, 'bloqueada', agora, { ...soltar, motivo: 'anne_pausada' }, 'Anne pausada no instante do envio'));
      await avisar(db, x.id, inicio, `agente:${etapa}:${inicio}`, textoAvisoBloqueio('anne_pausada', hora(inicio)), agora, texto);
      return 'barrada';
    }
    const provedor = e.code === 'envio_canal_falhou' || e.erroProvedor !== undefined;
    const definitiva = !provedor && /não liberado|não autorizado|não configurado|vínculo do contato|barrada/i.test(e.message ?? '');
    const erro = provedor ? e.erroProvedor || e.message : definitiva ? e.message : `indisponível: ${e.message ?? 'envio não concluído'}`;
    const depois = aposFalha(reservada, { erro, ambiguo: provedor && e.ambiguo === true }, agora);
    await salvarTarefa(db, reservada, depois);
    await atualizarConversa(db, x.id, c => gravarEtapa(c, { falhouEm: em })).catch(() => undefined);
    if (depois.status === 'falhou') await avisar(db, x.id, inicio, `agente:falhou:${etapa}:${inicio}`, `Consulta de hoje às ${hora(inicio)}: a mensagem do Agente de Confirmação (${ROTULO_ETAPA[etapa]}) não foi enviada pelo WhatsApp (${(depois.erro ?? 'falha').slice(0, 80)}). Falar com o cliente.`, agora, texto);
    await auditar(db, `Agente de Confirmação: ${ROTULO_ETAPA[etapa]}, consulta das ${hora(inicio)}: ${depois.status} (tentativa ${reservada.tentativas})`, 'erro', depois.erro ?? 'Envio não concluído.');
    return depois.status === 'retentando' ? 'retentando' : depois.status === 'incerta' ? 'incerta' : 'falhou';
  }
}

/** Mensagem na conversa e automação aguardando a resposta (só a última etapa fica aberta). */
function registrarEnviada(c: Conversa, etapa: EtapaAgente, inicio: string, texto: string, idExterno: string | undefined, agora: Date): Conversa {
  const id = automacaoAgenteId(etapa, inicio);
  const s = c.agenteAna?.secretaria;
  const base: Conversa = {
    ...c,
    agenteAna: { ...c.agenteAna, secretaria: { ...s, automacoes: encerrarLembretesAgente(s?.automacoes, agora, 'lembrete seguinte enviado') } },
    mensagens: c.mensagens.some(m => m.automacaoKey === id) ? c.mensagens : [...c.mensagens, newMessage(texto, { autor: 'Ana · assistente virtual', canal: 'ultramsg', idExterno, status: 'enviada', automacaoKey: id })],
    timeline: [...c.timeline, { data: agora.toISOString(), evento: `Agente de Confirmação: mensagem enviada (${ROTULO_ETAPA[etapa]})` }],
  };
  const feita = concluirEnvioRotina(base, { tipo: 'agente_confirmacao', id, referencia: { inicio, eventoId: c.agenteAna?.reservaCalendar?.id ?? '' }, expiraEm: new Date(Date.parse(inicio) + 60 * MIN).toISOString(), idExterno, texto }, agora);
  if (!consultaConfirmada(feita)) return feita;
  // Quem já confirmou só recebe o link: um "ok" depois dele não gera nova resposta.
  const f = feita.agenteAna?.secretaria;
  return { ...feita, agenteAna: { ...feita.agenteAna, secretaria: { ...f, automacoes: (f?.automacoes ?? []).map(a => a.id === id ? { ...a, resultado: PRESENCA_CONFIRMADA } : a) } } };
}

/** Envio em dúvida: prova na conversa (recibo, mensagem, eco), depois a lista do UltraMsg. Nunca reenvio às cegas. */
async function resolverIncerta(db: Db, t: TarefaOperacional, contato: string | undefined, agora: Date, conferir: NonNullable<DepsAgente['conferir']>): Promise<'enviada' | 'incerta' | 'liberada' | 'falhou'> {
  const { conversaId = '', inicio = '' } = t.referencia;
  const etapa = t.referencia.etapa as EtapaAgente;
  const c = await lerConversa(db, conversaId).catch(() => undefined);
  const v = c && estadoAgente(c, inicio)?.etapas[etapa];
  const msg = c?.mensagens.find(m => m.automacaoKey === automacaoAgenteId(etapa, inicio) && m.de === 'escritorio');
  const numero = contato ?? (await contatosLiberados(db, [conversaId]).catch(() => new Map<string, string>())).get(conversaId);
  const conferencia: Conferencia = v?.tarefa === t.id && (v.enviadoEm || v.ecoEm) ? { estado: 'encontrada', idExterno: v.idExterno }
    : msg ? { estado: 'encontrada', idExterno: msg.idExterno }
    // Caiu antes de reservar na conversa: o envio vem depois da reserva, então nada saiu.
    : c && !v?.reservadoEm ? { estado: 'ausente' }
    : !numero || !v?.texto ? { estado: 'indeterminado', motivo: 'sem contato ou texto para conferir' }
    : await conferir({ numero, texto: v.texto, desdeMs: Date.parse(t.processandoDesde ?? v.reservadoEm ?? t.atualizadaEm), referencia: t.id }).catch(() => ({ estado: 'indeterminado' as const, motivo: 'conferência indisponível' }));
  const depois = aposConferencia(t, conferencia, agora);
  if (depois === t || !(await salvarTarefa(db, t, depois))) return 'incerta';
  if (depois.status === 'enviada' && !v?.enviadoEm) await atualizarConversa(db, conversaId, x => {
    const e = estadoAgente(x, inicio), atual = e?.etapas[etapa];
    if (!e || !atual || atual.enviadoEm) return x;
    return registrarEnviada({ ...x, agenteAna: { ...x.agenteAna, agenteConfirmacao: { ...e, etapas: { ...e.etapas, [etapa]: { ...atual, enviadoEm: atual.ecoEm ?? atual.reservadoEm ?? agora.toISOString(), ...(depois.idExterno ? { idExterno: depois.idExterno } : {}) } } } } }, etapa, inicio, atual.texto ?? '', depois.idExterno, agora);
  }).catch(() => undefined);
  if (depois.status === 'falhou' || depois.status === 'perdida') {
    await avisar(db, conversaId, inicio, `agente:incerta:${etapa}:${inicio}`, `Consulta de hoje às ${hora(inicio)}: não foi possível saber se a mensagem do Agente de Confirmação (${ROTULO_ETAPA[etapa]}) saiu. Conferir a conversa no WhatsApp antes de escrever ao cliente.`, agora);
    return 'falhou';
  }
  return depois.status === 'enviada' ? 'enviada' : depois.status === 'retentando' ? 'liberada' : 'incerta';
}

/** Recibos, horários que mudaram, janelas encerradas e envios em dúvida fora do ciclo da consulta. */
async function manterTarefas(db: Db, tarefas: TarefaOperacional[], agora: Date, conferir: NonNullable<DepsAgente['conferir']>) {
  const abertas = tarefas.filter(t => !!t.referencia.conversaId && t.referencia.etapa !== 'remarcacao' && ['enviada', 'pendente', 'retentando', 'incerta', 'processando'].includes(t.status));
  if (!abertas.length) return 0;
  const porId = new Map((await conversasPorIds(db, abertas.map(t => t.referencia.conversaId as string), 'id,dados')).map(r => [r.id, r.dados as Conversa]));
  let entregues = 0;
  for (const t of abertas) {
    const c = porId.get(t.referencia.conversaId as string), inicio = t.referencia.inicio ?? '';
    if (t.status === 'enviada') {
      const m = c?.mensagens.find(y => y.de === 'escritorio' && ((!!t.idExterno && y.idExterno === t.idExterno) || y.automacaoKey === automacaoAgenteId(t.referencia.etapa as EtapaAgente, inicio)));
      if ((m?.status === 'entregue' || m?.status === 'lida') && await salvarTarefa(db, t, avancar(t, 'entregue', agora, { entregueEm: agora.toISOString() }, m.status === 'lida' ? 'lida pelo cliente (recibo do WhatsApp)' : 'entregue no aparelho (recibo do WhatsApp)'))) entregues++;
      continue;
    }
    const mudou = !!c && c.consultaAgendada !== inicio;
    if ((t.status === 'pendente' || t.status === 'retentando') && (mudou || (c && t.referencia.etapa !== 'trinta_min' && consultaConfirmada(c)))) {
      await salvarTarefa(db, t, avancar(t, 'cancelada', agora, { motivo: mudou ? 'consulta remarcada ou desmarcada' : 'cliente já confirmou' }, 'mensagem não é mais necessária'));
      continue;
    }
    if (agora.getTime() <= Date.parse(t.validaAte)) continue;
    const acao = planoTarefa(t, agora).acao;
    if (acao === 'expirar') await perder(db, t, agora);
    else if (acao === 'conferir_provedor') await resolverIncerta(db, t, undefined, agora, conferir);
  }
  return entregues;
}

// ---------- Oferta por falta de confirmação ----------
async function ofertaPorSilencio(db: Db, x: ConsultaDoDia, s: { tipo: 'oferecer' } | { tipo: 'avisar'; motivo: string }, barrado: ImpedimentoConfirmacao | undefined, agora: Date, deps: DepsAgente): Promise<'enviada' | 'avisada' | 'nada'> {
  if (barrado?.tipo === 'cancelar') return 'nada';
  const t = await obterOuCriarTarefa(db, novaTarefa({
    id: chaveAgente('remarcacao', chaveTelefone(x.contato) ?? x.id, x.inicio), tipo: 'agente_confirmacao', previstaPara: agora.toISOString(), validaAte: new Date(Date.parse(x.inicio) - 10 * MIN).toISOString(), maxTentativas: 1,
    referencia: { conversaId: x.id, inicio: x.inicio, etapa: 'remarcacao', telefoneFinal: finalTelefone(x.contato) },
  }, agora));
  const avisarEquipe = async (motivo: string) => (await avisar(db, x.id, x.inicio, `agente:remarcacao:${x.inicio}`, `Cliente ainda não confirmou a consulta de hoje às ${hora(x.inicio)} e os horários de remarcação não foram enviados: ${motivo}. Falar com o cliente.`, agora)) ? 'avisada' as const : 'nada' as const;
  // Execução anterior caiu no meio: não há como saber se a oferta saiu; não é repetida.
  if (t.status === 'processando' && planoTarefa(t, agora).acao === 'conferir_provedor') {
    if (!(await salvarTarefa(db, t, avancar(t, 'falhou', agora, { processandoDesde: undefined }, 'execução interrompida; equipe deve conferir')))) return 'nada';
    return avisarEquipe('a execução foi interrompida; conferir a conversa no WhatsApp antes de escrever');
  }
  if (t.status !== 'pendente') return 'nada';
  const motivo = s.tipo === 'avisar' ? s.motivo : barrado ? textoAvisoBloqueio(barrado.motivo, hora(x.inicio)).replace(/\.$/, '') : undefined;
  if (motivo) {
    if (!(await salvarTarefa(db, t, avancar(t, 'bloqueada', agora, { motivo: motivo.slice(0, 160) }, 'passada à equipe')))) return 'nada';
    return avisarEquipe(motivo);
  }
  // A conversa pode ter mudado desde o começo do ciclo (cliente confirmando agora): na dúvida, a próxima execução decide.
  const atual = await lerConversa(db, x.id);
  if (!atual || atual.consultaAgendada !== x.inicio || remarcacaoPorSilencio(atual, agora).tipo !== 'oferecer') return 'nada';
  const reservada = avancar(t, 'processando', agora, { processandoDesde: agora.toISOString(), tentativas: 1 }, 'oferta de remarcação');
  if (!(await salvarTarefa(db, t, reservada))) return 'nada';
  const versao = estadoAgente(atual, x.inicio)?.versao ?? versaoAgente(x.inicio, x.ordem);
  const oferecer = deps.oferecerRemarcacao ?? (async (id: string, v: VersaoAgente) => iniciarReagendamentoAutomatico(portasSupabase(db, x.ownerId, id), await contextoSecretaria(db, id), id, 'agente', 'Agente de Confirmação', { agente: { versao: v, abertura: 'R1' } }));
  const r = await oferecer(x.id, versao).catch(e => ({ ok: false, motivo: ((e as Error)?.message ?? 'falha').slice(0, 120) }));
  await salvarTarefa(db, reservada, avancar(reservada, r.ok ? 'enviada' : 'bloqueada', agora, { processandoDesde: undefined, ...(r.ok ? { aceitaEm: agora.toISOString() } : { motivo: r.motivo.slice(0, 160) }) }, r.ok ? 'horários de remarcação oferecidos' : 'passada à equipe'));
  if (!r.ok) return avisarEquipe(r.motivo.replace(/\.$/, ''));
  await auditar(db, `Agente de Confirmação: horários de remarcação oferecidos (consulta das ${hora(x.inicio)} sem confirmação)`, 'sucesso');
  return 'enviada';
}

// ---------- Grupo EQUIPE CS ----------
/** Até quando cada aviso ainda serve para a equipe. */
const VALIDADE_GRUPO_MS: Record<EventoGrupo | 'lista', number> = { nao_confirmou: 30 * MIN, pediu_remarcacao: 180 * MIN, remarcada: 720 * MIN, lista: 60 * MIN };
const LIMITE_GRUPO_POR_CICLO = 4;

async function enfileirarGrupo(db: Db, evento: EventoGrupo | 'lista', chave: string, referencia: TarefaOperacional['referencia'], agora: Date) {
  await obterOuCriarTarefa(db, novaTarefa({
    id: chaveAgenteGrupo(evento, chave), tipo: 'agente_grupo', previstaPara: agora.toISOString(), validaAte: new Date(agora.getTime() + VALIDADE_GRUPO_MS[evento]).toISOString(), maxTentativas: MAX_TENTATIVAS,
    referencia: { evento, ...referencia },
  }, agora));
}

/** Põe um aviso na fila do grupo (uma vez por evento e consulta). Quem envia é a rotina. */
export async function enfileirarAvisoGrupo(db: Db, a: AvisoGrupo, agora = new Date()) {
  await enfileirarGrupo(db, a.evento, `${a.conversaId}:${new Date(a.novoInicio ?? a.inicio).toISOString()}`, { conversaId: a.conversaId, inicio: a.inicio, ...(a.novoInicio ? { novoInicio: a.novoInicio } : {}) }, agora);
}

async function enfileirarLista(db: Db, ownerId: string, rodada: string, agora: Date) {
  const dia = dataAgenda(agora.toISOString());
  await enfileirarGrupo(db, 'lista', `${ownerId}:${dia}:${rodada}`, { ownerId, dia }, agora);
}

type TextoGrupo = { ok: true; texto: string } | { ok: false; motivo: string };
const MODO_TESTE: TextoGrupo = { ok: false, motivo: 'modo de teste: nada vai para o grupo' };
const MUDOU: TextoGrupo = { ok: false, motivo: 'a situação da consulta mudou' };

/** O texto é montado na hora do envio, com a situação atual de cada consulta. */
async function textoDoAviso(db: Db, t: TarefaOperacional, agora: Date): Promise<TextoGrupo> {
  const evento = t.referencia.evento as EventoGrupo | 'lista';
  if (evento === 'lista') {
    const doDono = (await consultasDoDia(db, agora)).filter(x => x.ownerId === t.referencia.ownerId);
    if (configDoEstado(doDono[0]?.state).testeAutomacoes.ativo) return MODO_TESTE;
    const lista: ListaDoDia = { confirmados: [], aguardando: [], remarcacao: [] };
    for (const x of doDono) { const s = secaoDaLista(x.c); if (s) lista[s].push({ inicio: x.inicio, nome: exibidorDaAgenda(agendaDe(x.state))(x.c) }); }
    const texto = textoListaAgente(lista, agora);
    return texto ? { ok: true, texto } : { ok: false, motivo: 'sem consultas para listar' };
  }
  const { conversaId = '', inicio = '', novoInicio } = t.referencia;
  const { state } = await contextoSecretaria(db, conversaId);
  if (!agenteConfirmacaoLigado(state)) return { ok: false, motivo: 'Agente de Confirmação desligado' };
  if (configDoEstado(state).testeAutomacoes.ativo) return MODO_TESTE;
  const c = await lerConversa(db, conversaId);
  if (!c) throw new Error('Conversa indisponível.');
  // A situação mudou antes de o aviso sair: "não confirmou" não vale mais para quem confirmou ou já remarcou.
  if (c.consultaAgendada !== (evento === 'remarcada' ? novoInicio : inicio) || (evento === 'nao_confirmou' && consultaConfirmada(c))) return MUDOU;
  const texto = textoGrupoAgente(evento, { nome: exibidorDaAgenda(agendaDe(state))(c), inicio, novoInicio });
  return texto ? { ok: true, texto } : { ok: false, motivo: 'faltam dados para o aviso' };
}

async function enviarAvisosGrupo(db: Db, tarefas: TarefaOperacional[], canal: Canal, agora: Date, deps: DepsAgente) {
  const enviar = deps.enviarGrupo ?? enviarNoGrupo;
  let tentados = 0, enviados = 0;
  for (const t of [...tarefas].sort((a, b) => a.criadaEm.localeCompare(b.criadaEm))) {
    const plano = planoTarefa(t, agora).acao;
    if (plano === 'nada' || plano === 'aguardar') continue;
    if (plano === 'expirar' || plano === 'conferir_provedor') {
      const incerto = plano === 'conferir_provedor';
      if (await salvarTarefa(db, t, avancar(t, incerto ? 'falhou' : 'perdida', agora, { processandoDesde: undefined }, incerto ? 'sem confirmação do WhatsApp; não é repetido' : 'prazo encerrado sem envio'))) await auditar(db, `Aviso ao grupo EQUIPE CS (${t.referencia.evento}) ${incerto ? 'sem confirmação de envio: conferir o grupo' : 'não saiu no prazo'}`, 'erro');
      continue;
    }
    if (!canal.canalAtivo || canal.annePausada || tentados >= LIMITE_GRUPO_POR_CICLO) continue;
    // Falha de leitura: o aviso fica na fila e a próxima execução tenta de novo.
    const montado = await textoDoAviso(db, t, agora).catch(() => undefined);
    if (!montado) continue;
    if (!montado.ok) { await salvarTarefa(db, t, avancar(t, 'cancelada', agora, { motivo: montado.motivo }, montado.motivo)); continue; }
    const reservada = avancar(t, 'processando', agora, { processandoDesde: agora.toISOString(), tentativas: t.tentativas + 1, proximaTentativaEm: undefined }, `tentativa ${t.tentativas + 1}`);
    if (!(await salvarTarefa(db, t, reservada))) continue;
    tentados++;
    const r: ResultadoEnvio = await enviar(montado.texto, t.id).catch(e => ({ ok: false, erro: ((e as Error)?.message ?? 'falha').slice(0, 120), ambiguo: true }));
    if (r.ok) {
      enviados++;
      await salvarTarefa(db, reservada, avancar(reservada, 'enviada', agora, { processandoDesde: undefined, aceitaEm: agora.toISOString(), ...(r.idExterno ? { idExterno: r.idExterno } : {}), erro: undefined, tipoFalha: undefined }, 'aceito pelo WhatsApp'));
      await auditar(db, `Aviso enviado ao grupo EQUIPE CS (${t.referencia.evento})`, 'sucesso');
      continue;
    }
    const depois = aposFalha(reservada, { erro: r.erro, ambiguo: r.ambiguo }, agora);
    await salvarTarefa(db, reservada, depois);
    await auditar(db, `Aviso ao grupo EQUIPE CS (${t.referencia.evento}): ${depois.status}`, 'erro', depois.erro ?? 'Envio não concluído.');
  }
  return enviados;
}
