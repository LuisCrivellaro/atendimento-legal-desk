// Mensagem de voz do WhatsApp (07/12/2026). O UltraMsg (POST /messages/voice, documentação oficial conferida em
// 07/12/2026) aceita só áudio no codec Opus, por link HTTP ou base64, até 16 MB. O Chrome e o Edge gravam Opus dentro
// de WebM; o Firefox grava Opus dentro de OGG, que é o arquivo das notas de voz do WhatsApp.
// Este módulo troca só o envelope (WebM → OGG): os pacotes Opus passam sem recodificar, então não há perda de som nem
// dependência nova. Puro (sem DOM nem Node): roda no navegador antes do upload e no servidor na conferência do arquivo.

/** Limite do UltraMsg para nota de voz e áudio (16 MB). */
export const LIMITE_AUDIO_BYTES = 16 * 1024 * 1024;

const OGGS = [0x4f, 0x67, 0x67, 0x53];
const ascii = (s: string) => Uint8Array.from(s, (ch) => ch.charCodeAt(0));
const comecaCom = (b: Uint8Array, sig: ArrayLike<number>, deslocamento = 0) => {
  for (let i = 0; i < sig.length; i++) if (b[deslocamento + i] !== sig[i]) return false;
  return true;
};

// CRC do OGG: polinômio 0x04C11DB7, sem reflexão, começa em 0, sem inversão final (RFC 3533).
const TABELA_CRC = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let r = i << 24;
    for (let j = 0; j < 8; j++) r = r & 0x80000000 ? (r << 1) ^ 0x04c11db7 : r << 1;
    t[i] = r >>> 0;
  }
  return t;
})();

export function crcOgg(bytes: Uint8Array): number {
  let crc = 0;
  for (let i = 0; i < bytes.length; i++) crc = ((crc << 8) ^ TABELA_CRC[((crc >>> 24) ^ bytes[i]!) & 0xff]!) >>> 0;
  return crc >>> 0;
}

/** Amostras (a 48 kHz) de um pacote Opus, lidas do byte TOC (RFC 6716, seção 3.1). */
export function amostrasOpus(pacote: Uint8Array): number {
  const toc = pacote[0];
  if (toc === undefined) return 0;
  const config = toc >> 3;
  const quadro = config < 12 ? [480, 960, 1920, 2880][config & 3]! : config < 16 ? [480, 960][config & 1]! : [120, 240, 480, 960][config & 3]!;
  const c = toc & 3;
  const quadros = c === 0 ? 1 : c === 3 ? (pacote[1] ?? 0) & 0x3f : 2;
  return quadro * quadros;
}

// ---------------------------------------------------------------------------------------------------------------
// Leitura de WebM (EBML/Matroska): só o necessário para tirar os pacotes Opus da trilha de áudio.

function lerId(b: Uint8Array, p: number): { id: number; tamanho: number } | undefined {
  const primeiro = b[p];
  if (primeiro === undefined) return undefined;
  let tamanho = 1;
  let mascara = 0x80;
  while (tamanho <= 4 && !(primeiro & mascara)) { mascara >>= 1; tamanho++; }
  if (tamanho > 4 || p + tamanho > b.length) return undefined;
  let id = 0;
  for (let i = 0; i < tamanho; i++) id = id * 256 + b[p + i]!;
  return { id, tamanho };
}

function lerVint(b: Uint8Array, p: number): { valor: number; tamanho: number; desconhecido: boolean } | undefined {
  const primeiro = b[p];
  if (primeiro === undefined) return undefined;
  let tamanho = 1;
  let mascara = 0x80;
  while (tamanho <= 8 && !(primeiro & mascara)) { mascara >>= 1; tamanho++; }
  if (tamanho > 8 || p + tamanho > b.length) return undefined;
  let valor = primeiro & (mascara - 1);
  let todosUm = valor === mascara - 1;
  for (let i = 1; i < tamanho; i++) {
    const x = b[p + i]!;
    valor = valor * 256 + x;
    if (x !== 0xff) todosUm = false;
  }
  return { valor, tamanho, desconhecido: todosUm };
}

const lerUint = (b: Uint8Array) => b.reduce((a, x) => a * 256 + x, 0);
const lerFloat = (b: Uint8Array) => {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  return b.byteLength === 4 ? v.getFloat32(0) : b.byteLength === 8 ? v.getFloat64(0) : 0;
};

const ID = {
  Segment: 0x18538067, Tracks: 0x1654ae6b, TrackEntry: 0xae, Audio: 0xe1, Cluster: 0x1f43b675, BlockGroup: 0xa0,
  TrackNumber: 0xd7, CodecID: 0x86, CodecPrivate: 0x63a2, CodecDelay: 0x56aa, Channels: 0x9f, SamplingFrequency: 0xb5,
  SimpleBlock: 0xa3, Block: 0xa1,
} as const;
/** Elementos em que a leitura entra (o resto é pulado pelo tamanho). Aceitam tamanho desconhecido (gravação ao vivo). */
const CONTEINERES = new Set<number>([ID.Segment, ID.Tracks, ID.TrackEntry, ID.Audio, ID.Cluster, ID.BlockGroup]);

