/* eslint-disable @typescript-eslint/no-explicit-any -- dublês do Supabase e do UltraMsg, como nos demais testes de rota. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import JSZip from 'jszip';

const mocks = vi.hoisted(() => ({ salvar: vi.fn(), drive: vi.fn(), analisar: vi.fn(), admin: { from: vi.fn(), storage: { from: vi.fn() } } }));
vi.mock('@tanstack/react-start', () => ({ createServerFn: () => { const b = { middleware: () => b, inputValidator: () => b, handler: (fn: unknown) => fn }; return b; } }));
vi.mock('@/integrations/supabase/auth-middleware', () => ({ requireSupabaseAuth: {} }));
vi.mock('@/integrations/supabase/client.server', () => ({ supabaseAdmin: mocks.admin }));
vi.mock('@/lib/atendimento/ana.server', () => ({ atualizarConversa: mocks.salvar }));
vi.mock('@/lib/atendimento/arquivos-drive.server', () => ({ sincronizarArquivosDrive: mocks.drive }));
vi.mock('@/lib/documentos.server', () => ({ analisarAnexoDoCaso: mocks.analisar }));

import { caminhoArquivoCaso, nomeDeExibicao, nomeParaArmazenamento } from '@/lib/nome-arquivo';
import { ehPrograma, TIPO_GENERICO, tipoParaGuardar } from '@/lib/atendimento/arquivos-drive';
import { lerDocx, lerXlsx, motivoNaoGuardaDeNovo, tipoDePrevia } from '@/lib/atendimento/arquivo-conversa';
import { motivoRecusaArmazenamento, textoErroArquivo } from '@/lib/atendimento/midia-recebida.server';
import { guardarArquivoDeNovo } from '@/lib/atendimento/arquivo-recebido.functions';
import type { Mensagem } from '@/lib/mock-data';

/** Regra de chave do armazenamento (Supabase Storage, `isValidKey`): o que estiver fora disso é recusado. */
const CHAVE_ACEITA = /^(\w|\/|!|-|\.|\*|'|\(|\)| |&|\$|@|=|;|:|\+|,|\?)*$/;
const bytes = (...b: number[]) => new Uint8Array(b);

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.clearAllMocks(); });

describe('nome do arquivo no armazenamento', () => {
  it.each([
    ['Procuração assinada.pdf', 'Procuracao_assinada.pdf'],
    ['Comprovante de residência (1).PDF', 'Comprovante_de_residencia_1.pdf'],
    ['Contrato nº 3 – versão final.docx', 'Contrato_no_3_versao_final.docx'],
    ['CTPS digital 📄.jpeg', 'CTPS_digital.jpeg'],
    ['../../segredo.txt', 'segredo.txt'],
    ['.pdf', 'arquivo.pdf'],
    ['日本語.pdf', 'arquivo.pdf'],
    ['', 'arquivo'],
    ['Ação#[1]{2}%~^.xlsx', 'Acao_1_2.xlsx'],
  ])('"%s" vira "%s"', (original, seguro) => {
    expect(nomeParaArmazenamento(original)).toBe(seguro);
  });

  it('o caminho inteiro sempre passa na regra de chave do armazenamento, com o nome original guardado à parte', () => {
    for (const nome of ['Procuração.pdf', 'Certidão de nascimento – João.pdf', 'résumé ção ü ñ ß ø.txt', '日本語.pdf', 'a'.repeat(400) + '.pdf']) {
      const path = caminhoArquivoCaso('dono', 'caso', nome, 'id');
      expect(path).toMatch(CHAVE_ACEITA);
      expect(path.startsWith('dono/caso/id/')).toBe(true);
      expect(path.length).toBeLessThan(140);
    }
    expect(nomeDeExibicao('Procuração assinada.pdf', 'x')).toBe('Procuração assinada.pdf');
    expect(nomeDeExibicao('pasta/arquivo\u0000.pdf', 'x')).toBe('pasta_arquivo.pdf');
    expect(nomeDeExibicao(undefined, 'documento_1.pdf')).toBe('documento_1.pdf');
  });
});

