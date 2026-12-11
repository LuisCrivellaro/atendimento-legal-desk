/* eslint-disable @typescript-eslint/no-explicit-any -- dublês do Supabase e do servidor, como nos demais testes de rota. */
// Mensagem apagada para todos no WhatsApp (11/12/2026, pedido da Dra. Carolina): regras puras, webhook, leitura do
// chat (conversa aberta, antes da Anne e monitor de 5 min) e importação do histórico. Registro em
// docs/ATENDIMENTO_MENSAGEM_APAGADA_2026-12-11.md; a Anne de ponta a ponta em anne-mensagem-apagada.test.ts.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';
import type { Conversa, Mensagem } from '@/lib/mock-data';

const mocks = vi.hoisted(() => ({ ana: vi.fn(), salvar: vi.fn(), enviar: vi.fn(), admin: { from: vi.fn(), rpc: vi.fn(), storage: { from: vi.fn() } } }));
vi.mock('@tanstack/react-router', () => ({ createFileRoute: () => (options: unknown) => options }));
vi.mock('@/integrations/supabase/client.server', () => ({ supabaseAdmin: mocks.admin }));
vi.mock('@/lib/atendimento/email.server', () => ({ registrarEmailConversa: vi.fn() }));
vi.mock('@/lib/documentos.server', () => ({ analisarAnexoDoCaso: vi.fn() }));
vi.mock('@/lib/atendimento/envio.functions', () => ({ enviarMensagemSistema: mocks.enviar }));
vi.mock('@/lib/atendimento/ana.server', () => ({ atualizarConversa: mocks.salvar, processarAna: mocks.ana }));
vi.mock('@/lib/atendimento/entrada-whatsapp.server', async (orig) => ({ ...(await orig<object>()), donaEntradaWhatsApp: async () => ({ ownerId: 'dono' }) }));

import { Route } from '@/routes/api/public/atendimento/whatsapp';
import { aplicarExclusoesWhatsApp, APAGADA_PELO_WHATSAPP, exclusaoNoEvento, exclusoesDoChat, mensagemDoIdWhatsApp, mesmoIdWhatsApp, textoMensagemApagada, TEXTO_MENSAGEM_APAGADA } from '@/lib/atendimento/exclusao-whatsapp';
import { conferirExclusoesConversa, conferirExclusoesRecentes, ID_ESTADO_EXCLUSOES } from '@/lib/atendimento/exclusao-whatsapp.server';
import { previaMensagem } from '@/lib/atendimento/conversation-order';
import { buscarNaConversa } from '@/lib/atendimento/sincronizacao';
import { avisosPendentes } from '@/lib/atendimento/avisos-equipe';

const TEL = '5511999600306';
const ESCRITORIO = '5511900000000';
const idCliente = (chave: string) => `false_${TEL}@c.us_${chave}`;
const idEscritorio = (chave: string) => `true_${TEL}@c.us_${chave}`;
const EM = '2026-12-11T15:00:00.000Z';

const cliente = (chave: string, texto: string, dataHora: string, extra: Partial<Mensagem> = {}): Mensagem =>
  ({ id: `ultramsg:${TEL}:${idCliente(chave)}`, de: 'cliente', canal: 'ultramsg', idExterno: idCliente(chave), texto, hora: '11:50', dataHora, ...extra });
const doSistema = (id: string, texto: string, dataHora: string, extra: Partial<Mensagem> = {}): Mensagem =>
  ({ id, de: 'escritorio', canal: 'ultramsg', texto, hora: '11:51', dataHora, autor: 'Carolina', status: 'entregue', idExterno: '48213', ...extra });

