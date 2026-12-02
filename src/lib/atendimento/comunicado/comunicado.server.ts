import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, Json } from '@/integrations/supabase/types';
import type { ResultadoEnvio } from '../canais/tipos';
import { classificarFalha } from '../operacional/tarefas';
import { conferirNaLista } from '../operacional/provedor';
import { chaveTelefone } from '../telefone';
import {
  aplicarPasso, chaveEnvio, dentroDaJanela, enviosPermitidos, historicoTemComunicado, ID_LINHA_CAMPANHA, MAX_CONFERENCIAS,
  MAX_FALHAS_LEITURA, MAX_PASSOS_POR_EXECUCAO, MAX_TENTATIVAS, proximoTrabalho, RESERVA_VENCIDA_MS, STATUS_ENVIO_FINAIS,
  TEXTO_COMUNICADO, type Campanha, type EnvioContato, type Proximo, type ResultadoPasso, type StatusEnvio,
} from './comunicado';

type Db = SupabaseClient<Database>;

/**
 * Envio do comunicado de segurança, uma parte da camada operacional crítica (job de 1 min e monitor de 5 min, com a
 * trava da camada: nunca duas execuções ao mesmo tempo). Cada execução trata poucos contatos, no ritmo escolhido, só
 * entre 8h e 20h de São Paulo, e para se o WhatsApp estiver desligado no Manager ou desconectado.
 *
 * Por contato: 1) lê o histórico da conversa no UltraMsg (já recebeu? fica de fora); 2) reserva numa linha própria
 * (`comunicado-envio:*`, chave primária: quem já tem linha nunca é enviado de novo); 3) envia; 4) grava o resultado.
 * Sem resposta do provedor, só volta a enviar se a lista do UltraMsg e o histórico provarem que não saiu.
 */

export interface PortasComunicado {
  historico(numero: string): Promise<{ ok: true; corpo: unknown } | { ok: false; erro: string; semConversa?: boolean }>;
  enviar(numero: string, texto: string, referencia: string): Promise<ResultadoEnvio>;
  listaProvedor(): Promise<{ ok: true; corpo: unknown } | { ok: false; erro: string }>;
}

export function portasUltramsg(): PortasComunicado {
  return {
    historico: async n => (await import('../canais/ultramsg')).lerHistoricoChatUltramsg(n),
    enviar: async (n, t, ref) => (await import('../canais/ultramsg')).enviarTextoComunicado(n, t, ref),
    listaProvedor: async () => (await import('../canais/ultramsg')).lerMensagensRecentesUltramsg(),
  };
}

const json = (v: unknown) => JSON.parse(JSON.stringify(v)) as Json;

export async function lerCampanha(db: Db): Promise<Campanha | undefined> {
  const r = await db.from('ana_monitoramento').select('estado').eq('id', ID_LINHA_CAMPANHA).maybeSingle();
  if (r.error) throw new Error('Registro do comunicado indisponível.');
  const c = r.data?.estado as unknown as Campanha | undefined;
  return c && typeof c === 'object' && Array.isArray(c.fila) ? c : undefined;
}

/** Troca condicional pela versão lida: quem perdeu relê (nunca sobrescreve uma pausa ou um avanço de outra execução). */
export async function salvarCampanha(db: Db, anterior: Campanha | undefined, nova: Campanha): Promise<boolean> {
  if (!anterior) {
    const ins = await db.from('ana_monitoramento').insert({ id: ID_LINHA_CAMPANHA, estado: json(nova), verificado_em: nova.atualizadaEm });
    return !ins.error;
  }
  if (nova.versao !== anterior.versao + 1) throw new Error('Versão do comunicado inconsistente.');
  const r = await db.from('ana_monitoramento').update({ estado: json(nova), verificado_em: nova.atualizadaEm })
    .eq('id', ID_LINHA_CAMPANHA).eq('estado->>versao', String(anterior.versao)).select('id');
  return !r.error && !!r.data?.length;
}

async function lerEnvio(db: Db, numero: string): Promise<EnvioContato | undefined> {
  const id = chaveEnvio(numero);
  const r = await db.from('ana_monitoramento').select('estado').eq('id', id).maybeSingle();
  if (r.error) throw new Error('Registro do comunicado indisponível.');
  const e = r.data?.estado as unknown as EnvioContato | undefined;
  return e && typeof e === 'object' && e.id === id ? e : undefined;
}

