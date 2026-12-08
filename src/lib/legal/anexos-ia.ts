/**
 * Anexos que a IA jurídica (Gerar minuta, Auditoria IA) consegue ler (A25, 08/12/2026). Antes todo arquivo do caso ia
 * direto para o modelo, e um anexo que não era PDF nem imagem (Word, planilha, ZIP, áudio) derrubava a chamada inteira.
 * Agora PDF e imagem vão como arquivo, Word (.docx), OpenDocument (.odt) e texto vão como texto extraído, e o resto
 * fica de fora com o nome na lista do que não foi lido. Roda no servidor (sem DOMParser).
 */

export const MIMES_ARQUIVO_IA = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'image/gif'] as const;
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const ODT = 'application/vnd.oasis.opendocument.text';
const TEXTO = ['text/plain', 'text/markdown', 'text/csv'];

export type LeituraAnexo = 'arquivo' | 'docx' | 'odt' | 'texto' | 'nao-lido';

/** Limite de texto por documento e por chamada (caracteres). */
export const LIMITE_TEXTO_DOCUMENTO = 60_000;
export const LIMITE_TEXTO_TOTAL = 200_000;
const LIMITE_ARQUIVO_BYTES = 10 * 1024 * 1024;
const LIMITE_CHAMADA_BYTES = 30 * 1024 * 1024;

/** Como o anexo chega à IA, pelo tipo gravado e, sem ele, pela extensão do nome. */
export function leituraAnexo(mime: string | undefined, nome: string): LeituraAnexo {
  const m = (mime ?? '').toLowerCase().split(';')[0]?.trim() ?? '';
  const ext = /\.([a-z0-9]+)$/i.exec(nome)?.[1]?.toLowerCase() ?? '';
  if ((MIMES_ARQUIVO_IA as readonly string[]).includes(m)) return 'arquivo';
  if (m === DOCX) return 'docx';
  if (m === ODT) return 'odt';
  if (TEXTO.includes(m)) return 'texto';
  if (!m || m === 'application/octet-stream') {
    if (ext === 'pdf') return 'arquivo';
    if (['png', 'jpg', 'jpeg', 'webp', 'gif'].includes(ext)) return 'arquivo';
    if (ext === 'docx') return 'docx';
    if (ext === 'odt') return 'odt';
    if (['txt', 'md', 'csv'].includes(ext)) return 'texto';
  }
  return 'nao-lido';
}

/** Tipo do arquivo para o modelo, quando ele vai como arquivo (corrige o "octet-stream" pela extensão). */
export function mimeParaIA(mime: string | undefined, nome: string) {
  const m = (mime ?? '').toLowerCase().split(';')[0]?.trim() ?? '';
  if ((MIMES_ARQUIVO_IA as readonly string[]).includes(m)) return m;
  const ext = /\.([a-z0-9]+)$/i.exec(nome)?.[1]?.toLowerCase() ?? '';
  return ext === 'pdf' ? 'application/pdf' : ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : ext === 'gif' ? 'image/gif' : 'image/jpeg';
}

/** Rótulo do formato para a lista do que não foi lido. */
export function rotuloFormato(mime: string | undefined, nome: string) {
  const ext = /\.([a-z0-9]+)$/i.exec(nome)?.[1]?.toUpperCase();
  return ext ?? (mime || 'formato desconhecido');
}

function entidades(s: string) {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(Number(d)))
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
}

/** Texto do corpo de um .docx (word/document.xml): parágrafos, tabulações e quebras de linha. */
export function textoDoWordXml(xml: string) {
  const corpo = xml
    .replace(/<w:tab\/>/g, '\t')
    .replace(/<w:(br|cr)\b[^>]*\/>/g, '\n')
    .replace(/<\/w:p>/g, '\n')
    .replace(/<\/w:tc>/g, '\t')
    .replace(/<w:instrText\b[^>]*>[\s\S]*?<\/w:instrText>/g, '')
    .replace(/<w:delText\b[^>]*>[\s\S]*?<\/w:delText>/g, '')
    .replace(/<[^>]+>/g, '');
  return limpar(entidades(corpo));
}