function conversaBase(): Conversa {
  return {
    id: 'caso', nome: 'Cliente', telefone: TEL, cpf: '', etapa: 'inicial', etapaPipeline: 0, timeline: [], documentos: [], processos: [], avisosEquipe: [],
    mensagens: [
      cliente('AAAAAAAAAAAAAAAA01', 'Bom dia, quero falar sobre meu processo', '2026-12-11T14:00:00.000Z'),
      doSistema('equipe-1', 'Bom dia! Já confiro para você.', '2026-12-11T14:01:00.000Z', { idWhatsApp: idEscritorio('BBBBBBBBBBBBBBBB01') }),
      { id: `ultramsg:${TEL}:${idEscritorio('CCCCCCCCCCCCCCCC01')}`, de: 'escritorio', canal: 'ultramsg', texto: 'Mandei pelo celular', hora: '11:52', dataHora: '2026-12-11T14:02:00.000Z', autor: 'Equipe · celular do escritório', status: 'enviada', idExterno: idEscritorio('CCCCCCCCCCCCCCCC01') },
      cliente('AAAAAAAAAAAAAAAA02', 'Meu CPF é 123.456.789-00, esqueci de falar', '2026-12-11T14:03:00.000Z'),
    ],
  } as unknown as Conversa;
}

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.clearAllMocks(); });

