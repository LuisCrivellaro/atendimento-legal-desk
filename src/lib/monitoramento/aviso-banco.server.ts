// Aviso de banco fora do ar, sem depender do banco (15/12/2026, registro em docs/ANNE_SEM_SILENCIO_2026-12-15.md).
//
// Em 14–15/12/2026 o Lovable pausou o banco por falta de créditos. Os jobs agendados rodam dentro do banco e o aviso de
// rotina parada (A04) lê e reserva no banco: com ele fora, ninguém foi avisado. Este aviso parte do webhook do WhatsApp,
// que continua no ar, e usa só o UltraMsg:
// 1. o webhook não consegue ler o banco; depois de responder 503, confere de novo após alguns segundos;
// 2. continua fora: manda uma mensagem ao número da equipe (`MANAGER_AVISO_ROTINAS_WHATSAPP`, o mesmo do A04);
// 3. antes de mandar, lê a lista de envios do UltraMsg: com um aviso igual nas últimas 6 horas, não manda outro.
// Sem dado de cliente no texto nem nos registros. Nunca lança.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';
import type { ResultadoEnvio } from '@/lib/atendimento/canais/tipos';
import { lerCanalAtivo } from '@/lib/atendimento/leitura-canal';
import { finalTelefone } from '@/lib/atendimento/operacional/tarefas';
import { diaHoraSP, numerosAvisoRotinas, SEGREDO_AVISO_ROTINAS } from './aviso-rotinas';

type Db = SupabaseClient<Database>;

/** Um aviso por número neste intervalo, enquanto o banco continuar fora. */
export const INTERVALO_AVISO_BANCO_MS = 6 * 3600000;
/** Cada instância do servidor tenta no máximo uma vez neste intervalo (as mensagens continuam chegando). */
export const INTERVALO_TENTATIVA_BANCO_MS = 5 * 60000;
/** Espera antes da segunda conferência: uma oscilação curta não gera aviso. */
export const ESPERA_CONFIRMACAO_BANCO_MS = 5000;
/** Começo fixo do texto: é o que reconhece o aviso já enviado na lista do UltraMsg. */
export const INICIO_AVISO_BANCO = 'Aviso do MANAGER ADV: o banco de dados não responde';

export function textoAvisoBanco(agora: Date): string {
  return `${INICIO_AVISO_BANCO} (conferido em ${diaHoraSP(agora.toISOString())}). Enquanto isso, o sistema não abre, a Anne não responde e as mensagens dos clientes não entram no Atendimento. `
    + 'Confira no Lovable se o projeto está pausado por falta de créditos (Planos e uso de créditos) e atenda os clientes pelo celular do escritório. '
    + 'Quando o banco voltar, o sistema busca no WhatsApp as mensagens que chegaram nesse período.';
}

const digitos = (t: unknown) => String(t ?? '').replace(/@.*$/, '').replace(/\D/g, '');

function instante(item: Record<string, unknown>): number | undefined {
  for (const k of ['created_at', 'sent_at', 'timestamp', 'createdAt']) {
    const n = Number(item[k]);
    if (item[k] !== '' && item[k] !== null && item[k] !== undefined && Number.isFinite(n) && n > 0) return n < 1e12 ? n * 1000 : n;
    const t = typeof item[k] === 'string' ? Date.parse(item[k]) : NaN;
    if (Number.isFinite(t)) return t;
  }
  return undefined;
}

/** O aviso já saiu para este número dentro do intervalo? Item sem data conta como recente (na dúvida, não repete). */
export function avisoBancoRecente(corpo: unknown, numero: string, agora: Date): boolean | undefined {
  const lista = Array.isArray(corpo) ? corpo : Array.isArray((corpo as { messages?: unknown } | null)?.messages) ? (corpo as { messages: unknown[] }).messages : undefined;
  if (!lista) return undefined;
  const fim = digitos(numero).slice(-11);
  return lista.some(bruto => {
    if (!bruto || typeof bruto !== 'object') return false;
    const item = bruto as Record<string, unknown>;
    if (!digitos(item['to']).endsWith(fim) || !String(item['body'] ?? '').startsWith(INICIO_AVISO_BANCO)) return false;
    if (['invalid', 'unsent', 'expired'].includes(String(item['status'] ?? '').toLowerCase())) return false;
    const t = instante(item);
    return t === undefined || agora.getTime() - t < INTERVALO_AVISO_BANCO_MS;
  });
}

