/* eslint-disable @typescript-eslint/no-explicit-any -- dublês do Supabase, do UltraMsg e do servidor, como nos demais testes de rota. */
// Áudio mandado pelo celular do escritório (10/12/2026): guardado como o do cliente e tocado no Atendimento. Dados
// fictícios; nada chama o UltraMsg nem o armazenamento reais.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { oggDePacotes } from '@/lib/atendimento/ogg-opus';

const mocks = vi.hoisted(() => ({ ana: vi.fn(), salvar: vi.fn(), admin: { from: vi.fn(), rpc: vi.fn(), storage: { from: vi.fn() } } }));
vi.mock('@tanstack/react-router', () => ({ createFileRoute: () => (options: unknown) => options }));
vi.mock('@tanstack/react-start', () => ({ createServerFn: () => { const b = { middleware: () => b, inputValidator: () => b, handler: (fn: unknown) => fn }; return b; } }));
vi.mock('@/integrations/supabase/auth-middleware', () => ({ requireSupabaseAuth: {} }));
vi.mock('@/integrations/supabase/client.server', () => ({ supabaseAdmin: mocks.admin }));
vi.mock('@/lib/atendimento/email.server', () => ({ registrarEmailConversa: vi.fn() }));
vi.mock('@/lib/documentos.server', () => ({ analisarAnexoDoCaso: vi.fn() }));
vi.mock('@/lib/atendimento/arquivos-drive.server', () => ({ sincronizarArquivosDrive: vi.fn() }));
vi.mock('@/lib/atendimento/ana.server', () => ({ atualizarConversa: mocks.salvar, processarAna: mocks.ana }));
vi.mock('@/lib/atendimento/entrada-whatsapp.server', async (orig) => ({ ...(await orig<object>()), donaEntradaWhatsApp: async () => ({ ownerId: 'dono' }) }));

import { Route } from '@/routes/api/public/atendimento/whatsapp';
import { guardarAudioEscritorioDeNovo } from '@/lib/atendimento/audio-celular.functions';
import { urlAudioConversa } from '@/lib/atendimento/audio.functions';
import { AUTOR_CELULAR, TEXTO_ANEXO_CELULAR, aplicarAudioCelular, caminhoDaConversa, marcacaoDeAnexo, motivoNaoBuscaAudioEscritorio } from '@/lib/atendimento/audio';
import { registrarAvisoAudio, ultimaParaAnne } from '@/lib/atendimento/audio-anne';
import { contextoPersistente } from '@/lib/atendimento/ana-contexto';
import { respostaEfetivaEquipe } from '@/lib/atendimento/encaminhamento-advogado';
import { mensagemVaiAoDrive } from '@/lib/atendimento/arquivos-drive';
import { mensagemDeTexto } from '@/lib/atendimento/apagar-mensagem';
import type { Conversa, Mensagem } from '@/lib/mock-data';

const TELEFONE = '5511999600306';
const ESCRITORIO = '5511900000000';
const opusHead = () => { const b = new Uint8Array(19); const v = new DataView(b.buffer); b.set(Array.from('OpusHead', c => c.charCodeAt(0))); b[8] = 1; b[9] = 1; v.setUint16(10, 312, true); v.setUint32(12, 48000, true); return b; };
/** Nota de voz de 3 s (150 pacotes Opus de 20 ms). */
const notaDeVoz = (pacotes = 150) => oggDePacotes(Array.from({ length: pacotes }, (_, i) => Uint8Array.from({ length: 50 }, (_, j) => j === 0 ? 0xf8 : (i + j) % 256)), { cabecalho: opusHead() });

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.clearAllMocks(); });

