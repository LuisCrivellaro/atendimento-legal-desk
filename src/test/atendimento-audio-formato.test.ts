import { describe, expect, it } from 'vitest';
import { amostrasOpus, crcOgg, lerOggOpus, oggDePacotes, tipoDeAudio, webmParaOgg } from '@/lib/atendimento/ogg-opus';
import { caminhoAudioEquipe, caminhoAudioEquipeValido, caminhoDaConversa, duracaoAudio, duracaoDaMensagem, formatoGravacao } from '@/lib/atendimento/audio';

// Escritor mínimo de EBML só para montar WebMs de teste parecidos com os do MediaRecorder do Chrome
// (Segment e Cluster com tamanho desconhecido, CodecPrivate = OpusHead, um quadro por SimpleBlock).
const ascii = (s: string) => Uint8Array.from(s, ch => ch.charCodeAt(0));
const juntar = (partes: Uint8Array[]) => { const out = new Uint8Array(partes.reduce((a, p) => a + p.length, 0)); let o = 0; for (const p of partes) { out.set(p, o); o += p.length; } return out; };
function vint(n: number) {
  for (let len = 1; len <= 8; len++) {
    if (n < 2 ** (7 * len) - 1) {
      const b = new Uint8Array(len); let v = n;
      for (let i = len - 1; i >= 0; i--) { b[i] = v % 256; v = Math.floor(v / 256); }
      b[0]! |= 0x80 >> (len - 1);
      return b;
    }
  }
  throw new Error('grande');
}
const idBytes = (id: number) => { const out: number[] = []; let v = id; while (v > 0) { out.unshift(v % 256); v = Math.floor(v / 256); } return Uint8Array.from(out); };
const el = (id: number, ...filhos: Uint8Array[]) => { const corpo = juntar(filhos); return juntar([idBytes(id), vint(corpo.length), corpo]); };
const elAberto = (id: number, ...filhos: Uint8Array[]) => juntar([idBytes(id), Uint8Array.of(0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff), ...filhos]);
const uint = (id: number, v: number) => el(id, Uint8Array.of(v));
const float32 = (id: number, v: number) => { const b = new Uint8Array(4); new DataView(b.buffer).setFloat32(0, v); return el(id, b); };
function opusHead(canais = 1, preSkip = 312) {
  const b = new Uint8Array(19); const v = new DataView(b.buffer);
  b.set(ascii('OpusHead')); b[8] = 1; b[9] = canais; v.setUint16(10, preSkip, true); v.setUint32(12, 48000, true);
  return b;
}
/** Pacote Opus de 20 ms (CELT banda cheia, código 0) com conteúdo determinístico. */
const pacote20ms = (tamanho: number, semente: number) => Uint8Array.from({ length: tamanho }, (_, i) => i === 0 ? 0xf8 : (semente * 31 + i * 7) % 256);
const simples = (quadro: Uint8Array, tempo = 0) => el(0xa3, Uint8Array.of(0x81, 0, tempo, 0x80), quadro);
function webm(blocos: Uint8Array[], trilha: Uint8Array[] = [uint(0xd7, 1), el(0x86, ascii('A_OPUS')), el(0x63a2, opusHead()), el(0xe1, uint(0x9f, 1), float32(0xb5, 48000))]) {
  return juntar([
    el(0x1a45dfa3, el(0x4282, ascii('webm'))),
    elAberto(0x18538067,
      el(0x1549a966, uint(0x2ad7b1, 100)),
      el(0x1654ae6b, el(0xae, ...trilha)),
      elAberto(0x1f43b675, uint(0xe7, 0), ...blocos.slice(0, Math.ceil(blocos.length / 2))),
      elAberto(0x1f43b675, uint(0xe7, 1), ...blocos.slice(Math.ceil(blocos.length / 2)))),
  ]);
}
/** Pacotes de um OGG (para comparar com o que entrou no WebM). */
function pacotesOgg(b: Uint8Array) {
  const pacotes: Uint8Array[] = []; let atual: Uint8Array[] = []; let p = 0; const flags: number[] = []; const granulos: number[] = [];
  while (p < b.length) {
    const n = b[p + 26]!; flags.push(b[p + 5]!); const v = new DataView(b.buffer, b.byteOffset + p); granulos.push(v.getUint32(6, true));
    let q = p + 27 + n;
    for (let i = 0; i < n; i++) { const s = b[p + 27 + i]!; atual.push(b.subarray(q, q + s)); q += s; if (s < 255) { pacotes.push(juntar(atual)); atual = []; } }
    p = q;
  }
  return { pacotes, flags, granulos };
}

