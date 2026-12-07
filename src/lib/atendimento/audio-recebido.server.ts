// Áudio recebido pelo webhook do WhatsApp (07/12/2026). O UltraMsg não documenta por quanto tempo o link `media` do
// webhook continua valendo, então o servidor baixa o arquivo na chegada e guarda o original no armazenamento privado do
// caso. A equipe ouve no Atendimento por URL assinada de curta duração (audio.functions.ts). Nada de conteúdo ou
// telefone vai para log; a Anne continua sem receber áudio (processarAna retorna antes, regra de AGENTS.md).
import { BUCKET_AUDIO } from './audio';
import { LIMITE_AUDIO_BYTES, lerOggOpus, tipoDeAudio } from './ogg-opus';

/** Tipos aceitos quando o provedor informa o tipo e os bytes não bastam para reconhecer. */
const AUDIO = ['audio/ogg', 'audio/mpeg', 'audio/mp4', 'audio/aac', 'audio/amr', 'audio/webm', 'audio/wav', 'audio/x-wav'];
const EXTENSAO: Record<string, string> = { 'audio/ogg': 'ogg', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'audio/aac': 'aac', 'audio/amr': 'amr', 'audio/webm': 'webm', 'audio/wav': 'wav', 'audio/x-wav': 'wav' };

interface ArmazenamentoAdmin {
  storage: { from(bucket: string): { upload(path: string, bytes: Uint8Array, opcoes: { upsert: boolean; contentType: string }): PromiseLike<{ error: unknown }> } };
}

type Baixado = { bytes: Uint8Array; mime: string } | { erro: 'link' | 'http' | 'tipo' | 'grande' | 'rede'; passageiro: boolean };

async function baixarUmaVez(url: string, prazoMs: number): Promise<Baixado> {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(prazoMs) });
    if (!r.ok || !r.body) return { erro: 'http', passageiro: r.status >= 500 || r.status === 429 };
    const reader = r.body.getReader();
    const partes: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > LIMITE_AUDIO_BYTES) { await reader.cancel(); return { erro: 'grande', passageiro: false }; }
      partes.push(value);
    }
    const bytes = new Uint8Array(total);
    let o = 0;
    for (const p of partes) { bytes.set(p, o); o += p.length; }
    const informado = ((r.headers.get('content-type') ?? '').split(';')[0] ?? '').trim().toLowerCase();
    // Os bytes decidem; o cabeçalho só vale quando é de áudio e os bytes não são reconhecidos.
    const mime = tipoDeAudio(bytes) ?? (AUDIO.includes(informado) ? informado.replace('x-wav', 'wav') : undefined);
    return mime ? { bytes, mime } : { erro: 'tipo', passageiro: false };
  } catch {
    return { erro: 'rede', passageiro: true };
  }
}

/** Baixa o áudio do link do provedor (HTTPS, até 16 MB); uma nova tentativa só em falha passageira (rede, 5xx, 429). */
export async function baixarAudio(url: string, o: { tentativas?: number; esperaMs?: number; prazoMs?: number } = {}): Promise<Baixado> {
  if (!/^https:\/\//.test(url)) return { erro: 'link', passageiro: false };
  const tentativas = o.tentativas ?? 2;
  let ultimo: Baixado = { erro: 'rede', passageiro: true };
  for (let i = 0; i < tentativas; i++) {
    if (i) await new Promise((r) => setTimeout(r, o.esperaMs ?? 800));
    ultimo = await baixarUmaVez(url, o.prazoMs ?? 20000);
    if ('bytes' in ultimo || !ultimo.passageiro) return ultimo;
  }
  return ultimo;
}

export type AudioGuardado = { path: string; mime: string; bytes: number; duracaoSeg?: number | undefined };

/**
 * Guarda o original no bucket privado do caso (pasta do dono/conversa). Não entra em Documentos, no Drive nem na
 * Anne. A duração é lida do próprio arquivo quando ele é OGG/Opus (nota de voz do WhatsApp).
 */
export async function guardarAudioRecebido(admin: ArmazenamentoAdmin, url: string, caso: { id: string; owner_id: string }, o: { tentativas?: number; esperaMs?: number } = {}): Promise<AudioGuardado | undefined> {
  const baixado = await baixarAudio(url, o);
  if (!('bytes' in baixado)) {
    console.log(JSON.stringify({ evento: 'audio_recebido', fase: 'nao_baixado', motivo: baixado.erro }));
    return undefined;
  }
  const { bytes, mime } = baixado;
  const ext = EXTENSAO[mime] ?? 'ogg';
  const path = `${caso.owner_id}/${caso.id}/${crypto.randomUUID()}/audio_${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.${ext}`;
  const up = await admin.storage.from(BUCKET_AUDIO).upload(path, bytes, { upsert: false, contentType: mime });
  if (up.error) {
    console.log(JSON.stringify({ evento: 'audio_recebido', fase: 'nao_guardado' }));
    return undefined;
  }
  const lido = mime === 'audio/ogg' ? lerOggOpus(bytes) : undefined;
  return { path, mime, bytes: bytes.length, ...(lido?.ok ? { duracaoSeg: Math.round(lido.duracaoSeg * 10) / 10 } : {}) };
}