interface Trilha { numero?: number; codec?: string; privado?: Uint8Array; atrasoNs?: number; canais?: number; taxa?: number }

/** Quadros de um Block/SimpleBlock (com os três tipos de "lacing" do Matroska). */
function quadrosDoBloco(dados: Uint8Array): { trilha: number; quadros: Uint8Array[] } | undefined {
  const t = lerVint(dados, 0);
  if (!t) return undefined;
  let p = t.tamanho + 2; // número da trilha + tempo relativo (int16)
  const flags = dados[p];
  if (flags === undefined) return undefined;
  p++;
  const lacing = (flags >> 1) & 3;
  if (lacing === 0) return { trilha: t.valor, quadros: [dados.subarray(p)] };
  const n = (dados[p] ?? 0) + 1;
  p++;
  const tamanhos: number[] = [];
  if (lacing === 1) {
    // Xiph: cada tamanho em bytes de 255 somados, terminando num byte menor que 255.
    for (let i = 0; i < n - 1; i++) {
      let s = 0;
      for (;;) {
        const x = dados[p++];
        if (x === undefined) return undefined;
        s += x;
        if (x !== 255) break;
      }
      tamanhos.push(s);
    }
  } else if (lacing === 3) {
    // EBML: o primeiro tamanho inteiro, os demais como diferença com sinal.
    const primeiro = lerVint(dados, p);
    if (!primeiro) return undefined;
    p += primeiro.tamanho;
    tamanhos.push(primeiro.valor);
    for (let i = 1; i < n - 1; i++) {
      const d = lerVint(dados, p);
      if (!d) return undefined;
      p += d.tamanho;
      tamanhos.push(tamanhos[i - 1]! + d.valor - (2 ** (7 * d.tamanho - 1) - 1));
    }
  } else {
    // Tamanho fixo: o restante dividido igualmente.
    const resto = dados.length - p;
    if (resto % n) return undefined;
    for (let i = 0; i < n - 1; i++) tamanhos.push(resto / n);
  }
  const usados = tamanhos.reduce((a, s) => a + s, 0);
  const ultimo = dados.length - p - usados;
  if (ultimo < 0 || tamanhos.some((s) => s < 0)) return undefined;
  tamanhos.push(ultimo);
  const quadros: Uint8Array[] = [];
  for (const s of tamanhos) { quadros.push(dados.subarray(p, p + s)); p += s; }
  return { trilha: t.valor, quadros };
}

// ---------------------------------------------------------------------------------------------------------------
// Escrita de OGG (RFC 3533) com Opus (RFC 7845).

function pagina(pacotes: Uint8Array[], o: { tipo: number; granulo: number; serie: number; sequencia: number }): Uint8Array {
  const lacos: number[] = [];
  for (const pac of pacotes) {
    let n = pac.length;
    while (n >= 255) { lacos.push(255); n -= 255; }
    lacos.push(n);
  }
  const corpo = pacotes.reduce((a, pac) => a + pac.length, 0);
  const out = new Uint8Array(27 + lacos.length + corpo);
  const v = new DataView(out.buffer);
  out.set(OGGS, 0);
  out[4] = 0;
  out[5] = o.tipo;
  v.setUint32(6, o.granulo % 2 ** 32, true);
  v.setUint32(10, Math.floor(o.granulo / 2 ** 32), true);
  v.setUint32(14, o.serie >>> 0, true);
  v.setUint32(18, o.sequencia, true);
  out[26] = lacos.length;
  out.set(lacos, 27);
  let p = 27 + lacos.length;
  for (const pac of pacotes) { out.set(pac, p); p += pac.length; }
  v.setUint32(22, crcOgg(out), true);
  return out;
}

const segmentosDe = (pac: Uint8Array) => Math.floor(pac.length / 255) + 1;

function cabecalhoOpus(canais: number, preSkip: number, taxa: number): Uint8Array {
  const b = new Uint8Array(19);
  const v = new DataView(b.buffer);
  b.set(ascii('OpusHead'));
  b[8] = 1;
  b[9] = canais;
  v.setUint16(10, preSkip, true);
  v.setUint32(12, taxa, true);
  v.setInt16(16, 0, true);
  b[18] = 0;
  return b;
}

