import JSZip from 'jszip';
import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * A25 (plano de 08/12/2026): a IA jurídica não quebra com anexo que não é PDF nem imagem, lê Word, OpenDocument e
 * texto como texto, diz o que não leu, tem tempo-limite e cota diária.
 */

const mocks = vi.hoisted(() => ({
  streamText: vi.fn(),
  legalAI: vi.fn(),
  monitoramento: new Map<string, Record<string, unknown>>(),
  falhaBanco: false,
}));
vi.mock('@tanstack/react-start', () => ({
  createServerFn: () => {
    const b = { middleware: () => b, inputValidator: () => b, handler: (fn: unknown) => fn };
    return b;
  },
}));
vi.mock('@tanstack/react-start/server', () => ({ getRequest: () => new Request('http://localhost'), setResponseHeader: vi.fn() }));
vi.mock('@/integrations/supabase/auth-middleware', () => ({ requireSupabaseAuth: {} }));
vi.mock('@/lib/legal/run-id.server', () => ({ createLovableAiGatewayRunIdFetch: () => ({ fetch, getRunId: () => undefined }), getLovableAiGatewayRunId: () => undefined }));
vi.mock('ai', async (original) => ({ ...(await original<typeof import('ai')>()), streamText: mocks.streamText }));

/** ana_monitoramento falso, com a condição de versão (`estado->>chamadas`) que o banco aplica. */
function bancoCota() {
  const q = (filtros: Record<string, string> = {}) => {
    const b = {
      select: () => b,
      eq: (campo: string, valor: string) => { filtros[campo] = valor; return b; },
      maybeSingle: async () => {
        if (mocks.falhaBanco) return { data: null, error: { message: 'fora do ar' } };
        const estado = mocks.monitoramento.get(filtros['id'] ?? '');
        return { data: estado ? { estado } : null, error: null };
      },
    };
    return b;
  };
  return {
    from: () => ({
      select: () => q(),
      insert: (linha: { id: string; estado: Record<string, unknown> }) => ({
        select: async () => {
          if (mocks.monitoramento.has(linha.id)) return { data: null, error: { code: '23505' } };
          mocks.monitoramento.set(linha.id, linha.estado);
          return { data: [{ id: linha.id }], error: null };
        },
      }),
      update: (linha: { estado: Record<string, unknown> }) => {
        const filtros: Record<string, string> = {};
        const b = {
          eq: (campo: string, valor: string) => { filtros[campo] = valor; return b; },
          select: async () => {
            const atual = mocks.monitoramento.get(filtros['id'] ?? '');
            if (!atual || String(atual['chamadas']) !== filtros['estado->>chamadas']) return { data: [], error: null };
            mocks.monitoramento.set(filtros['id'] ?? '', linha.estado);
            return { data: [{ id: filtros['id'] }], error: null };
          },
        };
        return b;
      },
    }),
  };
}
vi.mock('@/integrations/supabase/client.server', () => ({ supabaseAdmin: bancoCota() }));

import { leituraAnexo, prepararAnexosIA, textoDoAnexo, textoDoOdtXml, textoDoWordXml, LIMITE_TEXTO_DOCUMENTO } from '@/lib/legal/anexos-ia';
import { diaSaoPaulo, limiteDiarioIAJuridica, reservarChamadaIAJuridica, LIMITE_PADRAO_IA_JURIDICA } from '@/lib/legal/cota-ia.server';

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const ODT = 'application/vnd.oasis.opendocument.text';

async function docx(xmlCorpo: string) {
  const zip = new JSZip();
  zip.file('word/document.xml', `<?xml version="1.0"?><w:document xmlns:w="w"><w:body>${xmlCorpo}</w:body></w:document>`);
  return zip.generateAsync({ type: 'uint8array' });
}

afterEach(() => {
  vi.useRealTimers();
  mocks.monitoramento.clear();
  mocks.falhaBanco = false;
  vi.clearAllMocks();
});