describe('webhook: áudio mandado pelo celular do escritório', () => {
  let conversa: any;
  let upload: ReturnType<typeof vi.fn>;
  const post = (Route as unknown as { server: { handlers: { POST: (a: { request: Request }) => Promise<Response> } } }).server.handlers.POST;
  const doCelular = (dados: object) => post({ request: new Request('http://localhost/api/public/atendimento/whatsapp?s=segredo', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ instanceId: 'inst', event_type: 'message_create', data: { id: 'true_cel-1', from: `${ESCRITORIO}@c.us`, to: `${TELEFONE}@c.us`, fromMe: true, body: '', ...dados } }) }) });
  /** fetch de mentira: a leitura do chat no UltraMsg devolve `chat`; qualquer outro endereço é o arquivo de áudio. */
  const provedor = (chat: unknown[] = [], arquivo: () => Response = () => new Response(notaDeVoz() as unknown as BodyInit, { headers: { 'content-type': 'application/octet-stream' } })) => {
    const fetch = vi.fn(async (url: string) => (String(url).includes('api.ultramsg.com') ? Response.json(chat) : arquivo()));
    vi.stubGlobal('fetch', fetch);
    return fetch;
  };
  beforeEach(() => {
    vi.stubEnv('ULTRAMSG_WEBHOOK_SECRET', 'segredo'); vi.stubEnv('ULTRAMSG_INSTANCE_ID', 'inst'); vi.stubEnv('ULTRAMSG_TOKEN', 'tok');
    vi.stubEnv('ANNE_AGRUPAMENTO_MS', '0'); vi.stubEnv('WHATSAPP_ESPERA_MANUAL_MS', '0');
    conversa = { mensagens: [{ id: `ultramsg:${TELEFONE}:c1`, de: 'cliente', texto: 'Bom dia, Dra.', hora: '09:00', dataHora: new Date(Date.now() - 60000).toISOString(), canal: 'ultramsg' }], timeline: [], agenteAna: {} };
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

  it('nota de voz com o link no evento: guardada no armazenamento privado, como áudio, e a Anne continua pausada', async () => {
    const log = vi.spyOn(console, 'log');
    const fetch = provedor();
    const r = await doCelular({ type: 'ptt', media: 'https://media.ultramsg.test/celular.oga' });
    expect(await r.json()).toMatchObject({ ok: true, pausada: true, audio: 'guardado' });
    const m = conversa.mensagens.at(-1);
    expect(m).toMatchObject({ de: 'escritorio', tipo: 'audio', autor: AUTOR_CELULAR, texto: TEXTO_ANEXO_CELULAR, tipoWhatsApp: 'ptt', status: 'enviada', idExterno: 'true_cel-1' });
    // Caminho montado por nome-arquivo.ts, na pasta do dono e da conversa: a URL assinada aceita.
    expect(m.path).toMatch(/^dono\/caso\/[0-9a-f-]{36}\/audio-celular_[\d-]+\.ogg$/);
    expect(caminhoDaConversa(m.path, 'dono', 'caso')).toBe(true);
    expect(m.duracaoSeg).toBeCloseTo(2.99, 1);
    expect(m.arquivo).toBeUndefined(); // o modelo da Anne continua vendo exatamente o que via antes
    expect(mocks.admin.storage.from).toHaveBeenCalledWith('case-documents');
    expect(upload).toHaveBeenCalledWith(m.path, expect.any(Uint8Array), { upsert: false, contentType: 'audio/ogg' });
    // Pausa da Anne como qualquer resposta pelo celular; nada de aviso de "cliente mandou áudio" nem de Anne rodando.
    expect(conversa.agenteAna).toMatchObject({ humano: true });
    expect(JSON.stringify(conversa)).not.toContain('audio-cliente:');
    expect(mocks.ana).not.toHaveBeenCalled();
    // Link do evento basta: nenhuma leitura no UltraMsg.
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(String(fetch.mock.calls[0]?.[0])).toBe('https://media.ultramsg.test/celular.oga');
    expect(mocks.admin.rpc).toHaveBeenCalledWith('registrar_audit_log', expect.objectContaining({ p_acao: 'anexoRecebido', p_status: 'sucesso' }));
    const registros = [...log.mock.calls.flat(), ...mocks.admin.rpc.mock.calls.map(c => JSON.stringify(c[1]))].map(String);
    expect(registros.some(x => x.includes(TELEFONE))).toBe(false);
    log.mockRestore();
  });

  it('sem o link no evento: lê o chat do contato (só leitura), acha a mensagem do escritório pelo id exato e guarda', async () => {
    const fetch = provedor([
      { id: 'true_cel-1', fromMe: false, type: 'ptt', media: 'https://media.ultramsg.test/nao-esta.oga' },
      { id: 'true_outra', fromMe: true, type: 'ptt', media: 'https://media.ultramsg.test/outra.oga' },
      { id: 'true_cel-1', fromMe: true, type: 'ptt', media: 'https://media.ultramsg.test/certa.oga' },
    ]);
    const r = await doCelular({ type: 'ptt' });
    expect(await r.json()).toMatchObject({ audio: 'guardado' });
    const leitura = String(fetch.mock.calls[0]?.[0]);
    expect(leitura).toContain('/chats/messages?');
    expect(leitura).toContain(`chatId=${TELEFONE}%40c.us`);
    expect((fetch.mock.calls[0] as unknown[])[1]).not.toMatchObject({ method: 'POST' }); // nada é enviado
    expect(String(fetch.mock.calls[1]?.[0])).toBe('https://media.ultramsg.test/certa.oga');
    expect(conversa.mensagens.at(-1).path).toMatch(/\/audio-celular_[\d-]+\.ogg$/);
  });

  it('o WhatsApp não devolve o arquivo: a mensagem fica como áudio, com o motivo, e a Anne continua pausada', async () => {
    provedor([]);
    const r = await doCelular({ type: 'ptt' });
    expect(await r.json()).toMatchObject({ pausada: true, audio: 'nao_guardado' });
    const m = conversa.mensagens.at(-1);
    expect(m).toMatchObject({ tipo: 'audio', de: 'escritorio' });
    expect(m.path).toBeUndefined();
    expect(m.erroArquivo).toMatch(/Áudio não guardado \(o WhatsApp não devolveu mais esta mensagem\)\. Use "Tentar de novo"/);
    expect(conversa.agenteAna).toMatchObject({ humano: true });
    expect(upload).not.toHaveBeenCalled();
    expect(mocks.admin.rpc).toHaveBeenCalledWith('registrar_audit_log', expect.objectContaining({ p_resumo: 'Áudio enviado pelo celular do escritório não pôde ser guardado', p_status: 'erro' }));
  });

  it('foto mandada pelo celular continua como antes: só o registro e a pausa, nada é baixado', async () => {
    const fetch = provedor();
    const r = await doCelular({ type: 'image', media: 'https://media.ultramsg.test/foto.jpg' });
    expect(await r.json()).toEqual({ ok: true, pausada: true });
    const m = conversa.mensagens.at(-1);
    expect(m).toMatchObject({ de: 'escritorio', texto: TEXTO_ANEXO_CELULAR, autor: AUTOR_CELULAR });
    expect(m.tipo).toBeUndefined();
    expect(m.path).toBeUndefined();
    expect(fetch).not.toHaveBeenCalled();
    expect(upload).not.toHaveBeenCalled();
  });

  it('eco da nota de voz gravada no MANAGER ADV: reconhecido, sem baixar de novo nem duplicar', async () => {
    const fetch = provedor();
    conversa.mensagens.push({ id: 'voz-manager', de: 'escritorio', texto: '', tipo: 'audio', arquivo: 'Áudio 0:03', path: 'dono/caso/x/audio-equipe_2026-12-10-10-00-00.ogg', hora: '10:00', envioAnexo: { reservadoEm: new Date().toISOString() } });
    const r = await doCelular({ type: 'ptt', media: 'https://media.ultramsg.test/eco.oga' });
    expect(await r.json()).toMatchObject({ sistema: true });
    expect(conversa.mensagens).toHaveLength(2);
    expect(conversa.mensagens[1]).toMatchObject({ id: 'voz-manager', idWhatsApp: 'true_cel-1' });
    expect(fetch).not.toHaveBeenCalled();
    expect(conversa.agenteAna).not.toMatchObject({ humano: true });
  });
});

