// Resgate de mensagens que o webhook não gravou: etapa do monitor de 5 min e conferência de uma conversa antes de uma
// resposta atrasada da Anne (15/12/2026; regras em `resgate-mensagens.ts`, registro em
// docs/ANNE_SEM_SILENCIO_2026-12-15.md). Só leitura no UltraMsg; nada é enviado daqui. Nos registros, só contagens.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, Json } from '@/integrations/supabase/types';
import type { AIMode } from '../atendimento';
import type { Conversa, Mensagem } from '../mock-data';
import { credenciaisUltramsg } from './audio-celular.server';
import { registrarAvisoAudio } from './audio-anne';
import { textoErroArquivo } from './arquivo-conversa';
import { decidirEntradaWhatsApp } from './entrada-whatsapp';
import { lerChatWhatsApp } from './exclusao-whatsapp.server';
import { rastrear } from './rastreio';
import {
  aplicarResgate, chatsParaConferir, FOLGA_RESGATE_MS, IDADE_MINIMA_RESGATE_MS, INTERVALO_RESGATE_MS, JANELA_RESGATE_MS,
  LIMITE_MENSAGENS_CHAT, mensagensFaltando, PARADA_MS, type ChatWhatsApp, type MensagemChat,
} from './resgate-mensagens';
import { avisarSemResposta, PREFIXO_AVISO_SEM_RESPOSTA } from './sem-resposta';
import { mesmoNumeroWhatsApp } from './telefone';
import { limitesCicloRobo } from './triagem-mensagem';

type Db = SupabaseClient<Database>;
export type ListarChats = (timeoutMs: number) => Promise<ChatWhatsApp[]>;
export type LerChatResgate = (contato: string, limite: number, timeoutMs: number) => Promise<MensagemChat[]>;

/** Linha própria em `ana_monitoramento`: última leitura da lista de chats e os chats que ainda faltam conferir. */
export const ID_ESTADO_RESGATE = 'resgate-whatsapp';
/** `desde`: a partir de quando este chat ainda não foi conferido. `falhas`: leituras que deram errado com as outras dando certo. */
interface ChatNaFila { numero: string; desde: string; falhas?: number | undefined }
interface EstadoResgate { ultimaLista?: string | undefined; fila?: ChatNaFila[] | undefined }
/** Chat que não abre (as outras leituras funcionando) sai da fila depois disto, com registro. */
const MAXIMO_FALHAS_CHAT = 12;

const SIMULTANEAS = 4;
/** Áudios baixados por conversa neste ciclo (o resto fica com "Tentar de novo" e no celular do escritório). */
const MAXIMO_AUDIOS = 3;

/** Chave mestra no servidor: `WHATSAPP_RESGATE_DESLIGADO=1`. */
export function resgateDesligado(env: Record<string, string | undefined> = process.env): boolean {
  return ['1', 'true'].includes((env['WHATSAPP_RESGATE_DESLIGADO'] ?? '').trim().toLowerCase());
}

/** Chats do WhatsApp do escritório (rota documentada `GET chats`; a mesma da importação). */
export async function listarChatsWhatsApp(timeoutMs: number): Promise<ChatWhatsApp[]> {
  const cred = credenciaisUltramsg();
  if (!cred.instancia || !cred.token) throw new Error('WhatsApp não configurado.');
  const r = await fetch(`https://api.ultramsg.com/${encodeURIComponent(cred.instancia)}/chats?${new URLSearchParams({ token: cred.token })}`, { signal: AbortSignal.timeout(Math.max(1000, timeoutMs)) });
  if (!r.ok) throw new Error(`Leitura dos chats do WhatsApp falhou (HTTP ${r.status}).`);
  const corpo: unknown = await r.json().catch(() => null);
  if (!Array.isArray(corpo)) throw new Error('O WhatsApp não devolveu a lista de chats.');
  return corpo as ChatWhatsApp[];
}

const modoValido = (m: unknown): AIMode => (m === 'Desligada' || m === 'Sugerir' || m === 'Automática' ? m : 'Automática');

/** Modo padrão do escritório dono da conversa (sem leitura, o padrão é o Automático, como no webhook). */
export async function modoPadraoDoDono(db: Db, ownerId: string): Promise<AIMode> {
  try {
    const r = await db.from('office_workspace').select('modo:dados->automations->>modoIA').eq('owner_id', ownerId).maybeSingle();
    return modoValido((r.data as { modo?: unknown } | null)?.modo);
  } catch { return 'Automática'; }
}

