/* eslint-disable @typescript-eslint/no-explicit-any -- dublês do Supabase, do UltraMsg e do servidor, como nos demais testes de rota. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { oggDePacotes } from '@/lib/atendimento/ogg-opus';
import { anexoDoSistema } from '@/lib/atendimento/entrada-whatsapp';

const mocks = vi.hoisted(() => ({ ana: vi.fn(), salvar: vi.fn(), admin: { from: vi.fn(), rpc: vi.fn(), storage: { from: vi.fn() } } }));
vi.mock('@tanstack/react-router', () => ({ createFileRoute: () => (options: unknown) => options }));
vi.mock('@tanstack/react-start', () => ({ createServerFn: () => { const b = { middleware: () => b, inputValidator: () => b, handler: (fn: unknown) => fn }; return b; } }));
vi.mock('@/integrations/supabase/auth-middleware', () => ({ requireSupabaseAuth: {} }));
vi.mock('@/integrations/supabase/client.server', () => ({ supabaseAdmin: mocks.admin }));
vi.mock('@/lib/atendimento/email.server', () => ({ registrarEmailConversa: vi.fn() }));
vi.mock('@/lib/documentos.server', () => ({ analisarAnexoDoCaso: vi.fn() }));
vi.mock('@/lib/atendimento/ana.server', () => ({ atualizarConversa: mocks.salvar, processarAna: mocks.ana }));
vi.mock('@/lib/atendimento/entrada-whatsapp.server', async (orig) => ({ ...(await orig<object>()), donaEntradaWhatsApp: async () => ({ ownerId: 'dono' }) }));

import { Route } from '@/routes/api/public/atendimento/whatsapp';
import { urlAudioConversa } from '@/lib/atendimento/audio.functions';
import { enviarAudioEquipe } from '@/lib/atendimento/envio.functions';
import { baixarAudio } from '@/lib/atendimento/audio-recebido.server';

const TELEFONE = '5511999600306';
const DONO = '11111111-1111-4111-8111-111111111111';
const CONVERSA = 'aaaaaaaa-0000-4000-8000-000000000001';
const opusHead = () => { const b = new Uint8Array(19); const v = new DataView(b.buffer); b.set(Array.from('OpusHead', c => c.charCodeAt(0))); b[8] = 1; b[9] = 1; v.setUint16(10, 312, true); v.setUint32(12, 48000, true); return b; };
/** Nota de voz de 3 s (150 pacotes Opus de 20 ms). */
const notaDeVoz = (pacotes = 150) => oggDePacotes(Array.from({ length: pacotes }, (_, i) => Uint8Array.from({ length: 50 }, (_, j) => j === 0 ? 0xf8 : (i + j) % 256)), { cabecalho: opusHead() });
const conversaBase = () => ({ id: CONVERSA, nome: 'Cliente Fictício', mensagens: [] as any[], timeline: [] as any[], agenteAna: {} as any });

/** Banco de mentira com filtros `eq` de verdade (o destino só vale se o contato estiver "liberado"). */
function banco(tabelas: Record<string, any[]>, extras: { storage?: any } = {}) {
  const rpc = vi.fn(async () => ({ error: null }));
  const from = (tabela: string) => {
    const filtros: [string, unknown][] = [];
    const linhas = () => (tabelas[tabela] ?? []).filter(r => filtros.every(([c, v]) => r[c] === v));
    const q: any = {
      select: () => q, like: () => q, order: () => q, limit: () => q,
      eq: (c: string, v: unknown) => { filtros.push([c, v]); return q; },
      maybeSingle: async () => ({ data: linhas()[0] ?? null, error: null }),
      single: async () => { const d = linhas()[0]; return d ? { data: d, error: null } : { data: null, error: { message: 'nada' } }; },
      upsert: async () => ({ error: null }),
      then: (ok: (x: unknown) => unknown) => Promise.resolve({ data: linhas(), error: null }).then(ok),
    };
    return q;
  };
  return { from: vi.fn(from), rpc, storage: extras.storage ?? { from: vi.fn() } };
}

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.clearAllMocks(); });