describe('qualquer documento é guardado, menos programa', () => {
  it('formato não reconhecido vira arquivo genérico; reconhecido mantém o tipo', () => {
    expect(tipoParaGuardar(bytes(0x52, 0x61, 0x72, 0x21, 0x1a, 0x07), '', 'documentos.rar')).toBe(TIPO_GENERICO);
    expect(tipoParaGuardar(bytes(0x49, 0x49, 0x2a, 0x00), 'image/tiff', 'scan.tif')).toBe(TIPO_GENERICO);
    expect(tipoParaGuardar(new TextEncoder().encode('%PDF-1.7'), '', 'x.pdf')).toBe('application/pdf');
    // PDF com bytes antes da assinatura (a norma aceita até 1024).
    expect(tipoParaGuardar(new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode('%PDF-1.4')]), '', 'x.pdf')).toBe('application/pdf');
    expect(tipoParaGuardar(bytes(0x50, 0x4b, 0x03, 0x04), '', 'Petição.docx')).toBe('application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  });

  it('programa de Windows, Linux, Mac ou script nunca é guardado', () => {
    expect(tipoParaGuardar(bytes(0x4d, 0x5a, 1, 2), '', 'foto.jpg')).toBeUndefined();
    expect(ehPrograma(bytes(0x7f, 0x45, 0x4c, 0x46))).toBe(true);
    expect(ehPrograma(bytes(0xcf, 0xfa, 0xed, 0xfe))).toBe(true);
    expect(ehPrograma(bytes(1, 2, 3), 'atualizar.BAT')).toBe(true);
    expect(ehPrograma(bytes(1, 2, 3), 'boleto.pdf.exe')).toBe(true);
    expect(ehPrograma(bytes(1, 2, 3), 'Holerite.pdf')).toBe(false);
  });

  it('recusa do armazenamento é explicada sem repetir a mensagem dele (que traz o caminho com o nome)', () => {
    expect(motivoRecusaArmazenamento({ message: 'Invalid key: dono/caso/x/Procuração.pdf', statusCode: '400' })).toBe('nome');
    expect(motivoRecusaArmazenamento({ message: 'mime type application/zip is not supported', statusCode: '415' })).toBe('tipo');
    expect(motivoRecusaArmazenamento({ message: 'The object exceeded the maximum allowed size', status: 413 })).toBe('tamanho');
    expect(motivoRecusaArmazenamento(new Error('x'))).toBe('outro');
    expect(textoErroArquivo({ erro: 'falha de rede ao baixar o arquivo' })).toMatch(/Tentar de novo/);
    expect(textoErroArquivo({ erro: 'arquivo acima de 16 MB', final: true })).not.toMatch(/Tentar de novo/);
  });
});

describe('prévia na conversa', () => {
  it('cada formato tem a prévia certa; HTML e desconhecidos só baixam', () => {
    expect(tipoDePrevia('Procuração.PDF')).toBe('pdf');
    expect(tipoDePrevia('sem-extensao', 'application/pdf')).toBe('pdf');
    expect(tipoDePrevia('IMG_0001.HEIC')).toBe('imagem');
    expect(tipoDePrevia('video.mov')).toBe('video');
    expect(tipoDePrevia('extrato.csv')).toBe('texto');
    expect(tipoDePrevia('Petição.docx')).toBe('docx');
    expect(tipoDePrevia('Cálculo.xlsx')).toBe('planilha');
    expect(tipoDePrevia('antigo.doc')).toBe('nenhuma');
    expect(tipoDePrevia('pagina.html', 'text/html')).toBe('nenhuma');
    expect(tipoDePrevia('arquivo', 'application/octet-stream')).toBe('nenhuma');
  });

  it('lê o texto e as tabelas de um .docx', async () => {
    const zip = new JSZip();
    zip.file('word/document.xml', `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
      <w:p><w:r><w:t>Declaração de </w:t></w:r><w:r><w:t xml:space="preserve">hipossuficiência</w:t></w:r></w:p>
      <w:p><w:r><w:t>Nome:</w:t><w:tab/><w:t>Maria</w:t><w:br/><w:t>CPF</w:t></w:r></w:p>
      <w:tbl><w:tr><w:tc><w:p><w:r><w:t>Mês</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Valor</w:t></w:r></w:p></w:tc></w:tr>
      <w:tr><w:tc><w:p><w:r><w:t>Jan</w:t></w:r></w:p><w:p><w:r><w:t>Fev</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>R$ 10</w:t></w:r></w:p></w:tc></w:tr></w:tbl>
    </w:body></w:document>`);
    const r = await lerDocx(await zip.generateAsync({ type: 'uint8array' }));
    expect(r.cortado).toBe(false);
    expect(r.blocos[0]).toEqual({ tipo: 'paragrafo', texto: 'Declaração de hipossuficiência' });
    expect(r.blocos[1]).toEqual({ tipo: 'paragrafo', texto: 'Nome:\tMaria\nCPF' });
    expect(r.blocos[2]).toEqual({ tipo: 'tabela', linhas: [['Mês', 'Valor'], ['Jan\nFev', 'R$ 10']] });
  });

  it('lê os valores das planilhas de um .xlsx (texto compartilhado, número, texto na célula e lacunas)', async () => {
    const zip = new JSZip();
    zip.file('xl/workbook.xml', '<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Cálculo" sheetId="1" r:id="rId1"/></sheets></workbook>');
    zip.file('xl/_rels/workbook.xml.rels', '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>');
    zip.file('xl/sharedStrings.xml', '<sst><si><t>Verba</t></si><si><r><t>Hora </t></r><r><t>extra</t></r></si></sst>');
    zip.file('xl/worksheets/sheet1.xml', '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="inlineStr"><is><t>Total</t></is></c></row><row r="2"><c r="A2" t="s"><v>1</v></c><c r="B2"><v>1234.5</v></c><c r="C2" t="b"><v>1</v></c></row></sheetData></worksheet>');
    const [p] = await lerXlsx(await zip.generateAsync({ type: 'uint8array' }));
    expect(p).toEqual({ nome: 'Cálculo', cortada: false, linhas: [['Verba', '', 'Total'], ['Hora extra', '1234.5', 'VERDADEIRO']] });
  });

  it('"Tentar de novo" só para arquivo do cliente sem original que ainda pode ser buscado', () => {
    const base: Mensagem = { id: 'm', de: 'cliente', texto: '', hora: '10:00', canal: 'ultramsg', idExterno: 'false_x@c.us_ABC', erroArquivo: 'Arquivo não guardado (o armazenamento recusou o arquivo).' };
    expect(motivoNaoGuardaDeNovo(base)).toBeNull();
    expect(motivoNaoGuardaDeNovo({ ...base, path: 'dono/caso/x/a.pdf' })).toMatch(/já está guardado/);
    expect(motivoNaoGuardaDeNovo({ ...base, de: 'escritorio' })).toMatch(/recebidos do cliente/);
    expect(motivoNaoGuardaDeNovo({ ...base, erroArquivoFinal: true })).toMatch(/não resolve/);
    expect(motivoNaoGuardaDeNovo({ ...base, idExterno: undefined })).toMatch(/reenviar/);
    // 14/12/2026: a foto que ficou sem arquivo e sem motivo também pode ser buscada; texto e áudio não.
    expect(motivoNaoGuardaDeNovo({ ...base, erroArquivo: undefined, tipo: 'imagem', arquivo: '[imagem recebido pelo WhatsApp]' })).toBeNull();
    expect(motivoNaoGuardaDeNovo({ ...base, erroArquivo: undefined })).toMatch(/não tem arquivo/);
    expect(motivoNaoGuardaDeNovo({ ...base, erroArquivo: undefined, tipo: 'audio', arquivo: '[audio recebido pelo WhatsApp]' })).toMatch(/não tem arquivo/);
    expect(motivoNaoGuardaDeNovo({ ...base, apagadaParaTodos: { em: '2026-12-14T10:00:00Z', por: 'whatsapp' } })).toMatch(/apagada/);
    expect(motivoNaoGuardaDeNovo(undefined)).toMatch(/não encontrada/);
  });
});

describe('"Tentar de novo": busca o arquivo de novo no WhatsApp e guarda', () => {
  const DONO = '11111111-1111-4111-8111-111111111111';
  const CONVERSA = 'aaaaaaaa-0000-4000-8000-000000000001';
  const ID_WA = 'false_5511999600306@c.us_3EB0AAA';
  const handler = guardarArquivoDeNovo as unknown as (a: unknown) => Promise<{ ok: true; nome: string }>;
  const falhou = (): Mensagem => ({ id: `ultramsg:5511999600306:${ID_WA}`, de: 'cliente', tipo: 'documento', texto: '', hora: '10:00', canal: 'ultramsg', idExterno: ID_WA, arquivo: '[arquivo recebido pelo WhatsApp]', erroArquivo: 'Arquivo não guardado (o armazenamento recusou o arquivo). Peça ao cliente para reenviar ou mandar em PDF.' });

  function cenario(opcoes: { dono?: string; media?: string | null; upload?: { error: unknown }; mensagem?: Mensagem; documentos?: unknown[] } = {}) {
    vi.stubEnv('ULTRAMSG_INSTANCE_ID', 'inst'); vi.stubEnv('ULTRAMSG_TOKEN', 'tok');
    let conversa: any = { id: CONVERSA, mensagens: [opcoes.mensagem ?? falhou()], timeline: [] };
    const tabelas: Record<string, any[]> = {
      casos: [{ id: CONVERSA, owner_id: opcoes.dono ?? DONO, dados: conversa }],
      atendimento_contatos_teste: [{ conversa_id: CONVERSA, canal: 'ultramsg', contato_externo: '5511999600306' }],
    };
    const rpc = vi.fn(() => Promise.resolve({ error: null }));
    const from = (tabela: string) => {
      const filtros: [string, unknown][] = [];
      const linhas = () => (tabelas[tabela] ?? []).filter(r => filtros.every(([c, v]) => r[c] === v));
      const q: any = { select: () => q, limit: () => q, eq: (c: string, v: unknown) => { filtros.push([c, v]); return q; }, maybeSingle: async () => ({ data: linhas()[0] ?? null, error: null }) };
      return q;
    };
    const upload = vi.fn(async () => opcoes.upload ?? { error: null });
    mocks.admin.storage.from.mockReturnValue({ upload });
    // Documentos do caso (área de trabalho do dono), para conferir o reaproveitamento do original já guardado.
    const ws = opcoes.documentos ? { dados: { casos: { [CONVERSA]: { arquivos: opcoes.documentos } } } } : null;
    mocks.admin.from.mockImplementation(() => { const q: any = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: ws, error: null }) }; return q; });
    mocks.salvar.mockImplementation(async (_db: unknown, _id: string, fn: (x: any) => any) => { conversa = fn(conversa); return conversa; });
    mocks.drive.mockResolvedValue({ situacao: 'sem_pasta' });
    const fetch = vi.fn(async (url: string) => {
      if (url.includes('/chats/messages')) return Response.json([{ id: 'outra', fromMe: false }, { id: ID_WA, fromMe: false, type: 'document', ...(opcoes.media === null ? {} : { media: opcoes.media ?? 'https://media.ultramsg.test/doc.pdf', filename: 'Procuração assinada.pdf' }) }]);
      return new Response(new TextEncoder().encode('%PDF-1.7 conteúdo'), { headers: { 'content-type': 'application/pdf' } });
    });
    vi.stubGlobal('fetch', fetch);
    return { ctx: { userId: DONO, supabase: { from: vi.fn(from), rpc } }, upload, fetch, rpc, conversa: () => conversa };
  }

  it('guarda com o nome original, caminho aceito pelo armazenamento, e segue para Drive e identificação', async () => {
    const t = cenario();
    const r = await handler({ data: { conversaId: CONVERSA, mensagemId: falhou().id }, context: t.ctx });
    expect(r).toEqual({ ok: true, nome: 'Procuração assinada.pdf' });
    const chamadaWa = String(t.fetch.mock.calls[0]?.[0]);
    expect(chamadaWa).toContain('chatId=5511999600306%40c.us');
    const [path, , opcoes] = t.upload.mock.calls[0] as unknown as [string, Uint8Array, { contentType: string }];
    expect(path).toMatch(CHAVE_ACEITA);
    expect(path).toMatch(new RegExp(`^${DONO}/${CONVERSA}/[0-9a-f-]{36}/Procuracao_assinada\\.pdf$`));
    expect(opcoes.contentType).toBe('application/pdf');
    const m = t.conversa().mensagens[0];
    expect(m).toMatchObject({ arquivo: 'Procuração assinada.pdf', path, salvoStart: true, tipo: 'documento' });
    expect(m.erroArquivo).toBeUndefined();
    expect(mocks.drive).toHaveBeenCalledWith(mocks.admin, CONVERSA, expect.objectContaining({ prepararPdfs: false }));
    expect(mocks.analisar).toHaveBeenCalledWith(mocks.admin, CONVERSA, DONO, m.id);
  });

  it('o WhatsApp sem o arquivo: diz para pedir de novo e nada muda', async () => {
    const t = cenario({ media: null });
    await expect(handler({ data: { conversaId: CONVERSA, mensagemId: falhou().id }, context: t.ctx })).rejects.toThrow(/Peça ao cliente para reenviar/);
    expect(t.upload).not.toHaveBeenCalled();
    expect(t.conversa().mensagens[0].path).toBeUndefined();
  });

  it('nova recusa do armazenamento fica escrita na mensagem, com o motivo', async () => {
    const t = cenario({ upload: { error: { message: 'mime type application/pdf is not supported', statusCode: '415' } } });
    await expect(handler({ data: { conversaId: CONVERSA, mensagemId: falhou().id }, context: t.ctx })).rejects.toThrow(/não aceita este tipo/);
    expect(t.conversa().mensagens[0].erroArquivo).toMatch(/não aceita este tipo de arquivo/);
    expect(t.conversa().mensagens[0].path).toBeUndefined();
  });

  it('foto que ficou sem arquivo e sem motivo (só "[imagem recebido pelo WhatsApp]") é buscada e guardada', async () => {
    const semMotivo: Mensagem = { id: `ultramsg:5511999600306:${ID_WA}`, de: 'cliente', tipo: 'imagem', texto: '', hora: '13:59', canal: 'ultramsg', idExterno: ID_WA, arquivo: '[imagem recebido pelo WhatsApp]', recebidaEm: '2026-12-14T16:59:00.000Z' };
    const t = cenario({ mensagem: semMotivo });
    const r = await handler({ data: { conversaId: CONVERSA, mensagemId: semMotivo.id }, context: t.ctx });
    expect(r.ok).toBe(true);
    const m = t.conversa().mensagens[0];
    expect(m.path).toMatch(new RegExp(`^${DONO}/${CONVERSA}/`));
    expect(m.salvoStart).toBe(true);
    expect(m.erroArquivo).toBeUndefined();
    expect(t.conversa().arquivosPendentes).toBeUndefined();
    expect(t.conversa().timeline.at(-1).evento).toMatch(/guardado na nova tentativa/);
  });

  it('mesmo conteúdo já guardado no caso (chegada caiu antes de ligar à mensagem): reaproveita, sem cópia nova', async () => {
    const original = new TextEncoder().encode('%PDF-1.7 conteúdo');
    const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', original)), b => b.toString(16).padStart(2, '0')).join('');
    const t = cenario({ documentos: [{ id: 'd1', nome: 'Procuração assinada.pdf', path: `${DONO}/${CONVERSA}/x/Procuracao_assinada.pdf`, hash, mime: 'application/pdf' }] });
    await handler({ data: { conversaId: CONVERSA, mensagemId: falhou().id }, context: t.ctx });
    expect(t.upload).not.toHaveBeenCalled();
    expect(t.conversa().mensagens[0]).toMatchObject({ path: `${DONO}/${CONVERSA}/x/Procuracao_assinada.pdf`, arquivo: 'Procuração assinada.pdf' });
  });

  it('conversa de outra conta: nada é buscado nem guardado', async () => {
    const t = cenario({ dono: '22222222-2222-4222-8222-222222222222' });
    await expect(handler({ data: { conversaId: CONVERSA, mensagemId: falhou().id }, context: t.ctx })).rejects.toThrow(/indisponível/);
    expect(t.fetch).not.toHaveBeenCalled();
    expect(t.upload).not.toHaveBeenCalled();
  });
});