/** Texto de um .odt (content.xml): parágrafos, títulos, tabulações, espaços e quebras de linha. */
export function textoDoOdtXml(xml: string) {
  const corpo = xml
    .replace(/<text:tab\/>/g, '\t')
    .replace(/<text:line-break\/>/g, '\n')
    .replace(/<text:s(?:\s+text:c="(\d+)")?\/>/g, (_, n: string | undefined) => ' '.repeat(Math.min(Number(n ?? 1), 50)))
    .replace(/<\/text:(p|h)>/g, '\n')
    .replace(/<office:annotation\b[\s\S]*?<\/office:annotation>/g, '')
    .replace(/<[^>]+>/g, '');
  return limpar(entidades(corpo));
}

function limpar(s: string) {
  return s.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** Texto do anexo para a IA; undefined quando não há texto legível. */
export async function textoDoAnexo(bytes: Uint8Array, leitura: 'docx' | 'odt' | 'texto') {
  if (leitura === 'texto') return limpar(new TextDecoder('utf-8', { fatal: false }).decode(bytes)) || undefined;
  const { default: JSZip } = await import('jszip');
  const zip = await JSZip.loadAsync(bytes);
  const xml = await zip.file(leitura === 'docx' ? 'word/document.xml' : 'content.xml')?.async('string');
  if (!xml) return undefined;
  return (leitura === 'docx' ? textoDoWordXml(xml) : textoDoOdtXml(xml)) || undefined;
}

export interface AnexoParaIA { nome: string; mime: string; path: string; bytes: number }
export interface AnexosPreparados {
  arquivos: { nome: string; mime: string; bytes: Uint8Array }[];
  textos: { nome: string; texto: string }[];
  limitacoes: string[];
}

/**
 * Separa o que vai como arquivo, o que vai como texto e o que fica de fora. As regras de acesso e de tamanho são as de
 * antes da A25 (só arquivos da pasta do usuário e do caso; até 10 MB por arquivo e 30 MB por chamada), com as mesmas
 * frases na lista de limitações.
 */
export async function prepararAnexosIA(anexos: AnexoParaIA[], prefixo: string, baixar: (path: string) => Promise<Uint8Array | null>): Promise<AnexosPreparados> {
  const r: AnexosPreparados = { arquivos: [], textos: [], limitacoes: [] };
  let total = 0;
  let caracteres = 0;
  for (const f of anexos) {
    if (!f.path.startsWith(prefixo)) { r.limitacoes.push(`${f.nome}: acesso indisponível`); continue; }
    const leitura = leituraAnexo(f.mime, f.nome);
    if (leitura === 'nao-lido') { r.limitacoes.push(`${f.nome}: formato que a IA não lê (${rotuloFormato(f.mime, f.nome)}); revisão humana necessária`); continue; }
    const grande = (n: number) => n > LIMITE_ARQUIVO_BYTES || total + n > LIMITE_CHAMADA_BYTES;
    const semTamanho = `${f.nome}: não examinado nesta análise, limite de tamanho; revisão humana necessária`;
    if (grande(f.bytes)) { r.limitacoes.push(semTamanho); continue; }
    const bytes = await baixar(f.path).catch(() => null);
    if (!bytes) { r.limitacoes.push(`${f.nome}: arquivo inacessível`); continue; }
    // O registro da consulta não grava o tamanho: confere de novo depois de baixar.
    if (grande(bytes.byteLength)) { r.limitacoes.push(semTamanho); continue; }
    total += bytes.byteLength;
    if (leitura === 'arquivo') { r.arquivos.push({ nome: f.nome, mime: mimeParaIA(f.mime, f.nome), bytes }); continue; }
    const texto = await textoDoAnexo(bytes, leitura).catch(() => undefined);
    if (!texto) { r.limitacoes.push(`${f.nome}: texto não extraído; revisão humana necessária`); continue; }
    const espaco = Math.min(LIMITE_TEXTO_DOCUMENTO, LIMITE_TEXTO_TOTAL - caracteres);
    if (espaco <= 0) { r.limitacoes.push(`${f.nome}: não examinado nesta análise, limite de texto; revisão humana necessária`); continue; }
    if (texto.length > espaco) r.limitacoes.push(`${f.nome}: só o começo foi lido (${espaco.toLocaleString('pt-BR')} caracteres); revisão humana necessária`);
    r.textos.push({ nome: f.nome, texto: texto.slice(0, espaco) });
    caracteres += Math.min(texto.length, espaco);
  }
  return r;
}
