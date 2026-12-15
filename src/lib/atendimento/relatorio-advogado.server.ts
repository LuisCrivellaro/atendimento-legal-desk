import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, Json } from '@/integrations/supabase/types';
import type { Conversa } from '../mock-data';
import { mesmoTelefone } from '../projuris/telefone';
import { conversasPorIds, emLotes, emPaginas } from './conversas-lote.server';
import { diaSP, encaminhamentoAberto, horarioRelatorioDevido, minutosRestantesJanela } from './encaminhamento-advogado';
import { exibidorDaAgenda, chaveContatoConversa, nomeSalvoContato, type NomeContatoWhatsApp } from './nomes-contatos';
import { baseProjurisDaConta, relacaoPelaReplica } from './reconciliacao-advogado.server';
import { DIAS_MAXIMOS_RELATORIO } from './relatorio-elegibilidade';
import { pendenciasFernando, textoRelatorioFernando, type ConversaRelatorio, type ForaDoRelatorio, type ParteTexto, type PendenciaFernando } from './relatorio-fernando';
import { lerConfigEncaminhamento, CONFIG_ENCAMINHAMENTO_PADRAO, type ConfigEncaminhamento } from './secretaria/encaminhamento-config';
import { automacaoSuspensa } from './instrucoes-operacionais';
import { gestoresEntre } from './gestores.server';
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
 * Desde 15/12/2026 (`docs/RELATORIO_FERNANDO_2026-12-15.md`) a lista não depende mais da fila gravada nem da
 * verificação incremental dela (que podia não terminar e deixava o relatório com "lista pode estar incompleta"):
 * - a cada disparo, inclusive em nova tentativa, as conversas com mensagem nos últimos 5 dias são lidas de novo, em
 *   lotes pequenos, e avaliadas na hora (`relatorio-elegibilidade.ts`), sem gravar nada nelas;
 * - o nome vem da agenda do WhatsApp do escritório (a mesma das telas);
 * - leitura que falha não reserva nem envia: nunca sai lista incompleta nem "nenhum cliente" por falha;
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
  /**
   * Leitura usada na lista: 'completa'; 'com_falhas' = cadastro do ProJuris (réplica local) fora, então o vínculo de
   * alguns contatos não pôde ser confirmado. 'incompleta' só existe em registros anteriores a 15/12/2026.
   */
  verificacao?: 'completa' | 'com_falhas' | 'incompleta' | undefined;
  /**
   * Relatório dividido (só acima do tamanho de uma mensagem): partes anunciadas, partes já aceitas e os ids das
   * conversas delas e da parte em envio. Uma retomada manda só o que falta, com a lista conferida de novo.
   */
  totalPartes?: number | undefined;
  partesAceitas?: number | undefined;
  conversasEnviadas?: string[] | undefined;
  conversasParte?: string[] | undefined;
  /** Início do texto (título e número da parte, sem dado de cliente) para conferir no provedor depois de uma falha incerta. */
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

/** Referência de cada mensagem no UltraMsg: a primeira usa o id do registro; as outras, o número da parte. */
export const referenciaParte = (id: string, parte: number) => (parte > 1 ? `${id}:p${parte}` : id);

export interface Destinatario { numero: string; responsavel: string; horarios: string[]; owners: Set<string>; padrao: boolean }

/**
 * Áreas de trabalho como valem para o relatório (A02, 08/12/2026): o encaminhamento (número, horários, relatório
 * ligado) e a suspensão por instrução só contam se o dono for advogada sênior ou admin, que são quem grava isso pela
 * tela. A área de outra conta passa a valer como "sem configuração" (o padrão), e as conversas dela continuam no
 * relatório do padrão. Se a leitura dos papéis falhar, nada é montado: nenhum relatório sai para um número errado nem
 * passa por cima de uma suspensão, e a rotina tenta de novo na próxima passada.
 */
export async function soConfigDeGestores<T extends { owner_id: string; dados: unknown }>(db: Db, workspaces: T[]): Promise<T[]> {
  const gestores = await gestoresEntre(db, workspaces.map(w => w.owner_id));
  if (!gestores) throw new Error('Papéis da equipe indisponíveis.');
  return workspaces.map(w => (gestores.has(w.owner_id) ? w : { ...w, dados: null }));
}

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

