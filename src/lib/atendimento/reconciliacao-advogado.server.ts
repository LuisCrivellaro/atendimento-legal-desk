import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, Json } from '@/integrations/supabase/types';
import type { Conversa } from '../mock-data';
import type { ProcessoPJ } from '../projuris/processos';
import { baseDe, identificarNaBase, type BaseProjuris } from '../projuris/base';
import { processoDe } from '../projuris/mapeamento';
import { relacionamentoAna } from './ana-relacionamento';
import { processoRelacionado } from './encaminhamento-advogado';
import { aplicarReconciliacao, avaliarConversaAdvogado, type TipoConversaAdvogado } from './reconciliacao-advogado';
import { lerConfigEncaminhamento, type ConfigEncaminhamento } from './secretaria/encaminhamento-config';
import { origemMensagem } from './secretaria/origem';
import { nomeRegistrado } from './nome-cliente';
import { chaveContatoConversa, codigoDeCasoNoNome, nomeSalvoContato, type NomeContatoWhatsApp } from './nomes-contatos';

type Db = SupabaseClient<Database>;

/**
 * Varredura das conversas que reconstrói a fila do advogado sem enviar nada aos clientes. Duas formas:
 * - passagem completa (todas as conversas, paginada por id, cursor persistido): roda no monitor e continua de onde
 *   parou até terminar (antes de 29/11/2026 recomeçava a cada 30 min e, numa base grande, nunca terminava);
 * - verificação incremental: só as conversas alteradas (`updated_at` ou `last_message_at`) desde a marca verificada.
 *   Conversa não alterada desde a última verificação não tem pedido novo (pedido e resposta mudam a conversa), então a
 *   lista fica completa em segundos e o relatório das 09h/16h sai no horário.
 * A marca verificada só avança quando uma passagem (completa ou incremental) termina sem interrupção: toda conversa
 * alterada antes dela foi avaliada depois da última alteração. O estado guarda só contagens e ids de conversa.
 */
export const ID_RECONCILIACAO_ADVOGADO = 'reconciliacao-advogado';
export interface ExemploReconciliacao { conversaId: string; motivo: string; desde?: string | undefined }
export interface ResumoReconciliacao {
  iniciadaEm: string;
  cursor: string;
  analisadas: number;
  contagem: Record<TipoConversaAdvogado, number>;
  naoVerificadas: number;
  /** Casos sem mensagem do WhatsApp (demonstração/cadastro): fora da fila. */
  foraDoWhatsApp?: number | undefined;
  criadas: number;
  atualizadas: number;
  erros: number;
  falha?: string | undefined;
  exemplos: { ambiguas: ExemploReconciliacao[]; antigas: ExemploReconciliacao[]; naoVerificadas: ExemploReconciliacao[] };
}
export interface ReconciliacaoConcluida extends ResumoReconciliacao { concluidaEm: string; ok: boolean }
/** Verificação incremental em andamento: conversas alteradas desde `desde`. */
export interface VerificacaoIncremental extends ResumoReconciliacao { desde: string }
export interface EstadoReconciliacao {
  emAndamento?: ResumoReconciliacao | undefined;
  ultimaCompleta?: ReconciliacaoConcluida | undefined;
  /** Toda conversa alterada antes disto já foi avaliada depois da última alteração. */
  marcaVerificada?: string | undefined;
  incremental?: VerificacaoIncremental | undefined;
  ultimaIncremental?: (VerificacaoIncremental & { concluidaEm: string; ok: boolean }) | undefined;
}
export interface ResultadoReconciliacao { completa: boolean; ok: boolean; resumo: ResumoReconciliacao | ReconciliacaoConcluida }

const PAGINA = 50;
const MAX_EXEMPLOS = 40;
const novaPassagem = (agora: Date): ResumoReconciliacao => ({
  iniciadaEm: agora.toISOString(), cursor: '', analisadas: 0, naoVerificadas: 0, criadas: 0, atualizadas: 0, erros: 0,
  contagem: { pendente: 0, ambigua: 0, resolvida: 0, sem_solicitacao: 0, fora_escopo: 0, antiga: 0 },
  exemplos: { ambiguas: [], antigas: [], naoVerificadas: [] },
});
const exemplo = (lista: ExemploReconciliacao[], x: ExemploReconciliacao) => { if (lista.length < MAX_EXEMPLOS && !lista.some(y => y.conversaId === x.conversaId)) lista.push(x); };
const maior = (a: string | undefined, b: string) => (!a || Date.parse(b) > Date.parse(a) ? b : a);