describe('WebM do Chrome vira OGG/Opus sem recodificar', () => {
  it('mantém cada pacote Opus, cabeçalho, CRC e duração', () => {
    const quadros = Array.from({ length: 120 }, (_, i) => pacote20ms(i % 7 === 0 ? 300 : 40 + (i % 50), i)); // 2,4 s; alguns passam de 255 bytes
    const r = webmParaOgg(webm(quadros.map((q, i) => simples(q, i % 200))));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.duracaoSeg).toBeCloseTo((120 * 960 - 312) / 48000, 5);
    const { pacotes, flags, granulos } = pacotesOgg(r.bytes);
    expect(String.fromCharCode(...pacotes[0]!.subarray(0, 8))).toBe('OpusHead');
    expect(String.fromCharCode(...pacotes[1]!.subarray(0, 8))).toBe('OpusTags');
    expect(pacotes.slice(2)).toEqual(quadros);
    expect(flags[0]).toBe(0x02); // início do fluxo
    expect(flags.at(-1)).toBe(0x04); // fim do fluxo
    expect(granulos.at(-1)).toBe(120 * 960);
    const lido = lerOggOpus(r.bytes);
    expect(lido).toMatchObject({ ok: true, canais: 1 });
  });

  it('lê blocos com lacing Xiph, EBML e fixo', () => {
    const q = [pacote20ms(10, 1), pacote20ms(300, 2), pacote20ms(25, 3)];
    const xiph = el(0xa3, Uint8Array.of(0x81, 0, 0, 0x82, 2, 10, 255, 45), ...q);
    // EBML: primeiro tamanho (10) inteiro; o segundo como diferença com sinal em 2 bytes (290 + 8191).
    const ebml = el(0xa3, Uint8Array.of(0x81, 0, 1, 0x86, 2), vint(10), vint(300 - 10 + (2 ** 13 - 1)), ...q);
    const iguais = [pacote20ms(30, 4), pacote20ms(30, 5)];
    const fixo = el(0xa3, Uint8Array.of(0x81, 0, 2, 0x84, 1), ...iguais);
    const r = webmParaOgg(webm([xiph, ebml, fixo]));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(pacotesOgg(r.bytes).pacotes.slice(2)).toEqual([...q, ...q, ...iguais]);
  });

  it('sem CodecPrivate monta o OpusHead pelos canais e pelo CodecDelay', () => {
    const trilha = [uint(0xd7, 1), el(0x86, ascii('A_OPUS')), el(0x56aa, Uint8Array.of(0x00, 0x63, 0x2e, 0xa0)), el(0xe1, uint(0x9f, 2), float32(0xb5, 48000))];
    const r = webmParaOgg(webm([simples(pacote20ms(50, 1)), simples(pacote20ms(50, 2)), simples(pacote20ms(50, 3))], trilha));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const head = pacotesOgg(r.bytes).pacotes[0]!;
    expect(head[9]).toBe(2);
    expect(head[10]! | (head[11]! << 8)).toBe(312); // 6,5 ms de atraso = 312 amostras a 48 kHz
  });

  it('recusa o que não serve para nota de voz', () => {
    expect(webmParaOgg(ascii('isto não é webm'))).toEqual({ ok: false, motivo: 'nao_webm' });
    expect(webmParaOgg(webm([simples(pacote20ms(40, 1))], [uint(0xd7, 1), el(0x86, ascii('A_VORBIS'))]))).toEqual({ ok: false, motivo: 'sem_opus' });
    expect(webmParaOgg(webm([]))).toEqual({ ok: false, motivo: 'sem_audio' });
  });
});