describe('webhook: áudio recebido do cliente', () => {
  let conversa: any;
  let upload: ReturnType<typeof vi.fn>;
  const post = (Route as unknown as { server: { handlers: { POST: (a: { request: Request }) => Promise<Response> } } }).server.handlers.POST;
  const pedido = (corpo: object) => new Request('http://localhost/api/public/atendimento/whatsapp?s=segredo', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ instanceId: 'inst', event_type: 'message_received', data: { id: 'voz-1', from: `${TELEFONE}@c.us`, ...corpo } }) });
  beforeEach(() => {
    vi.stubEnv('ULTRAMSG_WEBHOOK_SECRET', 'segredo'); vi.stubEnv('ULTRAMSG_INSTANCE_ID', 'inst'); vi.stubEnv('ANNE_AGRUPAMENTO_MS', '0');
    conversa = { mensagens: [], timeline: [] };
    upload = vi.fn(async () => ({ error: null }));
    mocks.admin.rpc.mockResolvedValue({ error: null });
    mocks.admin.storage.from.mockReturnValue({ upload });
    mocks.admin.from.mockImplementation((tabela: string) => {
      const valor = () => ({ error: null, data: tabela === 'atendimento_canal_config' ? { canal_ativo: 'ultramsg' } : tabela === 'atendimento_contatos_teste' ? [{ id: 'c', conversa_id: 'caso', contato_externo: TELEFONE, status: 'liberado' }] : tabela === 'casos' ? { id: 'caso', owner_id: 'dono', dados: conversa } : null });
      const q: any = { select: () => q, eq: () => q, like: () => q, maybeSingle: async () => valor(), then: (ok: any) => Promise.resolve(valor()).then(ok) };
      return q;
    });
    mocks.salvar.mockImplementation(async (_db: unknown, _id: string, fn: (x: any) => any) => { conversa = fn(conversa); return conversa; });
  });

  it('nota de voz (ptt) é baixada na chegada e guardada no bucket privado, com duração, sem chegar à Anne', async () => {
    const log = vi.spyOn(console, 'log');
    // Provedor responde com tipo genérico: os bytes decidem que é OGG.
    vi.stubGlobal('fetch', vi.fn(async () => new Response(notaDeVoz() as unknown as BodyInit, { headers: { 'content-type': 'application/octet-stream' } })));
    const r = await post({ request: pedido({ type: 'ptt', media: 'https://media.ultramsg.test/voz.oga' }) });
    expect(await r.json()).toMatchObject({ ok: true, ignorado: 'audio' });
    const m = conversa.mensagens[0];
    expect(m).toMatchObject({ tipo: 'audio', de: 'cliente' });
    expect(m.path).toMatch(/^dono\/caso\/[\w-]+\/audio_[\d-]+\.ogg$/);
    expect(m.duracaoSeg).toBeCloseTo(2.99, 1);
    expect(mocks.admin.storage.from).toHaveBeenCalledWith('case-documents');
    expect(upload).toHaveBeenCalledWith(m.path, expect.any(Uint8Array), { upsert: false, contentType: 'audio/ogg' });
    expect(mocks.ana).not.toHaveBeenCalled();
    // Telefone nunca aparece inteiro; os registros do áudio (log audio_recebido e auditoria anexoRecebido) não têm dígito
    // nenhum dele. A linha geral "WhatsApp ← ••••0306 · audio" é a auditoria mascarada de toda mensagem, já existente.
    const registros = [...log.mock.calls.flat(), ...mocks.admin.rpc.mock.calls.map(c => JSON.stringify(c[1]))].map(String);
    expect(registros.some(x => x.includes(TELEFONE))).toBe(false);
    const doAudio = [...log.mock.calls.flat().map(String).filter(x => x.includes('audio_recebido')), ...mocks.admin.rpc.mock.calls.filter(c => (c[1] as any)?.p_acao === 'anexoRecebido').map(c => JSON.stringify(c[1]))];
    expect(doAudio.length).toBeGreaterThan(0);
    expect(doAudio.some(x => x.includes('0306'))).toBe(false);
    log.mockRestore();
  });

  it('link que não abre deixa a mensagem registrada, sem arquivo, e a auditoria diz que não baixou', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('não encontrado', { status: 404 })));
    await post({ request: pedido({ type: 'audio', media: 'https://media.ultramsg.test/sumiu.mp3' }) });
    expect(conversa.mensagens[0]).toMatchObject({ tipo: 'audio' });
    expect(conversa.mensagens[0].path).toBeUndefined();
    expect(upload).not.toHaveBeenCalled();
    expect(mocks.admin.rpc).toHaveBeenCalledWith('registrar_audit_log', expect.objectContaining({ p_resumo: 'Áudio WhatsApp não pôde ser baixado', p_status: 'erro' }));
    expect(mocks.ana).not.toHaveBeenCalled();
  });

  it('falha passageira do provedor ganha uma nova tentativa; arquivo que não é áudio é recusado', async () => {
    const fetch = vi.fn().mockRejectedValueOnce(new Error('rede')).mockResolvedValueOnce(new Response(notaDeVoz(10) as unknown as BodyInit));
    vi.stubGlobal('fetch', fetch);
    const r = await baixarAudio('https://media.ultramsg.test/voz.oga', { esperaMs: 0 });
    expect('bytes' in r && r.mime).toBe('audio/ogg');
    expect(fetch).toHaveBeenCalledTimes(2);
    vi.stubGlobal('fetch', vi.fn(async () => new Response('%PDF-1.7 ...', { headers: { 'content-type': 'application/pdf' } })));
    expect(await baixarAudio('https://media.ultramsg.test/x', { esperaMs: 0 })).toEqual({ erro: 'tipo', passageiro: false });
    expect(await baixarAudio('http://inseguro.test/x')).toEqual({ erro: 'link', passageiro: false });
  });
});

