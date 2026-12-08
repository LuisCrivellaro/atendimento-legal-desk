import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, Json } from '@/integrations/supabase/types';
import type { ResultadoEnvio } from '@/lib/atendimento/canais/tipos';
import { ID_MONITOR, type EstadoMonitor } from '@/lib/atendimento/monitor-estado';
import { ID_CAMADA, type EstadoCamada } from '@/lib/atendimento/operacional/camada-estado';
import { classificarFalha, finalTelefone } from '@/lib/atendimento/operacional/tarefas';
import {
  ID_PARADAS_AVISADAS, INTERVALO_CONFERENCIA_WEBHOOK_MS, NOME_ROTINA, SEGREDO_AVISO_ROTINAS,
  idAvisoRotina, lerParadasAvisadas, numerosAvisoRotinas, podeTentarDeNovo, rotinasConferidasPor, situacaoRotinas,
  textoAvisoRotina, textoVoltaRotina,
  type EstadoAvisoRotina, type ParadasAvisadas, type QuemConfere, type RotinaAgendada, type SituacaoRotina,
} from './aviso-rotinas';

type Db = SupabaseClient<Database>;

/** Leitura, reserva e envio do aviso de rotina parada (A04). Regras e textos em `aviso-rotinas.ts`. */
export interface DepsAvisoRotinas {
  enviar?: (numero: string, texto: string, referencia: string) => Promise<ResultadoEnvio>;
  env?: Record<string, string | undefined>;
}

export interface ResultadoAvisoRotinas {
  lido: boolean;
  paradas: number;
  enviados: number;
  falhas: number;
  incertos: number;
  voltas: number;
  /** Rotina parada sem número configurado (registrada uma vez na auditoria). */
  semNumero: number;
  /** WhatsApp desligado no MANAGER ADV: nada sai nesta conferência; a próxima tenta de novo. */
  whatsappDesligado: boolean;
}

const json = (v: unknown) => JSON.parse(JSON.stringify(v)) as Json;

async function lerEstado(db: Db, id: string): Promise<{ ok: true; estado: unknown } | { ok: false }> {
  const r = await db.from('ana_monitoramento').select('estado').eq('id', id).maybeSingle();
  return r.error ? { ok: false } : { ok: true, estado: r.data?.estado ?? null };
}

async function auditar(db: Db, resumo: string, status: 'sucesso' | 'erro', erro?: string) {
  await db.rpc('registrar_audit_log', { p_ator: 'Monitor', p_perfil: 'sistema', p_acao: 'avisoRotina', p_resumo: resumo.slice(0, 300), p_status: status, ...(erro ? { p_erro: erro.slice(0, 300) } : {}) });
}

async function gravarParadas(db: Db, mudar: (p: ParadasAvisadas) => ParadasAvisadas, agora: Date) {
  const atual = await lerEstado(db, ID_PARADAS_AVISADAS);
  if (!atual.ok) return;
  await db.from('ana_monitoramento').upsert({ id: ID_PARADAS_AVISADAS, estado: json(mudar(lerParadasAvisadas(atual.estado))), verificado_em: agora.toISOString() });
}

/**
 * Reserva e envia uma mensagem (aviso ou volta) para um número. A reserva vem antes do envio, com chave única: duas
 * conferências ao mesmo tempo nunca mandam duas vezes. Falha temporária libera nova tentativa (até 3, com 5 min de
 * espera); sem resposta do UltraMsg fica "incerto" e não é repetida. A volta tem uma tentativa só.
 */
