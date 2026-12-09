/* eslint-disable @typescript-eslint/no-explicit-any -- dublês do servidor e do UltraMsg, como nos demais testes de envio. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type Conversa } from '@/lib/mock-data';
import { conversas } from '@/test/dados-ficticios';
import { defaultState } from '@/lib/office';
import type { PedidoProcesso } from '@/lib/atendimento/consulta-processo';
import { bancoPausa } from './helpers/banco-pausa-anne';

const mocks = vi.hoisted(() => ({ revisora: vi.fn() }));
vi.mock('@tanstack/react-start', () => ({ createServerFn: () => { const b: any = { middleware: () => b, inputValidator: () => b, handler: (fn: unknown) => fn }; return b; } }));
vi.mock('@/integrations/supabase/auth-middleware', () => ({ requireSupabaseAuth: {} }));
vi.mock('@/integrations/supabase/client.server', () => ({ supabaseAdmin: {} }));
vi.mock('@/lib/projuris/consultas.server', () => ({ criarConsultasProjuris: vi.fn() }));
vi.mock('@/lib/atendimento/processo-redacao.server', () => ({ redigirNoticiaProcesso: vi.fn() }));
vi.mock('@/lib/atendimento/canais/ultramsg', async orig => ({ ...(await orig<object>()), enviarTextoRevisora: mocks.revisora }));

import { enviarMensagemEquipe, enviarMensagemSistema } from '@/lib/atendimento/envio.functions';
import { executarPendenciasProcesso } from '@/lib/atendimento/consulta-processo.server';

/**
 * Porta central de envio com a Anne pausada (07/12/2026): nenhum envio automático dela chega ao WhatsApp, nem o que já
 * estava na fila; a equipe e os pedidos da equipe continuam; a confirmação 40 min antes (camada operacional crítica)
 * também para, por decisão da Dra. de 07/12/2026. Dados fictícios; o UltraMsg é um dublê de `fetch`.
 */
const AGORA = new Date('2026-12-07T17:00:00.000Z');
const TELEFONE = '5511999600306';
const CONVERSA = 'aaaaaaaa-0000-4000-8000-000000000001';
const EQUIPE = '33333333-3333-4333-8333-333333333333';
const fixture = conversas[0];
if (!fixture) throw new Error('fixture');
const base: Conversa = fixture;

function preparar(agenteAtivo: boolean | (() => boolean), extra: Partial<Conversa> = {}) {
  vi.stubEnv('ULTRAMSG_TOKEN', 'tok'); vi.stubEnv('ULTRAMSG_INSTANCE_ID', 'inst');
  const conversa: Conversa = { ...base, id: CONVERSA, modoIA: 'Automática', timeline: [], avisosEquipe: [], agenteAna: { apresentado: true }, mensagens: [], ...extra };
  const b = bancoPausa({
    casos: [{ id: CONVERSA, owner_id: 'owner-1', dados: conversa, updated_at: 'rev-0' }],
    atendimento_canal_config: [{ id: true, canal_ativo: 'ultramsg', modo_teste: true, agente_ativo: typeof agenteAtivo === 'boolean' ? agenteAtivo : true, fonte_sugestoes: 'ia_manager' }],
    atendimento_contatos_teste: [{ conversa_id: CONVERSA, canal: 'ultramsg', status: 'liberado', contato_externo: TELEFONE, telefone_ficticio: TELEFONE }],
    office_workspace: [{ owner_id: 'owner-1', dados: defaultState, updated_at: 'ws' }],
    profiles: [{ id: EQUIPE, nome: 'Atendente Teste' }],
    user_roles: [{ user_id: EQUIPE, role: 'atendente' }],
  });
  if (typeof agenteAtivo === 'function') Object.defineProperty(b.config()!, 'agente_ativo', { get: agenteAtivo, enumerable: true });
  const fetch = vi.fn(async (_url: string, _init?: RequestInit) => Response.json({ sent: 'true', message: 'ok', id: 4321 }));
  vi.stubGlobal('fetch', fetch);
  return { ...b, fetch, ler: () => b.tabelas['casos']![0]!['dados'] as Conversa };
}
const sistema = (s: ReturnType<typeof preparar>, motivo: string, extra: { operacional?: boolean } = {}) =>
  enviarMensagemSistema({ supabase: s.db, conversaId: CONVERSA, texto: 'Mensagem de teste.', motivo, contatoEsperado: TELEFONE, ...extra });

beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(AGORA); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.clearAllMocks(); });