export async function lerEstadoReconciliacao(db: Db): Promise<EstadoReconciliacao> {
  const r = await db.from('ana_monitoramento').select('estado').eq('id', ID_RECONCILIACAO_ADVOGADO).maybeSingle();
  if (r.error) throw new Error('Estado da verificação da fila indisponível.');
  return (r.data?.estado ?? {}) as unknown as EstadoReconciliacao;
}
async function gravarEstado(db: Db, estado: EstadoReconciliacao, agora: Date) {
  const r = await db.from('ana_monitoramento').upsert({ id: ID_RECONCILIACAO_ADVOGADO, estado: JSON.parse(JSON.stringify(estado)) as Json, verificado_em: agora.toISOString() });
  return !r.error;
}

/** Processos ativos da réplica local do ProJuris em que a pessoa é cliente (mesma regra de `portasLocais`). */
function processosDaPessoa(base: BaseProjuris, codigo: number): ProcessoPJ[] {
  return (base.processos[String(codigo)] ?? []).flatMap(p => { const m = processoDe(p); return m && m.envolvidos.some(e => e.codigoPessoa === codigo && e.cliente) ? [m] : []; });
}

/** Réplica local do ProJuris da conta; undefined = indisponível (o vínculo fica sem confirmação). */
export async function baseProjurisDaConta(db: Db, owner: string): Promise<BaseProjuris | undefined> {
  const r = await db.from('projuris_base').select('carteira').eq('owner_id', owner).maybeSingle();
  return r.error ? undefined : baseDe(r.data?.carteira) ?? undefined;
}

/**
 * Relação da pessoa com o escritório pela réplica local (sem consulta ao ProJuris), igual na fila e no relatório.
 * `nomeSalvo` com código RT/AC é prova de cliente da casa (15/12/2026): nunca contato novo da Anne.
 */
export function relacaoPelaReplica(c: Conversa, base: BaseProjuris | undefined, nomeSalvo = '') {
  const telefone = c.telefone ?? '';
  const local = base ? identificarNaBase(base, telefone) : undefined;
  const semEquipe = !c.mensagens.some(m => origemMensagem(m) === 'equipe');
  // Ausência na réplica filtrada não prova lead: com histórico da equipe, o vínculo fica em conferência.
  const identidade = local && (local.tipo !== 'nao_encontrado' || semEquipe) ? local : undefined;
  const processos = base && local?.tipo === 'unico' ? processosDaPessoa(base, local.pessoa.codigo) : [];
  const salvoComoCliente = codigoDeCasoNoNome(nomeSalvo);
  const rel = relacionamentoAna(c, telefone, 'ultramsg', identidade, local?.tipo === 'unico' ? processos.length : undefined, salvoComoCliente);
  return { local, processos, rel, salvoComoCliente };
}

type Linha = { id: string; owner_id: string; dados: Conversa };
type Contatos = Record<string, NomeContatoWhatsApp>;
interface Contexto { configs: Map<string, ConfigEncaminhamento>; contatos: Map<string, Contatos>; baseDoDono: (owner: string) => Promise<BaseProjuris | undefined>; atualizar: typeof import('./ana.server').atualizarConversa }

async function contexto(db: Db): Promise<Contexto | { falha: string }> {
  const ws = await db.from('office_workspace').select('owner_id,dados');
  if (ws.error) return { falha: 'configuração das áreas de trabalho indisponível' };
  const configs = new Map<string, ConfigEncaminhamento>(((ws.data ?? []) as { owner_id: string; dados: unknown }[]).map(w => [w.owner_id, lerConfigEncaminhamento((w.dados as { secretaria?: { encaminhamento?: unknown } } | null)?.secretaria?.encaminhamento)]));
  const contatos = new Map<string, Contatos>(((ws.data ?? []) as { owner_id: string; dados: unknown }[]).map(w => [w.owner_id, (w.dados as { agendaWhatsApp?: { contatos?: Contatos } } | null)?.agendaWhatsApp?.contatos ?? {}]));
  const bases = new Map<string, BaseProjuris | null>();
  const baseDoDono = async (owner: string) => {
    if (!bases.has(owner)) bases.set(owner, await baseProjurisDaConta(db, owner) ?? null);
    return bases.get(owner) ?? undefined;
  };
  const { atualizarConversa } = await import('./ana.server');
  return { configs, contatos, baseDoDono, atualizar: atualizarConversa };
}

