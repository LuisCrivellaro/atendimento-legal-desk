/**
 * Consulta processual da Anne no servidor (30/11/2026). Executa a decisão pura de `fluxo.ts`:
 * - só com a chave ligada (modo revisão/automático ou número de teste) e sem instrução da equipe suspendendo;
 * - convivência com a equipe pelos controles existentes (modo, pausa, Híbrido com janela, `controleHumanoEm`);
 * - uma consulta por conversa (trava no JSON da conversa por CAS); webhook repetido e mensagens simultâneas não
 *   duplicam: a mensagem que chega durante a consulta é respondida pela mesma resposta;
 * - leitura nova no ProJuris a cada pedido (índice de telefones em cache de 30 min + cadastro atual + processos +
 *   todas as movimentações), somente leitura;
 * - envio pela porta única (`enviarMensagemSistema`, motivo "ana"): última mensagem, revisão de controle humano e
 *   resposta já dada são conferidas no último instante; falha ambígua nunca é reenviada;
 * - encaminhamentos na fila existente (Fernando/Dra./advogado responsável) e rastro sem dado pessoal no audit_log.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';
import type { AIMode } from '../../atendimento';
import { defaultAutomations, newMessage } from '../../atendimento';
import type { Conversa, Mensagem } from '../../mock-data';
import { registrarAviso } from '../avisos-equipe';
import { historicoContato } from '../ana-contexto';
import { sinaisFluxoAnne } from '../encaminhamento-advogado';
import { automacaoSuspensa } from '../instrucoes-operacionais';
import { lerConfigSecretaria } from '../secretaria/config';
import { origemMensagem, ultimaMensagemEscritorio } from '../secretaria/origem';
import { inserirRespostaAna } from '../turno-cliente';
import { podeExecutarAna } from '../ana-execution';
import { ultimaParaAnne } from '../audio-anne';
import { associarResposta, automacoesAguardandoResposta } from '../secretaria/automacoes';
import { hashTexto, mensagemRevisora, type FatoProcesso, type PedidoProcesso } from '../consulta-processo';
import { CONFIG_CONSULTA_PROCESSUAL_PADRAO, configEfetivaEscritorio, lerConfigConsultaProcessual, modoParaContato, type ConfigConsultaProcessual, type ModoConsultaProcessual } from './config';
import { gestoresEntre } from '../gestores.server';
import { registrarPendenciaConsulta } from './encaminhamento';
import { comEstadoConsulta, esperaCpfVigente, liberarConsulta, registrarEtapas, registrarResultadoConsulta, reservarConsulta, selecaoVigente, type EstadoPedido } from './estado';
import { conferirDecisao, decidirConsultaProcessual, detalheFalha, nomeDoContato, permissaoConversa, type DecisaoConsulta, type EncaminhamentoConsulta, type PortasConsultaProcessual } from './fluxo';
import { identificarEstrito, type PessoaComTelefones } from '../../projuris/identificacao';
import { assuntoRecente, classificarIntencao, type Intencao } from './intencao';
import { mensagemEncaminhamentoCurta, TEXTO_EM_CONFERENCIA } from './mensagens';
import { cpfNoTexto, mascararCpf } from '../../projuris/vinculo';

type Db = SupabaseClient<Database>;
const CANAL = 'ultramsg' as const;
const AUTOR = 'Ana · assistente virtual';

export interface EntradaConsultaServidor {
  conversaId: string;
  owner: string;
  mensagemId: string;
  /** Telefone do remetente (WhatsApp) e destino liberado da conversa. */
  telefone: string;
  contato: string;
  /** Turno do cliente (mensagens seguidas lidas como uma resposta). */
  texto: string;
  turnoIds: string[];
  intencaoModelo?: string | undefined;
  /**
   * antes_modelo / depois_modelo: a mensagem já foi reivindicada por `processarAna`; hibrido: reivindica aqui;
   * recuperacao: pedido que ficou sem resposta, reivindicado pelo monitor (uma tentativa por mensagem).
   */
  fase: 'antes_modelo' | 'depois_modelo' | 'hibrido' | 'recuperacao';
  /** Área de trabalho do dono (configuração da secretaria e instruções operacionais). */
  state: unknown;
  marcarEfeito?: (() => Promise<unknown>) | undefined;
  /** Testes: ProJuris substituído. */
  portas?: PortasConsultaProcessual | undefined;
  /** Testes/recuperação: configuração da consulta já lida para o escritório. */
  configEscritorio?: ConfigConsultaProcessual | undefined;
  /** Prazo total da consulta (identificação + processos + movimentações); passou, vai ao Fernando. */
  prazoMs?: number | undefined;
}

/** Prazo total da consulta no webhook; na recuperação do monitor o prazo é menor (rota do agendador). */
export const PRAZO_CONSULTA_MS = 30000;
export const PRAZO_RECUPERACAO_MS = 12000;
export type ResultadoConsultaServidor = 'tratada' | 'ignorada' | 'desligada';

async function lerConversa(db: Db, id: string): Promise<Conversa> {
  const r = await db.from('casos').select('dados').eq('id', id).single();
  if (r.error || !r.data) throw new Error('Conversa indisponível.');
  return r.data.dados as unknown as Conversa;
}

/** Prazo da busca leve de pessoas quando a base local não conhece o telefone. */
export const PRAZO_INDICE_LEVE_MS = 12000;

/**
 * Identificação em produção (correção de 01/12/2026; em 30/11 a leitura completa de todas as pessoas caía em falha):
 * 1. índice completo (todos os telefones) só se já estiver em memória — nunca é carregado aqui;
 * 2. base local de clientes (carteira sincronizada, telefone principal): rápida, sem chamada ao ProJuris; com a busca
 *    leve em memória, ela confere a base (número que mudou de dono ou ganhou duplicata);
 * 3. telefone fora da base: busca leve atual de todas as pessoas (`pessoa/consulta`, telefone principal), com prazo.
 * Depois, `pessoaAtual` relê o cadastro da pessoa (se falhar, vale a busca leve feita há menos de 30 min).
 */
