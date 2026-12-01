import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, Json } from '@/integrations/supabase/types';
import type { Conversa } from '../mock-data';
import { mesmoTelefone } from '../projuris/telefone';
import { horarioRelatorioDevido, linkFilaAdvogado, minutosRestantesJanela, verificacaoSemFalhas, type VerificacaoRelatorio } from './encaminhamento-advogado';
import { pendenciasExcluidas, pendenciasFernando, textoRelatorioFernando, type PendenciaExcluida, type PendenciaFernando } from './relatorio-fernando';
import { lerConfigEncaminhamento, CONFIG_ENCAMINHAMENTO_PADRAO, type ConfigEncaminhamento } from './secretaria/encaminhamento-config';
import { urlPublicaApp } from './url-publica';
import { automacaoSuspensa } from './instrucoes-operacionais';
import type { ResultadoEnvio } from './canais/tipos';
import { classificarFalha, type Conferencia } from './operacional/tarefas';
import { conferirNaLista } from './operacional/provedor';

type Db = SupabaseClient<Database>;

/**
 * Relatório consolidado de pendências no WhatsApp do advogado responsável (Fernando), nos horários da configuração
 * central (padrão 09:00 e 16:00, America/Sao_Paulo, segunda a sexta, fora de feriado nacional). Roda na camada
 * operacional crítica (`operacional/camada.server.ts`): agendador de 1 min e, como reserva, o monitor de 5 min — sem
 * navegador aberto, sem mensagem nova e sem a Anne conversacional.
 *
 * Correção de 29/11/2026 (o relatório não chegava no horário):
 * - a verificação da fila no horário é incremental e curta (conversas alteradas desde a última verificação), e não
 *   mais a varredura de todas as conversas, que numa base grande nunca terminava;
 * - 30/11/2026 (relatório das 09h não chegou): cada execução podia gastar a chamada do agendador (cortada em poucos
 *   segundos) na verificação, antes de chegar ao envio. Agora a verificação tem ~1,5 s (6 s em segundo plano) e o
 *   relatório sai no horário de qualquer jeito: sem verificação completa, avisa que a lista não pôde ser validada.
 *   "Não há clientes aguardando" continua só com verificação completa e sem falhas;
 * - registro por horário e destinatário em `ana_monitoramento` (`relatorio-advogado:<número>:<dia>T<hh:mm>`),
 *   reservado antes do envio (uma mensagem por horário, mesmo com execuções simultâneas):
 *   - falha temporária do UltraMsg → nova tentativa com intervalo progressivo (5, 10, 15, 20 min), até 5, dentro da
 *     janela do horário; falha definitiva (número inválido, credencial) → sem repetição, registrada;
 *   - sem resposta do provedor (pode ter saído) ou execução interrompida no meio → "incerto": confere na lista de
 *     mensagens do UltraMsg; só "não saiu" confirmado libera nova tentativa (nunca reenvio às cegas);
 * - o envio só lê as conversas: a situação das pendências nunca muda por causa do relatório; só o último horário
 *   do dia ainda dentro da janela é recuperado (nunca relatórios acumulados).
 */
export interface EstadoRelatorioAdvogado {
  estado: 'enviando' | 'enviado' | 'falhou' | 'incerto' | 'bloqueado';
  tentativas: number;
  reservadoEm: string;
  ultimaTentativa: string;
  pendentes?: number | undefined;
  enviadoEm?: string | undefined;
  idExterno?: string | undefined;
  erro?: string | undefined;
  /** Falha definitiva (repetir não resolve): sem nova tentativa. */
  definitiva?: boolean | undefined;
  /** Como estava a verificação da fila no envio. */
  verificacao?: 'completa' | 'com_falhas' | 'incompleta' | undefined;
  /** Início do texto (cabeçalho, sem dado de cliente) para conferir no provedor depois de uma falha incerta. */
  inicioTexto?: string | undefined;
  conferidoEm?: string | undefined;
  /** Envio de teste pelo painel (não conta como o relatório do horário). */
  teste?: boolean | undefined;
}
export const MAX_TENTATIVAS_RELATORIO = 5;
const ESPERAS_TENTATIVA_MIN = [5, 10, 15, 20];
/** Reserva "enviando" sem desfecho depois disto: a execução caiu no meio do envio → conferir no provedor. */
const RESERVA_VENCIDA_MS = 2 * 60000;
/** Intervalo mínimo entre conferências de um envio incerto. */
const INTERVALO_CONFERENCIA_MS = 5 * 60000;

