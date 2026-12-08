// Arquivos na conversa do Atendimento (08/12/2026, docs/ARQUIVOS_RECEBIDOS_2026-12-08.md): que prévia cada tipo tem na
// tela, a leitura do texto de Word (.docx) e Excel (.xlsx) para a prévia e quando "Tentar de novo" pode buscar de novo
// um arquivo do cliente que não foi guardado. O original nunca é alterado: a prévia só lê.
import type { Mensagem } from '../mock-data';

export type TipoPrevia = 'pdf' | 'imagem' | 'video' | 'audio' | 'texto' | 'docx' | 'planilha' | 'nenhuma';

const POR_EXTENSAO: Record<string, TipoPrevia> = {
  pdf: 'pdf',
  jpg: 'imagem', jpeg: 'imagem', png: 'imagem', webp: 'imagem', gif: 'imagem', bmp: 'imagem', heic: 'imagem', heif: 'imagem',
  mp4: 'video', m4v: 'video', mov: 'video', webm: 'video', '3gp': 'video',
  mp3: 'audio', m4a: 'audio', ogg: 'audio', opus: 'audio', wav: 'audio', aac: 'audio',
  txt: 'texto', csv: 'texto', md: 'texto', log: 'texto', json: 'texto', xml: 'texto',
  docx: 'docx', xlsx: 'planilha',
};

/** Tipo MIME usado para mostrar o arquivo (o guardado pode estar como genérico). */
export const MIME_PREVIA: Partial<Record<TipoPrevia, string>> = { pdf: 'application/pdf', texto: 'text/plain' };

export const extensaoDoNome = (nome: string) => /\.([a-z0-9]{1,8})$/i.exec(nome)?.[1]?.toLowerCase() ?? '';

/**
 * Prévia possível no navegador, pelo nome e, sem extensão conhecida, pelo tipo guardado. HTML e outros formatos que
 * rodariam código na tela nunca têm prévia: só baixar.
 */