export function portasIdentificacao(fontes: {
  completo: () => PessoaComTelefones[] | undefined;
  base: () => Promise<PessoaComTelefones[] | undefined>;
  leveEmCache: () => PessoaComTelefones[] | undefined;
  leve: () => Promise<PessoaComTelefones[]>;
  pessoa: (codigo: number) => Promise<PessoaComTelefones>;
}): Pick<PortasConsultaProcessual, 'identificar' | 'pessoaAtual'> {
  return {
    identificar: async t => {
      const completo = fontes.completo();
      if (completo) return identificarEstrito(t, completo);
      const base = await fontes.base().catch(() => undefined);
      const local = base ? identificarEstrito(t, base) : undefined;
      if (local?.tipo === 'duplicado' || local?.tipo === 'telefone_invalido') return local;
      const emMemoria = fontes.leveEmCache();
      if (local?.tipo === 'unico') {
        if (!emMemoria) return local;
        const atual = identificarEstrito(t, emMemoria);
        if (atual.tipo === 'unico' && atual.pessoa.codigo !== local.pessoa.codigo) return { tipo: 'duplicado', codigos: [local.pessoa.codigo, atual.pessoa.codigo].sort((a, b) => a - b) };
        return atual.tipo === 'unico' ? local : atual;
      }
      // Número estrangeiro só provável na base (cadastro sem DDI): a busca atual pode achar o número exato; se não
      // achar ou falhar, a dúvida continua (confirmação segura), nunca vira falha nem "não localizado".
      const provavel = local?.tipo === 'provavel' ? local : undefined;
      const atual = emMemoria ? identificarEstrito(t, emMemoria) : await fontes.leve().then(l => identificarEstrito(t, l), erro => { if (provavel) return provavel; throw erro; });
      return provavel && atual.tipo === 'nao_encontrado' ? provavel : atual;
    },
    pessoaAtual: async codigo => {
      try { return await fontes.pessoa(codigo); }
      catch (erro) {
        const recente = fontes.leveEmCache()?.find(p => p.codigo === codigo);
        if (recente) return recente;
        throw erro;
      }
    },
  };
}

async function portasProjuris(db: Db, owner: string): Promise<PortasConsultaProcessual> {
  const { criarConsultasProjuris } = await import('../../projuris/consultas.server');
  const { indiceCompletoEmCache, indiceLeveComPrazo, indiceLeveEmCache } = await import('../../projuris/indice.server');
  const { lerBase, lerTodosAndamentos } = await import('../../projuris/base.server');
  const consultas = criarConsultasProjuris();
  return {
    agora: () => new Date(),
    ...portasIdentificacao({
      completo: () => indiceCompletoEmCache(),
      base: async () => (await lerBase(db, owner)).base?.lista.map(p => ({ codigo: p.codigo, nome: p.nome, telefones: p.telefone ? [{ numero: p.telefone, principal: true }] : [] })),
      leveEmCache: () => indiceLeveEmCache(),
      leve: () => indiceLeveComPrazo(PRAZO_INDICE_LEVE_MS),
      pessoa: c => consultas.pessoaAtual(c),
    }),
    processos: (p, encerrados) => consultas.processosDoCliente(p, { incluirEncerrados: encerrados }),
    movimentos: codigo => lerTodosAndamentos(codigo),
    // Confirmação segura de identidade: busca só de leitura pelo CPF informado.
    pessoasPorCpf: cpf => consultas.pessoasPorCpf(cpf),
  };
}

/**
 * Configuração da consulta que vale para o escritório (03/12/2026): a última alteração feita em qualquer conta
 * (`configEfetivaEscritorio`). Lê só o campo da chave de cada área de trabalho; se a leitura falhar, vale a da conta.
 *
 * Desde 08/12/2026 (A02) só contam as áreas de trabalho de advogada sênior ou admin (`gestoresEntre`): a chave é gravada
 * pela tela só por gestor, mas a tabela aceita gravação direta do próprio dono. `ownerId` é o dono de `state`; se ele
 * não for gestor, a configuração própria dele vale como o padrão (desligada). Falha na leitura dos papéis mantém o
 * comportamento de falha de antes (vale a da conta).
 */
export async function configConsultaEscritorio(db: Db, state: unknown, ownerId?: string): Promise<ConfigConsultaProcessual & { origem: 'propria' | 'escritorio' }> {
  const s = (state && typeof state === 'object' ? state : {}) as { secretaria?: unknown };
  const propria = lerConfigSecretaria(s.secretaria).consultaProcessual;
  try {
    const r = await db.from('office_workspace').select('owner_id,cfg:dados->secretaria->consultaProcessual');
    const linhas: unknown = r.data;
    if (r.error || !Array.isArray(linhas)) return { ...propria, origem: 'propria' };
    const lidas = linhas.flatMap(l => (l && typeof l === 'object' ? [l as { owner_id?: unknown; cfg?: unknown }] : []));
    const donos = lidas.flatMap(l => (typeof l.owner_id === 'string' ? [l.owner_id] : []));
    const gestores = await gestoresEntre(db, ownerId ? [...donos, ownerId] : donos);
    if (!gestores) return { ...propria, origem: 'propria' };
    const todas = lidas
      .filter(l => typeof l.owner_id === 'string' && gestores.has(l.owner_id))
      .map(l => l.cfg).filter(v => v && typeof v === 'object').map(lerConfigConsultaProcessual);
    const propriaValida = !ownerId || gestores.has(ownerId) ? propria : { ...CONFIG_CONSULTA_PROCESSUAL_PADRAO };
    return configEfetivaEscritorio(propriaValida, todas);
  } catch {
    return { ...propria, origem: 'propria' };
  }
}