export function esperaRelatorioMs(tentativas: number) {
  return (ESPERAS_TENTATIVA_MIN[Math.max(0, Math.min(ESPERAS_TENTATIVA_MIN.length - 1, tentativas - 1))] ?? 20) * 60000;
}

/** O que fazer com o horário devido, dado o registro dele (puro, testado). */
export function planoRelatorio(r: EstadoRelatorioAdvogado | undefined, agora = new Date()): 'reservar' | 'retentar' | 'conferir' | 'pular' {
  if (!r) return 'reservar';
  if (r.estado === 'falhou') return !r.definitiva && r.tentativas < MAX_TENTATIVAS_RELATORIO && agora.getTime() - Date.parse(r.ultimaTentativa) >= esperaRelatorioMs(r.tentativas) ? 'retentar' : 'pular';
  if (r.estado === 'enviando') return agora.getTime() - Date.parse(r.ultimaTentativa) >= RESERVA_VENCIDA_MS ? 'conferir' : 'pular';
  if (r.estado === 'incerto') return !r.conferidoEm || agora.getTime() - Date.parse(r.conferidoEm) >= INTERVALO_CONFERENCIA_MS ? 'conferir' : 'pular';
  return 'pular';
}

export function idRelatorio(numero: string, dia: string, horario: string) {
  return `relatorio-advogado:${numero}:${dia}T${horario}`;
}

export interface Destinatario { numero: string; responsavel: string; horarios: string[]; owners: Set<string>; padrao: boolean }

/** Destinatários pela configuração de cada área de trabalho (sem configuração = padrão); mesmo número = um envio. */
export function destinatariosRelatorio(workspaces: { owner_id: string; dados: unknown }[], agora = new Date()): { lista: Destinatario[]; configPorOwner: Map<string, ConfigEncaminhamento> } {
  const configPorOwner = new Map(workspaces.map(w => [w.owner_id, lerConfigEncaminhamento((w.dados as { secretaria?: { encaminhamento?: unknown } } | null)?.secretaria?.encaminhamento)]));
  // Instrução operacional vigente suspendendo o relatório: esse número não recebe relatório (nem o padrão, para
  // nunca sair um "não há clientes aguardando" só com as conversas sem área de trabalho).
  const suspensos = new Set(workspaces.filter(w => automacaoSuspensa(w.dados, 'relatorio_advogado', agora)).map(w => configPorOwner.get(w.owner_id)?.whatsapp ?? ''));
  const porNumero = new Map<string, Destinatario>();
  const registrar = (cfg: ConfigEncaminhamento, owner: string | undefined) => {
    if (!cfg.relatorioAtivo || !cfg.whatsapp || suspensos.has(cfg.whatsapp)) return;
    const d = porNumero.get(cfg.whatsapp) ?? { numero: cfg.whatsapp, responsavel: cfg.responsavel, horarios: [], owners: new Set<string>(), padrao: false };
    d.horarios = [...new Set([...d.horarios, ...cfg.horarios])].sort();
    if (owner) d.owners.add(owner); else d.padrao = true;
    porNumero.set(cfg.whatsapp, d);
  };
  for (const [owner, cfg] of configPorOwner) registrar(cfg, owner);
  // Áreas de trabalho sem configuração gravada usam o padrão (Fernando).
  registrar(CONFIG_ENCAMINHAMENTO_PADRAO, undefined);
  return { lista: [...porNumero.values()], configPorOwner };
}

/** Campos de identificação de uma conversa com o mesmo número do destinatário (leitura leve, só esses campos). */
export interface ConversaDoNumero { telefone: string | null; vinculo?: string | null; tipo?: string | null; contrato?: string | null; consulta?: string | null; etapa?: string | null }