/** Números da equipe nunca viram conversa: revisora, responsáveis pelo relatório e quem recebe os avisos do sistema. */
async function numerosDaEquipe(db: Db): Promise<string[]> {
  const { lerConfigEncaminhamento, WHATSAPP_ENCAMINHAMENTO_PADRAO } = await import('./secretaria/encaminhamento-config');
  const { numerosAvisoRotinas } = await import('@/lib/monitoramento/aviso-rotinas');
  const { gestoresEntre } = await import('./gestores.server');
  const r = await db.from('office_workspace').select('owner_id,enc:dados->secretaria->encaminhamento');
  if (r.error) throw new Error('Configuração da equipe indisponível.');
  const linhas = (r.data ?? []) as unknown as { owner_id: string; enc: unknown }[];
  const gestores = (await gestoresEntre(db, linhas.map(w => w.owner_id))) ?? new Set<string>();
  const configurados = linhas.filter(w => gestores.has(w.owner_id)).map(w => lerConfigEncaminhamento(w.enc).whatsapp);
  return [WHATSAPP_ENCAMINHAMENTO_PADRAO, process.env['REVISORA_WHATSAPP'], ...configurados, ...numerosAvisoRotinas(process.env)].filter((n): n is string => !!n);
}

/** Áudio resgatado: guarda o arquivo para a equipe ouvir (a Anne nunca responde áudio); sem arquivo, o motivo fica escrito. */
async function guardarAudios(db: Db, caso: { id: string; owner_id: string }, audios: Mensagem[], chat: readonly MensagemChat[]): Promise<void> {
  const { atualizarConversa } = await import('./ana.server');
  for (const [i, m] of audios.entries()) {
    const url = chat.find(x => x.id === m.idExterno)?.['media' as keyof MensagemChat];
    const salvo = i < MAXIMO_AUDIOS && typeof url === 'string' && /^https:\/\//.test(url)
      ? await import('./audio-recebido.server').then(a => a.guardarAudioRecebido(db, url, caso)).catch(() => undefined) : undefined;
    await atualizarConversa(db, caso.id, c => ({
      ...c, mensagens: c.mensagens.map(x => x.id !== m.id || x.path ? x : salvo
        ? { ...x, path: salvo.path, ...(salvo.duracaoSeg !== undefined ? { duracaoSeg: salvo.duracaoSeg } : {}) }
        : { ...x, erroArquivo: textoErroArquivo({ erro: 'áudio recebido com o sistema fora do ar; ouça no celular do escritório' }) }),
    })).catch(() => undefined);
  }
}

export interface ResgateDaConversa { clientes: number; escritorio: number }

/** Grava numa conversa existente o que o chat tem e ela não, com os avisos da equipe no mesmo salvamento. */
async function gravarResgate(db: Db, caso: { id: string; owner_id: string }, contato: string, chat: readonly MensagemChat[], o: { desde: number; ate: number; agora: Date }): Promise<ResgateDaConversa> {
  const { atualizarConversa } = await import('./ana.server');
  const modo = await modoPadraoDoDono(db, caso.owner_id);
  const limites = limitesCicloRobo(process.env);
  let clientes: Mensagem[] = [], escritorio = 0, avisada = false;
  await atualizarConversa(db, caso.id, c => {
    const r = aplicarResgate(c, chat, contato, o);
    clientes = r.clientes; escritorio = r.escritorio;
    if (!clientes.length) return r.conversa;
    const comAudio = clientes.filter(m => m.tipo === 'audio').reduce((x, m) => registrarAvisoAudio(x, m.id, modo, o.agora), r.conversa);
    const final = avisarSemResposta(comAudio, o.agora, modo, limites);
    avisada = final !== comAudio && (final.avisosEquipe ?? []).some(a => a.id.startsWith(PREFIXO_AVISO_SEM_RESPOSTA) && a.criadoEm === o.agora.toISOString());
    return final;
  });
  for (const m of clientes) rastrear({ etapa: 'resgatada', motivo: 'webhook_nao_gravou', mensagem: m.id, conversa: caso.id, origem: 'monitor', detalhe: { tipo: m.tipo ?? 'texto', atrasoMin: Math.round((o.agora.getTime() - Date.parse(m.dataHora ?? '')) / 60000), equipeRespondeu: escritorio > 0, equipeAvisada: avisada } });
  const audios = clientes.filter(m => m.tipo === 'audio');
  if (audios.length) await guardarAudios(db, caso, audios, chat);
  return { clientes: clientes.length, escritorio };
}

/**
 * Confere uma conversa no WhatsApp antes de a Anne responder com atraso: o cliente pode ter escrito mais, ou a equipe
 * pode ter respondido pelo celular enquanto o sistema não gravava. Leitura que falha: false, e a resposta não sai agora.
 */
