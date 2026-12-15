import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, Json } from '@/integrations/supabase/types';
import type { Conversa } from '../mock-data';
import type { CompromissoPJ } from '../projuris/agenda';
import { registrarAviso } from './avisos-equipe';
import { aplicarNovoHorario, aplicarVinculo, planejarSincronizacao, type ConversaAgenda } from './sincronizacao-agenda';
import { avisarRegistroPendente, aguardaRegistro, retomarPorAgenda, suspenderPorAgenda } from './situacao-consulta';
import { dataOficial, horarioOficial } from './biblioteca/selecao';
import { ID_MONITOR, INTERVALO_MONITOR_MIN, resumoSeguro, type EstadoMonitor, type ResultadoEtapa } from './monitor-estado';
import { turnoNoModoAnterior } from './turno-tempo';

export { ID_MONITOR, type EstadoMonitor, type ResultadoEtapa } from './monitor-estado';

/**
 * Monitor operacional central da Anne: uma única rotina do servidor (rota `monitorar-ana`, a cada 5 minutos) que
 * executa todas as automações, sem navegador aberto nem usuário conectado, e grava o resultado de cada etapa em
 * `ana_monitoramento` (id `monitor-operacional`) para o painel de Automações. Cada etapa é isolada: a falha de uma
 * não impede as outras; tudo é idempotente (reservas antes do envio), então execuções repetidas não duplicam nada.
 */

type Db = SupabaseClient<Database>;

/**
 * Orçamento padrão do ciclo. Desde 29/11/2026 o monitor roda em segundo plano depois de responder ao agendador
 * (`waitUntil`, ~30 s) e depois das automações críticas; antes eram 45 s dentro da requisição, que o job do
 * Lovable corta em poucos segundos.
 */
const ORCAMENTO_MS = 22000;
const HISTORICO = 24;

function horaSP(agora: Date) {
  return Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Sao_Paulo', hour: '2-digit', hourCycle: 'h23' }).format(agora));
}

export interface PortasAgendaMonitor {
  listar?: (inicioMs: number, fimMs: number) => Promise<CompromissoPJ[]>;
  situacao?: (codigo: number) => Promise<'ativo' | 'concluido' | 'ausente' | 'erro'>;
}

/**
 * Sincroniza as consultas das conversas com a agenda oficial. Falha do ProJuris não muda nada (próximo ciclo).
 * Compromisso concluído/inexistente (conferido pelo código) antes do horário suspende as automações para a equipe
 * conferir; nunca vira "cancelada", "realizada" ou "ausência" sozinho.
 */