describe('regras puras', () => {
  it('reconhece a exclusão para todos pelo tipo do WhatsApp; "apagar para mim" não marca nada', () => {
    expect(exclusaoNoEvento('message_received', { type: 'revoked' })).toBe('para_todos');
    expect(exclusaoNoEvento('message_create', { type: 'REVOKED' })).toBe('para_todos');
    expect(exclusaoNoEvento('message_revoke_everyone', { type: 'chat' })).toBe('para_todos');
    expect(exclusaoNoEvento('message_revoke_me', { type: 'chat' })).toBe('para_mim');
    expect(exclusaoNoEvento('message_received', { type: 'chat' })).toBeUndefined();
    expect(exclusaoNoEvento('message_ack', {})).toBeUndefined();
  });

  it('confere o id do WhatsApp pela chave e pela direção, nunca pelo número da fila do UltraMsg', () => {
    expect(mesmoIdWhatsApp(idCliente('ABCDEF1234567890'), idCliente('ABCDEF1234567890'))).toBe(true);
    expect(mesmoIdWhatsApp(idCliente('ABCDEF1234567890'), `false_${TEL}@s.whatsapp.net_ABCDEF1234567890`)).toBe(true);
    expect(mesmoIdWhatsApp(idCliente('ABCDEF1234567890'), idEscritorio('ABCDEF1234567890'))).toBe(false);
    expect(mesmoIdWhatsApp('48213', idCliente('48213'))).toBe(false);
    const c = conversaBase();
    expect(mensagemDoIdWhatsApp(c, idEscritorio('BBBBBBBBBBBBBBBB01'))?.id).toBe('equipe-1');
    expect(mensagemDoIdWhatsApp(c, '48213')).toBeUndefined();
  });

  it('marca a mensagem do cliente no mesmo lugar, com horário e remetente, e guarda o texto original', () => {
    const c = conversaBase();
    const { conversa, marcadas } = aplicarExclusoesWhatsApp(c, [{ id: idCliente('AAAAAAAAAAAAAAAA02'), fromMe: false }], EM);
    expect(marcadas.map(m => m.id)).toEqual([`ultramsg:${TEL}:${idCliente('AAAAAAAAAAAAAAAA02')}`]);
    const m = conversa.mensagens[3]!;
    expect(m).toMatchObject({ de: 'cliente', hora: '11:50', dataHora: '2026-12-11T14:03:00.000Z', texto: 'Meu CPF é 123.456.789-00, esqueci de falar', apagadaParaTodos: { em: EM, por: APAGADA_PELO_WHATSAPP } });
    expect(conversa.mensagens.map(x => x.id)).toEqual(c.mensagens.map(x => x.id));
    expect(conversa.timeline.at(-1)?.evento).toBe('O cliente apagou uma mensagem para todos no WhatsApp; ela aparece como apagada na conversa.');
    expect(JSON.stringify(conversa.timeline)).not.toContain('123.456');
    // Repetida (leitura seguinte, webhook repetido): nada muda, nem a linha do tempo.
    const de_novo = aplicarExclusoesWhatsApp(conversa, [{ id: idCliente('AAAAAAAAAAAAAAAA02'), fromMe: false }], '2026-12-11T15:05:00.000Z');
    expect(de_novo.conversa).toBe(conversa);
    expect(de_novo.marcadas).toEqual([]);
  });

  it('marca mensagem da equipe enviada pelo MANAGER ADV (id do eco) e a do celular do escritório', () => {
    const { conversa, marcadas } = aplicarExclusoesWhatsApp(conversaBase(), [{ id: idEscritorio('BBBBBBBBBBBBBBBB01'), fromMe: true }, { id: idEscritorio('CCCCCCCCCCCCCCCC01'), fromMe: true }], EM);
    expect(marcadas.map(m => m.id)).toEqual(['equipe-1', `ultramsg:${TEL}:${idEscritorio('CCCCCCCCCCCCCCCC01')}`]);
    expect(conversa.mensagens.filter(m => m.apagadaParaTodos).length).toBe(2);
    expect(conversa.timeline.at(-1)?.evento).toBe('Mensagem do escritório apagada para todos pelo WhatsApp; ela aparece como apagada na conversa.');
  });

  it('direção trocada, id desconhecido ou mensagem já apagada pelo MANAGER ADV: nada muda', () => {
    const c = conversaBase();
    expect(aplicarExclusoesWhatsApp(c, [{ id: idCliente('AAAAAAAAAAAAAAAA02'), fromMe: true }], EM).conversa).toBe(c);
    expect(aplicarExclusoesWhatsApp(c, [{ id: idCliente('ZZZZZZZZZZZZZZZZ99'), fromMe: false }], EM).conversa).toBe(c);
    const jaApagada = { ...c, mensagens: c.mensagens.map(m => m.id === 'equipe-1' ? { ...m, apagadaParaTodos: { em: EM, por: 'usuario-1' } } : m) };
    const r = aplicarExclusoesWhatsApp(jaApagada, [{ id: idEscritorio('BBBBBBBBBBBBBBBB01'), fromMe: true }], '2026-12-11T16:00:00.000Z');
    expect(r.conversa).toBe(jaApagada);
    expect(r.conversa.mensagens.find(m => m.id === 'equipe-1')?.apagadaParaTodos).toEqual({ em: EM, por: 'usuario-1' });
  });

  it('envio do MANAGER ADV sem o eco: só pelo horário, com uma única candidata aqui e no chat', () => {
    const t = Date.parse('2026-12-11T14:10:00.000Z');
    const semEco = doSistema('equipe-2', 'Segue o link da consulta', '2026-12-11T14:10:00.000Z');
    const c = { ...conversaBase(), mensagens: [...conversaBase().mensagens, semEco] };
    const exclusao = { id: idEscritorio('DDDDDDDDDDDDDDDD01'), fromMe: true, timestamp: t + 3000 };
    const chat = [{ id: exclusao.id, type: 'revoked', fromMe: true, timestamp: (t + 3000) / 1000 }];
    expect(aplicarExclusoesWhatsApp(c, [exclusao], EM, chat).marcadas.map(m => m.id)).toEqual(['equipe-2']);
    // Duas mensagens do escritório perto no chat: dúvida, nada é marcado.
    const chatDuplo = [...chat, { id: idEscritorio('EEEEEEEEEEEEEEEE01'), type: 'chat', fromMe: true, timestamp: (t + 20000) / 1000 }];
    expect(aplicarExclusoesWhatsApp(c, [exclusao], EM, chatDuplo).conversa).toBe(c);
    // Duas candidatas aqui: também nada.
    const duas = { ...c, mensagens: [...c.mensagens, doSistema('equipe-3', 'Outra', '2026-12-11T14:10:30.000Z')] };
    expect(aplicarExclusoesWhatsApp(duas, [exclusao], EM, chat).conversa).toBe(duas);
    // Mensagem simulada (não saiu pelo WhatsApp) nunca é candidata.
    const simulada = { ...conversaBase(), mensagens: [...conversaBase().mensagens, { ...semEco, status: 'simulada' as const }] };
    expect(aplicarExclusoesWhatsApp(simulada, [exclusao], EM, chat).marcadas).toEqual([]);
  });

  it('áudio do cliente apagado: o aviso de áudio para a equipe é resolvido', () => {
    const audio = cliente('AAAAAAAAAAAAAAAA03', '', '2026-12-11T14:04:00.000Z', { tipo: 'audio' });
    const c = { ...conversaBase(), mensagens: [...conversaBase().mensagens, audio], avisosEquipe: [{ id: `audio-cliente:${audio.id}`, tipo: 'audio' as const, texto: 'O cliente mandou um áudio às 11:50.', criadoEm: EM, prioridade: true }] };
    const { conversa } = aplicarExclusoesWhatsApp(c, [{ id: idCliente('AAAAAAAAAAAAAAAA03'), fromMe: false }], EM);
    expect(avisosPendentes(conversa)).toEqual([]);
  });

  it('a leitura do chat só aponta o que o WhatsApp mostra como apagado; ausência não apaga nada ("apagar para mim")', () => {
    const chat = [
      { id: idCliente('AAAAAAAAAAAAAAAA01'), type: 'chat', fromMe: false, body: 'Bom dia', timestamp: 1765461600 },
      { id: idCliente('AAAAAAAAAAAAAAAA02'), type: 'revoked', fromMe: false, body: '', timestamp: 1765461780 },
    ];
    expect(exclusoesDoChat(chat)).toEqual([{ id: idCliente('AAAAAAAAAAAAAAAA02'), fromMe: false, timestamp: 1765461780000 }]);
    // A mensagem do celular do escritório e a da equipe não estão na leitura (apagadas só no celular): continuam.
    const { conversa } = aplicarExclusoesWhatsApp(conversaBase(), exclusoesDoChat(chat), EM, chat);
    expect(conversa.mensagens.filter(m => m.apagadaParaTodos).map(m => m.de)).toEqual(['cliente']);
  });

  it('na tela, na prévia da lista e na busca a mensagem apagada não mostra o texto', () => {
    expect(TEXTO_MENSAGEM_APAGADA).toBe('🚫 Esta mensagem foi apagada');
    expect(textoMensagemApagada({})).toBe('🚫 Esta mensagem foi apagada');
    expect(textoMensagemApagada({ corrigidaPor: 'nova' })).toBe('🚫 Esta mensagem foi apagada (corrigida abaixo)');
    const { conversa } = aplicarExclusoesWhatsApp(conversaBase(), [{ id: idCliente('AAAAAAAAAAAAAAAA02'), fromMe: false }], EM);
    expect(previaMensagem(conversa.mensagens[3])).toBe('🚫 Esta mensagem foi apagada');
    expect(buscarNaConversa(conversa, 'esqueci de falar', '').combina).toBe(false);
    expect(buscarNaConversa(conversaBase(), 'esqueci de falar', '').combina).toBe(true);
  });
});