/** Avalia uma conversa e grava a pendência (CAS) quando houver; mesma regra nas duas formas de varredura. */
async function avaliarLinha(db: Db, linha: Linha, ctx: Contexto, passagem: ResumoReconciliacao, agora: Date) {
  try {
    const c = linha.dados;
    const cfg = ctx.configs.get(linha.owner_id) ?? lerConfigEncaminhamento(undefined);
    // Só conversas reais do WhatsApp (mensagem do canal UltraMsg): casos de demonstração nunca entram na fila.
    const doWhatsApp = !!c && Array.isArray(c.mensagens) && c.mensagens.some(m => m.canal === 'ultramsg');
    if (!doWhatsApp) passagem.foraDoWhatsApp = (passagem.foraDoWhatsApp ?? 0) + 1;
    if (doWhatsApp && cfg.ativo) {
      const base = await ctx.baseDoDono(linha.owner_id);
      const telefone = c.telefone ?? '';
      const { local, processos, rel } = relacaoPelaReplica(c, base, nomeSalvoContato(ctx.contatos.get(linha.owner_id)?.[chaveContatoConversa(c)]));
      const av = avaliarConversaAdvogado(c, { situacao: rel.situacao, agora, identificacaoIndisponivel: !base });
      passagem.contagem[av.tipo]++;
      if (av.tipo === 'ambigua') exemplo(passagem.exemplos.ambiguas, { conversaId: linha.id, motivo: av.motivo, desde: av.desde });
      if (av.tipo === 'antiga') exemplo(passagem.exemplos.antigas, { conversaId: linha.id, motivo: av.motivo, desde: av.desde });
      if (!base && (av.tipo === 'ambigua' || av.tipo === 'fora_escopo') && av.mensagens.length) {
        passagem.naoVerificadas++;
        exemplo(passagem.exemplos.naoVerificadas, { conversaId: linha.id, motivo: 'cadastro do ProJuris (réplica local) indisponível', desde: av.desde });
      }
      if (av.tipo === 'pendente' || av.tipo === 'ambigua') {
        const dados = { responsavel: cfg.responsavel, nomeCliente: local?.tipo === 'unico' ? local.pessoa.nome : nomeRegistrado(c), telefone, processo: processoRelacionado(processos, c.mensagens.filter(m => m.de === 'cliente' && !m.apagadaParaTodos).slice(-8).map(m => m.texto)) };
        if (aplicarReconciliacao(c, av, dados, agora)) {
          let criada = false; let mudou = false;
          // Dentro do CAS: reavalia com a versão mais nova (mensagem nova ou resposta da equipe no meio).
          await ctx.atualizar(db, linha.id, x => {
            const r = aplicarReconciliacao(x, avaliarConversaAdvogado(x, { situacao: rel.situacao, agora, identificacaoIndisponivel: !base }), dados, agora);
            criada = !!r?.criada; mudou = !!r;
            return r?.conversa ?? x;
          });
          if (criada) passagem.criadas++; else if (mudou) passagem.atualizadas++;
        }
      }
    }
  } catch {
    passagem.naoVerificadas++; passagem.erros++;
    exemplo(passagem.exemplos.naoVerificadas, { conversaId: linha.id, motivo: 'falha ao ler ou gravar a conversa' });
  }
  passagem.analisadas++;
  passagem.cursor = linha.id;
}

/**
 * Continua (ou inicia) a passagem completa. `inicioMinimo`: a passagem usada precisa ter começado depois disso;
 * passagem mais antiga em andamento é descartada e recomeça (uso manual pela tela da fila).
 */
