// Arquivo do cliente recebido pelo WhatsApp (documento, foto, vídeo): baixa do link do provedor e guarda o original no
// armazenamento privado do caso. Usado pelo webhook na chegada e por "Tentar de novo" na conversa (08/12/2026,
// docs/ARQUIVOS_RECEBIDOS_2026-12-08.md). A cópia ao Drive vem depois, por `sincronizarArquivosDrive`. Nada de nome de
// arquivo, conteúdo ou telefone vai para log.
import { numeroWhatsApp } from './canais/ultramsg';
import { extensaoParaGuardar, LIMITE_ARQUIVO_BYTES, tipoParaGuardar } from './arquivos-drive';
import { caminhoArquivoCaso, nomeDeExibicao } from '../nome-arquivo';

type MidiaBaixada = { bytes: Uint8Array; informado: string } | { erro: string; passageiro: boolean; final?: boolean };

async function baixarUmaVez(url: string): Promise<MidiaBaixada> {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(20000) });
    if (!r.ok || !r.body) return { erro: 'o WhatsApp não entregou o arquivo', passageiro: r.status >= 500 || r.status === 429 };
    const reader = r.body.getReader(); const partes: Uint8Array[] = []; let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > LIMITE_ARQUIVO_BYTES) { await reader.cancel(); return { erro: 'arquivo acima de 16 MB', passageiro: false, final: true }; }
      partes.push(value);
    }
    const bytes = new Uint8Array(total); let o = 0; for (const p of partes) { bytes.set(p, o); o += p.length; }
    return { bytes, informado: r.headers.get('content-type') ?? '' };
  } catch { return { erro: 'falha de rede ao baixar o arquivo', passageiro: true }; }
}

/** Motivo da recusa do armazenamento, sem repetir a mensagem dele (que traz o caminho, com o nome do arquivo). */
export function motivoRecusaArmazenamento(e: unknown): 'nome' | 'tipo' | 'tamanho' | 'outro' {
  const x = (e ?? {}) as { message?: unknown; status?: unknown; statusCode?: unknown };
  const msg = typeof x.message === 'string' ? x.message : '';
  const status = Number(x.status ?? x.statusCode);
  if (/invalid key/i.test(msg)) return 'nome';
  if (/mime|content.?type/i.test(msg) || status === 415) return 'tipo';
  if (/size|too large/i.test(msg) || status === 413) return 'tamanho';
  return 'outro';
}

const TEXTO_RECUSA = {
  nome: 'o armazenamento recusou o nome do arquivo',
  tipo: 'o armazenamento do sistema não aceita este tipo de arquivo; é preciso liberar o tipo no armazenamento',
  tamanho: 'arquivo maior que o limite do armazenamento do sistema',
  outro: 'o armazenamento recusou o arquivo',
} as const;

export type ArquivoGuardado = { nome: string; path: string; mime: string; bytes: number };
/** `final`: outra tentativa não resolve (programa, acima de 16 MB). */
export type FalhaArquivo = { erro: string; final?: boolean | undefined };

interface Admin {
  storage: { from(bucket: string): { upload(path: string, bytes: Uint8Array, o: { upsert: boolean; contentType: string }): PromiseLike<{ error: unknown }> } };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- cliente do Supabase com o acesso do servidor (tipo solto, como no webhook)
  from(tabela: string): any;
}

type RegistroArquivo = { nome?: unknown; path?: unknown; mime?: unknown; hash?: unknown };

/**
 * Mesmo conteúdo já guardado neste caso (Documentos): a chegada guardou o arquivo e caiu antes de ligá-lo à mensagem.
 * A nova busca reaproveita esse original em vez de criar outra cópia em Documentos. Falha de leitura: nada reaproveitado.
 */
async function guardadoComMesmoConteudo(admin: Admin, caso: { id: string; owner_id: string }, hash: string): Promise<{ nome: string; path: string; mime?: string | undefined } | undefined> {
  try {
    const ws = await admin.from('office_workspace').select('dados').eq('owner_id', caso.owner_id).maybeSingle();
    const arquivos = (ws?.data?.dados as { casos?: Record<string, { arquivos?: RegistroArquivo[] }> } | undefined)?.casos?.[caso.id]?.arquivos ?? [];
    const a = arquivos.find(x => x.hash === hash && typeof x.path === 'string' && typeof x.nome === 'string');
    return a ? { nome: a.nome as string, path: a.path as string, mime: typeof a.mime === 'string' ? a.mime : undefined } : undefined;
  } catch { return undefined; }
}

