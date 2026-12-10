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

// ---------- Áudio mandado pelo celular do escritório (10/12/2026, docs/ATENDIMENTO_AUDIO_CELULAR_2026-12-10.md) ----------

/** Texto gravado para a mensagem do celular do escritório sem texto (anexo). Fica igual: a Anne e o relatório o leem. */
export const TEXTO_ANEXO_CELULAR = '[arquivo enviado pelo celular do escritório]';
/** Autor das mensagens que a equipe manda direto pelo celular do escritório (eco `message_create`). */
export const AUTOR_CELULAR = 'Equipe · celular do escritório';

/** Tipos do WhatsApp (UltraMsg) que são áudio: nota de voz (`ptt`) e arquivo de áudio. */
export const tipoAudioWhatsApp = (tipo: string | undefined) => tipo === 'ptt' || tipo === 'audio';

/** Nome do tipo para a equipe, quando a mensagem do celular não era áudio. */
export function rotuloTipoWhatsApp(tipo: string | undefined): string {
  switch (tipo) {
    case 'image': return 'foto';
    case 'video': return 'vídeo';
    case 'document': return 'documento';
    case 'sticker': return 'figurinha';
    case 'chat': return 'texto';
    default: return 'outro tipo de mensagem';
  }
}

/**
 * Texto que só marca o anexo ("[áudio]", "[arquivo enviado pelo celular do escritório]"): no balão do áudio o player
 * já diz o que é, então a marcação não aparece embaixo dele. O texto gravado não muda.
 */
export const marcacaoDeAnexo = (texto: string | undefined) => /^\[(?:áudio|audio|arquivo)[^\]]*\]$/i.test((texto ?? '').trim());

/** Mensagem do celular do escritório gravada antes de 10/12/2026: o tipo não foi guardado (pode ser áudio ou não). */
export const anexoCelularSemTipo = (m: Pick<Mensagem, 'de' | 'tipo' | 'texto' | 'tipoWhatsApp'>) =>
  m.de === 'escritorio' && !m.tipo && !m.tipoWhatsApp && m.texto === TEXTO_ANEXO_CELULAR;

/**
 * Por que o áudio do escritório não pode ser buscado de novo no WhatsApp (null: pode). Vale para o áudio mandado pelo
 * celular do escritório (ou importado do WhatsApp) que ficou sem arquivo e para os anexos antigos do celular, cujo tipo
 * não foi guardado. A nota de voz gravada no MANAGER ADV sempre tem arquivo, e o áudio do cliente não entra aqui.
 */
export function motivoNaoBuscaAudioEscritorio(m: Mensagem | undefined): string | null {
  if (!m) return 'Mensagem não encontrada nesta conversa.';
  if (m.de !== 'escritorio') return 'Só áudios enviados pelo escritório.';
  if (m.apagadaParaTodos) return 'Mensagem apagada.';
  if (m.path) return 'O áudio já está guardado.';
  if (m.tipo !== 'audio' && !anexoCelularSemTipo(m)) return 'Esta mensagem não é um áudio.';
  if (m.erroArquivoFinal) return 'Outra tentativa não resolve este áudio. Ouça no celular do escritório.';
  if (m.canal !== 'ultramsg' || !m.idExterno) return 'Sem o registro do WhatsApp para buscar o áudio. Ouça no celular do escritório.';
  return null;
}

/** Motivo da falha ao guardar o áudio, em texto para a equipe (`final`: outra tentativa não resolve). */
export function textoErroAudioEscritorio(erro: string, final?: boolean): string {
  return final
    ? `Áudio não guardado (${erro}). Ouça no celular do escritório.`
    : `Áudio não guardado (${erro}). Use "Tentar de novo" ou ouça no celular do escritório.`;
}

/** Resultado da busca do áudio do celular do escritório (webhook ou "Tentar de novo"). */
export type ResultadoAudioCelular =
  | { situacao: 'guardado'; path: string; duracaoSeg?: number | undefined; tipoWhatsApp?: string | undefined }
  | { situacao: 'nao_audio'; tipoWhatsApp: string }
  | { situacao: 'falha'; erro: string; final: boolean; tipoWhatsApp?: string | undefined };

/**
 * Grava o resultado na mensagem (puro, dentro do CAS da conversa). Só mexe em mensagem do escritório ainda sem arquivo:
 * - guardado: vira áudio com o arquivo e a duração (o texto gravado não muda);
 * - não é áudio (anexo antigo do celular): guarda o tipo, e "Buscar áudio" some dessa mensagem;
 * - falha: no áudio, o motivo fica escrito na mensagem; no anexo antigo de tipo desconhecido, nada muda (a falha pode ser
 *   de uma foto, e a mensagem não pode passar a dizer "Áudio não guardado").
 */
export function aplicarAudioCelular<T extends Pick<Conversa, 'mensagens'>>(c: T, mensagemId: string, r: ResultadoAudioCelular): T {
  const m = c.mensagens.find(x => x.id === mensagemId);
  if (!m || m.de !== 'escritorio' || m.path || m.apagadaParaTodos) return c;
  let nova: Mensagem | undefined;
  if (r.situacao === 'guardado') {
    nova = { ...m, tipo: 'audio', path: r.path, ...(r.duracaoSeg !== undefined ? { duracaoSeg: r.duracaoSeg } : {}), ...(r.tipoWhatsApp ? { tipoWhatsApp: r.tipoWhatsApp } : {}), erroArquivo: undefined, erroArquivoFinal: undefined };
  } else if (r.situacao === 'nao_audio') {
    nova = m.tipo === 'audio' ? { ...m, erroArquivo: textoErroAudioEscritorio('o WhatsApp não devolveu um áudio nesta mensagem', true), erroArquivoFinal: true } : { ...m, tipoWhatsApp: r.tipoWhatsApp };
  } else if (m.tipo === 'audio') {
    nova = { ...m, erroArquivo: textoErroAudioEscritorio(r.erro, r.final), erroArquivoFinal: r.final ? true : undefined };
  }
  return nova ? { ...c, mensagens: c.mensagens.map(x => (x.id === mensagemId ? nova! : x)) } : c;
}