describe('áudio do escritório e a Anne: nada muda', () => {
  const base = (): Conversa => ({ id: 'caso', nome: 'Cliente Fictício', cpf: '', telefone: TELEFONE, atendimento: 'AT-1', etapa: 'inicial', naoLidas: 0, etapaPipeline: 0, syncs: [], processos: [], documentos: [], timeline: [], mensagens: [
    { id: `ultramsg:${TELEFONE}:c1`, de: 'cliente', texto: 'Posso mandar os documentos?', hora: '09:00', dataHora: '2026-12-10T12:00:00.000Z', canal: 'ultramsg' },
    { id: `ultramsg:${TELEFONE}:cel`, de: 'escritorio', texto: TEXTO_ANEXO_CELULAR, tipo: 'audio', tipoWhatsApp: 'ptt', path: 'dono/caso/x/audio-celular_2026-12-10-12-01-00.ogg', hora: '09:01', dataHora: '2026-12-10T12:01:00.000Z', canal: 'ultramsg', idExterno: 'cel', autor: AUTOR_CELULAR, status: 'enviada' },
  ] });

  it('o áudio do escritório é a última mensagem para a Anne (a equipe respondeu) e não abre aviso de áudio do cliente', () => {
    const c = base();
    expect(ultimaParaAnne(c.mensagens)?.id).toBe(`ultramsg:${TELEFONE}:cel`);
    expect(registrarAvisoAudio(c, `ultramsg:${TELEFONE}:cel`, 'Automática', new Date())).toBe(c);
  });

  it('o modelo vê a mesma mensagem de antes, o relatório continua contando como resposta da equipe e nada vai ao Drive', () => {
    const c = base();
    const visto = contextoPersistente(c, 'ultramsg').historico.find(h => h.id === `ultramsg:${TELEFONE}:cel`);
    expect(visto).toMatchObject({ de: 'escritorio', origem: 'equipe', texto: TEXTO_ANEXO_CELULAR, arquivo: '' });
    expect(respostaEfetivaEquipe(TEXTO_ANEXO_CELULAR)).toBe(true);
    expect(mensagemVaiAoDrive(c.mensagens[1]!)).toBe(false);
    // Áudio não é texto: a opção "Editar" (correção de texto) não vale para ele.
    expect(mensagemDeTexto(c.mensagens[1]!)).toBe(false);
  });
});