async function criarEnvio(db: Db, e: EnvioContato): Promise<boolean> {
  const r = await db.from('ana_monitoramento').insert({ id: e.id, estado: json(e), verificado_em: e.atualizadoEm });
  return !r.error;
}

async function trocarEnvio(db: Db, anterior: EnvioContato, status: StatusEnvio, agora: Date, patch: Partial<EnvioContato> = {}): Promise<EnvioContato | undefined> {
  const nova: EnvioContato = { ...anterior, ...patch, status, versao: anterior.versao + 1, atualizadoEm: agora.toISOString() };
  const r = await db.from('ana_monitoramento').update({ estado: json(nova), verificado_em: nova.atualizadoEm })
    .eq('id', anterior.id).eq('estado->>versao', String(anterior.versao)).select('id');
  return !r.error && r.data?.length ? nova : undefined;
}

/**
 * Registro final sem envio (já tinha recebido, histórico ilegível): cria a linha ou troca uma retentativa. Se o
 * histórico mostra o comunicado e a linha é um envio nosso que caiu no meio (reservado/incerta), ele é dado como
 * enviado (`era_nosso`).
 */
async function registrarSemEnvio(db: Db, numero: string, status: 'ja_tinha' | 'nao_conferido', agora: Date): Promise<'gravado' | 'era_nosso' | 'ja_tratado'> {
  const em = agora.toISOString();
  if (await criarEnvio(db, { id: chaveEnvio(numero), status, versao: 0, tentativas: 0, conferencias: 0, atualizadoEm: em })) return 'gravado';
  const atual = await lerEnvio(db, numero);
  if (atual?.status === 'retentar' && (await trocarEnvio(db, atual, status, agora))) return 'gravado';
  if (status === 'ja_tinha' && (atual?.status === 'reservado' || atual?.status === 'incerta') && (await trocarEnvio(db, atual, 'enviada', agora, { enviadoEm: em }))) return 'era_nosso';
  return 'ja_tratado';
}

type Reserva = { tipo: 'reservado'; envio: EnvioContato } | { tipo: 'ja_tratado' } | { tipo: 'reserva_vencida' } | { tipo: 'ocupado' };

/** Reserva o envio a um contato: linha nova, ou retentativa confirmada (troca condicional). Nunca reserva duas vezes. */
async function reservar(db: Db, numero: string, agora: Date): Promise<Reserva> {
  const em = agora.toISOString();
  const nova: EnvioContato = { id: chaveEnvio(numero), status: 'reservado', versao: 0, tentativas: 1, conferencias: 0, reservadoEm: em, atualizadoEm: em };
  if (await criarEnvio(db, nova)) return { tipo: 'reservado', envio: nova };
  const atual = await lerEnvio(db, numero);
  if (!atual) return { tipo: 'ocupado' };
  if (atual.status === 'retentar') {
    if (atual.tentativas >= MAX_TENTATIVAS) return { tipo: 'ja_tratado' };
    const r = await trocarEnvio(db, atual, 'reservado', agora, { tentativas: atual.tentativas + 1, reservadoEm: em, erro: undefined });
    return r ? { tipo: 'reservado', envio: r } : { tipo: 'ocupado' };
  }
  if (atual.status === 'reservado') {
    // Outra execução reservou e caiu antes de gravar o resultado: vira conferência (nunca reenvio às cegas).
    const desde = Date.parse(atual.reservadoEm ?? atual.atualizadoEm);
    if (agora.getTime() - desde < RESERVA_VENCIDA_MS) return { tipo: 'ocupado' };
    await trocarEnvio(db, atual, 'incerta', agora, { erro: 'execução interrompida durante o envio' });
    return { tipo: 'reserva_vencida' };
  }
  if (atual.status === 'incerta') return { tipo: 'reserva_vencida' };
  return { tipo: 'ja_tratado' };
}

const soAgenda = (c: Campanha, n: string) => c.destinos.find(d => d.n === n)?.o === 'a';

