// Arquivos do caso → pasta "1- Start" no Google Drive (07/12/2026, docs/ARQUIVOS_DRIVE_2026-12-07.md). Regras puras,
// sem rede: que tipos o webhook guarda, que arquivos ainda faltam no Drive e quando tentar de novo. A cópia em si fica
// em arquivos-drive.server.ts.
import type { ArquivoConsulta, Conversa, Mensagem } from '@/lib/mock-data';

/** Mesmo teto do áudio (limite de mídia do WhatsApp). Antes eram 10 MB e o arquivo maior sumia sem aviso. */
export const LIMITE_ARQUIVO_BYTES = 16 * 1024 * 1024;
/** A análise por IA continua só com PDF e imagem comum de até 10 MB (regra de documentos.server.ts). */
export const LIMITE_ANALISE_BYTES = 10 * 1024 * 1024;
export const MIMES_ANALISE = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'] as const;
/** Tentativas automáticas por arquivo; depois disso fica um aviso para a equipe copiar à mão. */
export const MAX_TENTATIVAS_DRIVE = 3;
/** Intervalo entre tentativas automáticas (monitor de 5 min). */
export const ESPERA_NOVA_TENTATIVA_MS = 10 * 60000;

const EXTENSAO: Record<string, string> = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/heic': 'heic', 'image/heif': 'heif',
  'application/msword': 'doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.ms-excel': 'xls',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'application/vnd.ms-powerpoint': 'ppt',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
  'application/vnd.oasis.opendocument.text': 'odt',
  'application/vnd.oasis.opendocument.spreadsheet': 'ods',
  'application/rtf': 'rtf', 'text/plain': 'txt', 'text/csv': 'csv',
  'application/zip': 'zip',
  'video/mp4': 'mp4', 'video/3gpp': '3gp', 'video/quicktime': 'mov', 'video/webm': 'webm',
};
export const MIMES_ARQUIVO = Object.keys(EXTENSAO);
const POR_EXTENSAO = Object.fromEntries(Object.entries(EXTENSAO).map(([m, e]) => [e, m]));
Object.assign(POR_EXTENSAO, { jpeg: 'image/jpeg', txt: 'text/plain', m4v: 'video/mp4' });

export const extensaoDoTipo = (mime: string) => EXTENSAO[mime];

const comeca = (b: Uint8Array, sig: number[], desde = 0) => sig.every((v, i) => b[desde + i] === v);
const texto = (b: Uint8Array, de: number, ate: number) => String.fromCharCode(...b.slice(de, ate));

/** PDF: a assinatura "%PDF" pode vir depois de alguns bytes (a norma aceita até 1024). */
const ehPdf = (b: Uint8Array) => {
  for (let i = 0; i + 4 <= Math.min(b.length, 1024); i++) if (comeca(b, [0x25, 0x50, 0x44, 0x46], i)) return true;
  return false;
};

