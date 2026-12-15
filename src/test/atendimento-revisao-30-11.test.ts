import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { idReservaCalendar } from '@/lib/atendimento/calendar-booking';
import { cancelarAgenda } from '@/lib/atendimento/projuris-agenda.server';
import { definirEsperasTravaAgenda } from '@/lib/projuris/agenda.server';
import { precisaRecuperar, motivoEsgotada } from '@/lib/atendimento/ana-recovery.server';
import { emLotes } from '@/lib/atendimento/conversas-lote.server';
import type { Conversa } from '@/lib/mock-data';

/** Revisão completa do Atendimento pedida pela Dra. em 30/11/2026 (ZapSign e Mercado Pago fora). */
definirEsperasTravaAgenda([]);

describe('agenda pela equipe no Manager', () => {
  it('reservar e cancelar usam o acesso do servidor (a trava da agenda só aceita o servidor)', () => {
    const reservar = readFileSync('src/lib/atendimento/agenda-equipe.functions.ts', 'utf8');
    const cancelar = readFileSync('src/lib/atendimento/appointment.functions.ts', 'utf8');
    expect(reservar).toMatch(/reservarAgenda\(supabaseAdmin,/);
    expect(reservar).not.toMatch(/reservarAgenda\(context\.supabase/);
    expect(cancelar).toMatch(/cancelarAgenda\(supabaseAdmin,/);
    expect(cancelar).not.toMatch(/cancelarAgenda\(context\.supabase/);
  });
});

describe('link do Meet por atendimento', () => {
  it('mesmo horário, conversas diferentes: eventos diferentes (nunca o link de outro cliente)', async () => {
    const inicio = '2026-12-01T13:00:00.000Z';
    expect(await idReservaCalendar(inicio, 'conversa-a')).not.toBe(await idReservaCalendar(inicio, 'conversa-b'));
    expect(await idReservaCalendar(inicio, 'conversa-a')).toBe(await idReservaCalendar(inicio, 'conversa-a'));
    // Recibos antigos continuam com o id por horário.
    expect(await idReservaCalendar(inicio)).toBe(await idReservaCalendar('2026-12-01T10:00:00-03:00'));
  });

  it('cancelamento apaga o evento do Meet gravado no recibo', async () => {
    const inicioMs = Date.parse('2026-12-01T13:00:00.000Z');
    const reserva = { id: 'pj:91', inicio: new Date(inicioMs).toISOString(), fim: new Date(inicioMs + 1800000).toISOString(), meetId: 'evento-do-meet-da-conversa' };
    let concluido = false;
    const cliente = { chamar: async (op: string) => {
      if (op === 'tarefa.compromissoConcluir') { concluido = true; return {}; }
      if (op === 'tarefa.compromissoObter') return { codigoExterno: `manageradv:consulta:c1:${inicioMs}`, tarefaCompromissoEventoWs: { dataHoraInicio: inicioMs, dataHoraFim: inicioMs + 1800000, concluido } };
      throw new Error('op inesperada ' + op);
    } };
    const db = { rpc: async () => ({ data: true, error: null }), from: () => ({ update: () => ({ eq: () => ({ eq: () => ({ then: (f: () => void) => { f(); return Promise.resolve(); } }) }) }) }) };
    const apagados: string[] = [];
    const r = await cancelarAgenda(db as never, 'dono', 'c1', reserva, true, { cliente: cliente as never, apagarMeet: async (id: string) => { apagados.push(id); }, criarMeet: async () => ({ id: 'x' }), legado: {} as never });
    expect(r).toBe('cancelado');
    expect(apagados).toEqual(['evento-do-meet-da-conversa']);
  });
});

describe('recuperação da Anne', () => {
  const agora = Date.parse('2026-11-30T15:00:00Z');
  const conversa = (m: Partial<Conversa['mensagens'][number]>, extra: Partial<Conversa> = {}) => ({ mensagens: [{ id: 'm1', de: 'cliente', canal: 'ultramsg', texto: 'oi', hora: '', ...m }], agenteAna: {}, ...extra }) as unknown as Conversa;

  it('mensagem nunca reivindicada (webhook cortado) volta para a Anne a partir de 90 s; depois de 30 min, só cliente novo', () => {
    expect(precisaRecuperar(conversa({ dataHora: new Date(agora - 60000).toISOString() }), agora)).toBe(false);
    expect(precisaRecuperar(conversa({ dataHora: new Date(agora - 5 * 60000).toISOString() }), agora)).toBe(true);
    // Desde 15/12/2026 (docs/ANNE_SEM_SILENCIO_2026-12-15.md): quem nunca recebeu nada ainda é respondido; quem já era
    // atendido vai para a equipe, com aviso (antes, a mensagem era esquecida depois de 30 min).
    expect(precisaRecuperar(conversa({ dataHora: new Date(agora - 45 * 60000).toISOString() }), agora)).toBe(true);
    const atendido = conversa({});
    atendido.mensagens = [{ id: 'e0', de: 'escritorio', canal: 'ultramsg', texto: 'Bom dia!', hora: '', dataHora: new Date(agora - 90 * 60000).toISOString() }, { ...atendido.mensagens[0]!, dataHora: new Date(agora - 45 * 60000).toISOString() }] as typeof atendido.mensagens;
    expect(precisaRecuperar(atendido, agora)).toBe(false);
    expect(precisaRecuperar(conversa({ dataHora: new Date(agora - 5 * 60000).toISOString(), tipo: 'audio' }), agora)).toBe(false);
    expect(precisaRecuperar(conversa({ dataHora: new Date(agora - 5 * 60000).toISOString() }, { agenteAna: { humano: true } } as Partial<Conversa>), agora)).toBe(false);
  });

  it('três tentativas esgotadas ou envio sem confirmação: a conversa vai para a equipe com o motivo', () => {
    const desde = new Date(agora - 20 * 60000).toISOString();
    expect(motivoEsgotada(conversa({ iaExecucao: { estado: 'executando', tentativas: 3, desde } }), agora)).toMatch(/3 tentativas/);
    expect(motivoEsgotada(conversa({ iaExecucao: { estado: 'enviando', tentativas: 1, desde } }), agora)).toMatch(/não foi confirmada/);
    expect(motivoEsgotada(conversa({ iaExecucao: { estado: 'executando', tentativas: 1, desde } }), agora)).toBeUndefined();
    // Estacionada pela pausa da IA: espera a retomada.
    expect(motivoEsgotada(conversa({ iaExecucao: { estado: 'aguardando', tentativas: 3, desde } }), agora)).toBeUndefined();
  });
});

import { pedidoHorarioEspecifico } from '@/lib/atendimento/ana-scheduling';
describe('datas pedidas pelo cliente no fim do mês/ano', () => {
  const now = new Date('2026-11-30T14:00:00Z'); // segunda, 30/11, 11h em São Paulo
  it('"dia 2 às 10h" pedido em 30/11 é 02/12, não 02/11 (passado)', () => {
    expect(pedidoHorarioEspecifico('tem dia 2 às 10h?', now)).toBe('2026-12-02T13:00:00.000Z');
  });
  it('"05/01 às 14h" pedido em dezembro é janeiro do ano seguinte', () => {
    expect(pedidoHorarioEspecifico('pode 05/01 às 14h?', new Date('2026-12-10T14:00:00Z'))).toBe('2027-01-05T17:00:00.000Z');
  });
  it('data futura do mês e ano explícito continuam iguais', () => {
    expect(pedidoHorarioEspecifico('tem dia 30 às 16h?', now)).toBe('2026-11-30T19:00:00.000Z');
    expect(pedidoHorarioEspecifico('10/12/2026 às 9h', now)).toBe('2026-12-10T12:00:00.000Z');
  });
});

import { planejarSincronizacao } from '@/lib/atendimento/sincronizacao-agenda';
describe('vínculo de compromisso do ProJuris marcado pela equipe', () => {
  const agora = new Date('2026-11-30T12:00:00Z');
  const conversa = (id: string, nome: string) => ({ id, contato: undefined, conversa: { id, mensagens: [], timeline: [], agenteAna: { vinculoProjuris: { status: 'confirmado', nome } } } as unknown as Conversa });
  const comp = (titulo: string) => ({ codigo: 7, titulo, inicioMs: Date.parse('2026-12-02T13:00:00Z'), fimMs: Date.parse('2026-12-02T13:30:00Z'), concluido: false });
  it('nome inteiro com limite de palavra: "Ana Silva" não casa com "Juliana Silva"', () => {
    const acoes = planejarSincronizacao([comp('Consulta Juliana Silva')], [conversa('c-ana', 'Ana Silva')], agora);
    expect(acoes.filter(a => a.tipo === 'vincular')).toHaveLength(0);
    const certa = planejarSincronizacao([comp('Consulta Ana Silva')], [conversa('c-ana', 'Ana Silva')], agora);
    expect(certa.filter(a => a.tipo === 'vincular')).toHaveLength(1);
  });
  it('audiência ou perícia com o nome do cliente nunca vira consulta', () => {
    for (const titulo of ['Audiência de conciliação - Ana Silva', 'Perícia médica Ana Silva', 'Prazo: Ana Silva x Empresa']) {
      expect(planejarSincronizacao([comp(titulo)], [conversa('c-ana', 'Ana Silva')], agora).filter(a => a.tipo === 'vincular'), titulo).toHaveLength(0);
    }
  });
});

describe('leituras em lote', () => {
  it('ids divididos em lotes pequenos (URL dentro do limite do gateway)', () => {
    const ids = Array.from({ length: 205 }, (_, i) => `id-${i}`);
    const lotes = emLotes(ids);
    expect(lotes.length).toBe(3);
    expect(lotes.flat()).toEqual(ids);
    expect(Math.max(...lotes.map(l => l.length))).toBeLessThanOrEqual(80);
  });
});