/** Conversas por leitura: o banco é pequeno e cada conversa traz o histórico inteiro. */
const LOTE_CONVERSAS = 40;
/** Começo do dia mais antigo que ainda entra (5 dias corridos, calendário de São Paulo), com um dia de folga. */
export function inicioLeituraRelatorio(agora: Date): string {
  const dia = new Date(`${diaSP(agora)}T00:00:00-03:00`);
  return new Date(dia.getTime() - (DIAS_MAXIMOS_RELATORIO + 1) * 86400000).toISOString();
}

/**
 * Pendências do destinatário, lidas agora (nada é gravado).
 *
 * Só conversas com mensagem no período (`last_message_at`, que tem índice): primeiro os ids, depois o conteúdo em
 * lotes. Uma pendência de até 5 dias sempre está nelas, porque a mensagem que a abriu é deste período.
 *
 * O número do responsável é da equipe (03/12/2026): é configurado só por sênior/admin, o webhook o ignora e nenhuma
 * conversa com ele faz dele um cliente. Antes, uma conversa com esse número (o próprio Fernando escrevendo ao
 * escritório ou testando a Anne) marcava o número como "contato de cliente" e bloqueava o relatório e o teste. A conversa
 * do próprio destinatário continua fora da lista dele.
 */
export async function pendenciasDoDestinatario(db: Db, d: Destinatario, configPorOwner: Map<string, ConfigEncaminhamento>, agora: Date): Promise<{ itens: PendenciaFernando[]; fora: ForaDoRelatorio[]; lidas: number; cadastroIndisponivel: boolean }> {
  const desde = inicioLeituraRelatorio(agora);
  const linhas = await emPaginas<{ id: string; owner_id: string }>(
    (de, ate) => db.from('casos').select('id,owner_id').gte('last_message_at', desde).order('last_message_at', { ascending: false }).order('id').range(de, ate) as unknown as PromiseLike<{ data: { id: string; owner_id: string }[] | null; error: unknown }>,
    'Conversas indisponíveis.', 1000,
  );
  const doDestinatario = linhas.filter(x => d.owners.has(x.owner_id) || d.padrao && !configPorOwner.has(x.owner_id));
  const contas = [...new Set(doDestinatario.map(x => x.owner_id))];
  // Nome salvo na agenda do WhatsApp do escritório, como nas telas. Sem a agenda nada é montado: sairia o número no
  // lugar do nome de quem está salvo.
  const contatos = new Map<string, Record<string, NomeContatoWhatsApp>>();
  if (contas.length) {
    const r = await db.from('office_workspace').select('owner_id,contatos:dados->agendaWhatsApp->contatos').in('owner_id', contas);
    if (r.error) throw new Error('Nomes dos contatos indisponíveis.');
    for (const w of (r.data ?? []) as unknown as { owner_id: string; contatos: Record<string, NomeContatoWhatsApp> | null }[]) contatos.set(w.owner_id, w.contatos ?? {});
  }
  const bases = new Map<string, Awaited<ReturnType<typeof baseProjurisDaConta>>>();
  for (const conta of contas) bases.set(conta, await baseProjurisDaConta(db, conta));
  const conversas: ConversaRelatorio[] = [];
  for (const lote of emLotes(doDestinatario.map(x => x.id), LOTE_CONVERSAS)) {
    for (const x of await conversasPorIds<{ id: string; owner_id: string; dados: Conversa }>(db, lote, 'id,owner_id,dados')) {
      const c = x.dados;
      if (!c || !Array.isArray(c.mensagens) || mesmoTelefone(c.telefone, d.numero)) continue;
      // Encaminhamento desligado nesta conta: só o que já estava na fila do advogado.
      if (configPorOwner.get(x.owner_id)?.ativo === false && !encaminhamentoAberto(c)) continue;
      const daConta = contatos.get(x.owner_id) ?? {};
      const salvo = nomeSalvoContato(daConta[chaveContatoConversa(c)]);
      const { rel, salvoComoCliente } = relacaoPelaReplica(c, bases.get(x.owner_id), salvo);
      conversas.push({ id: x.id, conversa: c, nome: exibidorDaAgenda({ contatos: daConta, sincronizadoEm: '', ambiguos: 0 })(c), situacao: rel.situacao, salvoComoCliente });
    }
  }
  return { ...pendenciasFernando(conversas, agora), lidas: conversas.length, cadastroIndisponivel: [...bases.values()].some(b => !b) };
}

