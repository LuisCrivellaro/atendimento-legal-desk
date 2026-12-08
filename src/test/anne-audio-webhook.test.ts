/* eslint-disable @typescript-eslint/no-explicit-any -- dublês do Supabase e do servidor, como nos demais testes de rota. */
// A Anne nunca responde áudio (07/12/2026): o webhook e a recuperação do monitor de 5 min. Registro em
// docs/ANNE_AUDIO_SILENCIO_2026-12-07.md; regras puras e a Anne de ponta a ponta em anne-audio-silencio.test.ts.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';

const mocks = vi.hoisted(() => ({ ana: vi.fn(), salvar: vi.fn(), enviar: vi.fn(), admin: { from: vi.fn(), rpc: vi.fn(), storage: { from: vi.fn() } } }));
vi.mock('@tanstack/react-router', () => ({ createFileRoute: () => (options: unknown) => options }));
vi.mock('@/integrations/supabase/client.server', () => ({ supabaseAdmin: mocks.admin }));
vi.mock('@/lib/atendimento/email.server', () => ({ registrarEmailConversa: vi.fn() }));
vi.mock('@/lib/documentos.server', () => ({ analisarAnexoDoCaso: vi.fn() }));
vi.mock('@/lib/atendimento/envio.functions', () => ({ enviarMensagemSistema: mocks.enviar }));
vi.mock('@/lib/atendimento/ana.server', () => ({ atualizarConversa: mocks.salvar, processarAna: mocks.ana }));
vi.mock('@/lib/atendimento/entrada-whatsapp.server', async (orig) => ({ ...(await orig<object>()), donaEntradaWhatsApp: async () => ({ ownerId: 'dono' }) }));

import { Route } from '@/routes/api/public/atendimento/whatsapp';
import { recuperarAna } from '@/lib/atendimento/ana-recovery.server';
import { avisosPendentes } from '@/lib/atendimento/avisos-equipe';
import { PREFIXO_AVISO_AUDIO } from '@/lib/atendimento/audio-anne';

const TELEFONE = '5511999600306';
const post = (Route as unknown as { server: { handlers: { POST: (a: { request: Request }) => Promise<Response> } } }).server.handlers.POST;
const pedido = (id: string, corpo: object) => new Request('http://localhost/api/public/atendimento/whatsapp?s=segredo', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ instanceId: 'inst', event_type: 'message_received', data: { id, from: `${TELEFONE}@c.us`, ...corpo } }) });

afterEach(() => { vi.unstubAllEnvs(); vi.clearAllMocks(); });