export async function conferirConversaNoWhatsApp(db: Db, caso: { id: string; owner_id: string }, contato: string, agora = new Date(), ler: LerChatResgate = lerChatWhatsApp as LerChatResgate): Promise<boolean> {
  try {
    const chat = await ler(contato, LIMITE_MENSAGENS_CHAT, 6000);
    await gravarResgate(db, caso, contato, chat, { desde: agora.getTime() - JANELA_RESGATE_MS, ate: agora.getTime(), agora });
    return true;
  } catch { return false; }
}

export interface OpcoesResgate { limiteMs?: number; listar?: ListarChats; ler?: LerChatResgate; relogio?: () => number; env?: Record<string, string | undefined> }

/**
 * Etapa do monitor. A cada 10 min lê a lista de chats e põe na fila os que se mexeram desde a leitura anterior (na
 * primeira, ou depois de uma parada, até 7 dias). Cada chat da fila é conferido com a conversa; o que não couber no
 * tempo continua no próximo ciclo. Contato novo acima do limite por hora espera na fila, para a Anne ainda atendê-lo.
 */
export async function resgatarMensagensWhatsApp(db: Db, agora = new Date(), o: OpcoesResgate = {}): Promise<Record<string, unknown>> {
  if (resgateDesligado(o.env)) return { desligada: true };
  const relogio = o.relogio ?? Date.now;
  const fim = relogio() + Math.max(2500, (o.limiteMs ?? 9000) - 1500);
  const linha = await db.from('ana_monitoramento').select('estado').eq('id', ID_ESTADO_RESGATE).maybeSingle();
  if (linha.error) throw new Error('Estado do resgate indisponível.');
  const anterior = (linha.data?.estado ?? {}) as unknown as EstadoResgate;
  const t = agora.getTime(), ultima = Date.parse(anterior.ultimaLista ?? '');
  let fila: ChatNaFila[] = anterior.fila ?? [], ultimaLista = anterior.ultimaLista;
  if (!Number.isFinite(ultima) || t - ultima >= INTERVALO_RESGATE_MS - 30000) {
    const desde = Math.max(t - JANELA_RESGATE_MS, Number.isFinite(ultima) ? ultima - FOLGA_RESGATE_MS : 0);
    const lista = chatsParaConferir(await (o.listar ?? listarChatsWhatsApp)(Math.min(6000, fim - relogio())), { desde, depoisDeParada: !Number.isFinite(ultima) || t - ultima > PARADA_MS });
    const naFila = new Set(fila.map(x => x.numero));
    fila = [...fila, ...lista.filter(n => !naFila.has(n)).map(numero => ({ numero, desde: new Date(desde).toISOString() }))];
    ultimaLista = agora.toISOString();
  } else if (!fila.length) return { pulada: 'conferida há menos de 10 min' };
  const [{ donaEntradaWhatsApp, abrirConversaWhatsApp }, { excessoContatosNovos }] = await Promise.all([import('./entrada-whatsapp.server'), import('./limites-whatsapp.server')]);
  const total = fila.length;
  const resumo = { chats: total, conferidos: 0, resgatadas: 0, conversas: 0, novas: 0, respostasCelular: 0, falhas: 0 };
  const salvar = (estado: EstadoResgate) => db.from('ana_monitoramento').upsert({ id: ID_ESTADO_RESGATE, estado: estado as unknown as Json, verificado_em: agora.toISOString() }).then(r => { if (r.error) throw new Error('Estado do resgate não gravado.'); });
  if (!total) { await salvar({ ultimaLista, fila }); return { ...resumo, restantes: 0 }; }
  const [dona, equipe] = await Promise.all([donaEntradaWhatsApp(db), numerosDaEquipe(db)]);
  if (dona.falha) throw new Error(dona.motivo ?? 'Configuração de entrada indisponível.');
  const ler = o.ler ?? (lerChatWhatsApp as LerChatResgate);
  const esperando: ChatNaFila[] = [];
  let limiteAtingido = false, proxima = 0;

  const lerContato = async (numero: string) => {
    const r = await db.from('atendimento_contatos_teste').select('id,conversa_id,contato_externo,status').eq('canal', 'ultramsg').like('contato_externo', `%${numero.slice(-8)}`);
    if (r.error) throw new Error('Contatos indisponíveis.');
    return (r.data ?? []).find(c => mesmoNumeroWhatsApp(c.contato_externo, numero));
  };
  // Abertura de conversa nova é uma de cada vez: o limite por hora é contado no banco antes de cada uma.
  let vez: Promise<unknown> = Promise.resolve();
  const emSerie = <T>(f: () => Promise<T>): Promise<T> => { const p = vez.then(f, f); vez = p.catch(() => undefined); return p; };

  const conferir = async ({ numero, desde }: ChatNaFila): Promise<'ok' | 'esperar'> => {
    const janela = { desde: Date.parse(desde), ate: t - IDADE_MINIMA_RESGATE_MS, agora };
    if (equipe.some(n => mesmoNumeroWhatsApp(n, numero))) return 'ok';
    let contato = await lerContato(numero);
    const decisao = decidirEntradaWhatsApp(contato, !!dona.ownerId);
    if (decisao === 'bloqueado' || decisao === 'ignorar') return 'ok';
    const chat = await ler(numero, LIMITE_MENSAGENS_CHAT, Math.max(1000, Math.min(6000, fim - relogio())));
    const lerCaso = async (id: string) => {
      const r = await db.from('casos').select('id,owner_id,dados').eq('id', id).maybeSingle();
      if (r.error) throw new Error('Conversa indisponível.');
      return r.data ?? undefined;
    };
    let caso = contato?.conversa_id ? await lerCaso(contato.conversa_id) : undefined;
    const faltando = mensagensFaltando(chat, caso?.dados as unknown as Conversa | undefined, janela);
    if (!faltando.mensagens.length) return 'ok';
    if (decisao !== 'atender') {
      if (!faltando.mensagens.some(m => m.fromMe !== true)) return 'ok';
      const aberta = await emSerie(async () => {
        if (decisao === 'criar' && (limiteAtingido || (limiteAtingido = !!(await excessoContatosNovos(db, agora))))) return false;
        await abrirConversaWhatsApp(db, dona.ownerId ?? '', numero, undefined, contato, !!dona.ownerId);
        return true;
      });
      if (!aberta) return 'esperar';
      resumo.novas++;
      contato = await lerContato(numero);
      caso = contato?.conversa_id ? await lerCaso(contato.conversa_id) : undefined;
    }
    // Contato ligado a uma conversa que não existe mais: nada a gravar (o webhook responde o mesmo).
    if (!caso || !contato) { console.warn(JSON.stringify({ evento: 'resgate_sem_conversa' })); return 'ok'; }
    const r = await gravarResgate(db, { id: caso.id, owner_id: caso.owner_id }, contato.contato_externo, chat, janela);
    if (r.clientes || r.escritorio) { resumo.conversas++; resumo.resgatadas += r.clientes; resumo.respostasCelular += r.escritorio; }
    return 'ok';
  };
  const falharam: ChatNaFila[] = [];
  const trabalhar = async () => {
    while (proxima < fila.length && fim - relogio() >= 1000) {
      const item = fila[proxima++]!;
      try {
        if (await conferir(item) === 'esperar') esperando.push(item); else resumo.conferidos++;
      } catch { resumo.falhas++; falharam.push(item); }
    }
  };
  await Promise.all(Array.from({ length: Math.min(SIMULTANEAS, total) }, trabalhar));
  // Chat que falhou volta para o fim da fila. A falha só conta quando outras leituras deram certo: com o UltraMsg ou o
  // banco fora do ar, ninguém sai da fila.
  const deNovo = falharam.map(x => (resumo.conferidos ? { ...x, falhas: (x.falhas ?? 0) + 1 } : x));
  const desistidos = deNovo.filter(x => (x.falhas ?? 0) >= MAXIMO_FALHAS_CHAT).length;
  if (desistidos) console.warn(JSON.stringify({ evento: 'resgate_chat_sem_leitura', chats: desistidos }));
  const restantes = [...fila.slice(proxima), ...esperando, ...deNovo.filter(x => (x.falhas ?? 0) < MAXIMO_FALHAS_CHAT)];
  await salvar({ ultimaLista, fila: restantes });
  if (resumo.resgatadas || resumo.respostasCelular) {
    await db.rpc('registrar_audit_log', { p_ator: 'canal', p_perfil: 'whatsapp', p_acao: 'mensagemResgatada', p_resumo: `Mensagens que o sistema não tinha gravado, buscadas no WhatsApp: ${resumo.resgatadas} de cliente${resumo.respostasCelular ? ` e ${resumo.respostasCelular} resposta(s) pelo celular do escritório` : ''}, em ${resumo.conversas} conversa(s)`, p_status: 'sucesso' }).then(() => undefined, () => undefined);
  }
  if (resumo.falhas && !resumo.conferidos) throw new Error('Leitura dos chats do WhatsApp indisponível; nada foi alterado.');
  return { ...resumo, restantes: restantes.length, ...(limiteAtingido ? { limiteContatosNovos: true } : {}) };
}
