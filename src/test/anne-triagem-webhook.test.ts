/* eslint-disable @typescript-eslint/no-explicit-any -- dublês do Supabase e do servidor, como nos demais testes de rota. */
// Triagem da Anne no webhook (10/12/2026): mensagem do próprio número, eco da Anne, webhook repetido e metadados de
// mensagem encaminhada. Registro em docs/ANNE_TRIAGEM_ROBOS_2026-12-10.md; a decisão da triagem e a Anne de ponta a
// ponta estão em anne-triagem-robos.test.ts. Números fictícios; nada é enviado.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ ana: vi.fn(), salvar: vi.fn(), enviar: vi.fn(), admin: { from: vi.fn(), rpc: vi.fn(), storage: { from: vi.fn() } } }));
vi.mock('@tanstack/react-router', () => ({ createFileRoute: () => (options: unknown) => options }));
vi.mock('@/integrations/supabase/client.server', () => ({ supabaseAdmin: mocks.admin }));
vi.mock('@/lib/atendimento/email.server', () => ({ registrarEmailConversa: vi.fn() }));
vi.mock('@/lib/documentos.server', () => ({ analisarAnexoDoCaso: vi.fn() }));
vi.mock('@/lib/atendimento/envio.functions', () => ({ enviarMensagemSistema: mocks.enviar }));
vi.mock('@/lib/atendimento/ana.server', () => ({ atualizarConversa: mocks.salvar, processarAna: mocks.ana }));
vi.mock('@/lib/atendimento/entrada-whatsapp.server', async (orig) => ({ ...(await orig<object>()), donaEntradaWhatsApp: async () => ({ ownerId: 'dono' }) }));

import { Route } from '@/routes/api/public/atendimento/whatsapp';

const TELEFONE = '5511999600306';
const ESCRITORIO = '5511900000000';
const post = (Route as unknown as { server: { handlers: { POST: (a: { request: Request }) => Promise<Response> } } }).server.handlers.POST;
const evento = (event_type: string, data: object) => post({ request: new Request('http://localhost/api/public/atendimento/whatsapp?s=segredo', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ instanceId: 'inst', event_type, data }) }) });
const CASO_REAL = 'Pedido confirmado! ✅ Tudo será entregue em sua casa entre 07h00 e 08h00 de amanhã! Qualquer dúvida, pode falar com a gente por aqui!';

afterEach(() => { vi.unstubAllEnvs(); vi.clearAllMocks(); });

describe('webhook: só mensagem nova de outra pessoa chega à Anne', () => {
  let conversa: any;
  beforeEach(() => {
    vi.stubEnv('ULTRAMSG_WEBHOOK_SECRET', 'segredo'); vi.stubEnv('ULTRAMSG_INSTANCE_ID', 'inst'); vi.stubEnv('ANNE_AGRUPAMENTO_MS', '0'); vi.stubEnv('WHATSAPP_ESPERA_MANUAL_MS', '0');
    conversa = { mensagens: [], timeline: [], etapa: 'inicial', agenteAna: {} };
    mocks.admin.rpc.mockResolvedValue({ error: null });
    mocks.admin.from.mockImplementation((tabela: string) => {
      const unico = () => ({ error: null, data: tabela === 'atendimento_canal_config' ? { canal_ativo: 'ultramsg' } : tabela === 'casos' ? { id: 'caso', owner_id: 'dono', dados: conversa } : tabela === 'office_workspace' ? { modo: 'Automática' } : null });
      const lista = () => ({ error: null, data: tabela === 'atendimento_contatos_teste' ? [{ id: 'c', conversa_id: 'caso', contato_externo: TELEFONE, status: 'liberado' }] : [] });
      const q: any = { select: () => q, eq: () => q, like: () => q, in: () => q, maybeSingle: async () => unico(), then: (ok: any) => Promise.resolve(tabela === 'atendimento_contatos_teste' || tabela === 'office_workspace' || tabela === 'user_roles' ? lista() : unico()).then(ok) };
      return q;
    });
    mocks.salvar.mockImplementation(async (_db: unknown, _id: string, fn: (x: any) => any) => { conversa = fn(conversa); return conversa; });
  });

  it('mensagem do próprio escritório (fromMe) que chega como recebida não é processada', async () => {
    const r = await evento('message_received', { id: 'eco-1', from: `${TELEFONE}@c.us`, to: `${ESCRITORIO}@c.us`, fromMe: true, body: 'Esse horário não está disponível.' });
    expect(await r.json()).toMatchObject({ ok: true, ignorado: true });
    expect(conversa.mensagens).toHaveLength(0);
    expect(mocks.ana).not.toHaveBeenCalled();
  });

  it('mensagem do número para ele mesmo não é processada (evita ciclo)', async () => {
    const r = await evento('message_received', { id: 'self-1', from: `${TELEFONE}@c.us`, to: `${TELEFONE}@c.us`, body: 'Teste' });
    expect(await r.json()).toMatchObject({ ok: true, ignorado: true });
    expect(mocks.ana).not.toHaveBeenCalled();
  });

  it('eco de uma resposta da Anne (message_create) é reconhecido como envio do sistema: não vira mensagem nova', async () => {
    conversa.mensagens = [{ id: 'anne-1', de: 'escritorio', canal: 'ultramsg', texto: 'Qual é seu nome completo?', dataHora: new Date().toISOString(), autor: 'Ana · assistente virtual', respostaAnaDe: 'x' }];
    const r = await evento('message_create', { id: 'eco-2', from: `${ESCRITORIO}@c.us`, to: `${TELEFONE}@c.us`, fromMe: true, body: 'Qual é seu nome completo?' });
    expect(await r.json()).toMatchObject({ sistema: true });
    expect(conversa.mensagens).toHaveLength(1);
    expect(conversa.agenteAna?.humano).not.toBe(true);
    expect(mocks.ana).not.toHaveBeenCalled();
  });

  it('o mesmo webhook três vezes: a mensagem é gravada uma vez só', async () => {
    const corpo = { id: 'dup-1', from: `${TELEFONE}@c.us`, to: `${ESCRITORIO}@c.us`, type: 'chat', body: CASO_REAL };
    await evento('message_received', corpo);
    const r2 = await evento('message_received', corpo);
    const r3 = await evento('message_received', corpo);
    expect(await r2.json()).toMatchObject({ repetido: true });
    expect(await r3.json()).toMatchObject({ repetido: true });
    expect(conversa.mensagens.filter((m: any) => m.id === `ultramsg:${TELEFONE}:dup-1`)).toHaveLength(1);
  });

  it('guarda os metadados da triagem: encaminhada (isForwarded) e o tipo original quando não é texto comum', async () => {
    await evento('message_received', { id: 'fw-1', from: `${TELEFONE}@c.us`, to: `${ESCRITORIO}@c.us`, type: 'chat', body: CASO_REAL, isForwarded: true });
    expect(conversa.mensagens.at(-1)).toMatchObject({ id: `ultramsg:${TELEFONE}:fw-1`, encaminhada: true });
    expect(conversa.mensagens.at(-1).tipoWhatsApp).toBeUndefined();
    await evento('message_received', { id: 'txt-2', from: `${TELEFONE}@c.us`, to: `${ESCRITORIO}@c.us`, type: 'chat', body: 'Oi, tudo bem?' });
    expect(conversa.mensagens.at(-1).encaminhada).toBeUndefined();
  });
});