describe('regras do "Tentar de novo" do áudio do escritório', () => {
  const audio = (extra: Partial<Mensagem> = {}): Mensagem => ({ id: 'a', de: 'escritorio', tipo: 'audio', texto: TEXTO_ANEXO_CELULAR, hora: '10:00', canal: 'ultramsg', idExterno: 'true_a', autor: AUTOR_CELULAR, status: 'enviada', ...extra });
  const antigo = (extra: Partial<Mensagem> = {}): Mensagem => ({ id: 'b', de: 'escritorio', texto: TEXTO_ANEXO_CELULAR, hora: '10:00', canal: 'ultramsg', idExterno: 'true_b', autor: AUTOR_CELULAR, status: 'enviada', ...extra });

  it('vale para o áudio do escritório sem arquivo e para o anexo antigo do celular; nunca para o cliente', () => {
    expect(motivoNaoBuscaAudioEscritorio(audio())).toBeNull();
    expect(motivoNaoBuscaAudioEscritorio(audio({ texto: '[áudio]', autor: 'Equipe · importado do WhatsApp' }))).toBeNull();
    expect(motivoNaoBuscaAudioEscritorio(antigo())).toBeNull();
    expect(motivoNaoBuscaAudioEscritorio(audio({ path: 'dono/caso/x/a.ogg' }))).toMatch(/já está guardado/);
    expect(motivoNaoBuscaAudioEscritorio(audio({ de: 'cliente' }))).toMatch(/Só áudios enviados pelo escritório/);
    expect(motivoNaoBuscaAudioEscritorio(antigo({ texto: 'Bom dia!' }))).toMatch(/não é um áudio/);
    expect(motivoNaoBuscaAudioEscritorio(antigo({ tipoWhatsApp: 'image' }))).toMatch(/não é um áudio/);
    expect(motivoNaoBuscaAudioEscritorio(audio({ erroArquivoFinal: true }))).toMatch(/Outra tentativa não resolve/);
    expect(motivoNaoBuscaAudioEscritorio(audio({ idExterno: undefined }))).toMatch(/Sem o registro do WhatsApp/);
    expect(motivoNaoBuscaAudioEscritorio(audio({ apagadaParaTodos: { em: '2026-12-10T12:00:00.000Z', por: 'Dra.' } }))).toMatch(/apagada/);
    expect(motivoNaoBuscaAudioEscritorio(undefined)).toMatch(/não encontrada/);
  });

  it('o resultado só muda a mensagem do escritório sem arquivo; o texto gravado fica igual', () => {
    const c = { mensagens: [antigo(), audio(), { ...audio({ id: 'cli', de: 'cliente' }) }] };
    const guardado = aplicarAudioCelular(c, 'b', { situacao: 'guardado', path: 'dono/caso/x/audio-celular_1.ogg', duracaoSeg: 4.2, tipoWhatsApp: 'ptt' });
    expect(guardado.mensagens[0]).toMatchObject({ tipo: 'audio', path: 'dono/caso/x/audio-celular_1.ogg', duracaoSeg: 4.2, tipoWhatsApp: 'ptt', texto: TEXTO_ANEXO_CELULAR });
    // Anexo antigo que era foto: guarda o tipo (o botão some) e não passa a dizer "Áudio não guardado".
    const foto = aplicarAudioCelular(c, 'b', { situacao: 'nao_audio', tipoWhatsApp: 'image' });
    expect(foto.mensagens[0]).toMatchObject({ tipoWhatsApp: 'image' });
    expect(foto.mensagens[0]!.tipo).toBeUndefined();
    expect(foto.mensagens[0]!.erroArquivo).toBeUndefined();
    expect(aplicarAudioCelular(c, 'b', { situacao: 'falha', erro: 'o WhatsApp não devolveu mais esta mensagem', final: false })).toBe(c);
    const falha = aplicarAudioCelular(c, 'a', { situacao: 'falha', erro: 'áudio acima de 16 MB', final: true });
    expect(falha.mensagens[1]).toMatchObject({ erroArquivo: 'Áudio não guardado (áudio acima de 16 MB). Ouça no celular do escritório.', erroArquivoFinal: true });
    expect(aplicarAudioCelular(c, 'cli', { situacao: 'guardado', path: 'x' })).toBe(c);
    const comArquivo = { mensagens: [audio({ path: 'dono/caso/y/a.ogg' })] };
    expect(aplicarAudioCelular(comArquivo, 'a', { situacao: 'guardado', path: 'outro' })).toBe(comArquivo);
  });

  it('a marcação do anexo some embaixo do player; texto de verdade fica', () => {
    expect(marcacaoDeAnexo(TEXTO_ANEXO_CELULAR)).toBe(true);
    expect(marcacaoDeAnexo('[áudio]')).toBe(true);
    expect(marcacaoDeAnexo('Segue o áudio [importante]')).toBe(false);
    expect(marcacaoDeAnexo('')).toBe(false);
  });
});