// ---------- Webhook ----------
const post = (Route as unknown as { server: { handlers: { POST: (a: { request: Request }) => Promise<Response> } } }).server.handlers.POST;
const pedido = (eventType: string, data: object) => new Request('http://localhost/api/public/atendimento/whatsapp?s=segredo', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ instanceId: 'inst', event_type: eventType, data }) });

describe('webhook', () => {
  let conversa: any;
  beforeEach(() => {
    vi.stubEnv('ULTRAMSG_WEBHOOK_SECRET', 'segredo'); vi.stubEnv('ULTRAMSG_INSTANCE_ID', 'inst'); vi.stubEnv('ANNE_AGRUPAMENTO_MS', '0');
    conversa = conversaBase();
    mocks.admin.rpc.mockResolvedValue({ error: null });
    mocks.admin.from.mockImplementation((tabela: string) => {
      const unico = () => ({ error: null, data: tabela === 'atendimento_canal_config' ? { canal_ativo: 'ultramsg' } : tabela === 'casos' ? { id: 'caso', owner_id: 'dono', dados: conversa } : tabela === 'office_workspace' ? { modo: 'Automática' } : null });
      const lista = () => ({ error: null, data: tabela === 'atendimento_contatos_teste' ? [{ id: 'c', conversa_id: 'caso', contato_externo: TEL, status: 'liberado' }] : [] });
      const q: any = { select: () => q, eq: () => q, like: () => q, limit: () => q, maybeSingle: async () => unico(), then: (ok: any) => Promise.resolve(tabela === 'atendimento_contatos_teste' || tabela === 'office_workspace' ? lista() : unico()).then(ok) };
      return q;
    });
    mocks.salvar.mockImplementation(async (_db: unknown, _id: string, fn: (x: any) => any) => { conversa = fn(conversa); return conversa; });
  });

  it('cliente apagou para todos: a mensagem gravada vira apagada, nada novo entra e a Anne não é chamada', async () => {
    const r = await post({ request: pedido('message_received', { id: idCliente('AAAAAAAAAAAAAAAA02'), from: `${TEL}@c.us`, to: `${ESCRITORIO}@c.us`, type: 'revoked', body: '', fromMe: false }) });
    expect(await r.json()).toMatchObject({ ok: true, apagada: true });
    expect(conversa.mensagens).toHaveLength(4);
    expect(conversa.mensagens[3]).toMatchObject({ apagadaParaTodos: { por: APAGADA_PELO_WHATSAPP } });
    expect(mocks.ana).not.toHaveBeenCalled();
    expect(mocks.admin.rpc).toHaveBeenCalledWith('registrar_audit_log', expect.objectContaining({ p_acao: 'mensagemApagadaWhatsApp' }));
    const resumo = (mocks.admin.rpc.mock.calls.find(c => c[1]?.p_acao === 'mensagemApagadaWhatsApp')![1] as { p_resumo: string }).p_resumo;
    expect(resumo).not.toMatch(/CPF|123|5511/);
  });

  it('"revoked" de mensagem que não está aqui não vira mensagem nova (antes virava um documento vazio)', async () => {
    const r = await post({ request: pedido('message_received', { id: idCliente('ZZZZZZZZZZZZZZZZ99'), from: `${TEL}@c.us`, type: 'revoked', body: '' }) });
    expect(await r.json()).toMatchObject({ ok: true, apagada: false, ignorado: true });
    expect(conversa.mensagens).toHaveLength(4);
    expect(mocks.salvar).not.toHaveBeenCalled();
    expect(mocks.ana).not.toHaveBeenCalled();
  });

  it('equipe apagou para todos pelo celular do escritório: marca a mensagem e não pausa a Anne', async () => {
    const r = await post({ request: pedido('message_create', { id: idEscritorio('CCCCCCCCCCCCCCCC01'), from: `${ESCRITORIO}@c.us`, to: `${TEL}@c.us`, type: 'revoked', body: '', fromMe: true }) });
    expect(await r.json()).toMatchObject({ ok: true, apagada: true });
    expect(conversa.mensagens[2].apagadaParaTodos).toMatchObject({ por: APAGADA_PELO_WHATSAPP });
    expect(conversa.agenteAna?.humano).toBeUndefined();
    expect(conversa.mensagens).toHaveLength(4);
  });

  it('"apagar para mim" não muda nada no MANAGER ADV', async () => {
    const antes = JSON.stringify(conversa);
    const r = await post({ request: pedido('message_revoke_me', { id: idCliente('AAAAAAAAAAAAAAAA02'), from: `${TEL}@c.us`, type: 'chat', body: 'x' }) });
    expect(await r.json()).toMatchObject({ ok: true, ignorado: true, exclusao: 'para_mim' });
    expect(JSON.stringify(conversa)).toBe(antes);
  });

  it('WhatsApp desligado: a exclusão é ignorada sem registro de auditoria', async () => {
    mocks.admin.from.mockImplementation((tabela: string) => {
      const q: any = { select: () => q, eq: () => q, like: () => q, maybeSingle: async () => ({ error: null, data: tabela === 'atendimento_canal_config' ? { canal_ativo: 'nenhum' } : null }), then: (ok: any) => Promise.resolve({ error: null, data: [] }).then(ok) };
      return q;
    });
    const r = await post({ request: pedido('message_received', { id: idCliente('AAAAAAAAAAAAAAAA02'), from: `${TEL}@c.us`, type: 'revoked' }) });
    expect(await r.json()).toMatchObject({ ok: true, ignorado: true });
    expect(mocks.admin.rpc).not.toHaveBeenCalled();
  });

  it('antes da Anne, uma leitura curta do chat marca o que o cliente apagou durante a espera', async () => {
    vi.stubEnv('ULTRAMSG_TOKEN', 'tok');
    const chamadas: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      chamadas.push(String(url));
      return new Response(JSON.stringify([
        { id: idCliente('AAAAAAAAAAAAAAAA02'), type: 'revoked', fromMe: false, body: '', timestamp: 1765461780 },
        { id: idCliente('NOVA000000000001'), type: 'chat', fromMe: false, body: 'Pode ser amanhã?', timestamp: 1765461900 },
      ]), { status: 200 });
    }));
    let vistaPelaAnne: any;
    mocks.ana.mockImplementation(async () => { vistaPelaAnne = JSON.parse(JSON.stringify(conversa)); });
    await post({ request: pedido('message_received', { id: idCliente('NOVA000000000001'), from: `${TEL}@c.us`, type: 'chat', body: 'Pode ser amanhã?', timestamp: 1765461900 }) });
    expect(chamadas).toHaveLength(1);
    expect(chamadas[0]).toContain('/chats/messages?');
    expect(chamadas[0]).toContain(`chatId=${TEL}%40c.us`);
    expect(mocks.ana).toHaveBeenCalledTimes(1);
    expect(vistaPelaAnne.mensagens[3].apagadaParaTodos).toMatchObject({ por: APAGADA_PELO_WHATSAPP });
  });

  it('leitura do chat fora do ar antes da Anne: a resposta segue normalmente', async () => {
    vi.stubEnv('ULTRAMSG_TOKEN', 'tok');
    vi.stubGlobal('fetch', vi.fn(async () => new Response('erro', { status: 502 })));
    await post({ request: pedido('message_received', { id: idCliente('NOVA000000000002'), from: `${TEL}@c.us`, type: 'chat', body: 'Oi' }) });
    expect(mocks.ana).toHaveBeenCalledTimes(1);
    expect(conversa.mensagens.some((m: Mensagem) => m.apagadaParaTodos)).toBe(false);
  });
});