/** Novo envio ou retentativa: histórico, reserva, envio, resultado. `undefined` = parar esta execução sem mudar nada. */
async function passoEnvio(db: Db, c: Campanha, n: string, agora: Date, portas: PortasComunicado): Promise<ResultadoPasso | undefined> {
  const h = await portas.historico(n);
  if (h.ok && historicoTemComunicado(h.corpo)) {
    const r = await registrarSemEnvio(db, n, 'ja_tinha', agora);
    return r === 'gravado' ? { tipo: 'ja_tinha' } : r === 'era_nosso' ? { tipo: 'enviada', enviou: false } : { tipo: 'ja_tratado' };
  }
  if (!h.ok && !(h.semConversa && soAgenda(c, n))) {
    const desistir = (c.falhasLeitura[chaveTelefone(n)] ?? 0) + 1 >= MAX_FALHAS_LEITURA;
    if (desistir) await registrarSemEnvio(db, n, 'nao_conferido', agora);
    return { tipo: 'leitura_falhou', desistir };
  }
  const reserva = await reservar(db, n, agora);
  if (reserva.tipo === 'ocupado') return undefined;
  if (reserva.tipo !== 'reservado') return { tipo: reserva.tipo };
  const envio = reserva.envio;
  const r = await portas.enviar(n, TEXTO_COMUNICADO, envio.id);
  if (r.ok) {
    await trocarEnvio(db, envio, 'enviada', agora, { enviadoEm: agora.toISOString(), ...(r.idExterno ? { idExterno: r.idExterno } : {}) });
    return { tipo: 'enviada', enviou: true };
  }
  const erro = (r.erro ?? 'Envio recusado.').slice(0, 160);
  const falha = classificarFalha(r);
  if (falha === 'ambigua') {
    await trocarEnvio(db, envio, 'incerta', agora, { erro });
    return { tipo: 'incerta', enviou: true };
  }
  if (falha === 'temporaria' && envio.tentativas < MAX_TENTATIVAS) {
    await trocarEnvio(db, envio, 'retentar', agora, { erro });
    return { tipo: 'retentar', enviou: true, erro };
  }
  await trocarEnvio(db, envio, 'falhou', agora, { erro });
  return { tipo: 'falhou', enviou: true, erro };
}

/** Conferência de um envio incerto: lista do provedor (referência do contato) e histórico da conversa. */
async function passoConferencia(db: Db, n: string, agora: Date, portas: PortasComunicado): Promise<ResultadoPasso | undefined> {
  const envio = await lerEnvio(db, n);
  // Sem linha: a reserva nunca aconteceu, então nada saiu (a linha é gravada antes do envio).
  if (!envio) return { tipo: 'conferida', achou: false, retentar: true };
  if (STATUS_ENVIO_FINAIS.includes(envio.status)) return envio.status === 'enviada' ? { tipo: 'conferida', achou: true, retentar: false } : { tipo: 'nao_confirmada' };
  if (envio.status === 'retentar') return { tipo: 'conferida', achou: false, retentar: true };
  const desde = Date.parse(envio.reservadoEm ?? envio.atualizadoEm);
  if (envio.status === 'reservado' && agora.getTime() - desde < RESERVA_VENCIDA_MS) return undefined;
  const conferencias = envio.conferencias + 1;
  const lista = await portas.listaProvedor();
  const naLista = lista.ok ? conferirNaLista(lista.corpo, { numero: n, texto: TEXTO_COMUNICADO, desdeMs: desde, referencia: envio.id }) : { estado: 'indeterminado' as const, motivo: lista.erro };
  if (naLista.estado === 'encontrada') {
    await trocarEnvio(db, envio, 'enviada', agora, { conferencias, enviadoEm: agora.toISOString(), ...(naLista.idExterno ? { idExterno: naLista.idExterno } : {}) });
    return { tipo: 'conferida', achou: true, retentar: false };
  }
  const h = await portas.historico(n);
  if (h.ok && historicoTemComunicado(h.corpo)) {
    await trocarEnvio(db, envio, 'enviada', agora, { conferencias, enviadoEm: agora.toISOString() });
    return { tipo: 'conferida', achou: true, retentar: false };
  }
  if (naLista.estado === 'ausente' && h.ok) {
    // O provedor e a conversa confirmam que não saiu: pode tentar de novo, dentro do limite.
    if (envio.tentativas < MAX_TENTATIVAS) { await trocarEnvio(db, envio, 'retentar', agora, { conferencias }); return { tipo: 'conferida', achou: false, retentar: true }; }
    await trocarEnvio(db, envio, 'falhou', agora, { conferencias, erro: 'não saiu; tentativas esgotadas' });
    return { tipo: 'conferida', achou: false, retentar: false };
  }
  if (conferencias >= MAX_CONFERENCIAS) {
    await trocarEnvio(db, envio, 'nao_confirmada', agora, { conferencias });
    return { tipo: 'nao_confirmada' };
  }
  await trocarEnvio(db, envio, envio.status === 'reservado' ? 'incerta' : envio.status, agora, { conferencias });
  return { tipo: 'leitura_falhou', desistir: false };
}