type Enviar = (numero: string, texto: string, referencia?: string) => Promise<ResultadoEnvio>;
/** Envio pedido na tela (manual ou teste): as partes em ordem, parando na primeira sem confirmação. */
export async function enviarPartesRelatorio(numero: string, partes: Pick<ParteTexto, 'texto'>[], enviar: Enviar, id?: string): Promise<ResultadoEnvio & { aceitas: number }> {
  let ultimo: ResultadoEnvio = { ok: false, erro: 'Relatório sem texto.' };
  for (const [k, parte] of partes.entries()) {
    ultimo = await enviar(numero, parte.texto, id ? referenciaParte(id, k + 1) : undefined);
    if (!ultimo.ok) return { ...ultimo, ...(k ? { erro: `Parte ${k + 1} de ${partes.length} não confirmada: ${ultimo.erro ?? 'envio recusado.'}` } : {}), aceitas: k };
  }
  return { ...ultimo, aceitas: partes.length };
}

type Conferir = (alvo: { numero: string; texto: string; desdeMs: number; referencia: string }) => Promise<Conferencia>;

async function conferirNoUltramsg(alvo: { numero: string; texto: string; desdeMs: number; referencia: string }): Promise<Conferencia> {
  const { lerMensagensRecentesUltramsg } = await import('./canais/ultramsg');
  const r = await lerMensagensRecentesUltramsg();
  if (!r.ok) return { estado: 'indeterminado', motivo: r.erro };
  return conferirNaLista(r.corpo, alvo);
}