// ---------- Leitura do chat (conversa aberta e monitor) ----------
function bancoMonitor(conversas: Record<string, Conversa>, estadoInicial?: unknown) {
  const gravacoes: { tabela: string; valor: any }[] = [];
  let estado = estadoInicial;
  const db = {
    from(tabela: string) {
      const filtros: Record<string, unknown> = {};
      const q: any = {
        select: () => q, gte: () => q, order: () => q, limit: () => q, like: () => q,
        eq: (k: string, v: unknown) => { filtros[k] = v; return q; }, in: () => q,
        upsert: (valor: any) => { gravacoes.push({ tabela, valor }); estado = valor.estado; return Promise.resolve({ error: null }); },
        maybeSingle: async () => {
          if (tabela === 'casos') return { error: null, data: conversas[String(filtros['id'])] ? { dados: conversas[String(filtros['id'])] } : null };
          if (tabela === 'ana_monitoramento') return { error: null, data: estado ? { estado } : null };
          if (tabela === 'atendimento_contatos_teste') return { error: null, data: { contato_externo: TEL } };
          return { error: null, data: null };
        },
        then: (ok: any) => Promise.resolve(tabela === 'casos'
          ? { error: null, data: Object.keys(conversas).map((id, i) => ({ id, last_message_at: new Date(Date.parse(EM) - i * 60000).toISOString() })) }
          : { error: null, data: Object.keys(conversas).map(id => ({ conversa_id: id, contato_externo: TEL })) }).then(ok),
      };
      return q;
    },
    rpc: vi.fn(async () => ({ error: null })),
  };
  return { db: db as unknown as SupabaseClient<Database>, gravacoes, get estado() { return estado as any; } };
}