describe('porta central de envio com a Anne pausada', () => {
  it('envio automático da Anne é barrado antes do WhatsApp, com auditoria', async () => {
    for (const motivo of ['lembrete', 'consulta_processo', 'coleta']) {
      const s = preparar(false);
      await expect(sistema(s, motivo)).rejects.toMatchObject({ code: 'ana_envio_bloqueado', message: 'Anne pausada; nada foi enviado.' });
      expect(s.fetch).not.toHaveBeenCalled();
      expect(s.audit).toEqual([expect.objectContaining({ p_acao: `sistema:${motivo}`, p_status: 'bloqueado', p_resumo: 'Anne pausada: envio automático barrado' })]);
    }
  });

  it('pausa clicada durante as conferências: a chave relida logo antes do WhatsApp barra o envio', async () => {
    let leituras = 0;
    const s = preparar(() => ++leituras === 1);
    await expect(sistema(s, 'lembrete')).rejects.toMatchObject({ code: 'ana_envio_bloqueado' });
    expect(leituras).toBe(2);
    expect(s.fetch).not.toHaveBeenCalled();
  });

  it('pedidos da equipe feitos pelo sistema continuam saindo', async () => {
    for (const motivo of ['reservaEquipe', 'consulta_processo_revisora']) {
      const s = preparar(false);
      expect(await sistema(s, motivo)).toMatchObject({ ok: true, canal: 'ultramsg', idExterno: '4321' });
      expect(s.fetch).toHaveBeenCalledOnce();
    }
  });

  it('confirmação 40 min antes (envio operacional) também é barrada (decisão da Dra. de 07/12/2026)', async () => {
    const s = preparar(false);
    await expect(sistema(s, 'confirmacao', { operacional: true })).rejects.toMatchObject({ code: 'ana_envio_bloqueado', message: 'Anne pausada; nada foi enviado.' });
    expect(s.fetch).not.toHaveBeenCalled();
    expect(s.audit).toEqual([expect.objectContaining({ p_acao: 'sistema:confirmacao', p_status: 'bloqueado' })]);
  });

  it('mensagem escrita pela equipe sai normalmente com a Anne pausada', async () => {
    const s = preparar(false);
    const handler = enviarMensagemEquipe as unknown as (a: unknown) => Promise<any>;
    const r = await handler({ data: { conversaId: CONVERSA, mensagemId: '4f1e2d4c-5b6a-4789-8abc-def012345678', texto: 'Bom dia, já vejo seu caso.' }, context: { userId: EQUIPE, supabase: s.db, claims: { email: 'equipe@escritorio.test' } } });
    expect(r).toMatchObject({ ok: true });
    expect(s.fetch).toHaveBeenCalledOnce();
    expect(String(s.fetch.mock.calls[0]?.[0])).toContain('api.ultramsg.com/inst/messages/chat');
    expect(s.ler().mensagens.at(-1)).toMatchObject({ de: 'escritorio', status: 'enviada', texto: 'Bom dia, já vejo seu caso.' });
  });

  it('com a Anne ativa, o mesmo envio automático sai (a pausa é a única diferença)', async () => {
    const s = preparar(true);
    expect(await sistema(s, 'lembrete')).toMatchObject({ ok: true });
    expect(s.fetch).toHaveBeenCalledOnce();
  });
});

describe('pendências da consulta processual com a Anne pausada', () => {
  const pedido = (): PedidoProcesso => ({
    codigo: 'P-0001', conversaId: CONVERSA, contato: { nome: 'Maria Teste', telefone: TELEFONE }, identificadoPor: 'telefone', processos: [],
    textoProposto: 'Texto de teste.', hash: 'h', rascunhoPadrao: false, status: 'pendente',
    criadoEm: new Date(AGORA.getTime() - 2 * 3600000).toISOString(), lembretesEm: [],
  });
  beforeEach(() => { mocks.revisora.mockResolvedValue({ ok: true, idExterno: 'rev-1' }); });

  it('pausada: o lembrete à revisora sai e o aviso automático ao cliente espera a retomada', async () => {
    const s = preparar(false, { agenteAna: { apresentado: true, pedidosProcesso: [pedido()] } });
    await executarPendenciasProcesso(s.db, AGORA);
    expect(mocks.revisora).toHaveBeenCalledOnce();
    expect(s.fetch).not.toHaveBeenCalled();
    const p = s.ler().agenteAna?.pedidosProcesso?.[0];
    expect(p?.lembretesEm).toEqual([AGORA.toISOString()]);
    expect(p?.avisoRetornoEm).toBeUndefined();
  });

  it('ativa: o aviso ao cliente sai e fica registrado', async () => {
    const s = preparar(true, { agenteAna: { apresentado: true, pedidosProcesso: [pedido()] } });
    await executarPendenciasProcesso(s.db, AGORA);
    expect(s.fetch).toHaveBeenCalledOnce();
    expect(s.ler().agenteAna?.pedidosProcesso?.[0]?.avisoRetornoEm).toBe(AGORA.toISOString());
  });
});