export async function enviarRelatoriosAdvogado(db: Db, agora = new Date(), deps: { enviar?: Enviar; conferir?: Conferir } = {}) {
  // Só a configuração da secretaria e as instruções (antes: a área de trabalho inteira de cada conta, a cada minuto).
  const ws = await db.from('office_workspace').select('owner_id,secretaria:dados->secretaria,instrucoesOperacionais:dados->instrucoesOperacionais');
  if (ws.error) throw new Error('Configuração indisponível.');
  const linhas = (ws.data ?? []) as unknown as { owner_id: string; dados?: unknown; secretaria?: unknown; instrucoesOperacionais?: unknown }[];
  const { lista, configPorOwner } = destinatariosRelatorio(await soConfigDeGestores(db, linhas.map(w => ({ owner_id: w.owner_id, dados: w.dados ?? { secretaria: w.secretaria, instrucoesOperacionais: w.instrucoesOperacionais } }))), agora);
  const devidos = lista.flatMap(d => { const h = horarioRelatorioDevido(d.horarios, agora); return h ? [{ d, ...h, id: idRelatorio(d.numero, h.dia, h.horario) }] : []; });
  const resultado = { devidos: devidos.length, enviados: 0, falhas: 0, incertos: 0, pendentes: 0, conferidos: 0 };
  if (!devidos.length) return resultado;
  const enviar = deps.enviar ?? (async (numero: string, texto: string, referencia?: string) => (await import('./canais/ultramsg')).enviarTextoResponsavel(numero, texto, process.env, referencia));
  const conferir = deps.conferir ?? conferirNoUltramsg;
  for (const { d, horario, id } of devidos) {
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
    if (minutosRestantesJanela(horario, agora) <= 0) continue;
    // Lista e texto montados ANTES da reserva (correção de 01/12/2026): a chamada do agendador pode ser cortada em
    // poucos segundos; antes, a reserva vinha primeiro e cada corte no meio da montagem gastava uma das 5 tentativas
    // (a conferência concluía "não saiu"), até o horário desistir. Corte aqui não deixa rastro: a próxima execução
    // monta de novo. Falha de leitura também não reserva nada (nunca um relatório vazio por falha).
    let lista: Awaited<ReturnType<typeof pendenciasDoDestinatario>>;
    try {
      lista = await pendenciasDoDestinatario(db, d, configPorOwner, agora);
    } catch (erro) {
      resultado.falhas++;
      await db.rpc('registrar_audit_log', { p_ator: 'Anne', p_perfil: 'sistema', p_acao: 'relatorioAdvogado', p_resumo: `Relatório das ${horario} para ${d.responsavel}: lista não montada; nova tentativa na próxima execução`, p_status: 'erro', p_erro: ((erro as Error)?.message ?? 'Falha ao montar o relatório.').slice(0, 160) });
      continue;
    }
    // Retomada de um relatório dividido: só quem ainda não estava numa parte aceita, com a lista conferida de novo.
    const aceitasAntes = registro?.partesAceitas ?? 0;
    const jaEnviadas = new Set(registro?.conversasEnviadas ?? []);
    const itens = aceitasAntes ? lista.itens.filter(i => !i.conversas.some(x => jaEnviadas.has(x))) : lista.itens;
    const pendentes = aceitasAntes ? registro?.pendentes ?? itens.length : itens.length;
    const { partes } = textoRelatorioFernando(itens, { horario, responsavel: d.responsavel, ...(aceitasAntes ? { retomada: { aceitas: aceitasAntes, totalPartes: registro?.totalPartes ?? aceitasAntes } } : {}) });
    const totalPartes = aceitasAntes + partes.length;
    const tentativas = (registro?.tentativas ?? 0) + 1;
    const gravar = (estado: EstadoRelatorioAdvogado) => ({ estado: JSON.parse(JSON.stringify(estado)) as Json, verificado_em: agora.toISOString() });
    let enviadas = [...jaEnviadas];
    let aceitas = aceitasAntes;
    let final: EstadoRelatorioAdvogado | undefined;
    for (const parte of aceitasAntes && !itens.length ? [] : partes) {
      // A reserva leva o começo da mensagem (sem dado de cliente): se a execução cair durante o envio, a conferência
      // no provedor sabe qual parte procurar.
      const reserva: EstadoRelatorioAdvogado = {
        estado: 'enviando', tentativas, reservadoEm: registro?.reservadoEm ?? agora.toISOString(), ultimaTentativa: agora.toISOString(), inicioTexto: parte.inicio,
        verificacao: lista.cadastroIndisponivel ? 'com_falhas' : 'completa', pendentes,
        ...(totalPartes > 1 ? { totalPartes, partesAceitas: aceitas, conversasEnviadas: enviadas, conversasParte: parte.conversas } : {}),
      };
      // Reserva atômica: inserção (primeira vez), atualização condicional (nova tentativa da mesma falha) ou, na parte
      // seguinte, só se esta execução ainda for a dona da reserva.
      const reservado = aceitas > aceitasAntes
        ? !!(await db.from('ana_monitoramento').update(gravar(reserva)).eq('id', id).eq('estado->>estado', 'enviando').eq('estado->>tentativas', String(tentativas)).select('id')).data?.length
        : plano === 'reservar'
          ? !(await db.from('ana_monitoramento').insert({ id, ...gravar(reserva) })).error
          : !!(await db.from('ana_monitoramento').update(gravar(reserva)).eq('id', id).eq('estado->>estado', 'falhou').eq('estado->>tentativas', String(registro?.tentativas ?? 0)).select('id')).data?.length;
      // Sem a reserva da parte seguinte, o registro fica na parte anterior: a próxima execução confere e retoma dali.
      if (!reservado) { final = undefined; break; }
      const r = await enviar(d.numero, parte.texto, referenciaParte(id, aceitas + 1)).catch((): ResultadoEnvio => ({ ok: false, erro: 'Falha de comunicação com o UltraMsg.', ambiguo: true }));
      if (r.ok) {
        aceitas++;
        enviadas = [...enviadas, ...parte.conversas];
        final = { ...reserva, estado: 'enviado', enviadoEm: agora.toISOString(), ...(totalPartes > 1 ? { partesAceitas: aceitas, conversasEnviadas: enviadas, conversasParte: undefined } : {}), ...(r.idExterno ? { idExterno: r.idExterno } : {}) };
        continue;
      }
      const tipo = classificarFalha(r);
      final = { ...reserva, estado: tipo === 'ambigua' ? 'incerto' : 'falhou', ...(tipo === 'permanente' ? { definitiva: true } : {}), erro: (r.erro ?? 'Envio recusado.').slice(0, 160) };
      break;
    }
    // Quem faltava foi atendido entre uma parte e outra: não há mais nada a mandar neste horário.
    if (aceitasAntes && !itens.length && registro) final = { ...registro, estado: 'enviado', enviadoEm: agora.toISOString(), erro: undefined };
    if (!final) continue;
    await db.from('ana_monitoramento').update(gravar(final)).eq('id', id);
    const ok = final.estado === 'enviado';
    const semMais = final.estado === 'falhou' && (final.definitiva || final.tentativas >= MAX_TENTATIVAS_RELATORIO);
    await db.rpc('registrar_audit_log', {
      p_ator: 'Anne', p_perfil: 'sistema', p_acao: 'relatorioAdvogado',
      p_resumo: `Relatório das ${horario} para ${d.responsavel}: ${pendentes} cliente(s) pendente(s) · ${lista.lidas} conversa(s) lida(s)${lista.cadastroIndisponivel ? ' · cadastro do ProJuris indisponível' : ''}${totalPartes > 1 ? ` · ${aceitas} de ${totalPartes} partes` : ''} · tentativa ${tentativas} · ${ok ? 'aceito pelo WhatsApp' : final.estado}${semMais ? ' (sem nova tentativa)' : ''}`,
      p_status: ok ? 'sucesso' : final.estado === 'bloqueado' ? 'bloqueado' : 'erro',
      ...(ok ? {} : { p_erro: final.erro ?? 'Envio não confirmado.' }),
    });
    if (ok) { resultado.enviados++; resultado.pendentes += pendentes; } else if (final.estado === 'incerto') resultado.incertos++; else resultado.falhas++;
  }
  return resultado;
}