async function reservarEEnviar(db: Db, id: string, numero: string, texto: string, agora: Date, enviar: NonNullable<DepsAvisoRotinas['enviar']>, umaTentativa: boolean): Promise<EstadoAvisoRotina | undefined> {
  const lido = await lerEstado(db, id);
  if (!lido.ok) return undefined;
  const anterior = (lido.estado ?? undefined) as EstadoAvisoRotina | undefined;
  if (anterior && (umaTentativa || !podeTentarDeNovo(anterior, agora))) return undefined;
  const tentativas = (anterior?.tentativas ?? 0) + 1;
  const reserva: EstadoAvisoRotina = { estado: 'enviando', tentativas, reservadoEm: anterior?.reservadoEm ?? agora.toISOString(), ultimaTentativa: agora.toISOString() };
  const reservado = anterior
    ? !!(await db.from('ana_monitoramento').update({ estado: json(reserva), verificado_em: agora.toISOString() }).eq('id', id).eq('estado->>estado', 'falhou').eq('estado->>tentativas', String(anterior.tentativas)).select('id')).data?.length
    : !(await db.from('ana_monitoramento').insert({ id, estado: json(reserva), verificado_em: agora.toISOString() })).error;
  if (!reservado) return undefined;
  const r = await enviar(numero, texto, id).catch((): ResultadoEnvio => ({ ok: false, erro: 'Falha de comunicação com o UltraMsg.', ambiguo: true }));
  const tipo = r.ok ? undefined : classificarFalha(r);
  const final: EstadoAvisoRotina = r.ok
    ? { ...reserva, estado: 'enviado', enviadoEm: agora.toISOString(), ...(r.idExterno ? { idExterno: r.idExterno } : {}) }
    : { ...reserva, estado: tipo === 'ambigua' ? 'incerto' : 'falhou', erro: (r.erro ?? 'Envio recusado.').slice(0, 160), ...(tipo === 'permanente' ? { definitiva: true } : {}) };
  await db.from('ana_monitoramento').update({ estado: json(final), verificado_em: agora.toISOString() }).eq('id', id);
  return final;
}

/**
 * Confere as rotinas que `quem` acompanha e avisa a equipe quando uma parou ou voltou. Nunca lança: uma falha aqui não
 * pode parar a rotina que chamou. Leitura que falha não gera aviso (na dúvida, nada é enviado).
 */