/** A consulta nova vale para este contato agora? (senão o fluxo anterior, com revisão, continua como era). */
export async function consultaProcessualLigada(db: Db, state: unknown, contato: string, ownerId?: string): Promise<boolean> {
  const cfg = await configConsultaEscritorio(db, state, ownerId);
  return modoParaContato(cfg, contato, process.env['ANNE_CONSULTA_PROCESSUAL_DESLIGADA']) !== 'desligado' && !automacaoSuspensa(state, 'consulta_processual');
}

/** Pedido claro de andamento (ou escolha na lista): responde mesmo com automação aguardando e com a chave desligada encaminha. */
function pedidoClaro(i: Intencao): boolean {
  return (i.tipo === 'andamento' && !i.generico) || i.tipo === 'selecao' || i.tipo === 'selecao_invalida';
}

/** Início do turno do cliente (primeira mensagem): mensagem da equipe a partir daí é intervenção humana no pedido. */
function inicioDoTurno(c: Conversa, ids: string[]): string | undefined {
  const datas = c.mensagens.filter(m => ids.includes(m.id)).map(m => Date.parse(m.dataHora ?? '')).filter(Number.isFinite);
  return datas.length ? new Date(Math.min(...datas)).toISOString() : undefined;
}

/** CPF digitado vai para a fila só mascarado (a regra do vínculo: o CPF inteiro nunca é guardado nem registrado). */
function textoSemCpf(texto: string): string {
  return texto.replace(/\d{3}\.?\d{3}\.?\d{3}-?\d{2}/g, m => (cpfNoTexto(m) ? mascararCpf(m) : m));
}

function comPrazo<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limite = new Promise<never>((_, rej) => { timer = setTimeout(() => rej(Object.assign(new Error('prazo total'), { tipo: 'prazo' })), ms); });
  return Promise.race([p, limite]).finally(() => { if (timer) clearTimeout(timer); });
}

/** Estado final do pedido conforme o que aconteceu (rastro em `consultaProcessual.pedidos`). */
function estadoFinal(d: Exclude<DecisaoConsulta, { acao: 'ignorar' }>, env: 'enviado' | 'nao_enviado' | 'incerto'): EstadoPedido {
  if (env !== 'enviado') return 'pendente_resolucao';
  if (d.acao === 'pedir_cpf') return 'aguardando_cliente';
  if (d.acao === 'encaminhar') return 'encaminhada';
  if (d.tipo === 'lista' || d.tipo === 'selecao_invalida') return 'aguardando_cliente';
  return d.tipo === 'duvida' ? 'encaminhada' : 'respondida';
}

/** Rastro sem dado pessoal: resultado, motivo (código), quantidade de processos e modo. */
async function auditar(db: Db, resumo: string, status: 'sucesso' | 'bloqueado' | 'erro' = 'sucesso') {
  await db.rpc('registrar_audit_log', { p_ator: 'Anne', p_perfil: 'sistema', p_acao: 'consultaProcessual', p_resumo: resumo.slice(0, 300), p_status: status }).then(() => undefined, () => undefined);
}

function intencaoDaMensagem(c: Conversa, e: EntradaConsultaServidor, agora: Date): { intencao: Intencao; selecao: ReturnType<typeof selecaoVigente> } {
  const selecao = selecaoVigente(c, CANAL, agora);
  const ultima = ultimaMensagemEscritorio(c, CANAL);
  const turno = new Set([...e.turnoIds, e.mensagemId]);
  const horas = ultima ? (agora.getTime() - Date.parse(ultima.dataHora ?? '')) / 3600000 : Number.NaN;
  const intencao = classificarIntencao(e.texto, {
    ...(selecao ? { opcoesSelecao: selecao.opcoes.length } : {}),
    agendaEmCurso: sinaisFluxoAnne(c, e.texto, CANAL, {}, agora).agenda,
    ...(ultima && Number.isFinite(horas) ? { ultimaEscritorio: { origem: origemMensagem(ultima), texto: ultima.texto ?? '', horas } } : {}),
    assuntoRecente: assuntoRecente(historicoContato(c, CANAL).filter(m => !turno.has(m.id)), agora, turno),
    ...(e.intencaoModelo ? { intencaoModelo: e.intencaoModelo } : {}),
  });
  return { intencao, selecao };
}

/** Híbrido, pedido que não era deste fluxo: desfaz a reivindicação (a camada operacional processa como antes). */
function devolver(e: EntradaConsultaServidor) {
  return (c: Conversa): Conversa => ({ ...c, mensagens: c.mensagens.map(m => {
    if (m.id === e.mensagemId && m.iaExecucao?.estado === 'executando') { const { iaExecucao: _x, ...resto } = m; return { ...resto, iaProcessada: false }; }
    if (e.turnoIds.includes(m.id) && m.agrupadaCom === e.mensagemId) { const { agrupadaCom: _a, ...resto } = m; return { ...resto, iaProcessada: false }; }
    return m;
  }) });
}

