import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';
import type { ResultadoEnvio } from '@/lib/atendimento/canais/tipos';
import { ID_MONITOR } from '@/lib/atendimento/monitor-estado';
import { ID_CAMADA } from '@/lib/atendimento/operacional/camada-estado';
import {
  ID_PARADAS_AVISADAS, diaHoraSP, numerosAvisoRotinas, podeTentarDeNovo, rotinasConferidasPor, situacaoRotinas,
  textoAvisoRotina, textoVoltaRotina, type EstadoAvisoRotina,
} from '@/lib/monitoramento/aviso-rotinas';
import { conferirRotinas, conferirRotinasPeloWebhook, reiniciarIntervaloWebhook } from '@/lib/monitoramento/aviso-rotinas.server';
import { comMonitoramento, type LinhaMonitoramento } from './helpers/ana-monitoramento-memoria';

vi.mock('@/integrations/supabase/client.server', () => ({
  supabaseAdmin: { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ error: { message: 'sem banco no teste' }, data: null }) }) }) }) },
}));

// A04 (08/12/2026): rotina parada avisada fora da tela, pelo WhatsApp da equipe.
const AGORA = new Date('2026-12-08T17:00:00.000Z'); // 14:00 em São Paulo
const min = (n: number) => new Date(AGORA.getTime() - n * 60000).toISOString();
const NUMERO = '5511977776666';
const ENV = { MANAGER_AVISO_ROTINAS_WHATSAPP: NUMERO };

function banco(o: { monitorHa?: number; minutoHa?: number; canal?: string; falhaLeitura?: boolean; extras?: LinhaMonitoramento[] } = {}) {
  const auditoria: Record<string, unknown>[] = [];
  const estado = { canal: o.canal ?? 'ultramsg' };
  const base = {
    from: (t: string) => {
      if (t !== 'atendimento_canal_config') throw new Error(`tabela inesperada: ${t}`);
      return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ error: null, data: { canal_ativo: estado.canal } }) }) }) };
    },
    rpc: async (_n: string, args: Record<string, unknown>) => { auditoria.push(args); return { error: null }; },
  };
  const iniciais: LinhaMonitoramento[] = [...(o.extras ?? [])];
  if (o.monitorHa !== undefined) iniciais.push({ id: ID_MONITOR, estado: { ultimaExecucao: min(o.monitorHa) }, verificado_em: min(o.monitorHa) });
  if (o.minutoHa !== undefined) iniciais.push({ id: ID_CAMADA, estado: { ultimaExecucao: min(o.minutoHa), porOrigem: { minuto: min(o.minutoHa) } }, verificado_em: min(o.minutoHa) });
  const m = comMonitoramento(base as unknown as SupabaseClient<Database>, iniciais);
  let db = m.db;
  if (o.falhaLeitura) {
    db = new Proxy(m.db, { get: (alvo, p, r) => p === 'from' ? (t: string) => t === 'ana_monitoramento' ? { select: () => ({ eq: () => ({ maybeSingle: async () => ({ error: { message: 'fora' }, data: null }) }) }) } : (alvo as unknown as { from: (t: string) => unknown }).from(t) : Reflect.get(alvo, p, r) });
  }
  return { db, linhas: m.linhas, auditoria, estado };
}

function envio(respostas: ResultadoEnvio[] = []) {
  const enviados: { numero: string; texto: string; referencia: string }[] = [];
  const enviar = vi.fn(async (numero: string, texto: string, referencia: string) => { enviados.push({ numero, texto, referencia }); return respostas.shift() ?? { ok: true, idExterno: `w${enviados.length}` }; });
  return { enviados, enviar };
}