/**
 * Baixa a mídia (até 16 MB, qualquer formato menos programa) e guarda o original no caso, com o nome original para a
 * tela e um caminho só com caracteres que o armazenamento aceita. Também registra o arquivo na área de trabalho do
 * dono (Documentos). Devolve o motivo quando não guarda; a equipe vê na mensagem.
 * `reaproveitar` (buscas depois da chegada, 14/12/2026): se o caso já tem um arquivo com o mesmo conteúdo, devolve esse.
 */
export async function guardarArquivoRecebido(admin: Admin, url: string, nomeOriginal: string | undefined, tipo: string, caso: { id: string; owner_id: string }, o: { reaproveitar?: boolean } = {}): Promise<ArquivoGuardado | FalhaArquivo> {
  try {
    if (!/^https:\/\//.test(url)) return { erro: 'link do arquivo inválido' };
    let baixada = await baixarUmaVez(url);
    if ('erro' in baixada && baixada.passageiro) { await new Promise(r => setTimeout(r, 800)); baixada = await baixarUmaVez(url); }
    if ('erro' in baixada) return { erro: baixada.erro, final: baixada.final };
    const { bytes } = baixada; const total = bytes.length;
    if (!total) return { erro: 'o arquivo chegou vazio' };
    const mime = tipoParaGuardar(bytes, baixada.informado, nomeOriginal);
    if (!mime) return { erro: 'programa de computador, não guardado por segurança', final: true };
    const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>)), b => b.toString(16).padStart(2, '0')).join('');
    if (o.reaproveitar) {
      const existente = await guardadoComMesmoConteudo(admin, caso, hash);
      if (existente) {
        console.log(JSON.stringify({ evento: 'arquivo_recebido', fase: 'reaproveitado', mime }));
        return { nome: existente.nome, path: existente.path, mime: existente.mime ?? mime, bytes: total };
      }
    }
    const nome = nomeDeExibicao(nomeOriginal, `${tipo}_${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.${extensaoParaGuardar(mime, nomeOriginal)}`);
    const path = caminhoArquivoCaso(caso.owner_id, caso.id, nome);
    const up = await admin.storage.from('case-documents').upload(path, bytes, { upsert: false, contentType: mime });
    if (up.error) {
      const motivo = motivoRecusaArmazenamento(up.error);
      const st = (up.error as { status?: unknown; statusCode?: unknown }).status ?? (up.error as { statusCode?: unknown }).statusCode;
      console.log(JSON.stringify({ evento: 'arquivo_recebido', fase: 'nao_guardado', motivo, status: typeof st === 'number' || typeof st === 'string' ? st : undefined, mime }));
      return { erro: TEXTO_RECUSA[motivo] };
    }
    // Gravação condicional (mesma versão lida): sem ela, uma alteração da área de trabalho feita ao mesmo tempo
    // (pausa da IA, configurações, outro anexo) era apagada por esta cópia antiga.
    const arquivo = { id: crypto.randomUUID(), nome, path, hash, mime, bytes: total, revisado: false, contrato: false };
    for (let tentativa = 0; tentativa < 6; tentativa++) {
      // Várias fotos chegando juntas gravam a mesma área de trabalho: depois de um conflito, espera um pouco (sorteado)
      // antes de reler, para não perder o registro em Documentos (14/12/2026).
      if (tentativa) await new Promise(r => setTimeout(r, 150 + Math.random() * 450));
      const ws = await admin.from('office_workspace').select('dados,updated_at').eq('owner_id', caso.owner_id).maybeSingle();
      if (ws.error || !ws.data?.dados) break;
      const dados = ws.data.dados as { casos?: Record<string, { arquivos?: unknown[] }> };
      const casos = { ...(dados.casos ?? {}) }; const atual = casos[caso.id] ?? {};
      casos[caso.id] = { ...atual, arquivos: [...(atual.arquivos ?? []), arquivo] };
      const w = await admin.from('office_workspace').update({ dados: { ...dados, casos }, updated_at: new Date().toISOString() }).eq('owner_id', caso.owner_id).eq('updated_at', ws.data.updated_at).select('owner_id');
      if (w.error || w.data?.length) break;
    }
    return { nome, path, mime, bytes: total };
  } catch { return { erro: 'falha ao guardar o arquivo' }; }
}