/** Híbrido: a mensagem não passou pelo `processarAna`; reivindicada aqui com as mesmas regras (uma execução só). */
async function reivindicar(db: Db, e: EntradaConsultaServidor): Promise<boolean> {
  const { atualizarConversa } = await import('../ana.server');
  let ok = false;
  await atualizarConversa(db, e.conversaId, c => {
    ok = false;
    const alvo = c.mensagens.find(m => m.id === e.mensagemId);
    if (!alvo || !podeExecutarAna(alvo) || ultimaParaAnne(c.mensagens)?.id !== e.mensagemId || c.agenteAna?.pausa) return c;
    ok = true;
    return { ...c, mensagens: c.mensagens.map(m => m.id === e.mensagemId ? { ...m, iaProcessada: true, iaExecucao: { estado: 'executando' as const, tentativas: (m.iaExecucao?.tentativas ?? 0) + 1, desde: new Date().toISOString() } } : e.turnoIds.includes(m.id) && !m.iaExecucao && !m.iaProcessada ? { ...m, iaProcessada: true, agrupadaCom: e.mensagemId } : m) };
  });
  return ok;
}

/**
 * Conclui as mensagens respondidas. A mensagem nova que recebeu a resposta (chegou durante a consulta) também fica
 * marcada como processada, senão a execução dela responderia de novo.
 */
const concluir = (ids: string[], estado: 'concluida' | 'incerta' = 'concluida') => (m: Mensagem): Mensagem =>
  !ids.includes(m.id) ? m : m.iaExecucao ? { ...m, iaProcessada: true, iaExecucao: { ...m.iaExecucao, estado } } : m.de === 'cliente' && !m.iaProcessada ? { ...m, iaProcessada: true } : m;

type ResultadoEnvio = { estado: 'enviado'; idExterno?: string | undefined; origem: string } | { estado: 'nao_enviado'; motivo: string } | { estado: 'incerto' };

/**
 * Envio pela porta única. Bloqueado antes de sair porque o cliente mandou outra mensagem (sem equipe no meio): a
 * resposta sai uma vez, pela mensagem nova. Equipe assumiu, controle mudou ou resposta já dada: nada sai.
 */
async function enviar(db: Db, e: EntradaConsultaServidor, texto: string, controle: string | undefined, hibrido: boolean): Promise<ResultadoEnvio> {
  const { enviarMensagemSistema } = await import('../envio.functions');
  let origem = e.mensagemId;
  // Antes do canal a mensagem fica "enviando": a recuperação nunca a reprocessa (envio ambíguo não se repete).
  if (e.marcarEfeito) await e.marcarEfeito();
  else {
    const { atualizarConversa } = await import('../ana.server');
    await atualizarConversa(db, e.conversaId, c => ({ ...c, mensagens: c.mensagens.map(m => m.id === e.mensagemId && m.iaExecucao ? { ...m, iaExecucao: { ...m.iaExecucao, estado: 'enviando' as const } } : m) }));
  }
  for (let tentativa = 0; tentativa < 3; tentativa++) {
    try {
      const sent = await enviarMensagemSistema({ supabase: db, conversaId: e.conversaId, texto, motivo: 'ana', contatoEsperado: e.contato, mensagemOrigem: origem, controleHumanoEm: controle, permitirEncaminhamento: hibrido });
      if (sent.simulado) return { estado: 'nao_enviado', motivo: 'canal_desligado' };
      return { estado: 'enviado', idExterno: sent.idExterno, origem };
    } catch (erro) {
      if ((erro as { code?: string })?.code !== 'ana_envio_bloqueado') return { estado: 'incerto' };
      const c = await lerConversa(db, e.conversaId).catch(() => undefined);
      const ultima = ultimaParaAnne(c?.mensagens);
      const desde = c?.mensagens.findIndex(m => m.id === origem) ?? -1;
      const livre = !!c && !!ultima && ultima.de === 'cliente' && ultima.id !== origem && ultima.id.startsWith(`${CANAL}:${e.contato}:`)
        && !c.agenteAna?.pausa && c.agenteAna?.controleHumanoEm === controle && (!c.agenteAna?.humano || hibrido)
        && !c.mensagens.some(m => m.respostaAnaDe === ultima.id) && desde >= 0 && !c.mensagens.slice(desde + 1).some(m => m.de === 'escritorio');
      if (!livre) return { estado: 'nao_enviado', motivo: 'conversa_mudou' };
      origem = ultima.id;
    }
  }
  return { estado: 'nao_enviado', motivo: 'conversa_mudou' };
}

/** Destinos únicos e responsável padrão (Fernando) da configuração. */
function destinos(d: DecisaoConsulta) { return d.acao === 'ignorar' || d.acao === 'pedir_cpf' ? [] : [...new Set(d.encaminhamentos.map(x => x.destino))]; }

/**
 * Tenta tratar a mensagem pela consulta processual. 'desligada' = chave desligada para este contato (o fluxo anterior
 * segue); 'ignorada' = não é pedido de andamento/dúvida deste fluxo (a Anne segue o fluxo normal); 'tratada' = a
 * consulta respondeu, encaminhou ou ficou em silêncio de propósito (outra consulta da mesma conversa em curso).
 *
 * Correção de 03/12/2026 (clientes sem resposta, inclusive no Híbrido): a chave vale para o escritório inteiro; no
 * Híbrido o pedido claro é respondido salvo intervenção humana ativa; com a chave desligada, no Híbrido e na
 * recuperação o pedido claro recebe o encaminhamento ao Fernando; a consulta tem prazo total (passou, Fernando);
 * dúvida de identidade pede o CPF uma vez; cada pedido grava o estado de "Recebida" até o estado final.
 */
