import { beforeEach, describe, expect, it, vi } from 'vitest';
import { campoSemDado, chaveDocumento, chavePendencia, dataPedido, registrarPedidoDocumentos, textoPedidoDocumentos } from '@/lib/pedido-documentos';
import { TEXTOS_COLETA } from '@/lib/atendimento/coleta';
import { textosColeta } from '@/lib/respostas-prontas';
import type { Conversa } from '@/lib/mock-data';

/**
 * A17 (09/12/2026): "Pedir ao cliente" pela Produção e pela Auditoria. Aceite do plano: o pedido sai com o texto
 * conferido, aparece na conversa e o item fica marcado com a data do pedido. O texto proposto espera a D07.
 */

const mocks = vi.hoisted(() => ({ enviar: vi.fn(), conversa: undefined as unknown as Conversa, auditoria: [] as unknown[], falharRegistro: false }));
vi.mock('@tanstack/react-start', () => ({
  createServerFn: () => {
    const builder = { middleware: () => builder, inputValidator: () => builder, handler: (fn: unknown) => fn };
    return builder;
  },
}));
vi.mock('@/integrations/supabase/auth-middleware', () => ({ requireSupabaseAuth: {} }));
vi.mock('@/lib/atendimento/envio.functions', () => ({ enviarTextoEquipe: mocks.enviar }));
vi.mock('@/lib/atendimento/ana.server', () => ({
  atualizarConversa: async (_db: unknown, _id: string, fn: (c: Conversa) => Conversa) => {
    if (mocks.falharRegistro) throw new Error('falhou');
    mocks.conversa = fn(mocks.conversa);
  },
}));

import { pedirDocumentosCliente } from '@/lib/pedido-documentos.functions';

const CASO = '0d6f4f1e-8a2b-4c6d-9e1f-2a3b4c5d6e7f';
const MSG = '6a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
const conversaBase = (): Conversa => ({ id: CASO, nome: 'Maria Souza', timeline: [], mensagens: [], documentos: [{ id: 'i1', nome: 'RG ou CNH', recebido: false }] }) as unknown as Conversa;

describe('texto e marcação do pedido', () => {
  it('texto proposto da coleta com nome e lista; sem campo vazio', () => {
    const t = textoPedidoDocumentos(TEXTOS_COLETA.lembreteFaltantes.texto, 'maria souza', ['RG ou CNH', 'Extrato do FGTS']);
    expect(t).toContain('Oi, Maria!');
    expect(t).toContain('• RG ou CNH\n• Extrato do FGTS');
    expect(campoSemDado(t)).toBe(false);
    expect(campoSemDado('Oi, {nome}!')).toBe(true);
  });
  it('usa o modelo salvo pela equipe em Mensagens prontas', () => {
    const salvo = textosColeta({ itens: [{ id: TEXTOS_COLETA.lembreteFaltantes.id, texto: 'Olá {nome}, faltam:\n{documentos_faltantes}' }], ocultas: [] } as never);
    expect(salvo.lembreteFaltantes).toBe('Olá {nome}, faltam:\n{documentos_faltantes}');
  });
  it('cada item fica com a data; último pedido e linha do tempo; repetir não duplica', () => {
    const itens = [{ chave: chaveDocumento({ id: 'i1', nome: 'RG ou CNH' }), nome: 'RG ou CNH' }, { chave: chavePendencia('Procuração sem assinatura'), nome: 'Procuração sem assinatura' }];
    let c = registrarPedidoDocumentos(conversaBase(), { itens, em: '2026-12-09T13:00:00.000Z', autor: 'Fernando' });
    c = registrarPedidoDocumentos(c, { itens, em: '2026-12-09T13:00:00.000Z', autor: 'Fernando' });
    expect(dataPedido(c, 'i1')).toBe('2026-12-09T13:00:00.000Z');
    expect(dataPedido(c, 'pendencia:Procuração sem assinatura')).toBe('2026-12-09T13:00:00.000Z');
    expect(c.ultimoPedidoDocumentos).toBe('2026-12-09T13:00:00.000Z');
    expect(c.timeline).toEqual([{ data: '2026-12-09T13:00:00.000Z', evento: 'Documentos pedidos ao cliente por Fernando: RG ou CNH; Procuração sem assinatura' }]);
  });
  it('último pedido nunca volta para uma data anterior', () => {
    const c = registrarPedidoDocumentos({ ...conversaBase(), ultimoPedidoDocumentos: '2026-12-10T10:00:00.000Z' }, { itens: [{ chave: 'i1', nome: 'RG' }], em: '2026-12-09T10:00:00.000Z', autor: 'X' });
    expect(c.ultimoPedidoDocumentos).toBe('2026-12-10T10:00:00.000Z');
  });
});