export async function reconciliarFilaAdvogado(db: Db, agora = new Date(), opcoes: { inicioMinimo?: string; limiteMs?: number; pagina?: number; relogio?: () => number } = {}): Promise<ResultadoReconciliacao> {
  const relogio = opcoes.relogio ?? (() => Date.now());
  const comeco = relogio();
  const limite = opcoes.limiteMs ?? 15000;
  const pagina = opcoes.pagina ?? PAGINA;
  const estado = await lerEstadoReconciliacao(db);
  const minimo = opcoes.inicioMinimo ? Date.parse(opcoes.inicioMinimo) : -Infinity;
  if (!estado.emAndamento && estado.ultimaCompleta && Date.parse(estado.ultimaCompleta.iniciadaEm) >= minimo) return { completa: true, ok: estado.ultimaCompleta.ok, resumo: estado.ultimaCompleta };
  const passagem = estado.emAndamento && Date.parse(estado.emAndamento.iniciadaEm) >= minimo ? estado.emAndamento : novaPassagem(agora);
  passagem.falha = undefined;
  const ctx = await contexto(db);
  if ('falha' in ctx) {
    passagem.erros++; passagem.falha = ctx.falha;
    await gravarEstado(db, { ...estado, emAndamento: passagem }, agora);
    return { completa: false, ok: false, resumo: passagem };
  }
  for (;;) {
    const consulta = db.from('casos').select('id,owner_id,dados');
    const page = await (passagem.cursor ? consulta.gt('id', passagem.cursor) : consulta).order('id', { ascending: true }).limit(pagina);
    if (page.error) {
      passagem.erros++; passagem.falha = 'consulta das conversas falhou';
      await gravarEstado(db, { ...estado, emAndamento: passagem }, agora);
      return { completa: false, ok: false, resumo: passagem };
    }
    const linhas = (page.data ?? []) as unknown as Linha[];
    for (const linha of linhas) {
      await avaliarLinha(db, linha, ctx, passagem, agora);
      if (relogio() - comeco > limite) {
        await gravarEstado(db, { ...estado, emAndamento: passagem }, agora);
        return { completa: false, ok: false, resumo: passagem };
      }
    }
    if (linhas.length < pagina) break;
    // Progresso salvo a cada página: execução cortada pelo agendador continua daqui, sem recomeçar.
    await gravarEstado(db, { ...estado, emAndamento: passagem }, agora);
    if (relogio() - comeco > limite * 0.6) return { completa: false, ok: false, resumo: passagem };
  }
  const concluida: ReconciliacaoConcluida = { ...passagem, concluidaEm: agora.toISOString(), ok: passagem.erros === 0 };
  // Passagem sem erro: tudo que mudou antes do início dela está avaliado.
  const marca = concluida.ok ? maior(estado.marcaVerificada, passagem.iniciadaEm) : estado.marcaVerificada;
  await gravarEstado(db, { ...estado, emAndamento: undefined, ultimaCompleta: concluida, marcaVerificada: marca }, agora);
  return { completa: true, ok: concluida.ok, resumo: concluida };
}

export interface ResultadoVerificacao { completa: boolean; ok: boolean; naoVerificadas: number; analisadas: number; falha?: string | undefined; marca?: string | undefined }

/**
 * Verificação incremental: avalia as conversas alteradas desde a marca verificada. `exigirInicioApos`: a verificação
 * precisa ter começado depois disso (o relatório exige uma iniciada no próprio horário). Sem marca (nenhuma passagem
 * completa ainda), não há como garantir a lista: continua a passagem completa e responde incompleta.
 */
