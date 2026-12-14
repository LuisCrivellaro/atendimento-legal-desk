// Arquivos na conversa do Atendimento (08/12/2026, docs/ARQUIVOS_RECEBIDOS_2026-12-08.md): que prévia cada tipo tem na
// tela, a leitura do texto de Word (.docx) e Excel (.xlsx) para a prévia e quando "Tentar de novo" pode buscar de novo
// um arquivo do cliente que não foi guardado. O original nunca é alterado: a prévia só lê.
// 14/12/2026 (docs/ARQUIVOS_CLIENTE_BUSCA_2026-12-14.md): arquivo do cliente que ficou sem o original e sem motivo
// gravado (foto com "Pré-visualização indisponível") também pode ser buscado no WhatsApp, sozinho ou pelo botão.
import type { Conversa, Mensagem } from '../mock-data';
import { nomeDeExibicao } from '../nome-arquivo';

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

// ---------- Arquivo do cliente ainda sem o original guardado ----------

/** Tempo que a chegada (webhook) tem para guardar o arquivo; antes disso a tela mostra "Guardando…" e ninguém busca. */
export const ESPERA_ARQUIVO_MS = 2 * 60000;
/** Intervalo entre buscas automáticas no WhatsApp (monitor de 5 min e conversa aberta). */
export const ESPERA_NOVA_BUSCA_MS = 5 * 60000;
/** Buscas automáticas por mensagem. Depois delas só a equipe busca, pelo botão (sem limite). */
export const MAX_BUSCAS_ARQUIVO = 3;
/** O monitor só busca sozinho arquivos das últimas 72 h (o link do WhatsApp pode deixar de valer); fica o botão. */
export const JANELA_BUSCA_ARQUIVO_MS = 72 * 3600000;

const TIPOS_ARQUIVO = new Set<string>(['imagem', 'documento', 'video']);
const chegadaDe = (m: Pick<Mensagem, 'recebidaEm' | 'dataHora'>) => Date.parse(m.recebidaEm ?? m.dataHora ?? '') || 0;

/** Marcação que o webhook grava no lugar do nome enquanto o arquivo não é guardado ("[imagem recebido pelo WhatsApp]"). */
export const nomeProvisorio = (nome: string | undefined) => /^\[.*\]$/.test((nome ?? '').trim());

/** Arquivo do cliente (foto, documento, vídeo, figurinha) sem o original guardado. Áudio tem caminho próprio. */
export function arquivoSemOriginal(m: Mensagem): boolean {
  return m.de === 'cliente' && !m.path && !m.apagadaParaTodos && m.tipo !== 'audio'
    && (!!m.erroArquivo || (!!m.arquivo && TIPOS_ARQUIVO.has(m.tipo ?? '')));
}

/** Chegou há menos de 2 min e ainda não falhou: a chegada pode estar guardando o arquivo agora. */
export function arquivoChegando(m: Mensagem, agora = Date.now()): boolean {
  const t = chegadaDe(m);
  return arquivoSemOriginal(m) && !m.erroArquivo && !m.buscaArquivo && t > 0 && agora - t < ESPERA_ARQUIVO_MS;
}

/** Nome para a tela: o original quando já se sabe; senão o tipo ("Foto do cliente"), nunca a marcação entre colchetes. */
export function rotuloArquivo(m: Pick<Mensagem, 'arquivo' | 'tipo'>): string {
  if (m.arquivo && !nomeProvisorio(m.arquivo)) return m.arquivo;
  return m.tipo === 'imagem' ? 'Foto do cliente' : m.tipo === 'video' ? 'Vídeo do cliente' : 'Documento do cliente';
}

/** Por que "Tentar de novo" / "Buscar no WhatsApp" não vale para esta mensagem (null: pode buscar). */
export function motivoNaoGuardaDeNovo(m: Mensagem | undefined): string | null {
  if (!m) return 'Mensagem não encontrada nesta conversa.';
  if (m.de !== 'cliente') return 'Só arquivos recebidos do cliente.';
  if (m.path) return 'O arquivo já está guardado.';
  if (m.apagadaParaTodos) return 'Mensagem apagada.';
  // Antes (08/12/2026) só valia com falha gravada: a foto que ficou sem arquivo e sem motivo não tinha saída.
  if (!arquivoSemOriginal(m)) return 'Esta mensagem não tem arquivo.';
  if (m.erroArquivoFinal) return 'Outra tentativa não resolve este caso. Peça ao cliente para reenviar.';
  if (m.canal !== 'ultramsg' || !m.idExterno) return 'Sem o registro do WhatsApp para buscar o arquivo de novo. Peça ao cliente para reenviar.';
  return null;
}

/**
 * Busca automática vale agora (monitor e conversa aberta): pode buscar, não está chegando, não esgotou as 3 buscas e a
 * última foi há 5 min ou mais. `janelaMs`: só arquivos que chegaram nesse intervalo (o monitor usa 72 h).
 */
export function buscaAutomaticaPendente(m: Mensagem, agora = Date.now(), janelaMs?: number): boolean {
  if (motivoNaoGuardaDeNovo(m) !== null || arquivoChegando(m, agora)) return false;
  if (janelaMs !== undefined) { const t = chegadaDe(m); if (!t || agora - t > janelaMs) return false; }
  const b = m.buscaArquivo;
  if ((b?.tentativas ?? 0) >= MAX_BUSCAS_ARQUIVO) return false;
  return !b || agora - (Date.parse(b.ultimaEm) || 0) >= ESPERA_NOVA_BUSCA_MS;
}