export async function tentarConsultaProcessual(db: Db, e: EntradaConsultaServidor): Promise<ResultadoConsultaServidor> {
  const state = (e.state && typeof e.state === 'object' ? e.state : {}) as { secretaria?: unknown; automations?: { modoIA?: AIMode } };
  const configSecretaria = lerConfigSecretaria(state.secretaria);
  const cfg = e.configEscritorio ?? await configConsultaEscritorio(db, e.state, e.owner);
  const modoChave: ModoConsultaProcessual = modoParaContato(cfg, e.contato || e.telefone, process.env['ANNE_CONSULTA_PROCESSUAL_DESLIGADA']);
  // Instrução operacional vigente da equipe suspendendo a consulta automática vale como chave desligada.
  const desligada = modoChave === 'desligado' || automacaoSuspensa(e.state, 'consulta_processual');
  // Desligada no Automático: o fluxo anterior (com revisão) segue. No Híbrido e na recuperação não há fluxo anterior:
  // o pedido claro recebe o encaminhamento ao Fernando (sem consultar e sem dado do processo), nunca silêncio.
  if (desligada && e.fase !== 'hibrido' && e.fase !== 'recuperacao') return 'desligada';
  const modo: ModoConsultaProcessual = desligada ? 'desligado' : modoChave;
  const inicio = Date.now();
  const agora = new Date();
  const atual = await lerConversa(db, e.conversaId);
  const espera = desligada ? undefined : esperaCpfVigente(atual, agora);
  const respostaCpf = !!espera && !!cpfNoTexto(e.texto);
  const { intencao, selecao } = intencaoDaMensagem(atual, e, agora);
  if (!respostaCpf && intencao.tipo === 'nenhuma') return 'ignorada';
  if (desligada && !pedidoClaro(intencao)) return e.fase === 'recuperacao' ? 'ignorada' : 'desligada';
  const modoPadrao = state.automations?.modoIA ?? defaultAutomations.modoIA;
  const { secretariaAtiva } = await import('../secretaria/config');
  const perm = permissaoConversa(atual, {
    modoPadrao, secretariaLigada: secretariaAtiva(configSecretaria, process.env['ANNE_SECRETARIA_DESLIGADA']),
    janelaHumanaMin: configSecretaria.janelaPrioridadeHumanaMin, agora, turnoDesde: inicioDoTurno(atual, [...e.turnoIds, e.mensagemId]),
  });
  if (!perm.ok) {
    if (e.fase !== 'hibrido') await auditar(db, `nao_respondida · ${perm.motivo} · modo ${modo}`, 'bloqueado');
    return 'ignorada';
  }
  // Híbrido com automação aguardando resposta: a resposta reconhecida pela automação (confirmação, lembrete,
  // documento) é dela, e o que não for pedido claro de andamento também; o pedido claro é respondido (antes qualquer
  // automação aguardando calava a Anne).
  if (e.fase === 'hibrido' && !respostaCpf) {
    const automacoes = atual.agenteAna?.secretaria?.automacoes;
    const ultimaEsc = ultimaMensagemEscritorio(atual, CANAL);
    const alvo = atual.mensagens.find(m => m.id === e.mensagemId);
    const assoc = associarResposta({ automacoes, mensagem: { texto: e.texto, ...(alvo?.arquivo ? { arquivo: alvo.arquivo } : {}) }, ultimaDoEscritorio: ultimaEsc ? { idExterno: ultimaEsc.idExterno, texto: ultimaEsc.texto } : undefined, agora });
    const daAutomacao = assoc.tipo === 'ambigua' || (assoc.tipo === 'automacao' && assoc.resposta.tipo !== 'escolha_horario');
    if (daAutomacao || (!pedidoClaro(intencao) && automacoesAguardandoResposta(automacoes, agora).some(a => a.tipo !== 'agente_confirmacao'))) return 'ignorada';
  }
  if (e.fase === 'hibrido' && !(await reivindicar(db, e))) return 'ignorada';
  const { atualizarConversa } = await import('../ana.server');
  const origem = e.fase === 'recuperacao' ? 'recuperacao' as const : 'webhook' as const;
  // Etapas ainda não gravadas (vão juntas na próxima escrita da conversa; o resto, no `finally`).
  const etapas: { estado: EstadoPedido; em: string }[] = [];
  const marcar = (estado: EstadoPedido) => { etapas.push({ estado, em: new Date().toISOString() }); };
  const tirarEtapas = () => etapas.splice(0, etapas.length);
  let motivoPedido: string | undefined;

  // Uma consulta por conversa. A mensagem que chega durante outra consulta é respondida pela mesma resposta.
  let reservado = false;
  await atualizarConversa(db, e.conversaId, c => {
    const r = reservarConsulta(c, e.mensagemId, agora);
    reservado = r.ok;
    return r.ok ? registrarEtapas(r.conversa, e.mensagemId, [{ estado: 'recebida', em: agora.toISOString() }, { estado: 'em_analise', em: agora.toISOString() }], { origem }) : r.conversa;
  });
  if (!reservado) {
    if (intencao.tipo === 'duvida_juridica' || e.fase === 'recuperacao') return 'ignorada';
    await atualizarConversa(db, e.conversaId, c => ({ ...c, mensagens: c.mensagens.map(concluir([e.mensagemId])) })).catch(() => undefined);
    await auditar(db, 'aguardou_consulta_em_curso');
    return 'tratada';
  }
  let resultado = 'erro', motivo = '', processos = 0;
  try {
    // Modo revisão com notícia ainda aguardando a Dra.: nenhum pedido novo; só o aviso de conferência (uma vez).
    if (modo === 'revisao' && !respostaCpf && intencao.tipo !== 'duvida_juridica' && atual.agenteAna?.pedidosProcesso?.some(p => p.status === 'pendente' && !p.evento)) {
      const { TEXTOS_CONSULTA } = await import('../consulta-processo');
      if (ultimaMensagemEscritorio(atual, CANAL)?.texto !== TEXTOS_CONSULTA.emConferencia) await gravarEnvio(db, e, TEXTOS_CONSULTA.emConferencia, await enviar(db, e, TEXTOS_CONSULTA.emConferencia, atual.agenteAna?.controleHumanoEm, perm.hibrido));
      else await atualizarConversa(db, e.conversaId, c => ({ ...c, mensagens: c.mensagens.map(concluir([e.mensagemId, ...e.turnoIds])) }));
      resultado = 'revisao_em_conferencia';
      marcar('em_revisao');
      return 'tratada';
    }
    let decidida: DecisaoConsulta;
    const nomeConversa = nomeDoContato(atual);
    const falha = (detalhe: string): DecisaoConsulta => ({ acao: 'encaminhar', texto: mensagemEncaminhamentoCurta(nomeConversa), ...(nomeConversa ? { nome: nomeConversa } : {}), motivo: 'falha_consulta', detalhe, encaminhamentos: [{ destino: 'fernando', motivo: 'falha_consulta', motivoRelatorio: 'Andamento do processo: consulta não concluída' }] });
    if (modo === 'desligado') {
      // Chave desligada (Híbrido/recuperação): pedido claro vai ao Fernando, sem consultar nada.
      decidida = { acao: 'encaminhar', texto: mensagemEncaminhamentoCurta(nomeConversa), ...(nomeConversa ? { nome: nomeConversa } : {}), motivo: 'consulta_automatica_desligada', encaminhamentos: [{ destino: 'fernando', motivo: 'consulta_automatica_desligada', motivoRelatorio: 'Andamento do processo: responder ao cliente' }] };
    } else {
      marcar('consultando');
      try {
        const portas = e.portas ?? await portasProjuris(db, e.owner);
        // Prazo total: ProJuris lento nunca deixa o cliente sem resposta (vira encaminhamento, nunca "sem movimentação").
        decidida = conferirDecisao(await comPrazo(decidirConsultaProcessual({ conversa: atual, telefone: e.telefone, texto: e.texto, intencao, selecao, nomeConversa, esperaCpf: espera }, portas), e.prazoMs ?? PRAZO_CONSULTA_MS));
      } catch (erro) {
        decidida = conferirDecisao(falha(detalheFalha((erro as { tipo?: unknown })?.tipo === 'prazo' ? 'total' : 'inesperado', erro)));
      }
    }
    if (decidida.acao === 'ignorar') {
      resultado = 'ignorada'; motivo = decidida.motivo; motivoPedido = decidida.motivo;
      marcar('fora_do_fluxo');
      // No Híbrido a mensagem foi reivindicada aqui: volta intacta para a camada operacional seguir como antes.
      if (e.fase === 'hibrido') await atualizarConversa(db, e.conversaId, devolver(e)).catch(() => undefined);
      return 'ignorada';
    }
    const decisao: Exclude<DecisaoConsulta, { acao: 'ignorar' }> = decidida;
    if (decisao.acao === 'responder') { marcar('cliente_identificado'); marcar('conferida'); }
    motivoPedido = decisao.acao === 'responder' ? undefined : decisao.motivo;
    processos = decisao.acao === 'responder' ? decisao.citados.length : 0;
    const controle = atual.agenteAna?.controleHumanoEm;
    const responsavelPadrao = configSecretaria.encaminhamento.responsavel || 'Fernando';
    const nomeFila = decisao.nome ?? '';
    const encs: EncaminhamentoConsulta[] = decisao.acao === 'pedir_cpf' ? [] : decisao.encaminhamentos;
    // Resposta ao CPF: a fila recebe o pedido original (nunca o CPF digitado; no máximo mascarado).
    const textoPedido = respostaCpf ? (atual.mensagens.find(m => m.id === espera?.mensagemId)?.texto ?? textoSemCpf(e.texto)) : e.texto;
    const pendencias = (c: Conversa, aviso?: { estado: 'enviado' | 'nao_enviado' | 'incerto'; mensagemId: string; idExterno?: string | undefined }) =>
      encs.reduce((x, enc) => registrarPendenciaConsulta(x, { conversaId: e.conversaId, mensagemId: e.mensagemId, texto: textoPedido, nomeCliente: nomeFila, telefone: e.telefone, responsavelPadrao, ...(aviso ? { aviso } : {}) }, enc, agora), c);

    // Modo revisão: resposta com dado do processo vai para a aprovação da revisora (pedido AND-xxxx de sempre).
    if (modo === 'revisao' && decisao.acao === 'responder' && decisao.contemDadoProcessual) {
      const { reservarCodigo } = await import('../consulta-processo.server');
      const { proximoCodigo } = await import('../consulta-processo');
      const codigo = proximoCodigo(await reservarCodigo(db, e.owner));
      const fatos: FatoProcesso[] = decisao.fatos.map(f => ({ codigo: f.processo.codigo, identificacao: [f.processo.numero ? `nº ${f.processo.numero}` : `código ${f.processo.codigo}`, f.processo.tipoAcao].filter(Boolean).join(' · '), ...(f.processo.numero ? { numero: f.processo.numero } : {}), ...(f.processo.tipoAcao ? { assunto: f.processo.tipoAcao } : {}), segredo: false, andamentos: f.andamentos.map(a => ({ data: a.data, ...(a.hora ? { hora: a.hora } : {}), ...(a.tipo ? { tipo: a.tipo } : {}), descricao: a.descricao })) }));
      const pedido: PedidoProcesso = {
        ...(decisao.selecao && typeof decisao.selecao === 'object' ? { selecaoProcessos: decisao.selecao.opcoes } : {}),
        codigo, conversaId: e.conversaId, contato: { nome: decisao.nome ?? '', telefone: e.telefone },
        identificadoPor: 'telefone principal único no ProJuris, conferido no cadastro atual (consulta automática em revisão)',
        processos: fatos, textoProposto: decisao.texto, hash: await hashTexto(decisao.texto), rascunhoPadrao: false, status: 'pendente', criadoEm: agora.toISOString(), lembretesEm: [],
      };
      const ate = tirarEtapas();
      await atualizarConversa(db, e.conversaId, c => registrarEtapas(registrarResultadoConsulta(pendencias({ ...c, agenteAna: { ...c.agenteAna, pedidosProcesso: [...(c.agenteAna?.pedidosProcesso ?? []), pedido], proximoPasso: 'Notícia processual aguardando revisão.' } }), {
        mensagemId: e.mensagemId, turnoIds: e.turnoIds, resultado: `revisao_${decisao.tipo}`, processos, destinos: destinos(decisao), respondida: false,
        ...(decisao.selecao && typeof decisao.selecao === 'object' ? { selecao: { ...decisao.selecao, pedidoCodigo: codigo } } : decisao.selecao === 'limpar' ? { selecao: 'limpar' as const } : {}),
      }, agora), e.mensagemId, [...ate, { estado: 'em_revisao', em: new Date().toISOString() }], { origem }));
      if (process.env['REVISORA_WHATSAPP']) {
        const { enviarTextoRevisora } = await import('../canais/ultramsg');
        const r = await enviarTextoRevisora(mensagemRevisora(pedido)).catch(() => ({ ok: false }));
        if (!r.ok) await auditar(db, 'notificacao_revisora_pendente', 'erro');
      } else await auditar(db, 'notificacao_revisora_pendente · numero da revisora ausente', 'erro');
      const ultima = ultimaMensagemEscritorio(await lerConversa(db, e.conversaId), CANAL);
      if (ultima?.texto !== TEXTO_EM_CONFERENCIA) {
        const env = await enviar(db, e, TEXTO_EM_CONFERENCIA, controle, perm.hibrido);
        await gravarEnvio(db, e, TEXTO_EM_CONFERENCIA, env);
      } else await atualizarConversa(db, e.conversaId, c => ({ ...c, mensagens: c.mensagens.map(concluir([e.mensagemId, ...e.turnoIds])) }));
      resultado = `revisao_${decisao.tipo}`; motivo = codigo;
      return 'tratada';
    }

    const texto = decisao.texto;
    // Encaminhamento repetido (mesma mensagem curta já é a última do escritório): só atualiza a fila, sem repetir.
    if (decisao.acao === 'encaminhar' && ultimaMensagemEscritorio(await lerConversa(db, e.conversaId), CANAL)?.texto === texto) {
      const motivoRepetido = decisao.motivo;
      const ate = tirarEtapas();
      await atualizarConversa(db, e.conversaId, c => {
        let x: Conversa = registrarResultadoConsulta(pendencias({ ...c, mensagens: c.mensagens.map(concluir([e.mensagemId, ...e.turnoIds])) }), { mensagemId: e.mensagemId, turnoIds: e.turnoIds, resultado: 'encaminhamento_atualizado', motivo: motivoRepetido, processos: 0, destinos: destinos(decisao), respondida: false }, agora);
        if (decisao.encerrarEsperaCpf) x = comEstadoConsulta(x, s => ({ ...s, aguardandoCpf: undefined }));
        return registrarEtapas(x, e.mensagemId, [...ate, { estado: 'encaminhada', em: new Date().toISOString() }], { motivo: motivoRepetido, origem });
      });
      resultado = 'encaminhamento_atualizado'; motivo = [motivoRepetido, decisao.detalhe].filter(Boolean).join(' · ');
      return 'tratada';
    }
    marcar('enviando');
    const env = await enviar(db, e, texto, controle, perm.hibrido);
    const resposta = env.estado === 'enviado' ? newMessage(texto, { autor: AUTOR, canal: CANAL, idExterno: env.idExterno, respostaAnaDe: env.origem, status: 'enviada' }) : undefined;
    const ate = [...tirarEtapas(), { estado: estadoFinal(decisao, env.estado), em: new Date().toISOString() }];
    await atualizarConversa(db, e.conversaId, c => {
      const ids = [e.mensagemId, ...e.turnoIds, ...(env.estado === 'enviado' ? [env.origem] : [])];
      let x: Conversa = { ...c, agenteAna: { ...c.agenteAna, envioAna: undefined, ...(resposta ? { apresentado: true } : {}) }, mensagens: c.mensagens.map(concluir(ids, env.estado === 'incerto' ? 'incerta' : 'concluida')) };
      if (resposta && env.estado === 'enviado') x = { ...x, mensagens: inserirRespostaAna(x.mensagens, resposta, env.origem) };
      x = pendencias(x, { estado: env.estado, mensagemId: resposta?.id ?? e.mensagemId, ...(env.estado === 'enviado' && env.idExterno ? { idExterno: env.idExterno } : {}) });
      if (env.estado !== 'enviado') {
        x = registrarAviso(x, { id: `consulta-processual:${env.estado}:${e.mensagemId}`, tipo: 'projuris', prioridade: true, criadoEm: agora.toISOString(), texto: env.estado === 'incerto' ? 'Resposta da consulta processual sem confirmação do WhatsApp: conferir no aparelho antes de reenviar.' : 'Consulta processual pronta, mas não enviada porque a conversa mudou (equipe assumiu ou chegou outra mensagem). Conferir antes de responder.', ...(env.estado === 'nao_enviado' ? { textoPronto: texto } : {}) });
      }
      // Falha na consulta (ProJuris fora, lento ou resposta inválida): aviso prioritário, além da pendência do Fernando.
      if (decisao.acao === 'encaminhar' && decisao.motivo === 'falha_consulta') {
        x = registrarAviso(x, { id: `consulta-processual:falha:${e.mensagemId}`, tipo: 'projuris', prioridade: true, criadoEm: agora.toISOString(), texto: 'Consulta processual não concluída (ProJuris indisponível, lento ou com resposta inválida). O pedido está na fila do Fernando; conferir o processo e responder ao cliente.' });
      }
      // Confirmação segura: o CPF pedido fica aguardando (24 h); a resposta é conferida só contra estes cadastros.
      if (env.estado === 'enviado' && decisao.acao === 'pedir_cpf') x = comEstadoConsulta(x, s => ({ ...s, aguardandoCpf: { mensagemId: e.mensagemId, desde: agora.toISOString(), codigos: decisao.codigos, motivo: decisao.motivo } }));
      if (decisao.acao === 'encaminhar' && decisao.encerrarEsperaCpf) x = comEstadoConsulta(x, s => ({ ...s, aguardandoCpf: undefined }));
      // CPF conferido num único cadastro: vínculo PENDENTE (sênior/admin confirma; nenhum dado do processo antes).
      if (decisao.acao === 'encaminhar' && decisao.vinculo && x.agenteAna?.vinculoProjuris?.status !== 'confirmado') x = { ...x, agenteAna: { ...x.agenteAna, vinculoProjuris: decisao.vinculo, proximoPasso: 'Equipe: confirmar vínculo do cliente no ProJuris.' } };
      const selecaoGravada = decisao.acao === 'responder' ? decisao.selecao : undefined;
      x = registrarResultadoConsulta(x, {
        mensagemId: e.mensagemId, turnoIds: [...e.turnoIds, ...(env.estado === 'enviado' ? [env.origem] : [])],
        resultado: env.estado === 'enviado' ? (decisao.acao === 'responder' ? decisao.tipo : decisao.acao === 'pedir_cpf' ? 'pedir_cpf' : 'encaminhada') : env.estado,
        motivo: decisao.acao !== 'responder' ? decisao.motivo : undefined, processos, destinos: destinos(decisao),
        respondida: env.estado === 'enviado' && decisao.acao === 'responder' && decisao.tipo !== 'selecao_invalida',
        ...(env.estado === 'enviado' && decisao.acao === 'responder' ? { informados: decisao.informados } : {}),
        ...(env.estado === 'enviado' && selecaoGravada ? { selecao: typeof selecaoGravada === 'object' ? { ...selecaoGravada, listaMensagemId: resposta!.id } : selecaoGravada } : {}),
      }, agora);
      // Escolha consumida: os campos da lista antiga (fluxo com revisão) também deixam de valer.
      if (env.estado === 'enviado' && selecaoGravada === 'limpar') x = { ...x, agenteAna: { ...x.agenteAna, aguardandoAssuntoProcesso: false, processosOferecidos: undefined } };
      return registrarEtapas(x, e.mensagemId, ate, { motivo: motivoPedido ?? (env.estado === 'nao_enviado' ? env.motivo : undefined), origem });
    });
    resultado = env.estado === 'enviado' ? (decisao.acao === 'responder' ? decisao.tipo : decisao.acao === 'pedir_cpf' ? 'pedir_cpf' : 'encaminhada') : env.estado;
    // O log diz a etapa e o tipo da falha (ex.: "falha_consulta · identificacao:tempo"), sem dado pessoal.
    motivo = decisao.acao !== 'responder' ? [decisao.motivo, decisao.acao === 'encaminhar' ? decisao.detalhe : undefined].filter(Boolean).join(' · ') : env.estado === 'nao_enviado' ? env.motivo : '';
    return 'tratada';
  } finally {
    // Etapas que ainda não foram gravadas (ex.: fora do fluxo, revisão em conferência ou erro) vão com a liberação.
    const resto = tirarEtapas();
    if (resultado === 'erro') resto.push({ estado: 'pendente_resolucao', em: new Date().toISOString() });
    await atualizarConversa(db, e.conversaId, c => registrarEtapas(liberarConsulta(c, e.mensagemId), e.mensagemId, resto, { motivo: motivoPedido ?? (resultado === 'erro' ? 'erro_inesperado' : undefined), origem })).catch(() => undefined);
    if (resultado !== 'ignorada' || motivo) {
      await auditar(db, `${resultado}${motivo ? ` · ${motivo}` : ''} · ${processos} processo(s) · modo ${modo}${origem === 'recuperacao' ? ' · recuperacao' : ''}`, resultado === 'incerto' || resultado === 'erro' ? 'erro' : resultado === 'nao_enviado' ? 'bloqueado' : 'sucesso');
      console.log(JSON.stringify({ evento: 'anne_consulta_processual', conversa: e.conversaId, fase: e.fase, resultado, motivo: motivo.split(':')[0], processos, ms: Date.now() - inicio }));
    }
  }
}

/** Mensagem curta (sem dado do processo) enviada fora do caminho principal: grava o envio e conclui a mensagem. */
async function gravarEnvio(db: Db, e: EntradaConsultaServidor, texto: string, env: ResultadoEnvio) {
  const { atualizarConversa } = await import('../ana.server');
  const resposta = env.estado === 'enviado' ? newMessage(texto, { autor: AUTOR, canal: CANAL, idExterno: env.idExterno, respostaAnaDe: env.origem, status: 'enviada' }) : undefined;
  await atualizarConversa(db, e.conversaId, c => {
    const ids = [e.mensagemId, ...e.turnoIds, ...(env.estado === 'enviado' ? [env.origem] : [])];
    const x: Conversa = { ...c, agenteAna: { ...c.agenteAna, envioAna: undefined }, mensagens: c.mensagens.map(concluir(ids, env.estado === 'incerto' ? 'incerta' : 'concluida')) };
    return resposta && env.estado === 'enviado' ? { ...x, mensagens: inserirRespostaAna(x.mensagens, resposta, env.origem) } : x;
  });
}