export interface DepsAvisoBanco {
  env?: Record<string, string | undefined>;
  enviar?: (numero: string, texto: string) => Promise<ResultadoEnvio>;
  listarEnvios?: () => Promise<{ ok: true; corpo: unknown } | { ok: false; erro: string }>;
  esperaMs?: number;
  agora?: () => Date;
}

export type ResultadoAvisoBanco = { situacao: 'intervalo' | 'voltou' | 'sem_numero' | 'nao_conferido' | 'ja_avisado' | 'enviado' | 'falhou'; enviados: number };

let ultimaTentativa = 0;
/** Só para testes. */
export function reiniciarAvisoBanco() { ultimaTentativa = 0; }

const registrar = (situacao: string, extra: Record<string, string | number> = {}) => console.error(JSON.stringify({ evento: 'banco_fora_do_ar', situacao, ...extra }));

export async function avisarBancoForaDoAr(db: Db, deps: DepsAvisoBanco = {}): Promise<ResultadoAvisoBanco> {
  const relogio = deps.agora ?? (() => new Date());
  const inicio = relogio().getTime();
  if (inicio - ultimaTentativa < INTERVALO_TENTATIVA_BANCO_MS) return { situacao: 'intervalo', enviados: 0 };
  ultimaTentativa = inicio;
  try {
    await new Promise(r => setTimeout(r, deps.esperaMs ?? ESPERA_CONFIRMACAO_BANCO_MS));
    const leitura = await lerCanalAtivo(db, { tentativas: 1 });
    if (leitura.ok) { ultimaTentativa = 0; registrar('voltou'); return { situacao: 'voltou', enviados: 0 }; }
    const env = deps.env ?? process.env;
    const numeros = numerosAvisoRotinas(env);
    if (!numeros.length) { registrar('sem_numero', { segredo: SEGREDO_AVISO_ROTINAS }); return { situacao: 'sem_numero', enviados: 0 }; }
    const ultramsg = deps.enviar && deps.listarEnvios ? undefined : await import('@/lib/atendimento/canais/ultramsg');
    const lista = await (deps.listarEnvios ?? (() => ultramsg!.lerMensagensRecentesUltramsg(env)))();
    // Sem a lista não dá para saber se o aviso já saiu: não manda (cada mensagem recebida repetiria o aviso).
    if (!lista.ok) { registrar('nao_conferido'); return { situacao: 'nao_conferido', enviados: 0 }; }
    const enviar = deps.enviar ?? ((numero: string, texto: string) => ultramsg!.enviarTextoResponsavel(numero, texto, env, 'aviso-banco'));
    let enviados = 0, recentes = 0;
    for (const numero of numeros) {
      const recente = avisoBancoRecente(lista.corpo, numero, relogio());
      if (recente === undefined) { registrar('nao_conferido'); return { situacao: 'nao_conferido', enviados }; }
      if (recente) { recentes++; continue; }
      const r = await enviar(numero, textoAvisoBanco(relogio())).catch((): ResultadoEnvio => ({ ok: false, erro: 'Falha de comunicação com o UltraMsg.', ambiguo: true }));
      registrar(r.ok ? 'avisado' : 'aviso_falhou', { final: finalTelefone(numero) ?? '' });
      if (r.ok) enviados++;
    }
    if (enviados) return { situacao: 'enviado', enviados };
    return { situacao: recentes === numeros.length ? 'ja_avisado' : 'falhou', enviados: 0 };
  } catch {
    registrar('erro');
    return { situacao: 'falhou', enviados: 0 };
  }
}

/** Depois da resposta ao UltraMsg (`waitUntil`); sem ele não roda, para não segurar o webhook. */
export async function avisarBancoPeloWebhook(request: Request, db: Db): Promise<boolean> {
  const { executarDepoisDeResponder } = await import('@/lib/atendimento/operacional/segundo-plano');
  return executarDepoisDeResponder(request, () => avisarBancoForaDoAr(db), 'Aviso de banco fora do ar');
}
