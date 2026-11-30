import { describe, it, expect } from 'vitest';
import { avaliarSaude, alertasNovos } from '@/lib/monitoramento/saude';
import { excessoRespostasAna } from '@/lib/atendimento/ana-execution';
const base = { agora: Date.parse('2026-11-03T20:00:00Z'), backendOk: true, whatsapp: { configurado: true, status: 'authenticated' }, webhook: { correto: true }, ia: { chaveOk: true, chamadasHoje: 10, limite: 1500, bloqueadasHoje: 0 }, errosUltimas24h: 0, pendentes: 0, incertas: 0, agendaErros24h: 0 };
describe('monitoramento da Ana', () => {
  it('tudo normal', () => expect(avaliarSaude(base).geral).toBe('ok'));
  it('WhatsApp desconectado gera alerta', () => { const s = avaliarSaude({ ...base, whatsapp: { configurado: true, status: 'disconnected' } }); expect(s.geral).toBe('falha'); expect(s.alertas[0]).toContain('WhatsApp'); });
  it('limite de IA atingido gera alerta', () => expect(avaliarSaude({ ...base, ia: { ...base.ia, bloqueadasHoje: 1 } }).alertas).toContain('Limite diário de consumo de IA atingido'));
  it('Ana parada com pendência gera alerta', () => expect(avaliarSaude({ ...base, pendentes: 1, ultimaRecebida: '2026-11-03T19:30:00Z', ultimaEnviada: '2026-11-03T19:00:00Z' }).alertas.some(a => a.includes('15 minutos'))).toBe(true));
  it('não repete alerta já registrado', () => expect(alertasNovos(['A'], ['A', 'B'])).toEqual(['B']));
  it('bloqueia a 7ª resposta em 10 minutos', () => {
    const agora = Date.parse('2026-11-03T20:00:00Z');
    const msgs = Array.from({ length: 6 }, (_, i) => ({ id: `a${i}`, de: 'escritorio' as const, texto: 'x', hora: '', respostaAnaDe: `c${i}`, dataHora: new Date(agora - i * 60000).toISOString() }));
    expect(excessoRespostasAna({ mensagens: msgs } as never, agora)).toBe(true);
    expect(excessoRespostasAna({ mensagens: msgs.slice(0, 5) } as never, agora)).toBe(false);
  });
});
import { claudeComoSample } from '@/lib/ana-claude/claude.server';
describe('limite de consumo de IA', () => {
  it('não chama o Claude quando o limite diário foi atingido', async () => {
    let chamadas = 0;
    const sample = claudeComoSample({ apiKey: 'k', fetch: (async () => { chamadas++; return new Response('{}'); }) as never, orcamento: { reservar: async () => false, registrar: async () => {} } });
    await expect(sample.json([{ role: 'user', content: 'oi' }] as never)).rejects.toMatchObject({ code: 'limite_consumo' });
    expect(chamadas).toBe(0);
  });
});

import { falhaPausaIA, motivoPausaIA } from '@/lib/atendimento/pausa-ia';
describe('falhas da conta do provedor pausam a IA (não passam conversa por conversa à equipe)', () => {
  const falha = async (status: number, corpo: unknown = {}) => {
    const sample = claudeComoSample({ apiKey: 'k', fetch: (async () => new Response(JSON.stringify(corpo), { status })) as never });
    return sample.json([{ role: 'user', content: 'oi' }] as never).then(() => { throw new Error('devia falhar'); }, (e: unknown) => e as { code?: string; statusCode?: number });
  };
  it('sem crédito (400 "credit balance is too low") pausa', async () => {
    const e = await falha(400, { error: { message: 'Your credit balance is too low to access the Anthropic API.' } });
    expect(e).toMatchObject({ code: 'credito_insuficiente', statusCode: 402 });
    expect(falhaPausaIA(e)).toBe(true);
    expect(motivoPausaIA(e)).toBe('A conta da API do Claude está sem crédito.');
  });
  it('modelo inexistente (404) pausa; chave recusada (401) pausa', async () => {
    expect(falhaPausaIA(await falha(404))).toBe(true);
    expect(falhaPausaIA(await falha(401))).toBe(true);
  });
  it('pedido inválido, limite por minuto e instabilidade não pausam', async () => {
    expect(falhaPausaIA(await falha(400, { error: { message: 'messages: too long' } }))).toBe(false);
    expect(falhaPausaIA(await falha(429))).toBe(false);
    expect(falhaPausaIA(await falha(529))).toBe(false);
  });
});