describe('leitura do chat', () => {
  beforeEach(() => {
    mocks.salvar.mockImplementation(async (_db: unknown, _id: string, fn: (x: any) => any) => fn(conversaBase()));
  });

  it('conversa aberta: marca o que o WhatsApp mostra apagado; sem nada novo, não grava', async () => {
    const atual = conversaBase();
    const b = bancoMonitor({ caso: atual });
    const ler = vi.fn(async () => [{ id: idCliente('AAAAAAAAAAAAAAAA02'), type: 'revoked', fromMe: false }]);
    let gravada: Conversa | undefined;
    mocks.salvar.mockImplementation(async (_db: unknown, _id: string, fn: (x: Conversa) => Conversa) => { gravada = fn(atual); return gravada; });
    const r = await conferirExclusoesConversa(b.db, 'caso', { ler, origem: 'conversa aberta' });
    expect(r).toEqual({ situacao: 'ok', marcadas: 1 });
    expect(ler).toHaveBeenCalledWith(TEL, 100, 8000);
    expect(gravada?.mensagens[3]?.apagadaParaTodos).toBeTruthy();
    // Leitura seguinte, com a mensagem já marcada no banco: nenhuma gravação.
    mocks.salvar.mockClear();
    const b2 = bancoMonitor({ caso: gravada! });
    expect(await conferirExclusoesConversa(b2.db, 'caso', { ler })).toEqual({ situacao: 'ok', marcadas: 0 });
    expect(mocks.salvar).not.toHaveBeenCalled();
  });

  it('falha de leitura não muda nada; a chave mestra desliga a conferência', async () => {
    const b = bancoMonitor({ caso: conversaBase() });
    const r = await conferirExclusoesConversa(b.db, 'caso', { ler: async () => { throw new Error('HTTP 502'); } });
    expect(r).toMatchObject({ situacao: 'falha', marcadas: 0 });
    expect(mocks.salvar).not.toHaveBeenCalled();
    vi.stubEnv('WHATSAPP_EXCLUSOES_DESLIGADA', '1');
    expect(await conferirExclusoesConversa(b.db, 'caso', { ler: async () => [] })).toEqual({ situacao: 'desligada', marcadas: 0 });
  });

  it('monitor: confere primeiro as conversas há mais tempo sem conferência e grava o rodízio', async () => {
    const b = bancoMonitor({ a: conversaBase(), b: conversaBase(), c: conversaBase() }, { conferidas: { a: '2026-12-11T14:55:00.000Z', velha: '2026-12-01T00:00:00.000Z' } });
    const ordem: string[] = [];
    let n = 0;
    const ler = vi.fn(async () => { ordem.push(`leitura-${++n}`); return []; });
    const r = await conferirExclusoesRecentes(b.db, new Date(EM), { limiteMs: 10000, ler });
    expect(r).toMatchObject({ conversas: 3, conferidas: 3, marcadas: 0, falhas: 0 });
    const gravado = b.gravacoes.find(g => g.tabela === 'ana_monitoramento')!.valor;
    expect(gravado.id).toBe(ID_ESTADO_EXCLUSOES);
    // A conversa fora da janela sai do rodízio; as três ficam com a data desta conferência.
    expect(Object.keys(gravado.estado.conferidas).sort()).toEqual(['a', 'b', 'c']);
    expect(Object.values(gravado.estado.conferidas)).toEqual([EM, EM, EM]);
  });

  it('monitor: nenhuma leitura deu certo aparece como falha da etapa', async () => {
    const b = bancoMonitor({ a: conversaBase() });
    await expect(conferirExclusoesRecentes(b.db, new Date(EM), { ler: async () => { throw new Error('fora do ar'); } })).rejects.toThrow('Leitura dos chats do WhatsApp indisponível');
  });
});