export async function sincronizarConsultasProjuris(db: Db, agora = new Date(), portas: PortasAgendaMonitor = {}) {
  const vazio = () => ({ vinculadas: 0, atualizadas: 0, suspensas: 0, retomadas: 0, pendencias: [] as EstadoMonitor['pendenciasAgenda'], erro: undefined as string | undefined });
  // Contatos em páginas e conversas em lotes: uma leitura só era cortada em 1.000 contatos, e o filtro `in` com
  // todos os ids passa do tamanho de URL aceito quando os contatos crescem.
  const { contatosLiberados, conversasPorIds } = await import('./conversas-lote.server');
  const porConversa = await contatosLiberados(db);
  if (!porConversa.size) return { ok: true, ...vazio() };
  const rows = { data: await conversasPorIds<{ id: string; owner_id: string; dados: unknown; updated_at: string }>(db, [...porConversa.keys()], 'id,owner_id,dados,updated_at') };
  const conversas: ConversaAgenda[] = rows.data.map(r => ({ id: r.id, conversa: r.dados as unknown as Conversa, contato: porConversa.get(r.id) }));
  const atualizadas = new Map(rows.data.map(r => [r.id, (r as { updated_at?: string }).updated_at ?? '']));
  // A mesma leitura grava a cópia da agenda que a Anne usa se a leitura dela falhar (07/12/2026).
  const listar = portas.listar ?? (async (i: number, f: number) => (await import('./projuris-agenda.server')).listarCompromissosComCopia(db, agora, i, f));
  const situacao = portas.situacao ?? (async (codigo: number) => (await import('../projuris/agenda.server')).situacaoCompromisso(codigo));
  let compromissos: CompromissoPJ[];
  try { compromissos = await listar(agora.getTime() - 2 * 3600000, agora.getTime() + 15 * 86400000); }
  catch { return { ok: false, ...vazio(), erro: 'Agenda do ProJuris indisponível; nada foi alterado.' }; }
  const { atualizarConversa } = await import('./ana.server');
  const resultado = { ok: true, ...vazio() };
  for (const acao of planejarSincronizacao(compromissos, conversas, agora)) {
    if (acao.tipo === 'vincular') {
      let feito = false;
      await atualizarConversa(db, acao.conversaId, x => {
        feito = false;
        const atual = x.consultaAgendada;
        if (atual && Date.parse(atual) > agora.getTime() && Date.parse(atual) !== acao.compromisso.inicioMs) return x;
        if (x.agenteAna?.reservaCalendar?.id === `pj:${acao.compromisso.codigo}`) return x;
        feito = true;
        return aplicarVinculo(x, acao.compromisso, acao.evidencia, agora);
      });
      if (feito) resultado.vinculadas++;
    } else if (acao.tipo === 'atualizar_horario') {
      await atualizarConversa(db, acao.conversaId, x => x.agenteAna?.reservaCalendar?.id === `pj:${acao.compromisso.codigo}` ? aplicarNovoHorario(x, acao.compromisso, agora) : x);
      resultado.atualizadas++;
    } else if (acao.tipo === 'verificar_cancelamento') {
      // Concluído/inexistente não prova cancelamento: antes do horário, suspende e pede conferência; erro não muda nada.
      const s = await situacao(acao.codigo);
      if (s !== 'concluido' && s !== 'ausente') continue;
      let suspensa = false;
      await atualizarConversa(db, acao.conversaId, x => {
        suspensa = false;
        if (x.agenteAna?.reservaCalendar?.id !== `pj:${acao.codigo}` || !x.consultaAgendada) return x;
        const y = suspenderPorAgenda(x, s === 'concluido' ? 'compromisso concluído no ProJuris antes do horário' : 'compromisso não encontrado no ProJuris', agora);
        suspensa = y !== x;
        return y;
      });
      if (suspensa) resultado.suspensas++;
    } else if (acao.tipo === 'retomar') {
      await atualizarConversa(db, acao.conversaId, x => x.agenteAna?.reservaCalendar?.id === `pj:${acao.compromisso.codigo}` ? retomarPorAgenda(x, agora) : x);
      resultado.retomadas++;
    } else {
      const quando = new Date(acao.compromisso.inicioMs).toISOString();
      resultado.pendencias.push({ quando, titulo: acao.compromisso.titulo.slice(0, 80), motivo: acao.motivo });
      // Reserva órfã: só avisa na conversa se ela não mudou nos últimos 10 min (evita alarme falso durante uma reserva em curso).
      const alteradaEm = Date.parse(atualizadas.get(acao.conversaId ?? '') ?? '');
      const recente = !!acao.reconciliacao && Number.isFinite(alteradaEm) && agora.getTime() - alteradaEm < 10 * 60000;
      if (acao.conversaId && !recente) await atualizarConversa(db, acao.conversaId, x => registrarAviso(x, { id: `agenda-pendencia:${acao.compromisso.codigo}`, tipo: 'projuris', prioridade: !!acao.reconciliacao, criadoEm: agora.toISOString(), texto: acao.reconciliacao ? `Compromisso no ProJuris em ${dataOficial(quando)} às ${horarioOficial(quando)}: ${acao.motivo}.` : `Compromisso no ProJuris em ${dataOficial(quando)} às ${horarioOficial(quando)} parece deste cliente, mas ${acao.motivo}: conferir antes de qualquer automação.` }, false));
    }
  }
  return resultado;
}

