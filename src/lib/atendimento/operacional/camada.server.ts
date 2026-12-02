import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, Json } from '@/integrations/supabase/types';
import type { DepsConfirmacao } from '../confirmacao-consulta.server';
import { ID_CAMADA, ID_INICIO_CAMADA, ID_TRAVA_CAMADA, type EstadoCamada, type OrigemCamada, type ResultadoParte, type ValorResumo } from './camada-estado';

export { ID_CAMADA, ID_INICIO_CAMADA, ID_TRAVA_CAMADA, camadaAtrasada, intervaloEsperadoMin, type EstadoCamada, type OrigemCamada } from './camada-estado';

type Db = SupabaseClient<Database>;

/**
 * Camada operacional crítica (correção de 27–29/11/2026): confirmação de consulta 40 min antes e relatório do
 * Fernando às 09h/16h, separados da Anne conversacional e do monitor pesado.
 *
 * - Quem dispara: o job de 1 minuto (`/api/public/atendimento/automacoes-operacionais`) e, como reserva, o monitor de
 *   5 minutos (`monitorar-ana`), que roda esta camada antes de tudo. As duas rotas respondem ao agendador na hora e
 *   terminam o trabalho em segundo plano (`segundo-plano.ts`).
 * - Sem execução concorrente: trava própria em `ana_monitoramento` (`operacional-critico-trava`, retomada depois de
 *   90 s se a execução caiu). Cada tarefa tem chave idempotente e troca condicional: mesmo com duas execuções ao
 *   mesmo tempo, reinício ou webhook repetido, nada sai duas vezes.
 * - Cada parte é isolada (a falha de uma não impede a outra) e tem tempo limite; o estado (`operacional-critico`)
 *   guarda só contagens, horários e motivos (sem dado de cliente) para o painel de Integrações.
 * - Alertas: transição de falha/normalização e WhatsApp desconectado vão para a auditoria; o painel e o Atendimento
 *   mostram quando a camada não roda no intervalo esperado.
 */
/** Trava de execução interrompida é retomada depois disto (a próxima chamada de 1 min não fica bloqueada). */
const TRAVA_MS = 45000;
const HISTORICO = 30;
/** Estado da instância do UltraMsg: no máximo uma consulta a cada 15 min. */
const INTERVALO_INSTANCIA_MS = 15 * 60000;

export interface OpcoesCamada {
  origem: OrigemCamada;
  /** A rota respondeu ao agendador e o trabalho continua com `waitUntil` (até ~25 s); false = dentro da chamada. */
  segundoPlano?: boolean;
  relogio?: () => number;
  token?: string;
  confirmacoes?: DepsConfirmacao;
  relatorio?: Parameters<typeof import('../relatorio-advogado.server').enviarRelatoriosAdvogado>[2];
  estadoInstancia?: () => Promise<{ ok: true; corpo: unknown } | { ok: false; erro: string }>;
  /** Partes substituídas nos testes. `paralelo`: roda junto com as outras paralelas, antes das demais. */
  partes?: { nome: string; limiteMs: number; paralelo?: boolean; executar: () => Promise<Record<string, unknown>> }[];
}

async function adquirirTrava(db: Db, agora: Date, token: string): Promise<boolean> {
  const nova = await db.from('ana_monitoramento').insert({ id: ID_TRAVA_CAMADA, estado: { token } as unknown as Json, verificado_em: agora.toISOString() });
  if (!nova.error) return true;
  const vencida = await db.from('ana_monitoramento').update({ estado: { token } as unknown as Json, verificado_em: agora.toISOString() })
    .eq('id', ID_TRAVA_CAMADA).lt('verificado_em', new Date(agora.getTime() - TRAVA_MS).toISOString()).select('id');
  return !vencida.error && !!vencida.data?.length;
}

async function liberarTrava(db: Db, token: string) {
  await db.from('ana_monitoramento').update({ verificado_em: new Date(0).toISOString() }).eq('id', ID_TRAVA_CAMADA).eq('estado->>token', token);
}

function comLimite<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limite = new Promise<never>((_, rej) => { timer = setTimeout(() => rej(new Error(`tempo limite de ${Math.round(ms / 1000)} s; continua na próxima execução`)), ms); });
  return Promise.race([p, limite]).finally(() => { if (timer) clearTimeout(timer); });
}

/** Só números, textos curtos e contagens (nunca dado de cliente) vão para o estado. */
function resumoSeguro(r: Record<string, unknown>): Record<string, ValorResumo> {
  const out: Record<string, ValorResumo> = {};
  for (const [k, v] of Object.entries(r)) {
    if (typeof v === 'number' || typeof v === 'boolean') out[k] = v;
    else if (typeof v === 'string') out[k] = v.slice(0, 120);
    else if (v && typeof v === 'object' && k === 'motivos') out[k] = Object.fromEntries(Object.entries(v as Record<string, unknown>).filter((e): e is [string, number] => typeof e[1] === 'number').slice(0, 20));
  }
  return out;
}