function etiquetasOpus(): Uint8Array {
  const fornecedor = ascii('MANAGER ADV');
  const b = new Uint8Array(8 + 4 + fornecedor.length + 4);
  const v = new DataView(b.buffer);
  b.set(ascii('OpusTags'));
  v.setUint32(8, fornecedor.length, true);
  b.set(fornecedor, 12);
  v.setUint32(12 + fornecedor.length, 0, true);
  return b;
}

/** Pacotes Opus (e cabeçalho, se veio) → arquivo OGG pronto para nota de voz. */
export function oggDePacotes(pacotes: Uint8Array[], o: { cabecalho: Uint8Array; serie?: number }): Uint8Array {
  const serie = o.serie ?? 0x4d414456; // "MADV": um único fluxo por arquivo, não precisa ser aleatório
  const paginas: Uint8Array[] = [
    pagina([o.cabecalho], { tipo: 0x02, granulo: 0, serie, sequencia: 0 }),
    pagina([etiquetasOpus()], { tipo: 0, granulo: 0, serie, sequencia: 1 }),
  ];
  let granulo = 0;
  let sequencia = 2;
  let atual: Uint8Array[] = [];
  let segmentos = 0;
  const fechar = (ultima: boolean) => {
    paginas.push(pagina(atual, { tipo: ultima ? 0x04 : 0, granulo, serie, sequencia: sequencia++ }));
    atual = [];
    segmentos = 0;
  };
  pacotes.forEach((pac, i) => {
    const s = segmentosDe(pac);
    // Até ~1 s de som por página (50 pacotes de 20 ms) e nunca mais de 255 segmentos.
    if (atual.length && (segmentos + s > 255 || atual.length >= 50)) fechar(false);
    atual.push(pac);
    segmentos += s;
    granulo += amostrasOpus(pac);
    if (i === pacotes.length - 1) fechar(true);
  });
  const total = paginas.reduce((a, p) => a + p.length, 0);
  const out = new Uint8Array(total);
  let p = 0;
  for (const pg of paginas) { out.set(pg, p); p += pg.length; }
  return out;
}

export type ResultadoConversao = { ok: true; bytes: Uint8Array; duracaoSeg: number } | { ok: false; motivo: 'nao_webm' | 'sem_opus' | 'sem_audio' | 'invalido' | 'grande' };

/** WebM com Opus (gravação do Chrome/Edge) → OGG com os mesmos pacotes Opus. */
export function webmParaOgg(b: Uint8Array): ResultadoConversao {
  if (!comecaCom(b, [0x1a, 0x45, 0xdf, 0xa3])) return { ok: false, motivo: 'nao_webm' };
  const trilhas: Trilha[] = [];
  const blocos: { trilha: number; quadros: Uint8Array[] }[] = [];
  let p = 0;
  while (p < b.length) {
    const id = lerId(b, p);
    if (!id) break; // fim de gravação cortada no meio de um elemento: aproveita o que veio inteiro
    const tam = lerVint(b, p + id.tamanho);
    if (!tam) break;
    const inicio = p + id.tamanho + tam.tamanho;
    if (CONTEINERES.has(id.id)) {
      if (id.id === ID.TrackEntry) trilhas.push({});
      p = inicio;
      continue;
    }
    if (tam.desconhecido) return { ok: false, motivo: 'invalido' };
    const fim = inicio + tam.valor;
    if (fim > b.length) break;
    const dados = b.subarray(inicio, fim);
    const t = trilhas.at(-1);
    switch (id.id) {
      case ID.TrackNumber: if (t) t.numero = lerUint(dados); break;
      case ID.CodecID: if (t) t.codec = String.fromCharCode(...dados).replace(/\0+$/, ''); break;
      case ID.CodecPrivate: if (t) t.privado = dados; break;
      case ID.CodecDelay: if (t) t.atrasoNs = lerUint(dados); break;
      case ID.Channels: if (t) t.canais = lerUint(dados); break;
      case ID.SamplingFrequency: if (t) t.taxa = lerFloat(dados); break;
      case ID.SimpleBlock:
      case ID.Block: { const q = quadrosDoBloco(dados); if (q) blocos.push(q); break; }
      default: break;
    }
    p = fim;
  }
  const opus = trilhas.find((t) => t.codec === 'A_OPUS');
  if (!opus) return { ok: false, motivo: 'sem_opus' };
  const numero = opus.numero ?? 1;
  const pacotes = blocos.filter((x) => x.trilha === numero).flatMap((x) => x.quadros).filter((q) => q.length > 0);
  if (!pacotes.length) return { ok: false, motivo: 'sem_audio' };
  let cabecalho: Uint8Array;
  if (opus.privado && opus.privado.length >= 19 && comecaCom(opus.privado, ascii('OpusHead'))) cabecalho = opus.privado.slice();
  else {
    const canais = opus.canais ?? 1;
    if (canais < 1 || canais > 2) return { ok: false, motivo: 'invalido' };
    const preSkip = opus.atrasoNs ? Math.round((opus.atrasoNs * 48000) / 1e9) : 312;
    cabecalho = cabecalhoOpus(canais, Math.min(preSkip, 0xffff), Math.round(opus.taxa ?? 48000));
  }
  const bytes = oggDePacotes(pacotes, { cabecalho });
  if (bytes.length > LIMITE_AUDIO_BYTES) return { ok: false, motivo: 'grande' };
  const lido = lerOggOpus(bytes);
  return lido.ok ? { ok: true, bytes, duracaoSeg: lido.duracaoSeg } : { ok: false, motivo: 'invalido' };
}