/**
 * Cliente identificado: vínculo confirmado no ProJuris, cliente da casa, contrato, consulta marcada ou etapa além do
 * atendimento inicial. Só ele bloqueia o relatório (lista interna de clientes nunca vai para o número de um cliente).
 * Conversa aberta apenas porque o número escreveu ao escritório não conta: o próprio Fernando, ao responder um
 * relatório, virava "contato de cliente" e todos os relatórios seguintes eram bloqueados (falha de 30/11–01/12/2026).
 */
export function conversaDeClienteIdentificado(c: ConversaDoNumero): boolean {
  return c.vinculo === 'confirmado' || c.tipo === 'cadastrado' || !!c.contrato || !!c.consulta || (!!c.etapa && c.etapa !== 'inicial');
}

/** Pendências (já reconciliadas) do destinatário e se o número dele pertence a um cliente identificado. */
export async function pendenciasDoDestinatario(db: Db, d: Destinatario, configPorOwner: Map<string, ConfigEncaminhamento>, _base: string, agora: Date, opcoes: { comExcluidas?: boolean } = {}): Promise<{ itens: PendenciaFernando[]; excluidas: PendenciaExcluida[]; deCliente: boolean }> {
  // As duas leituras ao mesmo tempo; a do número só traz as conversas com os mesmos 8 dígitos finais (antes lia o
  // telefone de todas as conversas).
  const [rows, doNumero] = await Promise.all([
    db.from('casos').select('id,owner_id,dados').not('dados->>encaminhamentos', 'is', null),
    db.from('casos').select('telefone:dados->>telefone,vinculo:dados->agenteAna->vinculoProjuris->>status,tipo:dados->>tipoClienteAgenda,contrato:dados->>contrato,consulta:dados->>consultaAgendada,etapa').like('dados->>telefone', `%${d.numero.slice(-8)}`),
  ]);
  // Qualquer leitura indisponível: nada é montado nem reservado; a próxima execução tenta de novo.
  if (rows.error || doNumero.error) throw new Error('Conversas indisponíveis.');
  const casos = (rows.data ?? []) as unknown as { id: string; owner_id: string; dados: Conversa }[];
  const deCliente = ((doNumero.data ?? []) as unknown as ConversaDoNumero[]).some(c => mesmoTelefone(c.telefone, d.numero) && conversaDeClienteIdentificado(c));
  // A conversa do próprio destinatário (ele escreveu ao escritório) nunca entra na lista dele.
  const conversas = casos
    .filter(c => (d.owners.has(c.owner_id) || d.padrao && !configPorOwner.has(c.owner_id)) && !mesmoTelefone(c.dados.telefone, d.numero))
    .map(c => ({ id: c.id, conversa: c.dados }));
  return { itens: pendenciasFernando(conversas, agora), excluidas: opcoes.comExcluidas === false ? [] : pendenciasExcluidas(conversas, agora), deCliente };
}

type Reconciliar = (inicioMinimo: string) => Promise<{ completa: boolean; ok: boolean; naoVerificadas: number; falha?: string | undefined }>;
type Conferir = (alvo: { numero: string; texto: string; desdeMs: number; referencia: string }) => Promise<Conferencia>;

async function conferirNoUltramsg(alvo: { numero: string; texto: string; desdeMs: number; referencia: string }): Promise<Conferencia> {
  const { lerMensagensRecentesUltramsg } = await import('./canais/ultramsg');
  const r = await lerMensagensRecentesUltramsg();
  if (!r.ok) return { estado: 'indeterminado', motivo: r.erro };
  return conferirNaLista(r.corpo, alvo);
}