describe('URL assinada para ouvir: só para quem já pode ver a conversa', () => {
  const handler = urlAudioConversa as unknown as (a: unknown) => Promise<{ url: string; expiraEm: string }>;
  const comAudio = (path: string) => ({ ...conversaBase(), mensagens: [{ id: 'voz', de: 'cliente', tipo: 'audio', texto: '', hora: '10:00', path }, { id: 'txt', de: 'cliente', texto: 'oi', hora: '10:01' }] });
  const contexto = (linha: any) => {
    const createSignedUrl = vi.fn(async () => ({ data: { signedUrl: 'https://storage.test/assinada?token=t' }, error: null }));
    const storageFrom = vi.fn(() => ({ createSignedUrl }));
    const supabase = banco({ casos: linha ? [linha] : [] }, { storage: { from: storageFrom } });
    return { supabase, createSignedUrl, storageFrom, ctx: { userId: DONO, supabase } };
  };

  it('quem não lê a conversa (RLS devolve nada) não recebe URL nenhuma', async () => {
    const t = contexto(undefined);
    await expect(handler({ data: { conversaId: CONVERSA, mensagemId: 'voz' }, context: t.ctx })).rejects.toThrow('indisponível');
    expect(t.createSignedUrl).not.toHaveBeenCalled();
  });

  it('dono da conversa recebe URL de 5 minutos do bucket privado', async () => {
    const path = `${DONO}/${CONVERSA}/x/audio_2026-12-07.ogg`;
    const t = contexto({ id: CONVERSA, owner_id: DONO, dados: comAudio(path) });
    const r = await handler({ data: { conversaId: CONVERSA, mensagemId: 'voz' }, context: t.ctx });
    expect(r.url).toBe('https://storage.test/assinada?token=t');
    expect(t.storageFrom).toHaveBeenCalledWith('case-documents');
    expect(t.createSignedUrl).toHaveBeenCalledWith(path, 300);
    expect(Date.parse(r.expiraEm) - Date.now()).toBeLessThanOrEqual(300_000);
  });

  it('caminho de outro caso ou mensagem que não é áudio não abrem nada', async () => {
    const t = contexto({ id: CONVERSA, owner_id: DONO, dados: comAudio(`${DONO}/outro-caso/x/audio.ogg`) });
    await expect(handler({ data: { conversaId: CONVERSA, mensagemId: 'voz' }, context: t.ctx })).rejects.toThrow('fora desta conversa');
    await expect(handler({ data: { conversaId: CONVERSA, mensagemId: 'txt' }, context: t.ctx })).rejects.toThrow('não guardado');
    expect(t.createSignedUrl).not.toHaveBeenCalled();
  });
});