export interface OpcoesExecucao {
  portas?: PortasComunicado;
  /** WhatsApp ligado no Manager (canal ativo = ultramsg). */
  canalAtivo?: boolean;
  /** Último estado conhecido da instância (camada operacional). */
  whatsappDesconectado?: boolean;
  /** Tempo máximo desta parte (a chamada do agendador é cortada em poucos segundos). */
  limiteMs?: number;
  relogio?: () => number;
}

/** Uma execução: trata até MAX_PASSOS contatos e até `enviosPermitidos` envios. Devolve só contagens (sem telefone). */
export async function executarComunicado(db: Db, agora: Date, o: OpcoesExecucao = {}): Promise<Record<string, unknown>> {
  let c = await lerCampanha(db);
  if (!c) return { pulado: 'nenhum comunicado' };
  if (c.status !== 'ativa') return { pulado: c.status };
  if (!dentroDaJanela(agora)) return { pulado: 'fora do horário (8h–20h)' };
  if (o.canalAtivo === false) return { pulado: 'WhatsApp desligado no Manager' };
  if (o.whatsappDesconectado) return { pulado: 'WhatsApp desconectado' };
  const portas = o.portas ?? portasUltramsg();
  const relogio = o.relogio ?? (() => Date.now());
  const inicio = relogio();
  const limite = o.limiteMs ?? 5000;
  const permitidos = enviosPermitidos(c, agora);
  let enviados = 0, passos = 0;
  const resumo: Record<string, number> = {};
  // Cada contato no máximo uma vez por execução (uma conferência sem resposta espera a próxima execução).
  const vistos = new Set<string>();
  while (passos < MAX_PASSOS_POR_EXECUCAO && relogio() - inicio < limite) {
    const prox: Proximo = proximoTrabalho(c, agora);
    if (prox.tipo === 'aguardar' || prox.tipo === 'fim') break;
    if (prox.tipo !== 'conferir' && enviados >= permitidos) break;
    if (vistos.has(prox.n)) break;
    vistos.add(prox.n);
    passos++;
    const r = prox.tipo === 'conferir' ? await passoConferencia(db, prox.n, agora, portas) : await passoEnvio(db, c, prox.n, agora, portas);
    if (!r) break;
    if ('enviou' in r && r.enviou) enviados++;
    resumo[r.tipo] = (resumo[r.tipo] ?? 0) + 1;
    // Grava o avanço com troca condicional; se a equipe pausou no meio, relê e aplica sobre a versão nova.
    let gravou = false;
    for (let t = 0; t < 3 && !gravou; t++) {
      const nova = aplicarPasso(c, prox.tipo, prox.n, r, agora);
      gravou = await salvarCampanha(db, c, nova);
      if (gravou) c = nova;
      else { const fresca = await lerCampanha(db); if (!fresca) throw new Error('Comunicado sumiu do registro.'); c = fresca; }
    }
    if (!gravou) throw new Error('Não foi possível gravar o avanço do comunicado.');
    if (c.status !== 'ativa' || r.tipo === 'retentar') break;
  }
  return { ...resumo, enviados, restantes: Math.max(0, c.fila.length - c.cursor) + c.retentar.length + c.conferir.length, status: c.status };
}
