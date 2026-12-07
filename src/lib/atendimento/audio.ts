// Áudio no Atendimento (07/12/2026, docs/ATENDIMENTO_AUDIO_2026-12-07.md): regras puras usadas pela tela e pelo
// servidor. O arquivo fica no armazenamento privado do caso (bucket `case-documents`, pasta do dono/conversa) e a tela
// só toca por URL assinada de curta duração, pedida ao servidor por quem já pode ler a conversa.
import type { Conversa, Mensagem } from '../mock-data';

/** Armazenamento privado dos arquivos do caso (nunca público). */
export const BUCKET_AUDIO = 'case-documents';
/** Validade da URL que a tela usa para tocar (segundos). */
export const URL_AUDIO_SEGUNDOS = 300;
/** Validade da URL entregue ao UltraMsg para buscar a nota de voz (mesma do envio de anexos). */
export const URL_AUDIO_PROVEDOR_SEGUNDOS = 600;
/** Gravação pela tela: no máximo 10 minutos (cerca de 2,4 MB em Opus a 32 kbit/s, bem abaixo dos 16 MB do UltraMsg). */
export const GRAVACAO_MAX_SEGUNDOS = 600;
/** Menos que isso é clique sem querer, não mensagem de voz. */
export const GRAVACAO_MIN_SEGUNDOS = 1;

/** "0:07", "1:05", "10:00". */
export function duracaoAudio(seg: number | undefined): string {
  if (seg === undefined || !Number.isFinite(seg) || seg < 0) return '';
  const total = Math.round(seg);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

export const rotuloAudio = (seg: number | undefined) => `Áudio ${duracaoAudio(seg)}`.trim();

/** É mensagem de áudio (recebida ou enviada), com ou sem arquivo guardado. */
export const ehAudio = (m: Pick<Mensagem, 'tipo' | 'arquivo'>) => m.tipo === 'audio' || /^áudio/i.test(m.arquivo ?? '');

/** Duração conhecida da mensagem: gravada pelo servidor ou, nas antigas, escrita no rótulo ("Áudio 0:42"). */
export function duracaoDaMensagem(m: Pick<Mensagem, 'duracaoSeg' | 'arquivo'>): number | undefined {
  if (typeof m.duracaoSeg === 'number' && Number.isFinite(m.duracaoSeg)) return m.duracaoSeg;
  const r = /(\d{1,2}):(\d{2})/.exec(m.arquivo ?? '');
  return r ? Number(r[1]) * 60 + Number(r[2]) : undefined;
}

/**
 * O caminho guardado pertence a esta conversa: pasta do dono, depois o id da conversa, sem "..", barras duplas ou
 * caminho absoluto. É o que impede pedir a URL de um arquivo de outro caso pelo id de uma mensagem.
 */
export function caminhoDaConversa(path: string | undefined, ownerId: string, conversaId: string): boolean {
  if (!path || !ownerId || !conversaId) return false;
  if (path.includes('..') || path.includes('//') || path.includes('\\') || path.startsWith('/')) return false;
  return path.startsWith(`${ownerId}/${conversaId}/`) && path.length > ownerId.length + conversaId.length + 2;
}

/** Mensagem de áudio com arquivo guardado nesta conversa (o que a tela pode pedir para tocar). */
export function audioDaMensagem(c: Pick<Conversa, 'mensagens'>, id: string): Mensagem | undefined {
  const m = c.mensagens.find((x) => x.id === id);
  return m && ehAudio(m) && m.path && !m.apagadaParaTodos ? m : undefined;
}

/** Caminho do áudio gravado pela equipe (pasta do dono e da conversa, nome sem dado do cliente). */
export function caminhoAudioEquipe(ownerId: string, conversaId: string, agora = new Date(), id: string = crypto.randomUUID()): string {
  return `${ownerId}/${conversaId}/${id}/audio-equipe_${agora.toISOString().slice(0, 19).replace(/[:T]/g, '-')}.ogg`;
}

/** Arquivo de áudio da equipe: só OGG gravado pela tela (o UltraMsg exige Opus na nota de voz). */
export const caminhoAudioEquipeValido = (path: string) => /\/audio-equipe_[\d-]{19}\.ogg$/.test(path);

/**
 * Formato da gravação no navegador: Opus em OGG (Firefox) ou em WebM (Chrome e Edge; vira OGG antes do upload).
 * Sem Opus (Safari antigo grava AAC), não há como gerar nota de voz sem recodificar: o botão explica e não grava.
 */
export function formatoGravacao(suporta: (tipo: string) => boolean): 'audio/ogg;codecs=opus' | 'audio/webm;codecs=opus' | undefined {
  if (suporta('audio/ogg;codecs=opus')) return 'audio/ogg;codecs=opus';
  if (suporta('audio/webm;codecs=opus')) return 'audio/webm;codecs=opus';
  return undefined;
}

/** Resumo para o log de auditoria: nunca telefone, conteúdo ou nome do cliente. */
export const resumoEnvioAudio = (canal: string, seg: number) => `${canal} · mensagem de voz de ${Math.round(seg)} s`;