/** Texto gravado na mensagem quando o arquivo não foi guardado (regra em `arquivo-conversa.ts`). */
export { textoErroArquivo } from './arquivo-conversa';

export type MensagemChat = { id?: unknown; fromMe?: unknown; media?: unknown; filename?: unknown; type?: unknown };
export type MidiaDoChat = { tipo?: string | undefined; url?: string | undefined; nome?: string | undefined };

/** Últimas mensagens do chat do próprio contato (`/chats/messages`, só leitura; nada é enviado). */
export async function lerMensagensDoChat(contato: string, cred: { instancia: string; token: string }, o: { limite?: number; timeoutMs?: number } = {}): Promise<MensagemChat[]> {
  if (!cred.instancia || !cred.token) throw new Error('WhatsApp não configurado. Nada foi alterado.');
  const r = await fetch(`https://api.ultramsg.com/${encodeURIComponent(cred.instancia)}/chats/messages?${new URLSearchParams({ token: cred.token, chatId: `${numeroWhatsApp(contato)}@c.us`, limit: String(o.limite ?? 300) })}`, { signal: AbortSignal.timeout(o.timeoutMs ?? 15000) });
  if (!r.ok) throw new Error(`Não foi possível ler a conversa no WhatsApp (HTTP ${r.status}). Tente de novo em alguns minutos.`);
  const rows: unknown = await r.json().catch(() => null);
  if (!Array.isArray(rows)) throw new Error('O WhatsApp não devolveu a conversa. Tente de novo em alguns minutos.');
  return rows as MensagemChat[];
}

/**
 * A mensagem pelo id exato e por quem mandou, entre as lidas do chat: do cliente (`fromMe` diferente de true) ou do
 * escritório (`fromMe` true, 10/12/2026). Tipo, link e nome do arquivo quando o WhatsApp manda; undefined sem ela.
 */
export function midiaDaMensagem(rows: readonly MensagemChat[], idExterno: string, de: 'cliente' | 'escritorio' = 'cliente'): MidiaDoChat | undefined {
  const m = rows.find(x => x.id === idExterno && (de === 'escritorio' ? x.fromMe === true : x.fromMe !== true));
  if (!m) return undefined;
  return {
    tipo: typeof m.type === 'string' && m.type ? m.type : undefined,
    url: typeof m.media === 'string' && /^https:\/\//.test(m.media) ? m.media : undefined,
    nome: typeof m.filename === 'string' && m.filename ? m.filename : undefined,
  };
}

/**
 * Mensagem lida de novo no chat do próprio contato (`/chats/messages`, só leitura), pelo id exato e por quem mandou.
 * Devolve o tipo e o link do arquivo quando o WhatsApp manda; undefined quando a mensagem não volta mais.
 */
export async function mensagemNoWhatsApp(idExterno: string, contato: string, cred: { instancia: string; token: string }, de: 'cliente' | 'escritorio' = 'cliente'): Promise<MidiaDoChat | undefined> {
  return midiaDaMensagem(await lerMensagensDoChat(contato, cred), idExterno, de);
}

/**
 * Link do arquivo de uma mensagem recebida, lido de novo no chat do próprio contato (`/chats/messages`), só pelo id
 * exato da mensagem. Undefined quando o WhatsApp não devolve mais a mensagem ou o link.
 */
export async function midiaNoWhatsApp(idExterno: string, contato: string, cred: { instancia: string; token: string }): Promise<{ url: string; nome?: string | undefined } | undefined> {
  const m = await mensagemNoWhatsApp(idExterno, contato, cred, 'cliente');
  return m?.url ? { url: m.url, nome: m.nome } : undefined;
}