describe('"Tentar de novo" no servidor: busca o áudio do escritório no WhatsApp e guarda', () => {
  const DONO = '11111111-1111-4111-8111-111111111111';
  const CONVERSA = 'aaaaaaaa-0000-4000-8000-000000000001';
  const ID_WA = `true_${TELEFONE}@c.us_3EB0CEL`;
  const handler = guardarAudioEscritorioDeNovo as unknown as (a: unknown) => Promise<{ ok: true; duracaoSeg?: number }>;
  const antigo = (): Mensagem => ({ id: `ultramsg:${TELEFONE}:${ID_WA}`, de: 'escritorio', texto: TEXTO_ANEXO_CELULAR, hora: '10:00', canal: 'ultramsg', idExterno: ID_WA, autor: AUTOR_CELULAR, status: 'enviada' });

  function cenario(o: { dono?: string; mensagem?: Mensagem; chat?: unknown[]; token?: string } = {}) {
    vi.stubEnv('ULTRAMSG_INSTANCE_ID', 'inst'); vi.stubEnv('ULTRAMSG_TOKEN', o.token ?? 'tok');
    let conversa: any = { id: CONVERSA, mensagens: [o.mensagem ?? antigo()], timeline: [] };
    const tabelas: Record<string, any[]> = {
      casos: [{ id: CONVERSA, owner_id: o.dono ?? DONO, dados: conversa }],
      atendimento_contatos_teste: [{ conversa_id: CONVERSA, canal: 'ultramsg', contato_externo: TELEFONE }],
    };
    const rpc = vi.fn(() => Promise.resolve({ error: null }));
    const from = (tabela: string) => {
      const filtros: [string, unknown][] = [];
      const linhas = () => (tabelas[tabela] ?? []).filter(r => filtros.every(([c, v]) => r[c] === v));
      const q: any = { select: () => q, limit: () => q, eq: (c: string, v: unknown) => { filtros.push([c, v]); return q; }, maybeSingle: async () => ({ data: linhas()[0] ?? null, error: null }) };
      return q;
    };
    const upload = vi.fn(async () => ({ error: null }));
    mocks.admin.storage.from.mockReturnValue({ upload });
    mocks.salvar.mockImplementation(async (_db: unknown, _id: string, fn: (x: any) => any) => { conversa = fn(conversa); return conversa; });
    const fetch = vi.fn(async (url: string) => (String(url).includes('/chats/messages')
      ? Response.json(o.chat ?? [{ id: 'outra', fromMe: true, type: 'ptt' }, { id: ID_WA, fromMe: true, type: 'ptt', media: 'https://media.ultramsg.test/antigo.oga' }])
      : new Response(notaDeVoz() as unknown as BodyInit)));
    vi.stubGlobal('fetch', fetch);
    return { ctx: { userId: DONO, supabase: { from: vi.fn(from), rpc } }, upload, fetch, conversa: () => conversa };
  }

  it('anexo antigo do celular que era áudio: guardado no caso e tocável, sem enviar nada', async () => {
    const t = cenario();
    const r = await handler({ data: { conversaId: CONVERSA, mensagemId: antigo().id }, context: t.ctx });
    expect(r.ok).toBe(true);
    expect(r.duracaoSeg).toBeCloseTo(2.99, 1);
    expect(String(t.fetch.mock.calls[0]?.[0])).toContain(`chatId=${TELEFONE}%40c.us`);
    const [path] = t.upload.mock.calls[0] as unknown as [string];
    expect(path).toMatch(new RegExp(`^${DONO}/${CONVERSA}/[0-9a-f-]{36}/audio-celular_[\\d-]+\\.ogg$`));
    expect(t.conversa().mensagens[0]).toMatchObject({ tipo: 'audio', path, tipoWhatsApp: 'ptt', texto: TEXTO_ANEXO_CELULAR });
  });

  it('anexo antigo que era foto: nada é baixado, o tipo fica gravado e a equipe sabe que está só no celular', async () => {
    const t = cenario({ chat: [{ id: ID_WA, fromMe: true, type: 'image', media: 'https://media.ultramsg.test/foto.jpg' }] });
    await expect(handler({ data: { conversaId: CONVERSA, mensagemId: antigo().id }, context: t.ctx })).rejects.toThrow('Esta mensagem não é um áudio (foto). Ela continua só no celular do escritório.');
    expect(t.fetch).toHaveBeenCalledTimes(1);
    expect(t.upload).not.toHaveBeenCalled();
    expect(t.conversa().mensagens[0]).toMatchObject({ tipoWhatsApp: 'image' });
    expect(t.conversa().mensagens[0].tipo).toBeUndefined();
  });

  it('mensagem do cliente com o mesmo id no chat não serve: só a do escritório', async () => {
    const t = cenario({ chat: [{ id: ID_WA, fromMe: false, type: 'ptt', media: 'https://media.ultramsg.test/cliente.oga' }] });
    await expect(handler({ data: { conversaId: CONVERSA, mensagemId: antigo().id }, context: t.ctx })).rejects.toThrow(/não devolveu mais esta mensagem/);
    expect(t.upload).not.toHaveBeenCalled();
    expect(t.conversa().mensagens[0].path).toBeUndefined();
  });

  it('leitura do WhatsApp que falha não muda a mensagem', async () => {
    const t = cenario({ token: '' });
    await expect(handler({ data: { conversaId: CONVERSA, mensagemId: antigo().id }, context: t.ctx })).rejects.toThrow('WhatsApp não configurado. Nada foi alterado.');
    expect(t.fetch).not.toHaveBeenCalled();
    expect(t.conversa().mensagens[0]).toEqual(antigo());
  });

  it('conversa de outra conta, mensagem do cliente ou áudio já guardado: nada é buscado', async () => {
    const outra = cenario({ dono: '22222222-2222-4222-8222-222222222222' });
    await expect(handler({ data: { conversaId: CONVERSA, mensagemId: antigo().id }, context: outra.ctx })).rejects.toThrow('Conversa indisponível');
    expect(outra.fetch).not.toHaveBeenCalled();
    const cliente = cenario({ mensagem: { ...antigo(), de: 'cliente', tipo: 'audio' } });
    await expect(handler({ data: { conversaId: CONVERSA, mensagemId: antigo().id }, context: cliente.ctx })).rejects.toThrow('Só áudios enviados pelo escritório.');
    expect(cliente.fetch).not.toHaveBeenCalled();
    const guardado = cenario({ mensagem: { ...antigo(), tipo: 'audio', path: `${DONO}/${CONVERSA}/x/audio-celular_1.ogg` } });
    await expect(handler({ data: { conversaId: CONVERSA, mensagemId: antigo().id }, context: guardado.ctx })).rejects.toThrow('O áudio já está guardado.');
    expect(guardado.fetch).not.toHaveBeenCalled();
  });
});