describe('envio de áudio da equipe pela porta central', () => {
  const handler = enviarAudioEquipe as unknown as (a: unknown) => Promise<any>;
  const PATH = `${DONO}/${CONVERSA}/f0e1/audio-equipe_2026-12-07-15-04-05.ogg`;
  const MSG = '3f1e2d4c-5b6a-4789-8abc-def012345678';
  let conversa: any;
  function preparar(o: { canal?: string; status?: string; arquivo?: Uint8Array; semAcesso?: boolean } = {}) {
    vi.stubEnv('ULTRAMSG_TOKEN', 'tok'); vi.stubEnv('ULTRAMSG_INSTANCE_ID', 'inst');
    conversa = conversaBase();
    // Como o Blob do Worker (o do jsdom não tem arrayBuffer).
    const bytes = o.arquivo ?? notaDeVoz();
    const download = vi.fn(async () => ({ data: { arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) }, error: null }));
    const createSignedUrl = vi.fn(async () => ({ data: { signedUrl: 'https://storage.test/voz.ogg?token=assinado' }, error: null }));
    const supabase = banco({
      casos: o.semAcesso ? [] : [{ id: CONVERSA, owner_id: DONO, get dados() { return conversa; } }],
      atendimento_canal_config: [{ id: true, canal_ativo: o.canal ?? 'ultramsg', modo_teste: true, agente_ativo: true, fonte_sugestoes: 'ia_manager' }],
      atendimento_contatos_teste: [{ conversa_id: CONVERSA, canal: 'ultramsg', contato_externo: TELEFONE, telefone_ficticio: TELEFONE, status: o.status ?? 'liberado' }],
      profiles: [{ id: DONO, nome: 'Atendente Teste' }],
      user_roles: [{ user_id: DONO, role: 'atendente' }],
    }, { storage: { from: vi.fn(() => ({ download, createSignedUrl })) } });
    mocks.salvar.mockImplementation(async (_db: unknown, _id: string, fn: (x: any) => any) => { conversa = fn(conversa); return conversa; });
    return { supabase, download, createSignedUrl, ctx: { userId: DONO, supabase, claims: { email: 'equipe@escritorio.test' } } };
  }
  const enviar = (t: ReturnType<typeof preparar>, extra: object = {}) => handler({ data: { conversaId: CONVERSA, mensagemId: MSG, path: PATH, ...extra }, context: t.ctx });

  it('sai como mensagem de voz pelo UltraMsg e só vira "enviada" com a resposta do provedor; a Anne pausa', async () => {
    const t = preparar();
    let duranteEnvio: any;
    const fetch = vi.fn(async (_url: string, _init: RequestInit) => { duranteEnvio = structuredClone(conversa.mensagens[0]); return Response.json({ sent: 'true', message: 'ok', id: 9876 }); });
    vi.stubGlobal('fetch', fetch);
    const r = await enviar(t);
    expect(r.ok).toBe(true);
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe('https://api.ultramsg.com/inst/messages/voice');
    const corpo = new URLSearchParams(String(init.body));
    expect(corpo.get('audio')).toBe('https://storage.test/voz.ogg?token=assinado');
    expect(corpo.get('to')).toBe(`+${TELEFONE}`);
    expect(t.createSignedUrl).toHaveBeenCalledWith(PATH, 600);
    // Antes da resposta do provedor: reservada, sem status.
    expect(duranteEnvio).toMatchObject({ tipo: 'audio', envio: { estado: 'enviando' } });
    expect(duranteEnvio.status).toBeUndefined();
    const m = conversa.mensagens[0];
    expect(m).toMatchObject({ id: MSG, de: 'escritorio', tipo: 'audio', path: PATH, status: 'enviada', canal: 'ultramsg', idExterno: '9876', autor: 'Atendente Teste' });
    expect(m.duracaoSeg).toBeCloseTo(2.99, 1);
    expect(m.envio).toBeUndefined();
    expect(conversa.agenteAna).toMatchObject({ humano: true });
    // Eco do WhatsApp (message_create da nota de voz) é reconhecido como envio do sistema, não como resposta pelo celular.
    expect(anexoDoSistema(conversa)).toBe(true);
    // Auditoria sem telefone.
    expect(t.supabase.rpc.mock.calls.map(c => JSON.stringify(c)).some(x => x.includes(TELEFONE) || x.includes('0306'))).toBe(false);
    // Repetir o mesmo id não manda de novo.
    expect(await enviar(t)).toMatchObject({ ok: true, repetida: true });
    expect(fetch).toHaveBeenCalledOnce();
  });

  it('recusa do provedor não marca enviada; falha de rede fica incerta e não reenvia sem conferir', async () => {
    let t = preparar();
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ sent: 'false', error: 'x' }, { status: 401 })));
    expect(await enviar(t)).toMatchObject({ ok: false, ambiguo: false });
    expect(conversa.mensagens[0].status).toBeUndefined();
    expect(conversa.mensagens[0].envio).toMatchObject({ estado: 'falhou' });
    expect(conversa.mensagens[0].envioAnexo).toBeUndefined();

    t = preparar();
    const fetch = vi.fn(async () => { throw new Error('tempo esgotado'); });
    vi.stubGlobal('fetch', fetch);
    expect(await enviar(t)).toMatchObject({ ok: false, ambiguo: true });
    expect(conversa.mensagens[0].envio).toMatchObject({ estado: 'falhou', ambiguo: true });
    expect(await enviar(t)).toMatchObject({ ok: false, ambiguo: true }); // sem "conferi": nada sai
    expect(fetch).toHaveBeenCalledOnce();
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ sent: true, id: 'novo' })));
    expect(await enviar(t, { reenvioConferido: true })).toMatchObject({ ok: true });
    expect(conversa.mensagens).toHaveLength(1);
    expect(conversa.mensagens[0]).toMatchObject({ status: 'enviada', idExterno: 'novo' });
  });

  it('contato bloqueado: nada sai e o áudio não aparece como enviado', async () => {
    const t = preparar({ status: 'bloqueado' });
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const r = await enviar(t);
    expect(r).toMatchObject({ ok: false, ambiguo: false });
    expect(r.erro).toMatch(/não liberado/);
    expect(fetch).not.toHaveBeenCalled();
    expect(t.createSignedUrl).not.toHaveBeenCalled();
    expect(conversa.mensagens[0].status).toBeUndefined();
  });

  it('modo de teste: contato ainda não liberado também não recebe', async () => {
    const t = preparar({ status: 'aguardando_liberacao' });
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    expect(await enviar(t)).toMatchObject({ ok: false });
    expect(fetch).not.toHaveBeenCalled();
    expect(t.supabase.rpc).toHaveBeenCalledWith('registrar_audit_log', expect.objectContaining({ p_acao: 'enviarAudio', p_status: 'bloqueado' }));
  });

  it('WhatsApp desligado: fica simulado, sem chamada externa', async () => {
    const t = preparar({ canal: 'desligado' });
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    expect(await enviar(t)).toMatchObject({ ok: true });
    expect(fetch).not.toHaveBeenCalled();
    expect(conversa.mensagens[0]).toMatchObject({ status: 'simulada', tipo: 'audio' });
  });

  it('sem acesso à conversa, arquivo de outro caso ou que não é OGG/Opus: nada é reservado nem enviado', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    let t = preparar({ semAcesso: true });
    expect(await enviar(t)).toMatchObject({ ok: false, erro: 'Atendimento indisponível para seu usuário.' });
    t = preparar();
    expect(await enviar(t, { path: `${DONO}/outro-caso/f0e1/audio-equipe_2026-12-07-15-04-05.ogg` })).toMatchObject({ ok: false });
    expect(t.download).not.toHaveBeenCalled();
    t = preparar({ arquivo: new TextEncoder().encode('isto não é áudio') });
    expect(await enviar(t)).toMatchObject({ ok: false, erro: expect.stringMatching(/OGG\/Opus/) });
    t = preparar({ arquivo: notaDeVoz(20) }); // 0,4 s
    expect(await enviar(t)).toMatchObject({ ok: false, erro: expect.stringMatching(/curto/) });
    expect(conversa.mensagens).toHaveLength(0);
    expect(fetch).not.toHaveBeenCalled();
  });
});
