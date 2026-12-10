import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Rotas do agendador (job do Lovable): respondem na hora e terminam em segundo plano; sem o segredo, nada roda.
 * Causa raiz de 27/11/2026: o job corta a chamada em poucos segundos e cancelava o monitor de ~45 s no meio.
 */
const mocks = vi.hoisted(() => ({ camada: vi.fn(), monitor: vi.fn(), saude: vi.fn(), dona: vi.fn(), nomes: vi.fn(), agendaNomes: vi.fn(), chavesNomes: vi.fn(), nomesDevidos: vi.fn() }));
vi.mock('@tanstack/react-router', () => ({ createFileRoute: () => (options: unknown) => options }));
vi.mock('@/integrations/supabase/client.server', () => ({ supabaseAdmin: { tag: 'admin' } }));
vi.mock('@/lib/atendimento/operacional/camada.server', () => ({ executarCamadaOperacional: mocks.camada }));
vi.mock('@/lib/atendimento/monitor-operacional.server', () => ({ executarMonitorOperacional: mocks.monitor }));
vi.mock('@/lib/monitoramento/saude.server', () => ({ verificarESalvar: mocks.saude }));
vi.mock('@/lib/atendimento/entrada-whatsapp.server', () => ({ donaEntradaWhatsApp: mocks.dona }));
vi.mock('@/lib/atendimento/nomes-contatos.server', () => ({ sincronizarNomesWhatsApp: mocks.nomes, lerAgendaWhatsApp: mocks.agendaNomes, lerChavesConversas: mocks.chavesNomes, sincronizacaoDevida: mocks.nomesDevidos }));
import { Route as RotaMinuto } from '@/routes/api/public/atendimento/automacoes-operacionais';
import { Route as RotaMonitor } from '@/routes/api/public/atendimento/monitorar-ana';

type Post = (args: { request: Request }) => Promise<Response>;
const post = (r: unknown) => (r as { server: { handlers: { POST: Post } } }).server.handlers.POST;
const estadoOk = { ok: true, historico: [{ falhas: [] }] };

beforeEach(() => {
  vi.stubEnv('LOVABLE_CRON_SECRET', 'segredo-do-job');
  mocks.camada.mockReset().mockResolvedValue(estadoOk);
  mocks.monitor.mockReset().mockResolvedValue({ ok: true, historico: [{ falhas: [] }], adiadas: [] });
  mocks.saude.mockReset().mockResolvedValue({ geral: 'ok', alertas: [] });
  mocks.dona.mockReset().mockResolvedValue({});
  mocks.nomes.mockReset().mockResolvedValue({ resumo: undefined, agenda: undefined, reutilizada: false });
  mocks.agendaNomes.mockReset().mockResolvedValue(undefined);
  mocks.chavesNomes.mockReset().mockResolvedValue({ '5511999990001': '5511999990001' });
  mocks.nomesDevidos.mockReset().mockReturnValue(false);
});
afterEach(() => { vi.unstubAllEnvs(); });

const requisicao = (rota: string, auth?: string, waitUntil?: (p: Promise<unknown>) => void) => {
  const r = new Request(`https://app/api/public/atendimento/${rota}`, { method: 'POST', headers: auth ? { authorization: auth } : {} });
  return waitUntil ? Object.assign(r, { waitUntil }) : r;
};

describe('rota do job de 1 minuto (automacoes-operacionais)', () => {
  it('sem o segredo do agendador: 401 e nada roda', async () => {
    expect((await post(RotaMinuto)({ request: requisicao('automacoes-operacionais') })).status).toBe(401);
    expect((await post(RotaMinuto)({ request: requisicao('automacoes-operacionais', 'Bearer errado') })).status).toBe(401);
    expect(mocks.camada).not.toHaveBeenCalled();
  });
  it('com waitUntil (Cloudflare): responde 202 na hora e a camada roda em segundo plano, origem "minuto"', async () => {
    const pendentes: Promise<unknown>[] = [];
    const r = await post(RotaMinuto)({ request: requisicao('automacoes-operacionais', 'Bearer segredo-do-job', p => { pendentes.push(p); }) });
    expect(r.status).toBe(202);
    await Promise.all(pendentes);
    expect(mocks.camada).toHaveBeenCalledWith(expect.anything(), expect.any(Date), { origem: 'minuto', segundoPlano: true });
  });
  it('sem waitUntil (local): roda dentro da requisição e responde o resultado; falha vira 503 (nunca sucesso falso)', async () => {
    const r = await post(RotaMinuto)({ request: requisicao('automacoes-operacionais', 'Bearer segredo-do-job') });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ ok: true, falhas: [] });
    // Dentro da chamada: a camada sabe que tem pouco tempo (limites curtos).
    expect(mocks.camada).toHaveBeenLastCalledWith(expect.anything(), expect.any(Date), { origem: 'minuto', segundoPlano: false });
    mocks.camada.mockRejectedValueOnce(new Error('estado não gravado'));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect((await post(RotaMinuto)({ request: requisicao('automacoes-operacionais', 'Bearer segredo-do-job') })).status).toBe(503);
  });
});