export async function lerEstadoCamada(db: Db): Promise<EstadoCamada | undefined> {
  const r = await db.from('ana_monitoramento').select('estado').eq('id', ID_CAMADA).maybeSingle();
  if (r.error) throw new Error('Estado das automações críticas indisponível.');
  return (r.data?.estado ?? undefined) as unknown as EstadoCamada | undefined;
}

export async function executarCamadaOperacional(db: Db, agora = new Date(), opcoes: OpcoesCamada = { origem: 'manual' }): Promise<EstadoCamada | { ignorado: string }> {
  const token = opcoes.token ?? `${agora.getTime()}-${Math.random().toString(36).slice(2, 10)}`;
  if (!(await adquirirTrava(db, agora, token))) return { ignorado: 'outra execução das automações críticas em andamento' };
  try {
    return await executar(db, agora, opcoes);
  } finally {
    await liberarTrava(db, token).catch(() => undefined);
  }
}

async function executar(db: Db, agora: Date, opcoes: OpcoesCamada): Promise<EstadoCamada> {
  const relogio = opcoes.relogio ?? (() => Date.now());
  const comeco = relogio();
  const segundoPlano = opcoes.segundoPlano === true;
  // Marca de início, gravada antes de qualquer trabalho: se o agendador cortar a chamada, o painel mostra que as
  // execuções começam mas não terminam (antes, um corte não deixava rastro nenhum).
  await db.from('ana_monitoramento').upsert({ id: ID_INICIO_CAMADA, estado: { em: agora.toISOString(), origem: opcoes.origem, segundoPlano } as unknown as Json, verificado_em: agora.toISOString() }).then(() => undefined, () => undefined);
  const anterior = await lerEstadoCamada(db).catch(() => undefined);
  let whatsapp = anterior?.whatsapp;
  const partes = opcoes.partes ?? [
    // Confirmações e relatório juntos e primeiro: cada chamada do agendador pode durar só poucos segundos.
    { nome: 'confirmacoes', paralelo: true, limiteMs: segundoPlano ? 15000 : 8000, executar: async () => (await import('../confirmacao-consulta.server')).enviarConfirmacoesConsulta(db, agora, relogio, opcoes.confirmacoes) as unknown as Promise<Record<string, unknown>> },
    {
      nome: 'relatorio-fernando', paralelo: true, limiteMs: segundoPlano ? 15000 : 8000, executar: async () => {
        // WhatsApp desligado no Manager (modo demonstração) é bloqueio de envio: nada sai, fica registrado no painel.
        const cfg = await db.from('atendimento_canal_config').select('canal_ativo').eq('id', true).maybeSingle();
        if (cfg.error) throw new Error('Configuração do canal indisponível.');
        if (cfg.data?.canal_ativo !== 'ultramsg') return { pulado: 'WhatsApp desligado no Manager' };
        // Dentro da chamada (cortada em poucos segundos), a verificação da fila fica com 1 s: o envio vem antes dela.
        return (await import('../relatorio-advogado.server')).enviarRelatoriosAdvogado(db, agora, { limiteVerificacaoMs: segundoPlano ? 6000 : 1000, ...opcoes.relatorio }) as unknown as Promise<Record<string, unknown>>;
      },
    },
    // Lembrete do dia (modelo oficial 01, "Bom dia"): também é mensagem com hora marcada ao cliente, por isso saiu do
    // monitor de 5 min (30/11/2026). Só entre 8h e 12h de São Paulo; reserva antes do envio, nunca repete.
    {
      nome: 'lembretes', paralelo: true, limiteMs: segundoPlano ? 15000 : 8000, executar: async () => {
        const h = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Sao_Paulo', hour: '2-digit', hourCycle: 'h23' }).format(agora));
        if (h < 8 || h >= 12) return { pulado: 'lembrete do dia só entre 8h e 12h' };
        return (await import('../lembrete-consulta.server')).enviarLembretesConsulta(db, agora) as unknown as Promise<Record<string, unknown>>;
      },
    },
    // Comunicado de segurança (02/12/2026): só faz algo com a campanha iniciada no painel; poucos contatos por
    // execução, no ritmo escolhido, 8h–20h. Em paralelo para não atrasar confirmações nem o relatório.
    {
      nome: 'comunicado', paralelo: true, limiteMs: segundoPlano ? 15000 : 8000, executar: async () => {
        const cfg = await db.from('atendimento_canal_config').select('canal_ativo').eq('id', true).maybeSingle();
        if (cfg.error) throw new Error('Configuração do canal indisponível.');
        return (await import('../comunicado/comunicado.server')).executarComunicado(db, agora, {
          canalAtivo: cfg.data?.canal_ativo === 'ultramsg', whatsappDesconectado: anterior?.whatsapp?.estado === 'desconectado',
          limiteMs: segundoPlano ? 10000 : 4000, relogio,
        });
      },
    },
    { nome: 'manutencao', limiteMs: 6000, executar: async () => (await import('../confirmacao-consulta.server')).manterTarefasConfirmacao(db, agora, opcoes.confirmacoes) as unknown as Promise<Record<string, unknown>> },
    // Fila do Fernando (sem enviar nada): a verificação avança um pouco a cada execução, com progresso salvo, para o
    // relatório do horário encontrar a lista já verificada.
    { nome: 'fila-fernando', limiteMs: segundoPlano ? 8000 : 3000, executar: async () => (await import('../reconciliacao-advogado.server')).manterReconciliacao(db, agora, { limiteMs: segundoPlano ? 6000 : 2000 }) as unknown as Promise<Record<string, unknown>> },
    {
      nome: 'whatsapp', limiteMs: 9000, executar: async () => {
        if (whatsapp && agora.getTime() - Date.parse(whatsapp.verificadoEm) < INTERVALO_INSTANCIA_MS) return { estado: whatsapp.estado, emCache: true };
        const ler = opcoes.estadoInstancia ?? (async () => (await import('../canais/ultramsg')).lerEstadoInstanciaUltramsg());
        const { estadoDaInstancia } = await import('./provedor');
        const r = await ler();
        const e = r.ok ? estadoDaInstancia(r.corpo) : { estado: 'desconhecido' as const, bruto: r.erro.slice(0, 80) };
        whatsapp = { ...e, verificadoEm: agora.toISOString() };
        return { estado: e.estado };
      },
    },
  ];
  const resultados: Record<string, ResultadoParte> = {};
  const rodar = async (p: (typeof partes)[number]) => {
    const inicio = relogio();
    try {
      resultados[p.nome] = { ok: true, duracaoMs: 0, resumo: resumoSeguro(await comLimite(p.executar(), p.limiteMs)) };
    } catch (e) {
      resultados[p.nome] = { ok: false, duracaoMs: 0, erro: ((e as Error)?.message ?? 'falha').slice(0, 200) };
    }
    const r = resultados[p.nome];
    if (r) r.duracaoMs = relogio() - inicio;
  };
  await Promise.all(partes.filter(p => p.paralelo).map(rodar));
  for (const p of partes.filter(x => !x.paralelo)) await rodar(p);
  const falhas = Object.entries(resultados).filter(([, r]) => !r.ok).map(([n]) => n);
  const estado: EstadoCamada = {
    ultimaExecucao: agora.toISOString(),
    origem: opcoes.origem,
    segundoPlano,
    duracaoMs: relogio() - comeco,
    ok: falhas.length === 0,
    partes: resultados,
    porOrigem: { ...(anterior?.porOrigem ?? {}), [opcoes.origem]: agora.toISOString() },
    ...(whatsapp ? { whatsapp } : {}),
    historico: [{ em: agora.toISOString(), origem: opcoes.origem, ok: falhas.length === 0, duracaoMs: relogio() - comeco, falhas }, ...(anterior?.historico ?? [])].slice(0, HISTORICO),
  };
  const gravado = await db.from('ana_monitoramento').upsert({ id: ID_CAMADA, estado: JSON.parse(JSON.stringify(estado)) as Json, verificado_em: agora.toISOString() });
  if (gravado.error) throw new Error('Estado das automações críticas não foi gravado.');
  // Auditoria só nas transições (sem uma linha por minuto).
  const antes = anterior?.historico?.[0]?.falhas ?? [];
  const novas = falhas.filter(f => !antes.includes(f)), recuperadas = antes.filter(f => !falhas.includes(f));
  if (novas.length) await db.rpc('registrar_audit_log', { p_ator: 'Anne', p_perfil: 'sistema', p_acao: 'automacoesCriticas', p_resumo: `Automações críticas com falha: ${novas.join(', ')}`, p_status: 'erro', p_erro: novas.map(n => `${n}: ${resultados[n]?.erro ?? ''}`).join(' · ').slice(0, 300) });
  if (recuperadas.length) await db.rpc('registrar_audit_log', { p_ator: 'Anne', p_perfil: 'sistema', p_acao: 'automacoesCriticas', p_resumo: `Automações críticas normalizadas: ${recuperadas.join(', ')}`, p_status: 'sucesso' });
  const zapAntes = anterior?.whatsapp?.estado, zapAgora = whatsapp?.estado;
  if (zapAgora && zapAgora !== zapAntes && (zapAgora === 'desconectado' || zapAntes === 'desconectado')) {
    await db.rpc('registrar_audit_log', { p_ator: 'Anne', p_perfil: 'sistema', p_acao: 'whatsappInstancia', p_resumo: zapAgora === 'desconectado' ? `WhatsApp (UltraMsg) desconectado (${whatsapp?.bruto}): confirmações e relatório não saem até reconectar` : 'WhatsApp (UltraMsg) reconectado', p_status: zapAgora === 'desconectado' ? 'erro' : 'sucesso' });
  }
  return estado;
}