export async function verificarAlteradasDesde(db: Db, agora = new Date(), opcoes: { exigirInicioApos?: string; limiteMs?: number; pagina?: number; relogio?: () => number } = {}): Promise<ResultadoVerificacao> {
  const relogio = opcoes.relogio ?? (() => Date.now());
  const comeco = relogio();
  const limite = opcoes.limiteMs ?? 8000;
  const pagina = opcoes.pagina ?? PAGINA;
  const estado = await lerEstadoReconciliacao(db);
  const marca = estado.marcaVerificada ?? (estado.ultimaCompleta?.ok ? estado.ultimaCompleta.iniciadaEm : undefined);
  if (!marca) {
    const r = await reconciliarFilaAdvogado(db, agora, { limiteMs: limite, pagina, relogio });
    return r.completa ? { completa: true, ok: r.ok, naoVerificadas: r.resumo.naoVerificadas, analisadas: r.resumo.analisadas, ...(r.ok ? {} : { falha: 'falhas durante a verificação' }), marca: r.resumo.iniciadaEm }
      : { completa: false, ok: false, naoVerificadas: r.resumo.naoVerificadas, analisadas: r.resumo.analisadas, falha: 'primeira verificação completa da fila ainda em andamento' };
  }
  const exigido = opcoes.exigirInicioApos ? Date.parse(opcoes.exigirInicioApos) : -Infinity;
  const atual = estado.incremental;
  const v: VerificacaoIncremental = atual && atual.desde === marca && Date.parse(atual.iniciadaEm) >= exigido ? atual : { ...novaPassagem(agora), desde: marca };
  v.falha = undefined;
  const ctx = await contexto(db);
  if ('falha' in ctx) {
    v.erros++; v.falha = ctx.falha;
    await gravarEstado(db, { ...estado, incremental: v }, agora);
    return { completa: false, ok: false, naoVerificadas: v.naoVerificadas, analisadas: v.analisadas, falha: v.falha };
  }
  const desde = `"${new Date(marca).toISOString()}"`;
  for (;;) {
    const consulta = db.from('casos').select('id,owner_id,dados').or(`updated_at.gte.${desde},last_message_at.gte.${desde}`);
    const page = await (v.cursor ? consulta.gt('id', v.cursor) : consulta).order('id', { ascending: true }).limit(pagina);
    if (page.error) {
      v.erros++; v.falha = 'consulta das conversas alteradas falhou';
      await gravarEstado(db, { ...estado, incremental: v }, agora);
      return { completa: false, ok: false, naoVerificadas: v.naoVerificadas, analisadas: v.analisadas, falha: v.falha };
    }
    const linhas = (page.data ?? []) as unknown as Linha[];
    for (const linha of linhas) {
      await avaliarLinha(db, linha, ctx, v, agora);
      if (relogio() - comeco > limite) {
        await gravarEstado(db, { ...estado, incremental: v }, agora);
        return { completa: false, ok: false, naoVerificadas: v.naoVerificadas, analisadas: v.analisadas, falha: 'verificação das conversas alteradas não terminou a tempo' };
      }
    }
    if (linhas.length < pagina) break;
    // Progresso salvo a cada página (execução cortada continua daqui); sem tempo para outra página, para aqui.
    await gravarEstado(db, { ...estado, incremental: v }, agora);
    if (relogio() - comeco > limite * 0.6) return { completa: false, ok: false, naoVerificadas: v.naoVerificadas, analisadas: v.analisadas, falha: 'verificação das conversas alteradas não terminou a tempo' };
  }
  const ok = v.erros === 0;
  const novaMarca = ok ? maior(estado.marcaVerificada, v.iniciadaEm) : estado.marcaVerificada;
  await gravarEstado(db, { ...estado, incremental: undefined, ultimaIncremental: { ...v, concluidaEm: agora.toISOString(), ok }, marcaVerificada: novaMarca }, agora);
  return { completa: true, ok, naoVerificadas: v.naoVerificadas, analisadas: v.analisadas, ...(ok ? {} : { falha: 'falhas durante a verificação' }), marca: novaMarca };
}

/** Passagem completa nova quando a última terminou há mais disto (a incremental cobre o intervalo). */
const PASSAGEM_COMPLETA_A_CADA_MS = 6 * 3600000;

/**
 * Etapa do monitor (sem enviar nada): primeiro a verificação incremental (barata, mantém a marca em dia), depois a
 * passagem completa continua de onde parou; uma nova só começa 6 h depois da última terminada.
 */
export async function manterReconciliacao(db: Db, agora = new Date(), opcoes: { limiteMs?: number; relogio?: () => number } = {}) {
  const relogio = opcoes.relogio ?? (() => Date.now());
  const limite = opcoes.limiteMs ?? 15000;
  const comeco = relogio();
  const inc = await verificarAlteradasDesde(db, agora, { limiteMs: Math.round(limite / 2), relogio });
  const restante = limite - (relogio() - comeco);
  if (restante < 2000) return { incremental: inc.completa, completa: false, analisadas: inc.analisadas };
  const estado = await lerEstadoReconciliacao(db);
  const inicioMinimo = estado.emAndamento ? estado.emAndamento.iniciadaEm : new Date(agora.getTime() - PASSAGEM_COMPLETA_A_CADA_MS).toISOString();
  const r = await reconciliarFilaAdvogado(db, agora, { inicioMinimo, limiteMs: restante, relogio });
  return { incremental: inc.completa, completa: r.completa, ok: r.ok, analisadas: inc.analisadas + r.resumo.analisadas, pendentes: r.resumo.contagem.pendente, ambiguas: r.resumo.contagem.ambigua };
}