export async function enviarRelatoriosAdvogado(db: Db, agora = new Date(), deps: { enviar?: (numero: string, texto: string, referencia?: string) => Promise<ResultadoEnvio>; base?: string; reconciliar?: Reconciliar; conferir?: Conferir; limiteVerificacaoMs?: number } = {}) {
  // Só a configuração da secretaria e as instruções (antes: a área de trabalho inteira de cada conta, a cada minuto).
  const ws = await db.from('office_workspace').select('owner_id,secretaria:dados->secretaria,instrucoesOperacionais:dados->instrucoesOperacionais');
  if (ws.error) throw new Error('Configuração indisponível.');
  const linhas = (ws.data ?? []) as unknown as { owner_id: string; dados?: unknown; secretaria?: unknown; instrucoesOperacionais?: unknown }[];
  const { lista, configPorOwner } = destinatariosRelatorio(linhas.map(w => ({ owner_id: w.owner_id, dados: w.dados ?? { secretaria: w.secretaria, instrucoesOperacionais: w.instrucoesOperacionais } })), agora);
  const devidos = lista.flatMap(d => { const h = horarioRelatorioDevido(d.horarios, agora); return h ? [{ d, ...h, id: idRelatorio(d.numero, h.dia, h.horario) }] : []; });
  const resultado = { devidos: devidos.length, enviados: 0, falhas: 0, incertos: 0, pendentes: 0, aguardandoVerificacao: 0, conferidos: 0 };
  if (!devidos.length) return resultado;
  const enviar = deps.enviar ?? (async (numero: string, texto: string, referencia?: string) => (await import('./canais/ultramsg')).enviarTextoResponsavel(numero, texto, process.env, referencia));
  const conferir = deps.conferir ?? conferirNoUltramsg;
  const reconciliar: Reconciliar = deps.reconciliar ?? (async inicioMinimo => {
    const { verificarAlteradasDesde } = await import('./reconciliacao-advogado.server');
    return verificarAlteradasDesde(db, agora, { exigirInicioApos: inicioMinimo, limiteMs: deps.limiteVerificacaoMs ?? 1500, pagina: 15 });
  });
  const base = deps.base ?? urlPublicaApp(process.env['PUBLIC_APP_URL']);
  for (const { d, horario, dia, id } of devidos) {
    const atual = await db.from('ana_monitoramento').select('estado').eq('id', id).maybeSingle();
    if (atual.error) throw new Error('Registro do relatório indisponível.');
    const registro = (atual.data?.estado ?? undefined) as unknown as EstadoRelatorioAdvogado | undefined;
    const plano = planoRelatorio(registro, agora);
    if (plano === 'pular') continue;
    if (plano === 'conferir' && registro) {
      resultado.conferidos++;
      const r = await conferirRelatorio(db, id, registro, d, horario, agora, conferir);
      if (r === 'incerto') resultado.incertos++;
      continue;
    }
    // Verificação curta da fila, iniciada no próprio horário (incremental). Correção de 30/11/2026: o relatório não
    // espera mais por ela — o agendador pode cortar a chamada em poucos segundos e a espera impedia o envio. Sem
    // verificação completa, sai no horário avisando que a lista não pôde ser validada (nunca "nenhum cliente").
    const inicioHorario = new Date(`${dia}T${horario}:00-03:00`);
    const rec = await reconciliar(inicioHorario.toISOString()).catch(() => ({ completa: false, ok: false, naoVerificadas: 0, falha: 'verificação da fila falhou' }));
    if (minutosRestantesJanela(horario, agora) <= 0) continue;
    const verificacao: VerificacaoRelatorio = rec.completa
      ? { completa: true, naoVerificadas: rec.naoVerificadas, ...(rec.ok ? {} : { falha: rec.falha ?? 'falhas durante a verificação' }) }
      : { completa: false, naoVerificadas: rec.naoVerificadas, falha: rec.falha ?? 'verificação não concluída a tempo' };
    // Lista e texto montados ANTES da reserva (correção de 01/12/2026): a chamada do agendador pode ser cortada em
    // poucos segundos; antes, a reserva vinha primeiro e cada corte no meio da montagem gastava uma das 5 tentativas
    // (a conferência concluía "não saiu"), até o horário desistir. Corte aqui não deixa rastro: a próxima execução
    // monta de novo. Falha de leitura também não reserva nada (nunca um relatório vazio por falha).
    let itens: PendenciaFernando[], deCliente: boolean;
    try {
      ({ itens, deCliente } = await pendenciasDoDestinatario(db, d, configPorOwner, base, agora, { comExcluidas: false }));
    } catch (erro) {
      resultado.falhas++;
      await db.rpc('registrar_audit_log', { p_ator: 'Anne', p_perfil: 'sistema', p_acao: 'relatorioAdvogado', p_resumo: `Relatório das ${horario} para ${d.responsavel}: lista não montada; nova tentativa na próxima execução`, p_status: 'erro', p_erro: ((erro as Error)?.message ?? 'Falha ao montar o relatório.').slice(0, 160) });
      continue;
    }
    const pendentes = itens.length;
    const situacao = !verificacao.completa ? 'incompleta' as const : verificacao.falha || verificacao.naoVerificadas ? 'com_falhas' as const : 'completa' as const;
    const texto = textoRelatorioFernando(itens, agora, { horario, linkLista: linkFilaAdvogado(base), verificada: verificacaoSemFalhas(verificacao) });
    const inicioTexto = texto.slice(0, 40);
    const tentativas = (registro?.tentativas ?? 0) + 1;
    // A reserva já leva o cabeçalho (sem dado de cliente): se a execução cair durante o envio, a conferência no
    // provedor sabe o que procurar. Cliente identificado com o mesmo número: registro "bloqueado", nada sai.
    const reserva: EstadoRelatorioAdvogado = deCliente
      ? { estado: 'bloqueado', definitiva: true, tentativas, reservadoEm: registro?.reservadoEm ?? agora.toISOString(), ultimaTentativa: agora.toISOString(), verificacao: situacao, erro: 'O número configurado pertence a um cliente identificado.' }
      : { estado: 'enviando', tentativas, reservadoEm: registro?.reservadoEm ?? agora.toISOString(), ultimaTentativa: agora.toISOString(), inicioTexto, verificacao: situacao, pendentes };
    // Reserva atômica: inserção (primeira vez) ou atualização condicional (nova tentativa da mesma falha).
    const reservado = plano === 'reservar'
      ? !(await db.from('ana_monitoramento').insert({ id, estado: reserva as unknown as Json, verificado_em: agora.toISOString() })).error
      : !!(await db.from('ana_monitoramento').update({ estado: reserva as unknown as Json, verificado_em: agora.toISOString() }).eq('id', id).eq('estado->>estado', 'falhou').eq('estado->>tentativas', String(registro?.tentativas ?? 0)).select('id')).data?.length;
    if (!reservado) continue;
    let final: EstadoRelatorioAdvogado = reserva;
    if (!deCliente) {
      const r = await enviar(d.numero, texto, id).catch((): ResultadoEnvio => ({ ok: false, erro: 'Falha de comunicação com o UltraMsg.', ambiguo: true }));
      const tipo = r.ok ? undefined : classificarFalha(r);
      final = r.ok ? { ...reserva, estado: 'enviado', enviadoEm: agora.toISOString(), ...(r.idExterno ? { idExterno: r.idExterno } : {}) }
        : { ...reserva, estado: tipo === 'ambigua' ? 'incerto' : 'falhou', ...(tipo === 'permanente' ? { definitiva: true } : {}), erro: (r.erro ?? 'Envio recusado.').slice(0, 160) };
      await db.from('ana_monitoramento').update({ estado: final as unknown as Json, verificado_em: agora.toISOString() }).eq('id', id);
    }
    // Auditoria depois do envio (o envio vem primeiro quando a chamada é curta).
    if (!rec.completa || !rec.ok) await db.rpc('registrar_audit_log', { p_ator: 'Anne', p_perfil: 'sistema', p_acao: 'relatorioAdvogado', p_resumo: `Verificação da fila antes do relatório das ${horario}: ${verificacao.falha}`, p_status: 'erro', p_erro: 'Lista do advogado pode estar incompleta; o relatório avisa.' });
    const ok = final.estado === 'enviado';
    const semMais = final.estado === 'falhou' && (final.definitiva || final.tentativas >= MAX_TENTATIVAS_RELATORIO);
    await db.rpc('registrar_audit_log', {
      p_ator: 'Anne', p_perfil: 'sistema', p_acao: 'relatorioAdvogado',
      p_resumo: `Relatório das ${horario} para ${d.responsavel}: ${pendentes} cliente(s) pendente(s) · verificação ${final.verificacao ?? 'não montada'} · tentativa ${tentativas} · ${final.estado === 'enviado' ? 'aceito pelo WhatsApp' : final.estado}${semMais ? ' (sem nova tentativa)' : ''}`,
      p_status: ok ? 'sucesso' : final.estado === 'bloqueado' ? 'bloqueado' : 'erro',
      ...(ok ? {} : { p_erro: final.erro ?? 'Envio não confirmado.' }),
    });
    if (ok) { resultado.enviados++; resultado.pendentes += pendentes; } else if (final.estado === 'incerto') resultado.incertos++; else resultado.falhas++;
  }
  return resultado;
}