describe('conferência do OGG/Opus', () => {
  const valido = () => oggDePacotes(Array.from({ length: 60 }, (_, i) => pacote20ms(60, i)), { cabecalho: opusHead() });
  it('aceita o arquivo íntegro e lê a duração', () => {
    const r = lerOggOpus(valido());
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.duracaoSeg).toBeCloseTo((60 * 960 - 312) / 48000, 5);
  });
  it('recusa CRC errado, arquivo cortado, outro formato e OGG sem Opus', () => {
    const b = valido(); b[40]! ^= 0xff;
    expect(lerOggOpus(b)).toEqual({ ok: false, motivo: 'crc' });
    expect(lerOggOpus(valido().subarray(0, 200))).toEqual({ ok: false, motivo: 'truncado' });
    expect(lerOggOpus(ascii('ID3qualquer coisa'))).toEqual({ ok: false, motivo: 'nao_ogg' });
    const vorbis = oggDePacotes([pacote20ms(40, 1)], { cabecalho: Uint8Array.from([1, ...ascii('vorbis'), ...new Array(23).fill(0)]) });
    expect(lerOggOpus(vorbis)).toEqual({ ok: false, motivo: 'nao_opus' });
  });
  it('CRC do OGG confere com o valor de referência', () => {
    expect(crcOgg(ascii('123456789'))).toBe(0x89a1897f); // CRC-32/MPEG-2 sem inversão final (padrão do OGG)
  });
  it('conta as amostras pelo byte TOC', () => {
    expect(amostrasOpus(Uint8Array.of(0x00))).toBe(480); // SILK 10 ms
    expect(amostrasOpus(Uint8Array.of(0x08 | 1))).toBe(1920); // SILK 20 ms, dois quadros
    expect(amostrasOpus(Uint8Array.of(0xf8 | 3, 3))).toBe(2880); // CELT 20 ms, três quadros
    expect(amostrasOpus(Uint8Array.of(0x80))).toBe(120); // CELT 2,5 ms
  });
});

describe('tipo do áudio pelos bytes', () => {
  it('reconhece os formatos que o WhatsApp manda', () => {
    expect(tipoDeAudio(ascii('OggS\0\x02'))).toBe('audio/ogg');
    expect(tipoDeAudio(ascii('ID3\x04'))).toBe('audio/mpeg');
    expect(tipoDeAudio(Uint8Array.of(0xff, 0xfb, 0x90))).toBe('audio/mpeg');
    expect(tipoDeAudio(Uint8Array.of(0xff, 0xf1, 0x50))).toBe('audio/aac');
    expect(tipoDeAudio(ascii('\0\0\0\x20ftypM4A '))).toBe('audio/mp4');
    expect(tipoDeAudio(ascii('#!AMR\n'))).toBe('audio/amr');
    expect(tipoDeAudio(ascii('RIFF\0\0\0\0WAVEfmt '))).toBe('audio/wav');
    expect(tipoDeAudio(Uint8Array.of(0x1a, 0x45, 0xdf, 0xa3))).toBe('audio/webm');
    expect(tipoDeAudio(ascii('%PDF-1.7'))).toBeUndefined();
  });
});

describe('regras do áudio na conversa', () => {
  it('caminho só vale dentro da pasta do dono e da conversa', () => {
    expect(caminhoDaConversa('dono/conversa/x/audio.ogg', 'dono', 'conversa')).toBe(true);
    expect(caminhoDaConversa('dono/outra/x/audio.ogg', 'dono', 'conversa')).toBe(false);
    expect(caminhoDaConversa('outro/conversa/x/audio.ogg', 'dono', 'conversa')).toBe(false);
    expect(caminhoDaConversa('dono/conversa/../outra/audio.ogg', 'dono', 'conversa')).toBe(false);
    expect(caminhoDaConversa('dono/conversa/', 'dono', 'conversa')).toBe(false);
    expect(caminhoDaConversa(undefined, 'dono', 'conversa')).toBe(false);
  });
  it('áudio da equipe tem nome próprio, sem dado do cliente', () => {
    const p = caminhoAudioEquipe('dono', 'conversa', new Date('2026-12-07T15:04:05Z'), 'id');
    expect(p).toBe('dono/conversa/id/audio-equipe_2026-12-07-15-04-05.ogg');
    expect(caminhoAudioEquipeValido(p)).toBe(true);
    expect(caminhoAudioEquipeValido('dono/conversa/id/RG.pdf')).toBe(false);
  });
  it('formata a duração e lê a das mensagens antigas', () => {
    expect(duracaoAudio(7.4)).toBe('0:07');
    expect(duracaoAudio(65)).toBe('1:05');
    expect(duracaoAudio(undefined)).toBe('');
    expect(duracaoDaMensagem({ arquivo: 'Áudio 0:42' })).toBe(42);
    expect(duracaoDaMensagem({ duracaoSeg: 3.5, arquivo: 'Áudio 0:42' })).toBe(3.5);
  });
  it('grava em Opus: OGG no Firefox, WebM no Chrome, nada sem Opus', () => {
    expect(formatoGravacao(t => t === 'audio/ogg;codecs=opus' || t === 'audio/webm;codecs=opus')).toBe('audio/ogg;codecs=opus');
    expect(formatoGravacao(t => t === 'audio/webm;codecs=opus')).toBe('audio/webm;codecs=opus');
    expect(formatoGravacao(t => t === 'audio/mp4')).toBeUndefined();
  });
});
