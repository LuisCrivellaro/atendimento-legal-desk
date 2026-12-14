import { afterEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ analisar: vi.fn(), ana: vi.fn(), db: { from: vi.fn(), rpc: vi.fn(), storage: { from: vi.fn() } }, save: vi.fn() }));
vi.mock('@/lib/atendimento/email.server', () => ({ registrarEmailConversa: vi.fn() }));
vi.mock('@tanstack/react-router', () => ({ createFileRoute: () => (options: unknown) => options }));
vi.mock('@/integrations/supabase/client.server', () => ({ supabaseAdmin: mocks.db }));
vi.mock('@/lib/documentos.server', () => ({ analisarAnexoDoCaso: mocks.analisar }));
vi.mock('@/lib/atendimento/ana.server', () => ({ atualizarConversa: mocks.save, processarAna: mocks.ana }));
vi.mock('@/lib/atendimento/entrada-whatsapp.server', async (orig) => ({ ...(await orig<object>()), donaEntradaWhatsApp: async () => ({ ownerId: 'owner' }) }));
import { Route } from '@/routes/api/public/atendimento/whatsapp';

describe('documentos recebidos pelo WhatsApp', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.clearAllMocks(); });
  it('guarda original, aciona análise automaticamente e ignora reentrega', async () => {
    vi.stubEnv('ULTRAMSG_WEBHOOK_SECRET', 'test-secret'); vi.stubEnv('ULTRAMSG_INSTANCE_ID', 'test-instance'); vi.stubEnv('ANNE_AGRUPAMENTO_MS', '0');
    let conversa: any = { mensagens: [], timeline: [] };
    mocks.db.rpc.mockResolvedValue({ error: null });
    mocks.db.storage.from.mockReturnValue({ upload: vi.fn(async () => ({ error: null })) });
    mocks.db.from.mockImplementation((table: string) => {
      const value = () => ({ error: null, data: table === 'atendimento_canal_config' ? { canal_ativo: 'ultramsg' } : table === 'atendimento_contatos_teste' ? [{ id: 'contato', conversa_id: 'caso', contato_externo: '5511999600306', status: 'liberado' }] : table === 'casos' ? { id: 'caso', owner_id: 'owner', dados: conversa } : null });
      const q: any = { select: () => q, eq: () => q, like: () => q, maybeSingle: async () => value(), single: async () => value(), then: (resolve: any) => Promise.resolve(value()).then(resolve) };
      return q;
    });
    mocks.save.mockImplementation(async (_db: unknown, _id: string, fn: (x: any) => any) => { conversa = fn(conversa); return conversa; });
    mocks.analisar.mockResolvedValue({ ok: true });
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new Uint8Array([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a,1,2,3]), { headers: { 'content-type': 'image/png' } })));
    const post = (Route as unknown as { server: { handlers: { POST: (args: { request: Request }) => Promise<Response> } } }).server.handlers.POST;
    const request = () => new Request('http://localhost:8080/api/public/atendimento/whatsapp?s=test-secret', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ instanceId: 'test-instance', event_type: 'message_received', data: { id: 'arquivo-1', from: '5511999600306@c.us', type: 'image', media: 'https://example.test/rg.png', filename: 'rg.png' } }) });
    expect((await post({ request: request() })).status).toBe(200);
    expect(conversa.mensagens[0]?.path).toMatch(/^owner\/caso\//);
    expect(mocks.analisar).toHaveBeenCalledWith(mocks.db, 'caso', 'owner', 'ultramsg:5511999600306:arquivo-1');
    expect((await post({ request: request() })).status).toBe(200);
    expect(mocks.analisar).toHaveBeenCalledOnce(); expect(conversa.mensagens).toHaveLength(1);
    // Sem pasta do cliente (antes do Trato feito): original guardado, nada vai ao Drive ainda.
    expect(conversa.mensagens[0]?.driveUrl).toBeUndefined();
    expect(conversa.mensagens[0]?.erroArquivo).toBeUndefined();
  });
  it('programa (executável) não é guardado: a mensagem diz o motivo, sem nova tentativa, e nada é analisado', async () => {
    vi.stubEnv('ULTRAMSG_WEBHOOK_SECRET', 'test-secret'); vi.stubEnv('ULTRAMSG_INSTANCE_ID', 'test-instance'); vi.stubEnv('ANNE_AGRUPAMENTO_MS', '0');
    let conversa: any = { mensagens: [], timeline: [] };
    const upload = vi.fn(async () => ({ error: null }));
    mocks.db.rpc.mockResolvedValue({ error: null });
    mocks.db.storage.from.mockReturnValue({ upload });
    mocks.db.from.mockImplementation((table: string) => {
      const value = () => ({ error: null, data: table === 'atendimento_canal_config' ? { canal_ativo: 'ultramsg' } : table === 'atendimento_contatos_teste' ? [{ id: 'contato', conversa_id: 'caso', contato_externo: '5511999600306', status: 'liberado' }] : table === 'casos' ? { id: 'caso', owner_id: 'owner', dados: conversa } : null });
      const q: any = { select: () => q, eq: () => q, like: () => q, maybeSingle: async () => value(), single: async () => value(), then: (resolve: any) => Promise.resolve(value()).then(resolve) };
      return q;
    });
    mocks.save.mockImplementation(async (_db: unknown, _id: string, fn: (x: any) => any) => { conversa = fn(conversa); return conversa; });
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new Uint8Array([0x4d,0x5a,1,2,3]), { headers: { 'content-type': 'application/octet-stream' } })));
    const post = (Route as unknown as { server: { handlers: { POST: (args: { request: Request }) => Promise<Response> } } }).server.handlers.POST;
    const request = new Request('http://localhost:8080/api/public/atendimento/whatsapp?s=test-secret', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ instanceId: 'test-instance', event_type: 'message_received', data: { id: 'arquivo-2', from: '5511999600306@c.us', type: 'document', media: 'https://example.test/setup.exe', filename: 'setup.exe' } }) });
    expect((await post({ request })).status).toBe(200);
    expect(conversa.mensagens[0]?.path).toBeUndefined();
    expect(conversa.mensagens[0]?.erroArquivo).toMatch(/programa de computador, não guardado por segurança/);
    expect(conversa.mensagens[0]?.erroArquivoFinal).toBe(true);
    expect(conversa.mensagens[0]?.arquivo).toBe('setup.exe');
    expect(upload).not.toHaveBeenCalled();
    expect(mocks.analisar).not.toHaveBeenCalled();
  });

  /** Webhook com banco e armazenamento de mentira; devolve a conversa gravada e o upload. */
  async function receber(arquivo: { nome?: string; tipo?: string; bytes: Uint8Array; contentType: string }, upload = vi.fn(async (..._a: unknown[]) => ({ error: null as unknown })), o: { semLink?: boolean; conflitosAoLigar?: number } = {}) {
    vi.stubEnv('ULTRAMSG_WEBHOOK_SECRET', 'test-secret'); vi.stubEnv('ULTRAMSG_INSTANCE_ID', 'test-instance'); vi.stubEnv('ANNE_AGRUPAMENTO_MS', '0');
    let conversa: any = { mensagens: [], timeline: [] };
    mocks.db.rpc.mockResolvedValue({ error: null });
    mocks.db.storage.from.mockReturnValue({ upload });
    mocks.db.from.mockImplementation((table: string) => {
      const value = () => ({ error: null, data: table === 'atendimento_canal_config' ? { canal_ativo: 'ultramsg' } : table === 'atendimento_contatos_teste' ? [{ id: 'contato', conversa_id: 'caso', contato_externo: '5511999600306', status: 'liberado' }] : table === 'casos' ? { id: 'caso', owner_id: 'owner', dados: conversa } : null });
      const q: any = { select: () => q, eq: () => q, like: () => q, maybeSingle: async () => value(), single: async () => value(), then: (resolve: any) => Promise.resolve(value()).then(resolve) };
      return q;
    });
    // `conflitosAoLigar`: a gravação que liga o arquivo à mensagem (a 2ª) falha essa quantidade de vezes, como quando
    // várias fotos chegam juntas e disputam a mesma conversa.
    let gravacoes = 0, conflitos = o.conflitosAoLigar ?? 0;
    mocks.save.mockImplementation(async (_db: unknown, _id: string, fn: (x: any) => any) => { gravacoes++; if (gravacoes > 1 && conflitos > 0) { conflitos--; throw new Error('Conversa alterada simultaneamente; confira o atendimento.'); } conversa = fn(conversa); return conversa; });
    mocks.analisar.mockResolvedValue({ ok: true });
    vi.stubGlobal('fetch', vi.fn(async () => new Response(arquivo.bytes as unknown as BodyInit, { headers: { 'content-type': arquivo.contentType } })));
    const post = (Route as unknown as { server: { handlers: { POST: (args: { request: Request }) => Promise<Response> } } }).server.handlers.POST;
    const request = new Request('http://localhost:8080/api/public/atendimento/whatsapp?s=test-secret', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ instanceId: 'test-instance', event_type: 'message_received', data: { id: 'arquivo-3', from: '5511999600306@c.us', type: arquivo.tipo ?? 'document', ...(o.semLink ? {} : { media: 'https://example.test/arquivo' }), ...(arquivo.nome ? { filename: arquivo.nome } : {}) } }) });
    expect((await post({ request })).status).toBe(200);
    return { m: conversa.mensagens[0], upload, conversa };
  }
  /** Regra de chave do armazenamento (Supabase Storage): acento e símbolo fora dela eram a recusa de 08/12/2026. */
  const CHAVE_ACEITA = /^(\w|\/|!|-|\.|\*|'|\(|\)| |&|\$|@|=|;|:|\+|,|\?)*$/;

  it('documento com acento no nome é guardado: caminho aceito pelo armazenamento, nome original na conversa', async () => {
    const { m, upload } = await receber({ nome: 'Procuração e declaração nº 2.pdf', bytes: new TextEncoder().encode('%PDF-1.7 x'), contentType: 'application/pdf' });
    const path = upload.mock.calls[0]?.[0] as string;
    expect(path).toMatch(CHAVE_ACEITA);
    expect(path).toMatch(/^owner\/caso\/[0-9a-f-]{36}\/Procuracao_e_declaracao_no_2\.pdf$/);
    expect(m).toMatchObject({ arquivo: 'Procuração e declaração nº 2.pdf', path, salvoStart: true, tipo: 'documento' });
    expect(m.erroArquivo).toBeUndefined();
    expect(mocks.analisar).toHaveBeenCalledOnce();
  });

  it('formato que o sistema não reconhece também é guardado (arquivo genérico), sem identificação por IA', async () => {
    const { m, upload } = await receber({ nome: 'Documentos do processo.rar', bytes: new Uint8Array([0x52, 0x61, 0x72, 0x21, 0x1a, 0x07, 0, 1]), contentType: 'application/x-rar-compressed' });
    expect((upload.mock.calls[0]?.[2] as { contentType: string }).contentType).toBe('application/octet-stream');
    expect(m).toMatchObject({ arquivo: 'Documentos do processo.rar', salvoStart: true, tipo: 'documento' });
    expect(m.path).toMatch(/Documentos_do_processo\.rar$/);
    expect(mocks.analisar).not.toHaveBeenCalled();
  });

  it('recusa do armazenamento: motivo legível, nome original à vista e nova tentativa possível', async () => {
    const upload = vi.fn(async () => ({ error: { message: 'mime type application/pdf is not supported', statusCode: '415' } as unknown }));
    const { m } = await receber({ nome: 'RG frente e verso.pdf', bytes: new TextEncoder().encode('%PDF-1.7 x'), contentType: 'application/pdf' }, upload);
    expect(m.path).toBeUndefined();
    expect(m.arquivo).toBe('RG frente e verso.pdf');
    expect(m.erroArquivo).toMatch(/não aceita este tipo de arquivo.*Tentar de novo/);
    expect(m.erroArquivoFinal).toBeUndefined();
  });

  // 14/12/2026: foto que ficava só com "[imagem recebido pelo WhatsApp]" (sem arquivo e sem motivo).
  const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);

  it('foto nasce com a marca de busca automática, que some quando o arquivo é ligado à mensagem', async () => {
    const { m, conversa } = await receber({ tipo: 'image', bytes: JPEG, contentType: 'image/jpeg' });
    expect(m.path).toMatch(/^owner\/caso\//);
    expect(m.tipo).toBe('imagem');
    expect(conversa.arquivosPendentes).toBeUndefined();
  });

  it('aviso sem o link do arquivo: nada é baixado, a foto fica marcada para o monitor buscar no WhatsApp', async () => {
    const { m, upload, conversa } = await receber({ tipo: 'image', bytes: JPEG, contentType: 'image/jpeg' }, undefined, { semLink: true });
    expect(upload).not.toHaveBeenCalled();
    expect(m.path).toBeUndefined();
    expect(m.erroArquivo).toBeUndefined();
    expect(Date.parse(conversa.arquivosPendentes?.proxima)).toBeGreaterThan(Date.now());
  });

  it('conflito ao ligar o arquivo à mensagem (várias fotos juntas): nova rodada grava o caminho', async () => {
    // Cada chamada aqui é uma rodada inteira do CAS (5 tentativas no banco real); a terceira rodada grava.
    const { m, conversa } = await receber({ tipo: 'image', bytes: JPEG, contentType: 'image/jpeg' }, undefined, { conflitosAoLigar: 2 });
    expect(m.path).toMatch(/^owner\/caso\//);
    expect(conversa.arquivosPendentes).toBeUndefined();
  }, 10000);

  it('sem conseguir ligar o arquivo: a mensagem chega, a Anne segue e a marca fica para o monitor buscar', async () => {
    const { m, conversa } = await receber({ tipo: 'image', bytes: JPEG, contentType: 'image/jpeg' }, undefined, { conflitosAoLigar: 99 });
    expect(m.path).toBeUndefined();
    expect(conversa.arquivosPendentes?.proxima).toBeTruthy();
    expect(mocks.analisar).not.toHaveBeenCalled();
  }, 10000);
});