export type LeituraOgg =
  | { ok: true; duracaoSeg: number; canais: number; paginas: number }
  | { ok: false; motivo: 'nao_ogg' | 'nao_opus' | 'truncado' | 'crc' | 'varios_fluxos' | 'sem_audio' | 'grande' };

/**
 * Confere um OGG/Opus página por página (assinatura, CRC, cabeçalho OpusHead, fluxo único) e lê a duração pela
 * posição da última página (amostras a 48 kHz menos o pre-skip). Servidor: conferência do áudio da equipe antes de
 * enviar e duração do áudio recebido.
 */
export function lerOggOpus(b: Uint8Array): LeituraOgg {
  if (b.length > LIMITE_AUDIO_BYTES) return { ok: false, motivo: 'grande' };
  if (!comecaCom(b, OGGS)) return { ok: false, motivo: 'nao_ogg' };
  let p = 0;
  let paginas = 0;
  let granulo = 0;
  let preSkip = 0;
  let canais = 0;
  let serie: number | undefined;
  while (p < b.length) {
    if (p + 27 > b.length || !comecaCom(b, OGGS, p) || b[p + 4] !== 0) return { ok: false, motivo: paginas ? 'truncado' : 'nao_ogg' };
    const n = b[p + 26]!;
    if (p + 27 + n > b.length) return { ok: false, motivo: 'truncado' };
    let corpo = 0;
    for (let i = 0; i < n; i++) corpo += b[p + 27 + i]!;
    const fim = p + 27 + n + corpo;
    if (fim > b.length) return { ok: false, motivo: 'truncado' };
    const v = new DataView(b.buffer, b.byteOffset + p, 27);
    const copia = b.slice(p, fim);
    copia.fill(0, 22, 26);
    if (crcOgg(copia) !== v.getUint32(22, true)) return { ok: false, motivo: 'crc' };
    const lo = v.getUint32(6, true);
    const hi = v.getUint32(10, true);
    const s = v.getUint32(14, true);
    if (paginas === 0) {
      const dados = b.subarray(p + 27 + n, fim);
      if (dados.length < 19 || !comecaCom(dados, ascii('OpusHead'))) return { ok: false, motivo: 'nao_opus' };
      canais = dados[9]!;
      preSkip = dados[10]! | (dados[11]! << 8);
      serie = s;
    } else if (s !== serie) return { ok: false, motivo: 'varios_fluxos' };
    // -1 (todos os bits ligados) = nenhum pacote termina nesta página.
    if (!(lo === 0xffffffff && hi === 0xffffffff)) granulo = hi * 2 ** 32 + lo;
    paginas++;
    p = fim;
  }
  if (paginas < 3) return { ok: false, motivo: 'sem_audio' };
  return { ok: true, duracaoSeg: Math.max(0, (granulo - preSkip) / 48000), canais, paginas };
}

/**
 * Tipo do áudio pelos primeiros bytes; o cabeçalho HTTP do provedor às vezes vem genérico
 * (application/octet-stream). Devolve undefined quando os bytes não são de um formato de áudio conhecido.
 */
export function tipoDeAudio(b: Uint8Array): string | undefined {
  if (comecaCom(b, OGGS)) return 'audio/ogg';
  if (comecaCom(b, [0x1a, 0x45, 0xdf, 0xa3])) return 'audio/webm';
  if (comecaCom(b, [0x23, 0x21, 0x41, 0x4d, 0x52])) return 'audio/amr';
  if (comecaCom(b, ascii('RIFF')) && comecaCom(b, ascii('WAVE'), 8)) return 'audio/wav';
  if (comecaCom(b, ascii('ftyp'), 4)) return 'audio/mp4';
  if (comecaCom(b, ascii('ID3'))) return 'audio/mpeg';
  const b0 = b[0], b1 = b[1];
  if (b0 === 0xff && b1 !== undefined) {
    if ((b1 & 0xf6) === 0xf0) return 'audio/aac'; // ADTS
    if ((b1 & 0xe0) === 0xe0 && (b1 & 0x06) !== 0) return 'audio/mpeg'; // quadro MPEG (camada 1–3)
  }
  return undefined;
}