/** Quando o monitor deve voltar a esta conversa (a busca mais próxima entre os arquivos ainda sem original). */
export function proximaBuscaArquivos(c: Pick<Conversa, 'mensagens'>, agora: number): string | undefined {
  let menor = Infinity;
  for (const m of c.mensagens) {
    if (motivoNaoGuardaDeNovo(m) !== null) continue;
    const t = chegadaDe(m);
    if (!t || agora - t > JANELA_BUSCA_ARQUIVO_MS) continue;
    const b = m.buscaArquivo;
    if ((b?.tentativas ?? 0) >= MAX_BUSCAS_ARQUIVO) continue;
    menor = Math.min(menor, Math.max(t + ESPERA_ARQUIVO_MS, b ? (Date.parse(b.ultimaEm) || 0) + ESPERA_NOVA_BUSCA_MS : 0));
  }
  return Number.isFinite(menor) ? new Date(menor).toISOString() : undefined;
}

/**
 * Marca da conversa lida pelo monitor (`dados.arquivosPendentes.proxima`, filtrada no banco): existe enquanto houver
 * arquivo do cliente a buscar sozinho; some quando não há mais.
 */
export function marcarArquivosPendentes<T extends Pick<Conversa, 'mensagens' | 'arquivosPendentes'>>(c: T, agora: Date): T {
  const proxima = proximaBuscaArquivos(c, agora.getTime());
  if (proxima === c.arquivosPendentes?.proxima) return c;
  return { ...c, arquivosPendentes: proxima ? { proxima } : undefined };
}

/** Texto gravado na mensagem quando o arquivo não foi guardado (`final`: outra tentativa não resolve). */
export const textoErroArquivo = (f: { erro: string; final?: boolean | undefined }) => f.final
  ? `Arquivo não guardado (${f.erro}).`
  : `Arquivo não guardado (${f.erro}). Use "Tentar de novo" ou peça ao cliente para reenviar.`;

/** Resultado da tentativa de guardar o arquivo de uma mensagem do cliente (chegada, monitor, conversa aberta ou botão). */
export type ResultadoArquivoCliente =
  | { situacao: 'guardado'; nome: string; path: string; mime: string }
  | { situacao: 'falha'; erro: string; final?: boolean | undefined; nome?: string | undefined };

const tipoPeloMime = (mime: string): 'imagem' | 'video' | 'documento' => mime.startsWith('image/') ? 'imagem' : mime.startsWith('video/') ? 'video' : 'documento';

/**
 * Grava o resultado na mensagem (puro, dentro do CAS da conversa). Só mexe em mensagem do cliente ainda sem arquivo:
 * - guardado: nome original, caminho, tipo pelo arquivo; com pasta no Drive, a cópia é marcada para a próxima volta;
 * - falha: o motivo fica escrito (e o nome original, se o WhatsApp mandou).
 * `automatica`: conta a busca (no máximo 3). `adiar`: a leitura do WhatsApp falhou antes de chegar à mensagem; só
 * empurra a próxima busca, sem gastar tentativa nem escrever falha. A marca do monitor é recalculada no fim.
 */
export function aplicarArquivoCliente<T extends Pick<Conversa, 'mensagens' | 'arquivosPendentes' | 'timeline' | 'pastaDrive' | 'driveSincronia'>>(c: T, mensagemId: string, r: ResultadoArquivoCliente | 'adiar', agora: Date, o: { automatica?: boolean; evento?: string } = {}): T {
  const m = c.mensagens.find(x => x.id === mensagemId);
  if (!m || m.de !== 'cliente' || m.path || m.apagadaParaTodos) return c;
  const em = agora.toISOString();
  let nova: Mensagem;
  let x: T = c;
  if (r === 'adiar') {
    nova = { ...m, buscaArquivo: { tentativas: m.buscaArquivo?.tentativas ?? 0, ultimaEm: em } };
  } else if (r.situacao === 'guardado') {
    nova = { ...m, arquivo: r.nome, path: r.path, salvoStart: true, tipo: tipoPeloMime(r.mime), erroArquivo: undefined, erroArquivoFinal: undefined, buscaArquivo: undefined, ...(m.figurinha || m.tipoWhatsApp === 'sticker' ? { figurinha: true } : {}) };
    if (o.evento) x = { ...x, timeline: [...(c.timeline ?? []), { data: em, evento: o.evento }] };
    // Pasta já existe: a cópia ao Drive entra na próxima volta do monitor, mesmo que esta chamada não chegue a copiar.
    if (c.pastaDrive?.id && !nova.figurinha) x = { ...x, driveSincronia: { ...(c.driveSincronia ?? {}), verificadoEm: c.driveSincronia?.verificadoEm ?? em, proxima: c.driveSincronia?.proxima && c.driveSincronia.proxima < em ? c.driveSincronia.proxima : em } };
  } else {
    nova = {
      ...m, erroArquivo: textoErroArquivo(r), erroArquivoFinal: r.final ? true : undefined,
      ...(o.automatica ? { buscaArquivo: { tentativas: (m.buscaArquivo?.tentativas ?? 0) + 1, ultimaEm: em } } : {}),
      ...(r.nome && (!m.arquivo || nomeProvisorio(m.arquivo)) ? { arquivo: nomeDeExibicao(r.nome, m.arquivo ?? 'arquivo') } : {}),
    };
  }
  x = { ...x, mensagens: c.mensagens.map(y => (y.id === mensagemId ? nova : y)) };
  return marcarArquivosPendentes(x, agora);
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