/** Consultas que já passaram sem registro de realizada/ausência: um aviso por consulta (nada é presumido). */
export async function avisarRegistrosPendentes(db: Db, agora = new Date()) {
  // Só consultas dos últimos 8 dias (datas em ISO: a comparação por texto vale); sem isso a lista cresce sem limite e
  // o banco a corta em 1.000 linhas.
  const lista = await db.from('casos').select('id,consulta:dados->>consultaAgendada').gte('dados->>consultaAgendada', new Date(agora.getTime() - 8 * 86400000).toISOString());
  if (lista.error) throw new Error('Consultas indisponíveis.');
  const ids = ((lista.data ?? []) as unknown as { id: string; consulta: string | null }[])
    .filter(r => r.consulta && Date.parse(r.consulta) < agora.getTime() - 90 * 60000 && Date.parse(r.consulta) > agora.getTime() - 7 * 86400000).map(r => r.id);
  if (!ids.length) return { avisos: 0 };
  const { conversasPorIds } = await import('./conversas-lote.server');
  const rows = { data: await conversasPorIds<{ id: string; dados: unknown }>(db, ids, 'id,dados') };
  const { atualizarConversa } = await import('./ana.server');
  let avisos = 0;
  for (const r of rows.data) {
    const c = r.dados as unknown as Conversa;
    if (!aguardaRegistro(c, agora) || (c.avisosEquipe ?? []).some(a => a.id === `registro-consulta:${c.consultaAgendada}`)) continue;
    await atualizarConversa(db, r.id, x => avisarRegistroPendente(x, agora));
    avisos++;
  }
  return { avisos };
}

type Etapa = { nome: string; quando?: (agora: Date, anterior: EstadoMonitor | undefined) => string | undefined; executar: (limiteMs: number) => Promise<Record<string, unknown>>; limiteMs?: number };

/** Trava do ciclo (linha própria em `ana_monitoramento`): dois disparos simultâneos nunca executam juntos. */
export const ID_TRAVA_MONITOR = 'monitor-operacional-trava';
/** Trava vencida (ciclo interrompido no meio) pode ser retomada depois deste tempo. */
const TRAVA_MS = 2 * 60000;
/** Tempo máximo de uma etapa; a etapa lenta vira falha registrada e as demais continuam. */
const LIMITE_ETAPA_MS = 20000;
/** Abaixo disto de orçamento restante, a etapa fica para o próximo ciclo (com prioridade). */
const MINIMO_RESTANTE_MS = 5000;

async function adquirirTrava(db: Db, agora: Date, token: string): Promise<boolean> {
  const nova = await db.from('ana_monitoramento').insert({ id: ID_TRAVA_MONITOR, estado: { token } as unknown as Json, verificado_em: agora.toISOString() });
  if (!nova.error) return true;
  // Já existe: só toma a trava vencida (atualização condicional, atômica na linha).
  const vencida = await db.from('ana_monitoramento').update({ estado: { token } as unknown as Json, verificado_em: agora.toISOString() })
    .eq('id', ID_TRAVA_MONITOR).lt('verificado_em', new Date(agora.getTime() - TRAVA_MS).toISOString()).select('id');
  return !vencida.error && !!vencida.data?.length;
}

async function liberarTrava(db: Db, token: string) {
  await db.from('ana_monitoramento').update({ verificado_em: new Date(0).toISOString() }).eq('id', ID_TRAVA_MONITOR).eq('estado->>token', token);
}

function comLimite<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limite = new Promise<never>((_, rej) => { timer = setTimeout(() => rej(new Error(`tempo limite de ${Math.round(ms / 1000)} s; continua no próximo ciclo`)), ms); });
  return Promise.race([p, limite]).finally(() => { if (timer) clearTimeout(timer); });
}

export type ResultadoMonitor = EstadoMonitor | { ignorado: string };

/**
 * Executa todas as automações dentro do orçamento de tempo e grava o estado. Justiça: etapas adiadas no ciclo anterior
 * rodam primeiro; cada etapa tem limite próprio; etapa adiada nunca é marcada como executada (mantém a data real).
 */