/**
 * Envio incerto ou interrompido: confere na lista de mensagens do UltraMsg (destino + cabeçalho, depois da reserva).
 * Localizada → enviado (ou, num relatório dividido, parte aceita: falta mandar as demais); "não saiu" confirmado → falhou (a regra de novas tentativas decide); sem certeza → continua
 * incerto e é conferido de novo em 5 min. Nunca reenvia sem conferir.
 */
async function conferirRelatorio(db: Db, id: string, r: EstadoRelatorioAdvogado, d: Destinatario, horario: string, agora: Date, conferir: Conferir): Promise<'enviado' | 'falhou' | 'incerto'> {
  const c: Conferencia = r.inicioTexto
    ? await conferir({ numero: d.numero, texto: r.inicioTexto, desdeMs: Date.parse(r.ultimaTentativa), referencia: referenciaParte(id, (r.partesAceitas ?? 0) + 1) }).catch(() => ({ estado: 'indeterminado' as const, motivo: 'conferência indisponível' }))
    : { estado: 'ausente' }; // caiu antes de montar o texto: a chamada ao provedor nunca aconteceu
  const aceitas = (r.partesAceitas ?? 0) + 1;
  const liberada = new Date(agora.getTime() - esperaRelatorioMs(r.tentativas)).toISOString();
  const novo: EstadoRelatorioAdvogado = c.estado === 'encontrada' && aceitas < (r.totalPartes ?? 1)
    ? { ...r, estado: 'falhou', partesAceitas: aceitas, conversasEnviadas: [...(r.conversasEnviadas ?? []), ...(r.conversasParte ?? [])], conversasParte: undefined, conferidoEm: agora.toISOString(), ultimaTentativa: liberada, erro: `Parte ${aceitas} de ${r.totalPartes} entregue ao WhatsApp; faltam as demais.` }
    : c.estado === 'encontrada'
    ? { ...r, estado: 'enviado', enviadoEm: r.enviadoEm ?? agora.toISOString(), conferidoEm: agora.toISOString(), erro: undefined, ...(c.idExterno ? { idExterno: c.idExterno } : {}) }
    : c.estado === 'ausente'
      ? { ...r, estado: 'falhou', conferidoEm: agora.toISOString(), ultimaTentativa: liberada, erro: 'Provedor confirma que o relatório não saiu; nova tentativa liberada.' }
      : { ...r, estado: 'incerto', conferidoEm: agora.toISOString(), erro: `Envio não confirmado (${c.motivo}); conferir o WhatsApp do responsável.` };
  const gravado = await db.from('ana_monitoramento').update({ estado: novo as unknown as Json, verificado_em: agora.toISOString() }).eq('id', id).eq('estado->>estado', r.estado).eq('estado->>tentativas', String(r.tentativas)).select('id');
  if (!gravado.data?.length) return 'incerto';
  if (r.estado !== novo.estado || c.estado !== 'indeterminado') {
    await db.rpc('registrar_audit_log', { p_ator: 'Anne', p_perfil: 'sistema', p_acao: 'relatorioAdvogado', p_resumo: `Relatório das ${horario} para ${d.responsavel}: conferência no WhatsApp → ${c.estado === 'encontrada' ? 'localizado (não reenviado)' : c.estado === 'ausente' ? 'não saiu; nova tentativa liberada' : 'ainda sem confirmação'}`, p_status: c.estado === 'encontrada' ? 'sucesso' : 'erro', ...(c.estado === 'encontrada' ? {} : { p_erro: novo.erro ?? 'Envio não confirmado.' }) });
  }
  return novo.estado === 'enviado' ? 'enviado' : novo.estado === 'falhou' ? 'falhou' : 'incerto';
}