describe('monitor de 5 minutos (monitorar-ana)', () => {
  it('responde 202 e, em segundo plano, roda primeiro as automações críticas e depois o monitor com o orçamento que sobra', async () => {
    const ordem: string[] = [];
    mocks.camada.mockImplementation(async () => { ordem.push('critica'); return estadoOk; });
    mocks.monitor.mockImplementation(async (_db: unknown, _req: unknown, _agora: unknown, opcoes: { orcamentoMs: number }) => { ordem.push(`monitor:${opcoes.orcamentoMs <= 25000}`); return { ok: true, historico: [{ falhas: [] }], adiadas: [] }; });
    const pendentes: Promise<unknown>[] = [];
    const r = await post(RotaMonitor)({ request: requisicao('monitorar-ana', 'Bearer segredo-do-job', p => { pendentes.push(p); }) });
    expect(r.status).toBe(202);
    await Promise.all(pendentes);
    expect(ordem).toEqual(['critica', 'monitor:true']);
    expect(mocks.camada).toHaveBeenCalledWith(expect.anything(), expect.any(Date), { origem: 'monitor', segundoPlano: true });
  });
  it('falha das automações críticas não impede o monitor (e vice-versa)', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mocks.camada.mockRejectedValueOnce(new Error('ProJuris fora'));
    const r = await post(RotaMonitor)({ request: requisicao('monitorar-ana', 'Bearer segredo-do-job') });
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ critica: { erro: expect.any(String) }, operacional: { ok: true } });
    expect(mocks.monitor).toHaveBeenCalled();
  });
  it('nomes da agenda do WhatsApp (10/12/2026): só quando a leitura é devida, automática, com tempo reservado e depois da saúde', async () => {
    mocks.dona.mockResolvedValue({ ownerId: 'escritorio' });
    const ordem: string[] = [];
    const orcamentos: number[] = [];
    mocks.monitor.mockImplementation(async (_db: unknown, _req: unknown, _agora: unknown, opcoes: { orcamentoMs: number }) => { orcamentos.push(opcoes.orcamentoMs); ordem.push('monitor'); return { ok: true, historico: [{ falhas: [] }], adiadas: [] }; });
    mocks.saude.mockImplementation(async () => { ordem.push('saude'); return { geral: 'ok', alertas: [] }; });
    mocks.nomes.mockImplementation(async () => { ordem.push('nomes'); return { resumo: undefined, agenda: undefined, reutilizada: false }; });
    const rodar = async () => { const pendentes: Promise<unknown>[] = []; await post(RotaMonitor)({ request: requisicao('monitorar-ana', 'Bearer segredo-do-job', p => { pendentes.push(p); }) }); await Promise.all(pendentes); };
    await rodar();
    expect(mocks.nomes).not.toHaveBeenCalled();
    mocks.nomesDevidos.mockReturnValue(true);
    ordem.length = 0;
    await rodar();
    expect(ordem).toEqual(['monitor', 'saude', 'nomes']);
    expect(mocks.nomes).toHaveBeenCalledWith(expect.anything(), 'escritorio', expect.objectContaining({ origem: 'automatica', chaves: { '5511999990001': '5511999990001' }, prazo: expect.any(Number) }));
    expect(orcamentos[1]).toBeLessThanOrEqual(orcamentos[0]! - 7000);
  });
  it('falha na conferência ou na leitura dos nomes não derruba o monitor e não muda nenhum nome', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mocks.dona.mockResolvedValue({ ownerId: 'escritorio' });
    mocks.chavesNomes.mockRejectedValueOnce(new Error('banco fora'));
    const r = await post(RotaMonitor)({ request: requisicao('monitorar-ana', 'Bearer segredo-do-job') });
    expect(r.status).toBe(200);
    expect(mocks.nomes).not.toHaveBeenCalled();
    mocks.nomesDevidos.mockReturnValue(true);
    mocks.nomes.mockRejectedValueOnce(new Error('UltraMsg fora'));
    expect((await post(RotaMonitor)({ request: requisicao('monitorar-ana', 'Bearer segredo-do-job') })).status).toBe(200);
  });
});