export interface OpcoesMonitor {
  relogio?: () => number; portasAgenda?: PortasAgendaMonitor; etapas?: Etapa[]; token?: string; orcamentoMs?: number;
  /**
   * Rodando dentro da chamada do agendador (sem `waitUntil`), que pode ser cortada em poucos segundos: começa pela
   * etapa há mais tempo sem rodar e grava o progresso a cada etapa, para cortes não travarem sempre as mesmas etapas
   * nem apagarem o que já rodou (30/11/2026).
   */
  dentroDaChamada?: boolean;
}

export async function executarMonitorOperacional(db: Db, request: Request, agora = new Date(), opcoes: OpcoesMonitor = {}): Promise<ResultadoMonitor> {
  const token = opcoes.token ?? `${agora.getTime()}-${Math.random().toString(36).slice(2, 10)}`;
  if (!(await adquirirTrava(db, agora, token))) return { ignorado: 'outra execução do monitor em andamento' };
  try {
    return await executarCiclo(db, request, agora, opcoes);
  } finally {
    await liberarTrava(db, token).catch(() => undefined);
  }
}

async function executarCiclo(db: Db, request: Request, agora: Date, opcoes: OpcoesMonitor): Promise<EstadoMonitor> {
  const relogio = opcoes.relogio ?? (() => Date.now());
  const comeco = relogio();
  const orcamento = opcoes.orcamentoMs ?? ORCAMENTO_MS;
  const anteriorRow = await db.from('ana_monitoramento').select('estado').eq('id', ID_MONITOR).maybeSingle();
  const anterior = (anteriorRow.data?.estado ?? undefined) as unknown as EstadoMonitor | undefined;
  const cfg = await db.from('atendimento_canal_config').select('canal_ativo').eq('id', true).maybeSingle();
  const whatsapp: EstadoMonitor['integracoes']['whatsapp'] = cfg.error ? 'desconhecido' : cfg.data?.canal_ativo === 'ultramsg' ? 'ativo' : 'desligado';
  const ultimaDe = (nome: string) => Date.parse(anterior?.etapas?.[nome]?.executadoEm ?? '') || 0;
  const aCada = (min: number) => (nome: string) => (agora.getTime() - ultimaDe(nome) < min * 60000 - 30000 ? `executada há menos de ${min} min` : undefined);
  const h = horaSP(agora);
  let pendenciasAgenda: EstadoMonitor['pendenciasAgenda'] = anterior?.pendenciasAgenda ?? [];
  let projuris: EstadoMonitor['integracoes']['projuris'] = 'nao_verificado';
  const etapas: Etapa[] = opcoes.etapas ?? [
    // Primeiro: com a IA pausada, testa a chave e retoma; as mensagens da pausa voltam à fila antes de 'recuperar-ana'.
    { nome: 'pausa-ia', executar: async () => (await import('./pausa-ia.server')).verificarPausaIA(db, agora) },
    // 14/12/2026: token compartilhado do ProJuris renovado e turnos da Anne adiados por falta de leitura da agenda
    // retomados antes das etapas pesadas (antes, a recuperação ficava adiada em ciclos alternados por falta de tempo).
    { nome: 'agenda-adiada', limiteMs: 20000, executar: async () => (await import('./ana-recovery.server')).recuperarAgendaAdiada(db, request, agora) as unknown as Promise<Record<string, unknown>> },
    // Mensagens que o webhook não gravou (15/12/2026): com o banco fora do ar, o que o cliente escreveu ficou só no
    // WhatsApp. A lista de chats é conferida a cada 10 min (a fila anda em todo ciclo), antes da recuperação da Anne.
    { nome: 'resgate-whatsapp', quando: () => (whatsapp === 'ativo' ? undefined : 'WhatsApp desligado'), limiteMs: 10000, executar: async limite => (await import('./resgate-mensagens.server')).resgatarMensagensWhatsApp(db, agora, { limiteMs: limite }) },
    { nome: 'agenda-projuris', executar: async () => { const r = await sincronizarConsultasProjuris(db, agora, opcoes.portasAgenda); projuris = r.ok ? 'ok' : 'falha'; if (!r.ok) throw new Error(r.erro); pendenciasAgenda = r.pendencias; return { vinculadas: r.vinculadas, atualizadas: r.atualizadas, suspensas: r.suspensas, retomadas: r.retomadas, pendencias: r.pendencias.length }; }, limiteMs: 25000 },
    // Confirmação 40 min antes, lembrete das 08h e relatório do Fernando: camada operacional crítica
    // (`operacional/camada.server.ts`), que roda antes deste ciclo na mesma chamada e também no job de 1 minuto.
    { nome: 'registro-consultas', executar: () => avisarRegistrosPendentes(db, agora) },
    { nome: 'eventos-processuais', executar: async () => (await import('./eventos-processuais.server')).enviarLembretesEventos(db, agora) },
    // A21: a cada 10 min, com o tempo que sobra no ciclo (no máximo 12 s), para a carteira inteira girar em poucas horas.
    { nome: 'andamentos-projuris', quando: () => aCada(10)('andamentos-projuris'), limiteMs: 25000, executar: async () => { const m = await import('./eventos-processuais.server'); return m.sincronizarAndamentosPrioritarios(db, agora, { relogio, orcamentoMs: Math.max(3000, Math.min(m.ORCAMENTO_ANDAMENTOS_MS, orcamento - (relogio() - comeco) - MINIMO_RESTANTE_MS)) }); } },
    // A22: prazos, audiências, perícias e compromissos do ProJuris para o Assessor do Painel (só leitura, cópia gravada).
    // Leitura pesada (agenda geral, sem paginação, até 20 s): a cada 30 min e nunca logo depois de um ciclo com etapas
    // adiadas, para não empurrar as outras etapas do monitor mais de um ciclo.
    { nome: 'agenda-assessor', quando: (_a, ant) => aCada(30)('agenda-assessor') ?? (ant?.adiadas?.length ? 'outras etapas adiadas no ciclo anterior' : undefined), limiteMs: 22000, executar: async () => (await import('../projuris/prazos.server')).sincronizarAgendaAssessor(db, agora) as unknown as Promise<Record<string, unknown>> },
    { nome: 'pendencias-processo', quando: () => (whatsapp === 'ativo' ? undefined : 'WhatsApp desligado'), executar: async () => (await import('./consulta-processo.server')).executarPendenciasProcesso(db) as unknown as Promise<Record<string, unknown>> },
    // Mensagens apagadas para todos no WhatsApp (11/12/2026): o UltraMsg não avisa a exclusão; a leitura do chat das
    // conversas com mensagem nas últimas 72 h as marca, antes de a recuperação escolher o que a Anne responde.
    { nome: 'exclusoes-whatsapp', quando: () => (whatsapp === 'ativo' ? undefined : 'WhatsApp desligado'), limiteMs: 10000, executar: async limite => (await import('./exclusao-whatsapp.server')).conferirExclusoesRecentes(db, agora, { limiteMs: limite }) as unknown as Promise<Record<string, unknown>> },
    // Arquivo do cliente que a chegada não ligou à mensagem (14/12/2026): busca no WhatsApp pelo id exato, até 3 vezes,
    // antes da recuperação da Anne (o documento guardado e identificado entra no checklist que ela lê).
    { nome: 'arquivos-recebidos', quando: () => (whatsapp === 'ativo' ? undefined : 'WhatsApp desligado'), limiteMs: 15000, executar: async limite => (await import('./arquivos-pendentes.server')).buscarArquivosPendentes(db, agora, { limiteMs: limite }) as unknown as Promise<Record<string, unknown>> },
    { nome: 'recuperar-ana', executar: async () => (await import('./ana-recovery.server')).recuperarAna(db, request) },
    // Pedido de andamento sem nenhuma resposta do escritório há 3 min a 3 h: uma tentativa por mensagem (03/12/2026).
    { nome: 'consulta-processual-pendentes', quando: () => (whatsapp === 'ativo' ? undefined : 'WhatsApp desligado'), limiteMs: 18000, executar: async () => (await import('./consulta-processual/recuperacao.server')).recuperarPedidosSemResposta(db, agora) },
    { nome: 'coleta', quando: (_a, _b) => aCada(30)('coleta'), executar: async () => (await import('./coleta.server')).enviarLembretesColeta(db) as unknown as Promise<Record<string, unknown>> },
    { nome: 'vendedor', quando: () => aCada(30)('vendedor'), executar: async () => (await import('./vendedor.server')).enviarFollowupsVendedor(db) as unknown as Promise<Record<string, unknown>> },
    // Arquivos do caso → pasta 1- Start do Drive: novas tentativas e conferência dos casos com pasta (07/12/2026).
    { nome: 'arquivos-drive', limiteMs: 12000, executar: async () => (await import('./arquivos-drive.server')).sincronizarPendentesDrive(db, agora, { prazoMs: 9000 }) },
    { nome: 'reservas-pendentes', executar: async () => ({ lancadas: await (await import('./projuris-agenda.server')).sincronizarReservasPendentes(db) }) },
    { nome: 'relatorio-diario', quando: () => (h >= 8 && h < 10 ? undefined : 'relatório só entre 8h e 10h'), executar: async () => (await import('./relatorio-diario.server')).enviarRelatorioDiario(db) as unknown as Promise<Record<string, unknown>> },
    // Fila do advogado (sem enviar nada): verificação incremental das conversas alteradas e, com o tempo que sobrar,
    // a passagem completa continua de onde parou (nova só 6 h depois da última terminada).
    // A31: índice dos telefones do ProJuris montado aos poucos e gravado para o turno da Anne (sem ler o ProJuris
    // inteiro dentro da mensagem). Com a versão gravada nova, é só uma leitura pequena no banco.
    { nome: 'indice-telefones', quando: () => (turnoNoModoAnterior() ? 'modo anterior do turno da Anne ligado' : undefined), limiteMs: 20000, executar: async limite => (await import('../projuris/indice-persistido.server')).manterIndiceTelefones(db, agora, { limiteMs: limite }) as unknown as Promise<Record<string, unknown>> },
    { nome: 'reconciliar-advogado', limiteMs: 12000, executar: async () => (await import('./reconciliacao-advogado.server')).manterReconciliacao(db, agora, { limiteMs: 10000 }) as unknown as Promise<Record<string, unknown>> },
  ];
  const resultados: Record<string, ResultadoEtapa> = {};
  const dentro = opcoes.dentroDaChamada === true;
  // Justiça: as etapas adiadas por falta de tempo no ciclo anterior vão para a frente (ordem relativa preservada).
  // Dentro da chamada (pode ser cortada a qualquer momento): depois das adiadas, a etapa há mais tempo sem rodar.
  const restantes = etapas.filter(e => !anterior?.etapas?.[e.nome]?.adiada);
  const ordem = [...etapas.filter(e => anterior?.etapas?.[e.nome]?.adiada), ...(dentro ? [...restantes].sort((a, b) => ultimaDe(a.nome) - ultimaDe(b.nome)) : restantes)];
  const adiadas: string[] = [];
  const montarEstado = (parcial: boolean): EstadoMonitor => {
    const falhasAgora = Object.entries(resultados).filter(([, r]) => !r.ok && !r.pulada).map(([n]) => n);
    return {
      ultimaExecucao: agora.toISOString(),
      proximaPrevista: new Date(agora.getTime() + INTERVALO_MONITOR_MIN * 60000).toISOString(),
      duracaoMs: relogio() - comeco,
      ok: falhasAgora.length === 0,
      // Parcial: etapas ainda não alcançadas neste ciclo mantêm o último resultado real.
      etapas: parcial ? { ...(anterior?.etapas ?? {}), ...resultados } : resultados,
      adiadas,
      integracoes: { projuris, whatsapp },
      pendenciasAgenda,
      historico: parcial ? anterior?.historico ?? [] : [{ em: agora.toISOString(), ok: falhasAgora.length === 0, duracaoMs: relogio() - comeco, falhas: falhasAgora, ...(adiadas.length ? { adiadas } : {}) }, ...(anterior?.historico ?? [])].slice(0, HISTORICO),
    };
  };
  const gravarParcial = async () => { if (dentro) await db.from('ana_monitoramento').upsert({ id: ID_MONITOR, estado: montarEstado(true) as unknown as Json, verificado_em: agora.toISOString() }).then(() => undefined, () => undefined); };
  for (const e of ordem) {
    const inicio = relogio();
    const previa = anterior?.etapas?.[e.nome];
    const pular = e.quando?.(agora, anterior);
    if (pular) { resultados[e.nome] = { ...(previa ?? { ok: true, executadoEm: '', duracaoMs: 0 }), adiada: undefined, pulada: pular }; continue; }
    const restante = orcamento - (inicio - comeco);
    if (restante < MINIMO_RESTANTE_MS) {
      // Adiada não é executada: mantém a data e o resultado reais da última execução.
      resultados[e.nome] = { ...(previa ?? { ok: true, executadoEm: '', duracaoMs: 0 }), pulada: 'tempo do ciclo esgotado; roda primeiro no próximo ciclo', adiada: true };
      adiadas.push(e.nome);
      continue;
    }
    // Dentro da chamada: registra a tentativa antes de rodar. Se o agendador cortar aqui, a etapa fica como
    // interrompida (visível no painel) e vai para o fim da fila do próximo ciclo, sem travar as demais.
    if (dentro) {
      resultados[e.nome] = { ok: false, executadoEm: agora.toISOString(), duracaoMs: 0, erro: 'interrompida: a chamada do agendador terminou antes do fim da etapa' };
      await gravarParcial();
    }
    try {
      // A etapa recebe o próprio limite (A31): a que trabalha por partes só começa o que cabe nele.
      const limite = Math.min(e.limiteMs ?? LIMITE_ETAPA_MS, restante);
      const resumo = resumoSeguro(await comLimite(e.executar(limite), limite));
      resultados[e.nome] = { ok: true, executadoEm: agora.toISOString(), duracaoMs: relogio() - inicio, resumo };
    } catch (error) {
      resultados[e.nome] = { ok: false, executadoEm: agora.toISOString(), duracaoMs: relogio() - inicio, erro: (error as Error)?.message?.slice(0, 200) ?? 'falha' };
    }
    await gravarParcial();
  }
  const falhas = Object.entries(resultados).filter(([, r]) => !r.ok && !r.pulada).map(([n]) => n);
  const estado = montarEstado(false);
  const gravado = await db.from('ana_monitoramento').upsert({ id: ID_MONITOR, estado: estado as unknown as Json, verificado_em: agora.toISOString() });
  // Sem o registro gravado o painel mostraria um estado falso: a falha sobe para a rota (resposta 503 e log).
  if (gravado.error) throw new Error('Estado do monitor não foi gravado.');
  // Auditoria só na transição (etapa que passou a falhar ou voltou a funcionar), sem uma linha a cada 5 minutos.
  const antes = anterior?.historico?.[0]?.falhas ?? [];
  const novas = falhas.filter(f => !antes.includes(f)), recuperadas = antes.filter(f => !falhas.includes(f));
  if (novas.length) await db.rpc('registrar_audit_log', { p_ator: 'Anne', p_perfil: 'sistema', p_acao: 'monitorOperacional', p_resumo: `Etapas com falha: ${novas.join(', ')}`, p_status: 'erro' });
  if (recuperadas.length) await db.rpc('registrar_audit_log', { p_ator: 'Anne', p_perfil: 'sistema', p_acao: 'monitorOperacional', p_resumo: `Etapas normalizadas: ${recuperadas.join(', ')}`, p_status: 'sucesso' });
  return estado;
}