describe('URL assinada: o áudio do escritório toca pela mesma regra do áudio do cliente', () => {
  const DONO = '11111111-1111-4111-8111-111111111111';
  const CONVERSA = 'aaaaaaaa-0000-4000-8000-000000000001';
  const handler = urlAudioConversa as unknown as (a: unknown) => Promise<{ url: string }>;
  const contexto = (path: string) => {
    const createSignedUrl = vi.fn(async () => ({ data: { signedUrl: 'https://storage.test/assinada?token=t' }, error: null }));
    const dados = { mensagens: [{ id: 'cel', de: 'escritorio', tipo: 'audio', texto: TEXTO_ANEXO_CELULAR, hora: '10:00', path, autor: AUTOR_CELULAR }] };
    const from = () => { const q: any = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: { owner_id: DONO, dados }, error: null }) }; return q; };
    return { createSignedUrl, ctx: { userId: DONO, supabase: { from, storage: { from: vi.fn(() => ({ createSignedUrl })) } } } };
  };

  it('URL de 5 minutos para o arquivo da própria conversa; caminho de outro caso é recusado', async () => {
    const t = contexto(`${DONO}/${CONVERSA}/x/audio-celular_2026-12-10-10-00-00.ogg`);
    expect((await handler({ data: { conversaId: CONVERSA, mensagemId: 'cel' }, context: t.ctx })).url).toBe('https://storage.test/assinada?token=t');
    expect(t.createSignedUrl).toHaveBeenCalledWith(`${DONO}/${CONVERSA}/x/audio-celular_2026-12-10-10-00-00.ogg`, 300);
    const fora = contexto(`${DONO}/outro-caso/x/audio-celular_1.ogg`);
    await expect(handler({ data: { conversaId: CONVERSA, mensagemId: 'cel' }, context: fora.ctx })).rejects.toThrow('fora desta conversa');
    expect(fora.createSignedUrl).not.toHaveBeenCalled();
  });
});