describe('aviso de rotina parada: regras', () => {
  it('nenhuma rotina confere a si mesma; o webhook confere as duas', () => {
    expect(rotinasConferidasPor('minuto')).toEqual(['monitor']);
    expect(rotinasConferidasPor('monitor')).toEqual(['minuto']);
    expect(rotinasConferidasPor('webhook')).toEqual(['monitor', 'minuto']);
  });

  it('números da equipe: só celular brasileiro válido, sem repetição, até 3', () => {
    expect(numerosAvisoRotinas({})).toEqual([]);
    expect(numerosAvisoRotinas({ MANAGER_AVISO_ROTINAS_WHATSAPP: '+55 (11) 97777-6666, 5511977776666; 123, 551133334444' })).toEqual([NUMERO]);
    expect(numerosAvisoRotinas({ MANAGER_AVISO_ROTINAS_WHATSAPP: '5511911111111,5511922222222,5511933333333,5511944444444' })).toHaveLength(3);
  });

  it('rotina que nunca rodou fica de fora (o job de 1 min só é criado com autorização)', () => {
    expect(situacaoRotinas(null, null, AGORA)).toEqual([]);
    expect(situacaoRotinas({ ultimaExecucao: min(3) }, { porOrigem: {} }, AGORA)).toEqual([{ rotina: 'monitor', parada: false, ultima: min(3) }]);
  });

  it('monitor parado acima de 15 min; job de 1 min parado acima de 5 min', () => {
    expect(situacaoRotinas({ ultimaExecucao: min(14) }, { porOrigem: { minuto: min(4) } }, AGORA).map(s => s.parada)).toEqual([false, false]);
    expect(situacaoRotinas({ ultimaExecucao: min(16) }, { porOrigem: { minuto: min(6) } }, AGORA).map(s => s.parada)).toEqual([true, true]);
  });

  it('textos com o horário de São Paulo, sem dado de cliente, e dizendo o que deixa de sair', () => {
    expect(diaHoraSP('2026-12-08T17:05:00.000Z')).toBe('08/12 às 14:05');
    const so = textoAvisoRotina('minuto', '2026-12-08T17:05:00.000Z', false);
    expect(so).toContain('o job de 1 minuto (automacoes-operacionais) não roda desde 08/12 às 14:05');
    expect(so).toContain('continua enviando as confirmações');
    expect(textoAvisoRotina('minuto', '2026-12-08T17:05:00.000Z', true)).toContain('também está parado');
    expect(textoAvisoRotina('monitor', '2026-12-08T17:05:00.000Z', false)).toContain('lembretes');
    expect(textoVoltaRotina('monitor', '2026-12-08T17:40:00.000Z')).toContain('voltou a rodar (última execução 08/12 às 14:40)');
  });

  it('nova tentativa só depois de falha temporária, com espera e até 3 vezes', () => {
    const r = (x: Partial<EstadoAvisoRotina>): EstadoAvisoRotina => ({ estado: 'falhou', tentativas: 1, reservadoEm: min(10), ultimaTentativa: min(6), ...x });
    expect(podeTentarDeNovo(r({}), AGORA)).toBe(true);
    expect(podeTentarDeNovo(r({ ultimaTentativa: min(2) }), AGORA)).toBe(false);
    expect(podeTentarDeNovo(r({ tentativas: 3 }), AGORA)).toBe(false);
    expect(podeTentarDeNovo(r({ definitiva: true }), AGORA)).toBe(false);
    expect(podeTentarDeNovo(r({ estado: 'incerto' }), AGORA)).toBe(false);
  });
});