/** Tipo pelos primeiros bytes, quando o formato tem assinatura própria. */
function tipoPelosBytes(b: Uint8Array): string | undefined {
  if (ehPdf(b)) return 'application/pdf';
  if (comeca(b, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (comeca(b, [0x89, 0x50, 0x4e, 0x47])) return 'image/png';
  if (texto(b, 0, 4) === 'RIFF' && texto(b, 8, 12) === 'WEBP') return 'image/webp';
  if (texto(b, 0, 4) === 'GIF8') return 'image/gif';
  if (texto(b, 4, 8) === 'ftyp') {
    const marca = texto(b, 8, 12);
    if (/^(heic|heix|hevc|hevx)$/.test(marca)) return 'image/heic';
    if (/^(mif1|msf1|heif)$/.test(marca)) return 'image/heif';
    if (marca.startsWith('3gp')) return 'video/3gpp';
    if (marca === 'qt  ') return 'video/quicktime';
    return 'video/mp4';
  }
  if (texto(b, 0, 5) === '{\\rtf') return 'application/rtf';
  return undefined;
}

/**
 * Tipo do arquivo recebido: os bytes decidem quando têm assinatura; formatos de escritório (ZIP/OLE: DOCX, XLSX, DOC…)
 * e texto vêm do tipo informado pelo provedor ou da extensão do nome. Executável e tipo fora da lista: undefined
 * (desde 08/12/2026 `tipoParaGuardar` guarda o que não é programa como arquivo genérico).
 */
export function tipoDoArquivo(bytes: Uint8Array, informado: string, nome?: string): string | undefined {
  if (comeca(bytes, [0x4d, 0x5a])) return undefined; // executável do Windows
  const pelosBytes = tipoPelosBytes(bytes);
  if (pelosBytes) return pelosBytes;
  const tipo = informado.split(';')[0]?.trim().toLowerCase() ?? '';
  const ext = /\.([a-z0-9]{1,5})$/i.exec(nome ?? '')?.[1]?.toLowerCase();
  const candidato = MIMES_ARQUIVO.includes(tipo) ? tipo : ext ? POR_EXTENSAO[ext] : undefined;
  if (!candidato) return undefined;
  // Os que têm assinatura já teriam sido reconhecidos acima: tipo informado sem os bytes correspondentes não vale.
  if (/^(application\/pdf|image\/|video\/|application\/rtf)/.test(candidato)) return undefined;
  const zip = comeca(bytes, [0x50, 0x4b, 0x03, 0x04]);
  const ole = comeca(bytes, [0xd0, 0xcf, 0x11, 0xe0]);
  if (/openxmlformats|opendocument|application\/zip/.test(candidato)) return zip ? candidato : undefined;
  if (/msword|ms-excel|ms-powerpoint/.test(candidato)) return ole ? candidato : undefined;
  if (candidato.startsWith('text/')) return zip || ole ? undefined : candidato;
  return undefined;
}

/** Tipo guardado quando o formato não é reconhecido: o arquivo é guardado assim mesmo e a equipe baixa. */
export const TIPO_GENERICO = 'application/octet-stream';

const EXTENSOES_PROGRAMA = /\.(exe|msi|bat|cmd|com|scr|pif|cpl|ps1|vbs|vbe|js|jse|wsf|wsh|hta|jar|apk|dll|lnk|reg)$/i;

/** Programa de computador (Windows, Linux, Mac ou script): nunca é guardado, por segurança. */
export function ehPrograma(bytes: Uint8Array, nome?: string): boolean {
  if (comeca(bytes, [0x4d, 0x5a]) || comeca(bytes, [0x7f, 0x45, 0x4c, 0x46])) return true;
  if (comeca(bytes, [0xfe, 0xed, 0xfa, 0xce]) || comeca(bytes, [0xfe, 0xed, 0xfa, 0xcf]) || comeca(bytes, [0xce, 0xfa, 0xed, 0xfe]) || comeca(bytes, [0xcf, 0xfa, 0xed, 0xfe])) return true;
  return EXTENSOES_PROGRAMA.test(nome ?? '');
}

/**
 * Tipo com que o arquivo do cliente é guardado (08/12/2026): qualquer documento é aceito. O tipo reconhecido vale
 * (`tipoDoArquivo`); o não reconhecido é guardado como arquivo genérico. Só programa fica de fora (undefined).
 */
export function tipoParaGuardar(bytes: Uint8Array, informado: string, nome?: string): string | undefined {
  if (ehPrograma(bytes, nome)) return undefined;
  return tipoDoArquivo(bytes, informado, nome) ?? TIPO_GENERICO;
}

/** Extensão do arquivo guardado: a do tipo reconhecido, a do nome original ou "bin". */
export function extensaoParaGuardar(mime: string, nome?: string): string {
  return extensaoDoTipo(mime) ?? /\.([a-z0-9]{1,8})$/i.exec(nome ?? '')?.[1]?.toLowerCase() ?? 'bin';
}

export const analisavel = (mime: string, bytes: number) => (MIMES_ANALISE as readonly string[]).includes(mime) && bytes > 0 && bytes <= LIMITE_ANALISE_BYTES;

/** Situação da cópia ao Drive gravada no caso (só o servidor grava). `proxima` existe enquanto há arquivo a copiar. */
export interface SincroniaDrive {
  verificadoEm: string;
  proxima?: string | undefined;
  pendentes?: number | undefined;
  /** Arquivos que esgotaram as tentativas automáticas (a equipe copia à mão). */
  falhas?: number | undefined;
  pastaRecriadaEm?: string | undefined;
  /** Conferência automática achou a pasta gravada na lixeira (ou apagada) e não criou outra: a equipe decide. */
  pastaNaLixeiraEm?: string | undefined;
  /**
   * O Trato feito (ou o contrato assinado) pediu a pasta e o Drive não respondeu (A19, 08/12/2026). O caso segue, e o
   * monitor de 5 min cria a pasta quando o Drive voltar. Some quando a pasta é criada.
   */
  pastaPendenteDesde?: string | undefined;
}

/** Depois disto com a pasta pendente, a equipe recebe um aviso (o sistema continua tentando). */
export const AVISO_PASTA_PENDENTE_MS = 60 * 60000;

/** Marca a pasta como pendente para o monitor criar (mantém o início da primeira falha). */
export function pastaDrivePendente(anterior: SincroniaDrive | undefined, agoraIso: string): SincroniaDrive {
  return { ...(anterior ?? {}), verificadoEm: anterior?.verificadoEm ?? agoraIso, pastaPendenteDesde: anterior?.pastaPendenteDesde ?? agoraIso, proxima: agoraIso };
}

export const textoPastaPendente = (desde: string) =>
  `A pasta do cliente no Google Drive ainda não foi criada: o Drive não responde desde ${new Date(desde).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}. Os arquivos continuam guardados no MANAGER ADV e o sistema segue tentando a cada 5 minutos. Se continuar, confira a conexão do Google Drive no Lovable.`;

/** Marca de cópia por arquivo (mensagem ou registro da consulta). */
export interface CopiaDrive { tentativas?: number | undefined; ultimaEm?: string | undefined; erro?: string | undefined }

export type ArquivoPendente =
  | { origem: 'mensagem'; id: string; path: string; nome: string; tentativas: number }
  | { origem: 'consulta'; id: string; path: string; nome: string; tentativas: number; tipo: ArquivoConsulta['tipo'] };

const nomeDoPath = (path: string) => path.split('/').pop()?.replace(/^[0-9a-f-]{36}-/, '') || 'arquivo';

/** Mensagem com arquivo que pertence ao Drive: tudo o que foi guardado, menos áudio e figurinha. */
export function mensagemVaiAoDrive(m: Mensagem) {
  return !!m.path && m.tipo !== 'audio' && !m.figurinha && !m.apagadaParaTodos;
}

/**
 * Arquivos do caso ainda sem cópia confirmada no Drive. Com a pasta recriada (a anterior estava na lixeira ou sumiu),
 * os links antigos não valem mais e tudo entra de novo (a cópia confere o conteúdo e não duplica).
 */
export function arquivosParaDrive(c: { mensagens?: Mensagem[] | undefined; consulta?: { arquivos?: ArquivoConsulta[] | undefined } | undefined }, pastaRecriada = false): ArquivoPendente[] {
  const lista: ArquivoPendente[] = [];
  const vistos = new Set<string>();
  for (const m of c.mensagens ?? []) {
    if (!mensagemVaiAoDrive(m) || !m.path || vistos.has(m.path)) continue;
    vistos.add(m.path);
    if (m.driveUrl && !pastaRecriada) continue;
    const nome = m.arquivo && !/^\[.*\]$/.test(m.arquivo) ? m.arquivo : nomeDoPath(m.path);
    lista.push({ origem: 'mensagem', id: m.id, path: m.path, nome, tentativas: m.copiaDrive?.tentativas ?? 0 });
  }
  for (const a of c.consulta?.arquivos ?? []) {
    if (vistos.has(a.path)) continue;
    vistos.add(a.path);
    if (a.driveUrl && !pastaRecriada) continue;
    lista.push({ origem: 'consulta', id: a.hash, path: a.path, nome: `${a.tipo === 'transcricao' ? 'Transcrição' : 'Resumo'} da consulta - ${a.nome}`, tentativas: a.copiaDrive?.tentativas ?? 0, tipo: a.tipo });
  }
  return lista;
}

/** Os que ainda podem ser tentados automaticamente (os demais ficam com aviso para a equipe). */
export const tentaveis = (lista: ArquivoPendente[]) => lista.filter(a => a.tentativas < MAX_TENTATIVAS_DRIVE);

/** PDF identificado ainda por preparar em Start por causa do Drive (sem pasta ou falha de envio); dúvida de tipo e limite do PDF ficam com a equipe. */
export function precisaPdfStart(m: Mensagem) {
  return mensagemVaiAoDrive(m) && !!m.analiseDocumento && !m.pdfStart && !!m.pendenciaPdf && !/Identificação incerta|WEBP|10\.000 KB/.test(m.pendenciaPdf);
}
const PDF_PASTA_NOVA = 'Pasta do Drive recriada: o PDF identificado será preparado de novo em Start.';

export type ResultadoCopia = { id: string; origem: ArquivoPendente['origem']; url?: string | undefined; erro?: string | undefined };

const textoFalha = (nome: string) => `O arquivo "${nome.slice(0, 80)}" não foi copiado ao Google Drive depois de ${MAX_TENTATIVAS_DRIVE} tentativas. O original está guardado no MANAGER ADV: baixe e coloque na pasta 1- Start do cliente.`;

/**
 * Aplica o resultado das cópias ao caso (função pura, usada dentro do salvamento com CAS): link do Drive na mensagem
 * ou no registro da consulta, contagem de tentativas, pasta nova, situação geral e aviso para a equipe quando um
 * arquivo esgota as tentativas. Nunca mexe em texto, análise ou status de envio.
 */
export function aplicarCopiasDrive(c: Conversa, r: { pasta: { id: string; url: string }; recriada: boolean; resultados: ResultadoCopia[]; nomes: Record<string, string>; restantes: number; esperaMs?: number | undefined }, agora: Date): Conversa {
  const em = agora.toISOString();
  const porId = new Map(r.resultados.map(x => [`${x.origem}:${x.id}`, x]));
  const esgotados: { id: string; nome: string }[] = [];
  const marcar = <T extends { driveUrl?: string | undefined; copiaDrive?: CopiaDrive | undefined }>(item: T, chave: string, nome: string): T => {
    const res = porId.get(chave);
    if (!res) return item;
    if (res.url) return { ...item, driveUrl: res.url, copiaDrive: undefined, pendenciaDrive: undefined };
    const tentativas = (item.copiaDrive?.tentativas ?? 0) + 1;
    if (tentativas >= MAX_TENTATIVAS_DRIVE) esgotados.push({ id: chave, nome });
    return { ...item, driveUrl: r.recriada ? undefined : item.driveUrl, copiaDrive: { tentativas, ultimaEm: em, erro: res.erro?.slice(0, 160) }, pendenciaDrive: tentativas >= MAX_TENTATIVAS_DRIVE ? 'Cópia ao Google Drive falhou; copiar à mão a partir do original guardado.' : 'Cópia ao Google Drive pendente; nova tentativa automática em alguns minutos.' };
  };
  const mensagens = c.mensagens.map(m => {
    let marcado = marcar(m, `mensagem:${m.id}`, r.nomes[`mensagem:${m.id}`] ?? m.arquivo ?? 'arquivo');
    if (!r.recriada || !mensagemVaiAoDrive(m)) return marcado;
    // Pasta recriada: links antigos apontavam para a pasta na lixeira (original e PDF identificado).
    if (marcado === m && m.driveUrl) marcado = { ...marcado, driveUrl: undefined };
    if (marcado.pdfStart) marcado = { ...marcado, pdfStart: undefined, pendenciaPdf: PDF_PASTA_NOVA };
    return marcado;
  });
  const consulta = c.consulta && {
    ...c.consulta,
    arquivos: c.consulta.arquivos?.map(a => {
      const marcado = marcar(a, `consulta:${a.hash}`, r.nomes[`consulta:${a.hash}`] ?? a.nome);
      return r.recriada && marcado === a && a.driveUrl ? { ...a, driveUrl: undefined } : marcado;
    }),
  };
  const copiados = r.resultados.filter(x => x.url).length;
  const falhas = arquivosParaDrive({ mensagens, consulta }).filter(a => a.tentativas >= MAX_TENTATIVAS_DRIVE).length;
  const anterior = c.driveSincronia;
  const sincronia: SincroniaDrive = {
    verificadoEm: em,
    ...(r.restantes > 0 ? { proxima: new Date(agora.getTime() + (r.esperaMs ?? ESPERA_NOVA_TENTATIVA_MS)).toISOString(), pendentes: r.restantes } : {}),
    ...(falhas ? { falhas } : {}),
    ...(r.recriada ? { pastaRecriadaEm: em } : anterior?.pastaRecriadaEm ? { pastaRecriadaEm: anterior.pastaRecriadaEm } : {}),
  };
  const eventos: string[] = [];
  if (r.recriada) eventos.push('Google Drive: a pasta anterior do cliente estava na lixeira ou não existia mais; pasta nova criada');
  if (copiados) eventos.push(`Google Drive: ${copiados} arquivo${copiados > 1 ? 's' : ''} copiado${copiados > 1 ? 's' : ''} para 1- Start`);
  let saida: Conversa = {
    ...c,
    pastaDrive: r.pasta,
    mensagens,
    ...(consulta ? { consulta } : {}),
    driveSincronia: sincronia,
    ...(eventos.length ? { timeline: [...(c.timeline ?? []), ...eventos.map(evento => ({ data: em, evento }))] } : {}),
  };
  for (const e of esgotados) {
    const id = `drive:${e.id}`;
    if ((saida.avisosEquipe ?? []).some(a => a.id === id)) continue;
    saida = { ...saida, avisosEquipe: [...(saida.avisosEquipe ?? []), { id, tipo: 'anexo', texto: textoFalha(e.nome), criadoEm: em }], timeline: [...(saida.timeline ?? []), { data: em, evento: `Aviso para a equipe: ${textoFalha(e.nome)}` }] };
  }
  return saida;
}