export function tipoDePrevia(nome: string, mime?: string): TipoPrevia {
  const pelaExtensao = POR_EXTENSAO[extensaoDoNome(nome)];
  if (pelaExtensao) return pelaExtensao;
  const t = (mime ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
  if (t === 'application/pdf') return 'pdf';
  if (/^image\/(jpeg|png|webp|gif|bmp|heic|heif)$/.test(t)) return 'imagem';
  if (t.startsWith('video/')) return 'video';
  if (t.startsWith('audio/')) return 'audio';
  if (t === 'text/plain' || t === 'text/csv') return 'texto';
  if (t === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') return 'docx';
  if (t === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet') return 'planilha';
  return 'nenhuma';
}

/** Por que "Tentar de novo" não vale para esta mensagem (null: pode tentar). */
export function motivoNaoGuardaDeNovo(m: Mensagem | undefined): string | null {
  if (!m) return 'Mensagem não encontrada nesta conversa.';
  if (m.de !== 'cliente') return 'Só arquivos recebidos do cliente.';
  if (m.path) return 'O arquivo já está guardado.';
  if (!m.erroArquivo) return 'Este arquivo não teve falha ao guardar.';
  if (m.erroArquivoFinal) return 'Outra tentativa não resolve este caso. Peça ao cliente para reenviar.';
  if (m.canal !== 'ultramsg' || !m.idExterno) return 'Sem o registro do WhatsApp para buscar o arquivo de novo. Peça ao cliente para reenviar.';
  return null;
}

// ---------- Leitura de Word e Excel para a prévia (texto, sem formatação) ----------

/** Limites da prévia: documentos enormes mostram o começo e avisam. */
export const LIMITE_BLOCOS = 2000;
export const LIMITE_LINHAS = 500;
export const LIMITE_COLUNAS = 40;

export type BlocoDocx = { tipo: 'paragrafo'; texto: string } | { tipo: 'tabela'; linhas: string[][] };
export type Planilha = { nome: string; linhas: string[][]; cortada: boolean };

const xml = (s: string) => new DOMParser().parseFromString(s, 'application/xml');
const filhos = (el: Element, nome: string) => Array.from(el.children).filter(x => x.tagName === nome);

/** Texto de um trecho do Word: textos, tabulações e quebras de linha, na ordem do documento. */
function textoWord(el: Element): string {
  let s = '';
  for (const x of Array.from(el.getElementsByTagName('*'))) {
    if (x.tagName === 'w:t') s += x.textContent ?? '';
    else if (x.tagName === 'w:tab') s += '\t';
    else if (x.tagName === 'w:br' || x.tagName === 'w:cr') s += '\n';
    else if (x.tagName === 'w:p' && s && x !== el) s += '\n';
  }
  return s;
}

async function abrirZip(bytes: ArrayBuffer | Uint8Array) {
  const { default: JSZip } = await import('jszip');
  return JSZip.loadAsync(bytes);
}

/** Parágrafos e tabelas do corpo de um .docx. */
export async function lerDocx(bytes: ArrayBuffer | Uint8Array): Promise<{ blocos: BlocoDocx[]; cortado: boolean }> {
  const zip = await abrirZip(bytes);
  const doc = await zip.file('word/document.xml')?.async('string');
  if (!doc) throw new Error('Arquivo do Word sem conteúdo legível.');
  const corpo = xml(doc).getElementsByTagName('w:body')[0];
  const blocos: BlocoDocx[] = [];
  let cortado = false;
  for (const el of Array.from(corpo?.children ?? [])) {
    if (blocos.length >= LIMITE_BLOCOS) { cortado = true; break; }
    if (el.tagName === 'w:p') blocos.push({ tipo: 'paragrafo', texto: textoWord(el) });
    else if (el.tagName === 'w:tbl') blocos.push({ tipo: 'tabela', linhas: filhos(el, 'w:tr').slice(0, LIMITE_LINHAS).map(tr => filhos(tr, 'w:tc').slice(0, LIMITE_COLUNAS).map(textoWord)) });
  }
  return { blocos, cortado };
}

/** "B12" → 1 (coluna, a partir de 0). */
function coluna(ref: string): number {
  const letras = /^[A-Z]+/.exec(ref)?.[0] ?? 'A';
  return [...letras].reduce((n, l) => n * 26 + l.charCodeAt(0) - 64, 0) - 1;
}

/** Planilhas de um .xlsx (valores como aparecem gravados; fórmulas pelo último resultado salvo). */
export async function lerXlsx(bytes: ArrayBuffer | Uint8Array, maxPlanilhas = 5): Promise<Planilha[]> {
  const zip = await abrirZip(bytes);
  const ler = async (p: string) => zip.file(p)?.async('string');
  const livro = await ler('xl/workbook.xml');
  if (!livro) throw new Error('Planilha sem conteúdo legível.');
  const rels = xml((await ler('xl/_rels/workbook.xml.rels')) ?? '<Relationships/>');
  const alvo = new Map(Array.from(rels.getElementsByTagName('Relationship')).map(r => [r.getAttribute('Id') ?? '', r.getAttribute('Target') ?? '']));
  const compartilhados = Array.from(xml((await ler('xl/sharedStrings.xml')) ?? '<sst/>').getElementsByTagName('si')).map(si => Array.from(si.getElementsByTagName('t')).map(t => t.textContent ?? '').join(''));
  const planilhas: Planilha[] = [];
  for (const sheet of Array.from(xml(livro).getElementsByTagName('sheet')).slice(0, maxPlanilhas)) {
    const destino = alvo.get(sheet.getAttribute('r:id') ?? '') ?? '';
    const caminho = destino.startsWith('/') ? destino.slice(1) : `xl/${destino.replace(/^\.\//, '')}`;
    const conteudo = await ler(caminho);
    if (!conteudo) continue;
    const linhas: string[][] = [];
    let cortada = false;
    for (const row of Array.from(xml(conteudo).getElementsByTagName('row'))) {
      if (linhas.length >= LIMITE_LINHAS) { cortada = true; break; }
      const linha: string[] = [];
      for (const c of filhos(row, 'c')) {
        const col = coluna(c.getAttribute('r') ?? '');
        if (col < 0 || col >= LIMITE_COLUNAS) { if (col >= LIMITE_COLUNAS) cortada = true; continue; }
        const t = c.getAttribute('t');
        const v = c.getElementsByTagName('v')[0]?.textContent ?? '';
        const valor = t === 's' ? compartilhados[Number(v)] ?? '' : t === 'inlineStr' ? Array.from(c.getElementsByTagName('t')).map(x => x.textContent ?? '').join('') : t === 'b' ? (v === '1' ? 'VERDADEIRO' : 'FALSO') : v;
        while (linha.length < col) linha.push('');
        linha[col] = valor;
      }
      linhas.push(linha);
    }
    planilhas.push({ nome: sheet.getAttribute('name') ?? `Planilha ${planilhas.length + 1}`, linhas, cortada });
  }
  return planilhas;
}
