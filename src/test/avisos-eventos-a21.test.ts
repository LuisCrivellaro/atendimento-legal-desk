import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';
import { cancelamentoDoMovimento, redesignacaoDoMovimento, ruidoDoMovimento, trechoDaRedesignacao } from '@/lib/atendimento/eventos-processuais';
import { dataHoraDoEvento } from '@/lib/atendimento/acompanhamento';
import { classificarMovimento } from '@/lib/atendimento/consulta-processual/movimentos';

/**
 * A21 (plano de 08/12/2026): avisos de audiência e perícia confiáveis. Textos no formato dos registros do ProJuris
 * (despachos, certidões, atas). A ativação dos textos ao cliente continua esperando a Dra. (D07).
 */

const mocks = vi.hoisted(() => ({ sincronizar: vi.fn() }));
vi.mock('@/lib/atendimento/envio.functions', () => ({ enviarMensagemSistema: vi.fn() }));
vi.mock('@/lib/projuris/base', () => ({ processosDaBase: (carteira: { brutos: unknown[] }) => carteira.brutos }));
vi.mock('@/lib/projuris/mapeamento', () => ({ processoDe: (p: unknown) => p }));
vi.mock('@/lib/projuris/base.server', () => ({ sincronizarProcesso: mocks.sincronizar }));

import { sincronizarAndamentosPrioritarios } from '@/lib/atendimento/eventos-processuais.server';

describe('remarcação', () => {
  const despacho = 'Torno sem efeito a audiência de instrução designada para 10/12/2026 às 14:30. Redesigno a audiência de instrução para 15/01/2027 às 10:00.';
  it('reconhece redesignação, remarcação e adiamento com nova data', () => {
    expect(redesignacaoDoMovimento(despacho)).toBe(true);
    expect(redesignacaoDoMovimento('Audiência REMARCADA para 03/02/2027 às 9h')).toBe(true);
    expect(redesignacaoDoMovimento('Perícia médica adiada para 20/01/2027')).toBe(true);
    expect(redesignacaoDoMovimento('Redesignação da audiência: nova data 05/02/2027 às 13h30')).toBe(true);
    expect(redesignacaoDoMovimento('Audiência cancelada por determinação do juízo')).toBe(false);
    expect(redesignacaoDoMovimento('Audiência de conciliação designada para 10/12/2026 às 14h')).toBe(false);
  });
  it('a data lida é a nova, escrita depois da remarcação', () => {
    expect(dataHoraDoEvento(despacho)).toEqual({ data: '10/12/2026', hora: '14h30' });
    expect(dataHoraDoEvento(trechoDaRedesignacao(despacho))).toEqual({ data: '15/01/2027', hora: '10h' });
    // Acento antes da palavra não desloca a posição do trecho.
    expect(trechoDaRedesignacao('Certidão: audiência de conciliação foi redesignada para 02/03/2027 às 9h')).toBe('redesignada para 02/03/2027 às 9h');
  });
  it('"sem efeito… redesigno" ainda é cancelamento pela regra antiga, mas a remarcação vem antes', () => {
    expect(cancelamentoDoMovimento(despacho)).toBe(true);
    expect(redesignacaoDoMovimento(despacho)).toBe(true);
  });
});

describe('consulta processual diante de uma remarcação', () => {
  it('não diz ao cliente que a audiência foi cancelada; com duas datas no texto, vai para a equipe', () => {
    const c = classificarMovimento({ tipo: 'Despacho', descricao: 'Torno sem efeito a audiência designada para 10/12/2026 às 14:30. Redesigno a audiência para 15/01/2027 às 10:00.' });
    expect(c.evento?.acao).not.toBe('cancelada');
    expect(c.categoria).toBe('complexa');
    expect(classificarMovimento({ descricao: 'Audiência cancelada por determinação do juízo.' }).evento?.acao).toBe('cancelada');
  });
});

describe('ruído', () => {
  it('registros que citam audiência ou perícia sem marcar uma', () => {
    for (const t of [
      'Juntada de laudo pericial',
      'Ata de audiência de conciliação realizada em 20/11/2026',
      'Intimação para manifestação sobre o laudo pericial no prazo de 15 dias',
      'Apresentação de quesitos para a perícia médica',
      'Arbitrados honorários periciais em R$ 1.500,00',
      'Termo de audiência',
      'Pedido de esclarecimentos do perito',
    ]) expect(ruidoDoMovimento(t), t).toBe(true);
  });
  it('registros que marcam audiência ou perícia nunca são ruído', () => {
    for (const t of [
      'Audiência de instrução designada para 10/12/2026 às 14:30',
      'Perícia médica marcada para 12/01/2027 às 8h, no consultório do perito',
      'Juntada de certidão: audiência una designada para 03/02/2027',
      'Intimação das partes para comparecer à perícia em 15/01/2027',
      'A audiência será realizada no dia 20/01/2027 às 9h, por videoconferência',
      'Processo incluído em pauta: audiência de julgamento 22/01/2027',
    ]) expect(ruidoDoMovimento(t), t).toBe(false);
  });
});