describe('formato de cada anexo', () => {
  it('PDF e imagem vão como arquivo; Word, OpenDocument e texto como texto; o resto fica de fora', () => {
    expect(leituraAnexo('application/pdf', 'a.pdf')).toBe('arquivo');
    expect(leituraAnexo('image/jpeg', 'foto.jpg')).toBe('arquivo');
    expect(leituraAnexo(DOCX, 'peticao.docx')).toBe('docx');
    expect(leituraAnexo(ODT, 'ata.odt')).toBe('odt');
    expect(leituraAnexo('text/plain', 'nota.txt')).toBe('texto');
    expect(leituraAnexo('application/zip', 'provas.zip')).toBe('nao-lido');
    expect(leituraAnexo('audio/ogg', 'audio.ogg')).toBe('nao-lido');
    expect(leituraAnexo('image/heic', 'foto.heic')).toBe('nao-lido');
    expect(leituraAnexo('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'calculo.xlsx')).toBe('nao-lido');
  });
  it('sem tipo gravado, decide pela extensão', () => {
    expect(leituraAnexo('application/octet-stream', 'laudo.PDF')).toBe('arquivo');
    expect(leituraAnexo('', 'contrato.docx')).toBe('docx');
    expect(leituraAnexo(undefined, 'qualquer.bin')).toBe('nao-lido');
  });
});

describe('texto do Word e do OpenDocument', () => {
  it('Word: parágrafos, tabulação, quebra de linha, entidades; texto apagado e código de campo ficam de fora', () => {
    const xml = '<w:p><w:r><w:t>Reclamante:</w:t></w:r><w:r><w:tab/><w:t>Ana &amp; Souza</w:t></w:r></w:p>'
      + '<w:p><w:r><w:t xml:space="preserve">Linha 1</w:t><w:br/><w:t>Linha 2</w:t></w:r><w:r><w:delText>apagado</w:delText></w:r>'
      + '<w:r><w:instrText> PAGE </w:instrText></w:r></w:p>';
    expect(textoDoWordXml(xml)).toBe('Reclamante:\tAna & Souza\nLinha 1\nLinha 2');
  });
  it('OpenDocument: parágrafos, títulos, espaços repetidos e comentários fora', () => {
    const xml = '<office:text><text:h>Fatos</text:h><text:p>Admitida em<text:s text:c="2"/>2020<office:annotation><text:p>nota</text:p></office:annotation></text:p></office:text>';
    expect(textoDoOdtXml(xml)).toBe('Fatos\nAdmitida em  2020');
  });
  it('lê o .docx de verdade (zip com word/document.xml)', async () => {
    const bytes = await docx('<w:p><w:r><w:t>Transcrição da consulta</w:t></w:r></w:p>');
    expect(await textoDoAnexo(bytes, 'docx')).toBe('Transcrição da consulta');
  });
});

describe('preparação dos anexos', () => {
  const prefixo = 'u1/caso/';
  it('caso com Word, ZIP e PDF: o PDF vai como arquivo, o Word como texto, o ZIP na lista do que não foi lido', async () => {
    const word = await docx('<w:p><w:r><w:t>Fatos narrados pelo cliente</w:t></w:r></w:p>');
    const bytes: Record<string, Uint8Array> = { 'u1/caso/a.pdf': new TextEncoder().encode('%PDF-1.4'), 'u1/caso/b.docx': word, 'u1/caso/c.zip': new Uint8Array([80, 75]) };
    const baixar = vi.fn(async (p: string) => bytes[p] ?? null);
    const r = await prepararAnexosIA([
      { nome: 'a.pdf', mime: 'application/pdf', path: 'u1/caso/a.pdf', bytes: 8 },
      { nome: 'b.docx', mime: DOCX, path: 'u1/caso/b.docx', bytes: word.length },
      { nome: 'c.zip', mime: 'application/zip', path: 'u1/caso/c.zip', bytes: 2 },
    ], prefixo, baixar);
    expect(r.arquivos.map(f => [f.nome, f.mime])).toEqual([['a.pdf', 'application/pdf']]);
    expect(r.textos).toEqual([{ nome: 'b.docx', texto: 'Fatos narrados pelo cliente' }]);
    expect(r.limitacoes).toEqual(['c.zip: formato que a IA não lê (ZIP); revisão humana necessária']);
    expect(baixar).not.toHaveBeenCalledWith('u1/caso/c.zip');
  });
  it('regras de antes continuam: pasta de outra conta, tamanho e arquivo que não baixa', async () => {
    const r = await prepararAnexosIA([
      { nome: 'alheio.pdf', mime: 'application/pdf', path: 'outra/caso/x.pdf', bytes: 1 },
      { nome: 'grande.pdf', mime: 'application/pdf', path: 'u1/caso/g.pdf', bytes: 11 * 1024 * 1024 },
      { nome: 'sumiu.pdf', mime: 'application/pdf', path: 'u1/caso/s.pdf', bytes: 1 },
    ], prefixo, async () => null);
    expect(r.limitacoes).toEqual([
      'alheio.pdf: acesso indisponível',
      'grande.pdf: não examinado nesta análise, limite de tamanho; revisão humana necessária',
      'sumiu.pdf: arquivo inacessível',
    ]);
  });
  it('arquivo sem tamanho gravado (registro da consulta) é conferido depois de baixar', async () => {
    const grande = new Uint8Array(10 * 1024 * 1024 + 1);
    const r = await prepararAnexosIA([{ nome: 'Transcrição da consulta - reuniao.pdf', mime: 'application/pdf', path: 'u1/caso/consulta/x.pdf', bytes: 0 }], prefixo, async () => grande);
    expect(r.arquivos).toEqual([]);
    expect(r.limitacoes).toEqual(['Transcrição da consulta - reuniao.pdf: não examinado nesta análise, limite de tamanho; revisão humana necessária']);
  });
  it('texto longo é cortado e o corte entra na lista; Word sem texto também', async () => {
    const longo = new TextEncoder().encode('x'.repeat(LIMITE_TEXTO_DOCUMENTO + 10));
    const vazio = await docx('');
    const r = await prepararAnexosIA([
      { nome: 'longo.txt', mime: 'text/plain', path: 'u1/caso/l.txt', bytes: longo.length },
      { nome: 'vazio.docx', mime: DOCX, path: 'u1/caso/v.docx', bytes: vazio.length },
    ], prefixo, async p => (p.endsWith('l.txt') ? longo : vazio));
    expect(r.textos[0]?.texto).toHaveLength(LIMITE_TEXTO_DOCUMENTO);
    expect(r.limitacoes[0]).toMatch(/^longo\.txt: só o começo foi lido/);
    expect(r.limitacoes[1]).toBe('vazio.docx: texto não extraído; revisão humana necessária');
  });
});

describe('cota diária da IA jurídica', () => {
  const agora = new Date('2026-12-08T23:30:00-03:00');
  it('conta no dia de São Paulo e para no limite', async () => {
    const db = bancoCota() as never;
    expect(diaSaoPaulo(agora)).toBe('2026-12-08');
    expect(await reservarChamadaIAJuridica(db, agora, 2)).toEqual({ ok: true, usadas: 1, limite: 2 });
    expect(await reservarChamadaIAJuridica(db, agora, 2)).toEqual({ ok: true, usadas: 2, limite: 2 });
    expect(await reservarChamadaIAJuridica(db, agora, 2)).toEqual({ ok: false, usadas: 2, limite: 2 });
    expect(await reservarChamadaIAJuridica(db, new Date('2026-12-09T00:10:00-03:00'), 2)).toEqual({ ok: true, usadas: 1, limite: 2 });
  });
  it('banco fora do ar não trava o trabalho jurídico', async () => {
    mocks.falhaBanco = true;
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect((await reservarChamadaIAJuridica(bancoCota() as never, agora, 1)).ok).toBe(true);
  });
  it('limite pelo segredo, com 80 por dia quando não há segredo ou ele é inválido', () => {
    expect(limiteDiarioIAJuridica({})).toBe(LIMITE_PADRAO_IA_JURIDICA);
    expect(limiteDiarioIAJuridica({ IA_JURIDICA_LIMITE_DIARIO: '25' })).toBe(25);
    expect(limiteDiarioIAJuridica({ IA_JURIDICA_LIMITE_DIARIO: 'muito' })).toBe(LIMITE_PADRAO_IA_JURIDICA);
  });
});

describe('chamada da IA jurídica', () => {
  it('não manda ao modelo arquivo que não é PDF nem imagem e para em 4 minutos', async () => {
    vi.useFakeTimers();
    process.env['LOVABLE_API_KEY'] = 'teste';
    let enviado: { messages: { content: { type: string; mediaType?: string }[] }[] } | undefined;
    mocks.streamText.mockImplementation((opcoes: { abortSignal: AbortSignal; messages: never }) => {
      enviado = opcoes as never;
      return { output: new Promise((_, falhar) => opcoes.abortSignal.addEventListener('abort', () => falhar(new Error('abortado')))) };
    });
    const { legalAI, LIMITE_IA_JURIDICA_MS } = await import('@/lib/legal/ai.server');
    const chamada = legalAI('petition', '{}', 'Trabalhista', '', [
      { nome: 'a.pdf', mime: 'application/pdf', bytes: new Uint8Array([1]) },
      { nome: 'b.zip', mime: 'application/zip', bytes: new Uint8Array([2]) },
    ]);
    const resultado = expect(chamada).rejects.toThrow('A IA jurídica não respondeu em 4 minutos. Nada foi alterado; tente de novo.');
    await vi.advanceTimersByTimeAsync(LIMITE_IA_JURIDICA_MS);
    await resultado;
    expect(enviado?.messages[0]?.content.filter(p => p.type === 'file').map(p => p.mediaType)).toEqual(['application/pdf']);
  });
});