describe('webhook: áudio do cliente nunca chama a Anne', () => {
  let conversa: any;
  let modoPadrao: string | undefined;
  beforeEach(() => {
    vi.stubEnv('ULTRAMSG_WEBHOOK_SECRET', 'segredo'); vi.stubEnv('ULTRAMSG_INSTANCE_ID', 'inst'); vi.stubEnv('ANNE_AGRUPAMENTO_MS', '0');
    // Conversa recém-aberta pela entrada do WhatsApp: nenhuma mensagem ainda (primeiro contato do cliente novo).
    conversa = { mensagens: [], timeline: [], etapa: 'inicial' };
    modoPadrao = 'Automática';
    mocks.admin.rpc.mockResolvedValue({ error: null });
    mocks.admin.from.mockImplementation((tabela: string) => {
      const unico = () => ({ error: null, data: tabela === 'atendimento_canal_config' ? { canal_ativo: 'ultramsg' } : tabela === 'casos' ? { id: 'caso', owner_id: 'dono', dados: conversa } : tabela === 'office_workspace' ? { modo: modoPadrao } : null });
      const lista = () => ({ error: null, data: tabela === 'atendimento_contatos_teste' ? [{ id: 'c', conversa_id: 'caso', contato_externo: TELEFONE, status: 'liberado' }] : [] });
      const q: any = { select: () => q, eq: () => q, like: () => q, maybeSingle: async () => unico(), then: (ok: any) => Promise.resolve(tabela === 'atendimento_contatos_teste' || tabela === 'office_workspace' ? lista() : unico()).then(ok) };
      return q;
    });
    mocks.salvar.mockImplementation(async (_db: unknown, _id: string, fn: (x: any) => any) => { conversa = fn(conversa); return conversa; });
  });

  it('primeira mensagem do cliente novo só com áudio: nada é enviado, nenhuma saudação, e a equipe recebe aviso', async () => {
    const log = vi.spyOn(console, 'log');
    const r = await post({ request: pedido('voz-1', { type: 'ptt' }) });
    expect(await r.json()).toMatchObject({ ok: true, ignorado: 'audio' });
    expect(mocks.ana).not.toHaveBeenCalled();
    expect(mocks.enviar).not.toHaveBeenCalled();
    expect(conversa.mensagens).toEqual([expect.objectContaining({ de: 'cliente', tipo: 'audio' })]);
    // O áudio não abre o atendimento automático nem classifica a entrada (a saudação com horários só sai para texto).
    expect(conversa.modoIA).toBeUndefined();
    expect(conversa.etiquetaAcao).toBeUndefined();
    expect(avisosPendentes(conversa)).toEqual([expect.objectContaining({ id: `${PREFIXO_AVISO_AUDIO}ultramsg:${TELEFONE}:voz-1`, tipo: 'audio', prioridade: true })]);
    const evento = log.mock.calls.flat().map(String).find(x => x.includes('anne_audio_sem_resposta'));
    expect(evento).toBeDefined();
    expect(evento).not.toContain(TELEFONE.slice(-4));
    log.mockRestore();
  });

  it('webhook repetido do mesmo áudio também não chama a Anne nem abre um segundo aviso', async () => {
    await post({ request: pedido('voz-1', { type: 'audio' }) });
    const r = await post({ request: pedido('voz-1', { type: 'audio' }) });
    expect(await r.json()).toMatchObject({ ok: true, repetido: true, ignorado: 'audio' });
    expect(mocks.ana).not.toHaveBeenCalled();
    expect(conversa.mensagens).toHaveLength(1);
    expect(avisosPendentes(conversa)).toHaveLength(1);
  });

  it('áudio e depois texto: a Anne é chamada só para o texto', async () => {
    await post({ request: pedido('voz-1', { type: 'ptt' }) });
    await post({ request: pedido('txt-1', { type: 'chat', body: 'Vocês atendem por vídeo?' }) });
    expect(mocks.ana).toHaveBeenCalledTimes(1);
    expect(mocks.ana.mock.calls[0]![2]).toBe(`ultramsg:${TELEFONE}:txt-1`);
  });

  it('conversa com a equipe (padrão do escritório Sugerir = Humano): áudio sem aviso, ainda aguardando resposta', async () => {
    modoPadrao = 'Sugerir';
    conversa = { mensagens: [], timeline: [], etapa: 'inicial' };
    await post({ request: pedido('voz-1', { type: 'ptt' }) });
    expect(mocks.ana).not.toHaveBeenCalled();
    expect(avisosPendentes(conversa)).toHaveLength(0);
  });
});

describe('recuperação do monitor de 5 min', () => {
  const AGORA = new Date('2026-11-30T14:50:00.000Z');
  const quando = (s: number) => new Date(AGORA.getTime() + s * 1000).toISOString();
  const oferta = { id: 'oferta', de: 'escritorio', canal: 'ultramsg', texto: 'Temos horários hoje às 14h.', hora: '11:40', dataHora: quando(-600) };
  const banco = (linhas: { id: string; dados: unknown }[]) => {
    const from = (tabela: string) => {
      const q: any = {
        select: () => q, gte: () => q, order: () => q, limit: () => q, eq: () => q, in: () => q,
        then: (ok: any) => Promise.resolve({ error: null, data: tabela === 'casos' ? linhas : linhas.map(l => ({ conversa_id: l.id })) }).then(ok),
      };
      return q;
    };
    return { from: vi.fn(from) } as unknown as SupabaseClient<Database>;
  };

  it('texto cortado no webhook com áudio depois: a recuperação responde o texto; só áudio, nada', async () => {
    const textoAntes = { id: 'caso-texto', dados: { mensagens: [oferta, { id: 'ultramsg:t1', de: 'cliente', canal: 'ultramsg', texto: 'Quero marcar uma consulta', hora: '11:48', dataHora: quando(-120) }, { id: 'ultramsg:a1', de: 'cliente', canal: 'ultramsg', tipo: 'audio', texto: '', hora: '11:49', dataHora: quando(-60) }], timeline: [] } };
    const soAudio = { id: 'caso-audio', dados: { mensagens: [oferta, { id: 'ultramsg:a2', de: 'cliente', canal: 'ultramsg', tipo: 'audio', texto: '', hora: '11:48', dataHora: quando(-120) }], timeline: [] } };
    const r = await recuperarAna(banco([textoAntes, soAudio]), new Request('http://localhost'), AGORA);
    expect(r).toEqual({ processados: 1, devolvidas: 0 });
    expect(mocks.ana).toHaveBeenCalledTimes(1);
    expect(mocks.ana.mock.calls[0]!.slice(1, 3)).toEqual(['caso-texto', 'ultramsg:t1']);
  });
});