describe('sincronização prioritária dos andamentos', () => {
  const agora = new Date('2026-12-08T12:00:00Z');
  const conversa = (codigoPessoa: number, eventos: { codigoProcesso: number; data: string; hora: string }[]) => ({
    dados: { agenteAna: { vinculoProjuris: { codigoPessoa, status: 'confirmado' }, eventosProcessuais: eventos.map(e => ({ ...e, tipo: 'audiencia', estado: 'comunicado', chave: String(e.codigoProcesso), pedido: 'P', criadoEm: '' })) } },
  });
  const proc = (codigo: number, pessoa: number) => ({ codigo, envolvidos: [{ codigoPessoa: pessoa, cliente: true }] });
  function banco(brutos: unknown[], casos: unknown[], sync: { codigo_processo: number; ultimo_sucesso: string }[]) {
    return {
      from(table: string) {
        const resultado = () => table === 'projuris_base' ? { error: null, data: [{ owner_id: 'o1', carteira: { brutos } }] }
          : table === 'casos' ? { error: null, data: casos }
          : table === 'projuris_sync_processos' ? { error: null, data: sync }
          : { error: null, data: null };
        const q = { select: () => q, eq: () => q, not: () => q, order: () => q, range: () => q, then: (res: (v: unknown) => unknown) => Promise.resolve(resultado()).then(res) };
        return q;
      },
    } as unknown as SupabaseClient<Database>;
  }
  beforeEach(() => { mocks.sincronizar.mockReset(); mocks.sincronizar.mockResolvedValue({ ok: true }); });

  it('evento mais próximo primeiro, depois o mais antigo sem sincronização; até 10 por rodada', async () => {
    const brutos = Array.from({ length: 14 }, (_, i) => proc(100 + i, i < 2 ? 1 : 2));
    const casos = [conversa(1, [{ codigoProcesso: 100, data: '20/01/2027', hora: '10h' }, { codigoProcesso: 101, data: '15/12/2026', hora: '9h' }]), conversa(2, [])];
    const sync = brutos.map((p, i) => ({ codigo_processo: p.codigo, ultimo_sucesso: new Date(agora.getTime() - (30 - i) * 3600000).toISOString() }));
    const r = await sincronizarAndamentosPrioritarios(banco(brutos, casos, sync), agora);
    expect(r).toEqual({ sincronizados: 10, falhas: 0, candidatos: 14, restantes: 4 });
    expect(mocks.sincronizar.mock.calls.map(c => c[2]).slice(0, 4)).toEqual([101, 100, 102, 103]);
  });

  it('para de começar processos quando o tempo da rodada acaba (sempre faz ao menos um)', async () => {
    const brutos = Array.from({ length: 5 }, (_, i) => proc(200 + i, 2));
    let t = 0;
    mocks.sincronizar.mockImplementation(async () => { t += 5000; return { ok: true }; });
    const r = await sincronizarAndamentosPrioritarios(banco(brutos, [conversa(2, [])], []), agora, { orcamentoMs: 12000, relogio: () => t });
    expect(r).toMatchObject({ sincronizados: 3, restantes: 2 });
    const um = await sincronizarAndamentosPrioritarios(banco(brutos, [conversa(2, [])], []), agora, { orcamentoMs: 0, relogio: () => t });
    expect(um).toMatchObject({ sincronizados: 1 });
  });

  it('processo sincronizado há menos de 6 h fica para depois', async () => {
    const brutos = [proc(300, 2), proc(301, 2)];
    const sync = [{ codigo_processo: 300, ultimo_sucesso: new Date(agora.getTime() - 2 * 3600000).toISOString() }];
    const r = await sincronizarAndamentosPrioritarios(banco(brutos, [conversa(2, [])], sync), agora);
    expect(r).toMatchObject({ candidatos: 1, sincronizados: 1 });
    expect(mocks.sincronizar).toHaveBeenCalledWith(expect.anything(), 'o1', 301);
  });
});