export async function conferirRotinas(db: Db, quem: QuemConfere, agora = new Date(), deps: DepsAvisoRotinas = {}): Promise<ResultadoAvisoRotinas> {
  const resultado: ResultadoAvisoRotinas = { lido: false, paradas: 0, enviados: 0, falhas: 0, incertos: 0, voltas: 0, semNumero: 0, whatsappDesligado: false };
  try {
    const [monitor, camada, avisadas] = await Promise.all([lerEstado(db, ID_MONITOR), lerEstado(db, ID_CAMADA), lerEstado(db, ID_PARADAS_AVISADAS)]);
    if (!monitor.ok || !camada.ok || !avisadas.ok) return resultado;
    resultado.lido = true;
    const todas = situacaoRotinas(monitor.estado as EstadoMonitor | null, camada.estado as EstadoCamada | null, agora);
    const conferidas = rotinasConferidasPor(quem);
    const minhas = todas.filter(s => conferidas.includes(s.rotina));
    const paradasAvisadas = lerParadasAvisadas(avisadas.estado);
    const paradas = minhas.filter(s => s.parada);
    const voltas = minhas.filter(s => !s.parada && paradasAvisadas[s.rotina] && Date.parse(s.ultima) > Date.parse(paradasAvisadas[s.rotina]!.ultima));
    resultado.paradas = paradas.length;
    if (!paradas.length && !voltas.length) return resultado;

    const env = deps.env ?? process.env;
    const numeros = numerosAvisoRotinas(env);
    const enviar = deps.enviar ?? (async (numero: string, texto: string, referencia: string) => (await import('@/lib/atendimento/canais/ultramsg')).enviarTextoResponsavel(numero, texto, env, referencia));
    const outraParada = (s: SituacaoRotina) => todas.some(o => o.rotina !== s.rotina && o.parada);

    if (!numeros.length) {
      // Sem número: a parada fica registrada uma vez na auditoria (a tela continua com o alerta de sempre).
      for (const s of paradas) {
        const ins = await db.from('ana_monitoramento').insert({ id: idAvisoRotina(s.rotina, s.ultima, 'sem-numero'), estado: json({ estado: 'sem_numero', em: agora.toISOString() }), verificado_em: agora.toISOString() });
        if (ins.error) continue;
        resultado.semNumero++;
        await auditar(db, `Rotina parada: ${NOME_ROTINA[s.rotina]} sem execução desde ${s.ultima}. Aviso por WhatsApp não configurado (${SEGREDO_AVISO_ROTINAS}).`, 'erro', 'Rotina agendada parada');
      }
      if (voltas.length) await gravarParadas(db, p => { const n = { ...p }; for (const s of voltas) delete n[s.rotina]; return n; }, agora);
      return resultado;
    }

    // WhatsApp desligado no MANAGER ADV: nada sai (mesma regra das automações críticas); a próxima conferência tenta.
    const canal = await db.from('atendimento_canal_config').select('canal_ativo').eq('id', true).maybeSingle();
    if (canal.error) return resultado;
    if (canal.data?.canal_ativo !== 'ultramsg') { resultado.whatsappDesligado = true; return resultado; }

    for (const s of paradas) {
      const texto = textoAvisoRotina(s.rotina, s.ultima, outraParada(s));
      const receberam: string[] = [];
      for (const numero of numeros) {
        const final = await reservarEEnviar(db, idAvisoRotina(s.rotina, s.ultima, numero), numero, texto, agora, enviar, false);
        if (!final) continue;
        if (final.estado === 'enviado') { resultado.enviados++; receberam.push(numero); }
        else if (final.estado === 'incerto') resultado.incertos++;
        else resultado.falhas++;
        await auditar(db, `Aviso de rotina parada (${NOME_ROTINA[s.rotina]}, sem execução desde ${s.ultima}) para ${finalTelefone(numero)}: ${final.estado === 'enviado' ? 'aceito pelo WhatsApp' : final.estado}`, final.estado === 'enviado' ? 'sucesso' : 'erro', final.erro);
      }
      if (receberam.length) await gravarParadas(db, p => ({ ...p, [s.rotina]: { ultima: s.ultima, numeros: [...new Set([...(p[s.rotina]?.ultima === s.ultima ? p[s.rotina]!.numeros : []), ...receberam])] } }), agora);
    }

    for (const s of voltas) {
      const aviso = paradasAvisadas[s.rotina]!;
      for (const numero of aviso.numeros) {
        const final = await reservarEEnviar(db, idAvisoRotina(s.rotina, aviso.ultima, numero, true), numero, textoVoltaRotina(s.rotina, s.ultima), agora, enviar, true);
        if (final?.estado === 'enviado') resultado.voltas++;
      }
      await auditar(db, `Rotina normalizada: ${NOME_ROTINA[s.rotina]} voltou a rodar (última execução ${s.ultima}).`, 'sucesso');
    }
    if (voltas.length) await gravarParadas(db, p => { const n = { ...p }; for (const s of voltas) delete n[s.rotina]; return n; }, agora);
    return resultado;
  } catch (e) {
    console.error('Conferência das rotinas agendadas falhou', e instanceof Error ? e.message : 'erro');
    return resultado;
  }
}

let ultimaConferenciaWebhook = 0;

/**
 * Conferência pelo webhook do WhatsApp: no máximo uma vez a cada 5 min por instância do servidor, sempre depois da
 * resposta (`waitUntil`). Sem `waitUntil` não roda, para não atrasar o recebimento da mensagem.
 */
export async function conferirRotinasPeloWebhook(request: Request, agora = Date.now()): Promise<boolean> {
  if (agora - ultimaConferenciaWebhook < INTERVALO_CONFERENCIA_WEBHOOK_MS) return false;
  const { executarDepoisDeResponder, waitUntilDaRequisicao } = await import('@/lib/atendimento/operacional/segundo-plano');
  if (!waitUntilDaRequisicao(request)) return false;
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
  const agendado = executarDepoisDeResponder(request, () => conferirRotinas(supabaseAdmin, 'webhook'), 'Conferência das rotinas pelo webhook');
  if (agendado) ultimaConferenciaWebhook = agora;
  return agendado;
}

/** Só para testes: zera o intervalo do webhook. */
export function reiniciarIntervaloWebhook() { ultimaConferenciaWebhook = 0; }

export type { RotinaAgendada };