describe('aviso de rotina parada: conferência e envio', () => {
  afterEach(() => { vi.restoreAllMocks(); reiniciarIntervaloWebhook(); });

  it('job de 1 min vê o monitor parado: um aviso para a equipe, uma vez por parada, com registro', async () => {
    const b = banco({ monitorHa: 20, minutoHa: 1 });
    const e = envio();
    const r = await conferirRotinas(b.db, 'minuto', AGORA, { enviar: e.enviar, env: ENV });
    expect(r).toMatchObject({ lido: true, paradas: 1, enviados: 1 });
    expect(e.enviados).toHaveLength(1);
    expect(e.enviados[0]!.numero).toBe(NUMERO);
    expect(e.enviados[0]!.texto).toContain('o monitor de 5 minutos (monitorar-ana) não roda desde 08/12 às 13:40');
    expect(b.auditoria.at(-1)).toMatchObject({ p_acao: 'avisoRotina', p_status: 'sucesso' });
    expect(String(b.auditoria.at(-1)!['p_resumo'])).toContain('••••6666');
    expect(String(b.auditoria.at(-1)!['p_resumo'])).not.toContain(NUMERO);
    // A conferência seguinte (outro minuto) não repete o aviso.
    await conferirRotinas(b.db, 'minuto', new Date(AGORA.getTime() + 60000), { enviar: e.enviar, env: ENV });
    expect(e.enviados).toHaveLength(1);
  });

  it('rotina funcionando ou que nunca rodou: nada sai', async () => {
    const e = envio();
    expect(await conferirRotinas(banco({ monitorHa: 3, minutoHa: 1 }).db, 'webhook', AGORA, { enviar: e.enviar, env: ENV })).toMatchObject({ lido: true, paradas: 0 });
    expect(await conferirRotinas(banco({ monitorHa: 3 }).db, 'monitor', AGORA, { enviar: e.enviar, env: ENV })).toMatchObject({ paradas: 0 });
    expect(e.enviados).toHaveLength(0);
  });

  it('o monitor não confere a si mesmo: parado, só quem acompanha ele avisa', async () => {
    const b = banco({ monitorHa: 20, minutoHa: 1 });
    const e = envio();
    await conferirRotinas(b.db, 'monitor', AGORA, { enviar: e.enviar, env: ENV });
    expect(e.enviados).toHaveLength(0);
  });

  it('webhook com as duas rotinas paradas: dois avisos, cada um dizendo que a outra também parou', async () => {
    const b = banco({ monitorHa: 30, minutoHa: 30 });
    const e = envio();
    const r = await conferirRotinas(b.db, 'webhook', AGORA, { enviar: e.enviar, env: ENV });
    expect(r).toMatchObject({ paradas: 2, enviados: 2 });
    expect(e.enviados.map(x => x.texto).every(t => t.includes('também está parado'))).toBe(true);
  });

  it('job de 1 min e webhook conferindo ao mesmo tempo: o aviso sai uma vez só', async () => {
    const b = banco({ monitorHa: 20, minutoHa: 1 });
    const e = envio();
    await Promise.all([
      conferirRotinas(b.db, 'minuto', AGORA, { enviar: e.enviar, env: ENV }),
      conferirRotinas(b.db, 'webhook', AGORA, { enviar: e.enviar, env: ENV }),
    ]);
    expect(e.enviados.filter(x => x.texto.includes('monitor de 5 minutos (monitorar-ana) não roda'))).toHaveLength(1);
  });

  it('sem número configurado: nada sai, a parada fica registrada uma vez na auditoria', async () => {
    const b = banco({ monitorHa: 20, minutoHa: 1 });
    const e = envio();
    const r = await conferirRotinas(b.db, 'minuto', AGORA, { enviar: e.enviar, env: {} });
    expect(r).toMatchObject({ paradas: 1, semNumero: 1, enviados: 0 });
    await conferirRotinas(b.db, 'minuto', new Date(AGORA.getTime() + 60000), { enviar: e.enviar, env: {} });
    expect(e.enviados).toHaveLength(0);
    expect(b.auditoria.filter(a => a['p_acao'] === 'avisoRotina')).toHaveLength(1);
    expect(String(b.auditoria[0]!['p_resumo'])).toContain('MANAGER_AVISO_ROTINAS_WHATSAPP');
  });

  it('WhatsApp desligado no MANAGER ADV: nada sai; religado, o aviso sai na conferência seguinte', async () => {
    const b = banco({ monitorHa: 20, minutoHa: 1, canal: 'desligado' });
    const e = envio();
    expect(await conferirRotinas(b.db, 'minuto', AGORA, { enviar: e.enviar, env: ENV })).toMatchObject({ whatsappDesligado: true, enviados: 0 });
    b.estado.canal = 'ultramsg';
    expect(await conferirRotinas(b.db, 'minuto', new Date(AGORA.getTime() + 60000), { enviar: e.enviar, env: ENV })).toMatchObject({ enviados: 1 });
  });

  it('falha temporária tenta de novo depois de 5 min (até 3); sem resposta do UltraMsg nunca repete; falha definitiva para', async () => {
    const temp = banco({ monitorHa: 20, minutoHa: 1 });
    const e = envio([{ ok: false, erro: 'UltraMsg HTTP 503' }, { ok: false, erro: 'UltraMsg HTTP 503' }, { ok: false, erro: 'UltraMsg HTTP 503' }, { ok: true }]);
    for (const m of [0, 2, 5, 10, 15, 20]) await conferirRotinas(temp.db, 'minuto', new Date(AGORA.getTime() + m * 60000), { enviar: e.enviar, env: ENV });
    expect(e.enviados).toHaveLength(3);

    const incerto = banco({ monitorHa: 20, minutoHa: 1 });
    const e2 = envio([{ ok: false, erro: 'Falha de comunicação com o UltraMsg.', ambiguo: true }]);
    for (const m of [0, 10, 20]) await conferirRotinas(incerto.db, 'minuto', new Date(AGORA.getTime() + m * 60000), { enviar: e2.enviar, env: ENV });
    expect(e2.enviados).toHaveLength(1);

    const definitiva = banco({ monitorHa: 20, minutoHa: 1 });
    const e3 = envio([{ ok: false, erro: 'WhatsApp do responsável inválido.' }]);
    for (const m of [0, 10, 20]) await conferirRotinas(definitiva.db, 'minuto', new Date(AGORA.getTime() + m * 60000), { enviar: e3.enviar, env: ENV });
    expect(e3.enviados).toHaveLength(1);
  });

  it('rotina volta: uma mensagem de volta para quem recebeu o aviso; parada nova gera aviso novo', async () => {
    const b = banco({ monitorHa: 20, minutoHa: 1 });
    const e = envio();
    await conferirRotinas(b.db, 'minuto', AGORA, { enviar: e.enviar, env: ENV });
    expect(b.linhas.get(ID_PARADAS_AVISADAS)?.estado).toMatchObject({ monitor: { ultima: min(20), numeros: [NUMERO] } });
    // O monitor volta a rodar.
    const depois = new Date(AGORA.getTime() + 2 * 60000);
    b.linhas.set(ID_MONITOR, { id: ID_MONITOR, estado: { ultimaExecucao: depois.toISOString() }, verificado_em: depois.toISOString() });
    const r = await conferirRotinas(b.db, 'minuto', depois, { enviar: e.enviar, env: ENV });
    expect(r.voltas).toBe(1);
    expect(e.enviados.at(-1)!.texto).toContain('voltou a rodar');
    expect(b.linhas.get(ID_PARADAS_AVISADAS)?.estado).toEqual({});
    await conferirRotinas(b.db, 'webhook', depois, { enviar: e.enviar, env: ENV });
    expect(e.enviados).toHaveLength(2);
    // Para de novo, mais tarde: aviso novo (outra última execução).
    const tarde = new Date(depois.getTime() + 30 * 60000);
    await conferirRotinas(b.db, 'minuto', tarde, { enviar: e.enviar, env: ENV });
    expect(e.enviados).toHaveLength(3);
    expect(e.enviados.at(-1)!.texto).toContain('não roda desde 08/12 às 14:02');
  });

  it('leitura que falha não gera aviso; erro no envio nunca derruba quem chamou', async () => {
    const e = envio();
    expect(await conferirRotinas(banco({ monitorHa: 20, minutoHa: 1, falhaLeitura: true }).db, 'minuto', AGORA, { enviar: e.enviar, env: ENV })).toMatchObject({ lido: false, enviados: 0 });
    const b = banco({ monitorHa: 20, minutoHa: 1 });
    const quebra = vi.fn(async () => { throw new Error('rede'); });
    const r = await conferirRotinas(b.db, 'minuto', AGORA, { enviar: quebra, env: ENV });
    expect(r).toMatchObject({ incertos: 1 });
  });

  it('webhook: só com waitUntil e no máximo uma vez a cada 5 min', async () => {
    const pendentes: Promise<unknown>[] = [];
    const req = () => Object.assign(new Request('https://app/api/public/atendimento/whatsapp'), { waitUntil: (p: Promise<unknown>) => { pendentes.push(p); } });
    expect(await conferirRotinasPeloWebhook(new Request('https://app/x'), AGORA.getTime())).toBe(false);
    expect(await conferirRotinasPeloWebhook(req(), AGORA.getTime())).toBe(true);
    expect(await conferirRotinasPeloWebhook(req(), AGORA.getTime() + 60000)).toBe(false);
    expect(await conferirRotinasPeloWebhook(req(), AGORA.getTime() + 5 * 60000)).toBe(true);
    await Promise.all(pendentes);
  });
});