type Handler = (a: { data: Record<string, unknown>; context: { supabase: unknown; userId: string } }) => Promise<Record<string, unknown>>;
const supabase = (papeis: string[]) => ({
  from: () => {
    const q = { select: () => q, eq: () => Promise.resolve({ data: papeis.map((role) => ({ role })), error: null }) };
    return q;
  },
  rpc: (_n: string, args: unknown) => ({ then: (ok: (v: unknown) => unknown) => (mocks.auditoria.push(args), Promise.resolve({ error: null }).then(ok)) }),
});
const pedir = (papeis: string[], extra: Record<string, unknown> = {}) =>
  (pedirDocumentosCliente as unknown as Handler)({
    data: { casoId: CASO, mensagemId: MSG, texto: 'Oi, Maria! Faltam:\n• RG ou CNH', itens: [{ chave: 'i1', nome: 'RG ou CNH' }], ...extra },
    context: { supabase: supabase(papeis), userId: 'u1' },
  });

describe('pedirDocumentosCliente (servidor)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.conversa = conversaBase();
    mocks.auditoria = [];
    mocks.falharRegistro = false;
  });
  it('envio aceito pelo canal: sai pela porta da equipe e marca os itens com a data da mensagem', async () => {
    mocks.enviar.mockResolvedValue({ ok: true, repetida: false, mensagem: { id: MSG, status: 'enviada', dataHora: '2026-12-09T13:05:00.000Z', autor: 'Fernando' } });
    const r = await pedir(['advogado_junior']);
    expect(mocks.enviar).toHaveBeenCalledWith(expect.anything(), { conversaId: CASO, mensagemId: MSG, texto: 'Oi, Maria! Faltam:\n• RG ou CNH' });
    expect(r).toMatchObject({ ok: true, registrado: true });
    expect(dataPedido(mocks.conversa, 'i1')).toBe('2026-12-09T13:05:00.000Z');
    expect(mocks.auditoria[0]).toMatchObject({ p_acao: 'pedirDocumentosCliente', p_ator: 'Fernando' });
  });
  it('canal desligado (simulada) ou falha: nada é marcado', async () => {
    mocks.enviar.mockResolvedValue({ ok: true, repetida: false, mensagem: { id: MSG, status: 'simulada' } });
    expect(await pedir(['operacoes'])).toMatchObject({ ok: true, registrado: false });
    mocks.enviar.mockResolvedValue({ ok: false, erro: 'Contato bloqueado.', ambiguo: false });
    expect(await pedir(['operacoes'])).toMatchObject({ ok: false, registrado: false, erro: 'Contato bloqueado.' });
    expect(mocks.conversa.documentosPedidos).toBeUndefined();
  });
  it('enviado mas sem conseguir marcar: a tela é avisada', async () => {
    mocks.falharRegistro = true;
    mocks.enviar.mockResolvedValue({ ok: true, repetida: false, mensagem: { id: MSG, status: 'enviada', dataHora: '2026-12-09T13:05:00.000Z' } });
    expect(await pedir(['advogada_senior'])).toMatchObject({ ok: true, registrado: false });
  });
  it('travas: só a equipe dos casos; texto com campo sem dado não sai', async () => {
    await expect(pedir([])).rejects.toThrow('reservada à equipe jurídica');
    expect(await pedir(['advogado_junior'], { texto: 'Oi, {nome}!' })).toMatchObject({ ok: false, registrado: false });
    expect(mocks.enviar).not.toHaveBeenCalled();
  });
});