/**
 * Envio incerto ou interrompido: confere na lista de mensagens do UltraMsg (destino + cabeçalho, depois da reserva).
 * Localizada → enviado; "não saiu" confirmado → falhou (a regra de novas tentativas decide); sem certeza → continua
 * incerto e é conferido de novo em 5 min. Nunca reenvia sem conferir.
 */
async function conferirRelatorio(db: Db, id: string, r: EstadoRelatorioAdvogado, d: Destinatario, horario: string, agora: Date, conferir: Conferir): Promise<'enviado' | 'falhou' | 'incerto'> {
  const c: Conferencia = r.inicioTexto
    ? await conferir({ numero: d.numero, texto: r.inicioTexto, desdeMs: Date.parse(r.ultimaTentativa), referencia: id }).catch(() => ({ estado: 'indeterminado' as const, motivo: 'conferência indisponível' }))
    : { estado: 'ausente' }; // caiu antes de montar o texto: a chamada ao provedor nunca aconteceu
  const novo: EstadoRelatorioAdvogado = c.estado === 'encontrada'
    ? { ...r, estado: 'enviado', enviadoEm: r.enviadoEm ?? agora.toISOString(), conferidoEm: agora.toISOString(), erro: undefined, ...(c.idExterno ? { idExterno: c.idExterno } : {}) }
    : c.estado === 'ausente'
      ? { ...r, estado: 'falhou', conferidoEm: agora.toISOString(), ultimaTentativa: new Date(agora.getTime() - esperaRelatorioMs(r.tentativas)).toISOString(), erro: 'Provedor confirma que o relatório não saiu; nova tentativa liberada.' }
      : { ...r, estado: 'incerto', conferidoEm: agora.toISOString(), erro: `Envio não confirmado (${c.motivo}); conferir o WhatsApp do responsável.` };
  const gravado = await db.from('ana_monitoramento').update({ estado: novo as unknown as Json, verificado_em: agora.toISOString() }).eq('id', id).eq('estado->>estado', r.estado).eq('estado->>tentativas', String(r.tentativas)).select('id');
  if (!gravado.data?.length) return 'incerto';
  if (r.estado !== novo.estado || c.estado !== 'indeterminado') {
    await db.rpc('registrar_audit_log', { p_ator: 'Anne', p_perfil: 'sistema', p_acao: 'relatorioAdvogado', p_resumo: `Relatório das ${horario} para ${d.responsavel}: conferência no WhatsApp → ${c.estado === 'encontrada' ? 'localizado (não reenviado)' : c.estado === 'ausente' ? 'não saiu; nova tentativa liberada' : 'ainda sem confirmação'}`, p_status: c.estado === 'encontrada' ? 'sucesso' : 'erro', ...(c.estado === 'encontrada' ? {} : { p_erro: novo.erro ?? 'Envio não confirmado.' }) });
  }
  return novo.estado === 'enviado' ? 'enviado' : novo.estado === 'falhou' ? 'falhou' : 'incerto';
}
