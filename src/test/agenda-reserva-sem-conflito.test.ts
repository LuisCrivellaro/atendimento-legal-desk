import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';
import { alterarHorarioCompromisso, definirEsperasTravaAgenda, ESPERA_RELEITURA_AGENDA, reservarCompromisso, TRAVA_AGENDA_ESCRITORIO } from '@/lib/projuris/agenda.server';
import { ErroProjuris } from '@/lib/projuris/erros';
import type { ChamadaProjuris } from '@/lib/projuris/cliente.server';
import { cancelarAgenda, reservarAgenda, type PortasAgenda } from '@/lib/atendimento/projuris-agenda.server';
import { ID_RESERVAS_PROVISORIAS, lerProvisorias } from '@/lib/atendimento/reservas-provisorias.server';
import { ID_COPIA_AGENDA } from '@/lib/atendimento/copia-agenda';
import { outrosEventosGoogle, TEMPO_GOOGLE_MS } from '@/lib/atendimento/google-calendar.server';

/**
 * Reserva sem conflito (A06 do plano de 08/12/2026): trava única da agenda do escritório, releitura com a espera da
 * oferta e com as audiências, reserva provisória conferida e tempo-limite no Google. Dados fictícios, sem rede.
 */
const INICIO = '2026-10-26T14:00:00.000Z'; // segunda, 11h em São Paulo
const INICIO_MS = Date.parse(INICIO), FIM_MS = INICIO_MS + 30 * 60000;
const AGORA = new Date('2026-10-23T04:06:00Z');
const CLIENTE = { nome: 'Maria Teste', telefone: '5511999600306', tipo: 'novo' as const };

/** Banco em memória: trava `projuris_claim` (uma por vez, como no banco) e as linhas de `ana_monitoramento`. */
function banco(inicial: Record<string, unknown> = {}) {
  const linhas = new Map<string, unknown>(Object.entries(inicial));
  let dono: string | null = null;
  const travas: string[] = [];
  const db = {
    rpc: async (nome: string, a: { p_owner: string; p_token: string }) => {
      if (nome !== 'projuris_claim') return { data: null, error: { message: 'rpc inesperada' } };
      travas.push(a.p_owner);
      if (dono) return { data: false, error: null };
      dono = a.p_token;
      return { data: true, error: null };
    },
    from: (tabela: string) => {
      if (tabela === 'projuris_base') {
        return { update: () => ({ eq: () => ({ eq: (_c: string, token: string) => ({ then: (f: (v: unknown) => unknown) => { if (dono === token) dono = null; return Promise.resolve(f(undefined)); } }) }) }) };
      }
      if (tabela === 'ana_monitoramento') {
        let id = '';
        const q = {
          select: () => q,
          eq: (_c: string, v: string) => { id = v; return q; },
          maybeSingle: async () => ({ data: linhas.has(id) ? { estado: linhas.get(id) } : null, error: null }),
          upsert: async (v: { id: string; estado: unknown }) => { linhas.set(v.id, JSON.parse(JSON.stringify(v.estado))); return { error: null }; },
        };
        return q;
      }
      throw new Error(`tabela inesperada: ${tabela}`);
    },
  };
  return { db: db as unknown as SupabaseClient<Database>, linhas, travas };
}

type Chamada = ChamadaProjuris;

/** ProJuris em memória: compromissos criados pela reserva, audiências fixas e uma pequena demora em cada chamada. */
function projuris(opcoes: { audiencias?: unknown[]; falhaAudiencias?: boolean; fora?: boolean } = {}) {
  const compromissos: Record<string, unknown>[] = [];
  const chamadas: { op: string; c?: Chamada }[] = [];
  let proximo = 100;
  const cliente = {
    chamar: async (op: string, c?: Chamada) => {
      chamadas.push({ op, ...(c ? { c } : {}) });
      await new Promise(r => setTimeout(r, 3));
      if (opcoes.fora) throw new ErroProjuris('indisponivel', 'ProJuris fora do ar.', 503);
      if (op === 'tarefa.compromissoConsulta') {
        const externo = (c?.corpo as Record<string, unknown> | undefined)?.['codigoExterno'];
        return { tarefasAgrupadasDataTipoWs: [{ tarefaConsultaWs: externo ? compromissos.filter(x => x['codigoExterno'] === externo) : compromissos }] };
      }
      if (op === 'tarefa.calendario') {
        if (opcoes.falhaAudiencias) throw new ErroProjuris('indisponivel', 'Consulta geral fora.', 503);
        return { tarefasAgrupadasDataTipoWs: [{ tarefaConsultaWs: opcoes.audiencias ?? [] }] };
      }
      if (op === 'tarefa.compromissoCriar') {
        const corpo = c?.corpo as { codigoExterno: string; tarefaCompromissoEventoWs: { titulo: string; dataHoraInicio: number; dataHoraFim: number } };
        const ev = corpo.tarefaCompromissoEventoWs;
        const codigo = proximo++;
        compromissos.push({ codigoTarefaEvento: codigo, titulo: ev.titulo, dataInicioCompromisso: ev.dataHoraInicio, horaInicioCompromisso: ev.dataHoraInicio, dataFimCompromisso: ev.dataHoraFim, codigoExterno: corpo.codigoExterno, flagCompromissoConcluido: false });
        return { chave: codigo };
      }
      if (op === 'tarefa.compromissoObter') {
        const x = compromissos.find(y => y['codigoTarefaEvento'] === c?.parametros?.['codigo']);
        return x ? { codigoTarefa: x['codigoTarefaEvento'], codigoExterno: x['codigoExterno'], tarefaCompromissoEventoWs: { titulo: x['titulo'], dataHoraInicio: x['dataInicioCompromisso'], dataHoraFim: x['dataFimCompromisso'], usuariosResponsaveis: [{ chave: 176189 }], concluido: false } } : null;
      }
      if (op === 'tarefa.compromissoAlterar') return {};
      throw new Error(`op inesperada: ${op}`);
    },
  };
  return { cliente, compromissos, chamadas };
}

const pedido = (externo: string) => ({ titulo: 'Consulta CS Lawyers · Maria Teste', inicioMs: INICIO_MS, fimMs: FIM_MS, codigoExterno: `manageradv:consulta:${externo}:${INICIO_MS}` });

beforeEach(() => { definirEsperasTravaAgenda([15, 15, 15, 15, 15, 15, 15, 15]); });
afterEach(() => { definirEsperasTravaAgenda([]); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe('trava única da agenda do escritório', () => {
  it('reservas do mesmo horário por contas diferentes, ao mesmo tempo: só uma grava no ProJuris', async () => {
    const { db, travas } = banco();
    const pj = projuris();
    const [a, b] = await Promise.all([
      reservarCompromisso(db, 'conta-anne', pedido('conversa-a'), pj.cliente),
      reservarCompromisso(db, 'conta-equipe', pedido('conversa-b'), pj.cliente),
    ]);
    expect(pj.chamadas.filter(x => x.op === 'tarefa.compromissoCriar')).toHaveLength(1);
    expect([a, b].filter(r => r.ok)).toHaveLength(1);
    expect([a, b].find(r => !r.ok)).toMatchObject({ ok: false, motivo: 'conflito' });
    // Toda tentativa usou a linha única do escritório, nunca a da conta.
    expect(new Set(travas)).toEqual(new Set([TRAVA_AGENDA_ESCRITORIO]));
  });
});

describe('releitura antes de gravar', () => {
  it('usa a mesma espera da oferta (30 s por tentativa) na busca do código e na releitura', async () => {
    const pj = projuris();
    expect(await reservarCompromisso(banco().db, 'conta', pedido('c1'), pj.cliente)).toMatchObject({ ok: true });
    const leituras = pj.chamadas.filter(x => x.op === 'tarefa.compromissoConsulta');
    expect(leituras).toHaveLength(2);
    for (const l of leituras) expect(l.c).toMatchObject(ESPERA_RELEITURA_AGENDA);
    expect(ESPERA_RELEITURA_AGENDA).toEqual({ timeoutMs: 30000, tentativas: 2 });
  });
  it('audiência em aberto no horário recusa a reserva e a remarcação', async () => {
    const audiencia = { codigoTarefaEvento: 900, tarefaTipoClassificacao: 'AUDIENCIA', dataInicioCompromisso: INICIO_MS - 15 * 60000, dataFimCompromisso: INICIO_MS + 45 * 60000 };
    const pj = projuris({ audiencias: [audiencia] });
    expect(await reservarCompromisso(banco().db, 'conta', pedido('c1'), pj.cliente)).toEqual({ ok: false, motivo: 'conflito', detalhe: 'Horário ocupado por uma audiência.' });
    expect(pj.chamadas.some(x => x.op === 'tarefa.compromissoCriar')).toBe(false);
    pj.compromissos.push({ codigoTarefaEvento: 50, titulo: 'Consulta', dataInicioCompromisso: INICIO_MS + 86400000, dataFimCompromisso: INICIO_MS + 86400000 + 1800000, codigoExterno: 'manageradv:consulta:c2:1', flagCompromissoConcluido: false });
    expect(await alterarHorarioCompromisso(banco().db, 'conta', 50, INICIO_MS, FIM_MS, pj.cliente)).toMatchObject({ ok: false, motivo: 'conflito' });
  });
  it('falha na leitura das audiências não impede a reserva (como na oferta)', async () => {
    const pj = projuris({ falhaAudiencias: true });
    expect(await reservarCompromisso(banco().db, 'conta', pedido('c1'), pj.cliente)).toMatchObject({ ok: true, jaExistia: false });
  });
});

describe('reserva provisória com o ProJuris fora', () => {
  const portas = (extra: Partial<PortasAgenda> = {}) => {
    const apagados: string[] = [];
    let n = 0;
    const p: PortasAgenda = {
      cliente: projuris({ fora: true }).cliente as never,
      permitirProvisoria: true,
      criarMeet: async () => ({ id: `meet-${++n}`, meetUrl: `https://meet.google.com/abc-defg-hi${n}` }),
      apagarMeet: async (id: string) => { apagados.push(id); },
      eventosGoogle: async () => 0,
      ...extra,
    };
    return { p, apagados };
  };

  it('horário livre: vale como provisória e entra no registro', async () => {
    const { db, linhas } = banco();
    const { p, apagados } = portas();
    const r = await reservarAgenda(db, 'conta', 'conversa-a', INICIO, AGORA, CLIENTE, p);
    expect(r).toMatchObject({ id: 'meet-1', inicio: INICIO, pendenteProjuris: { codigoExterno: `manageradv:consulta:conversa-a:${INICIO_MS}` } });
    expect(apagados).toEqual([]);
    expect(lerProvisorias(linhas.get(ID_RESERVAS_PROVISORIAS))).toMatchObject([{ conversaId: 'conversa-a', inicioMs: INICIO_MS, fimMs: FIM_MS }]);
  });
  it('outra provisória no mesmo horário: recusa como horário ocupado e apaga o Meet', async () => {
    const outra = { codigoExterno: 'manageradv:consulta:conversa-b:1', conversaId: 'conversa-b', inicioMs: INICIO_MS, fimMs: FIM_MS, criadaEm: '2026-10-23T04:00:00.000Z' };
    const { db } = banco({ [ID_RESERVAS_PROVISORIAS]: { itens: [outra] } });
    const { p, apagados } = portas();
    await expect(reservarAgenda(db, 'conta', 'conversa-a', INICIO, AGORA, CLIENTE, p)).rejects.toThrow('Esse horário acabou de ficar ocupado. Escolha outro horário.');
    expect(apagados).toEqual(['meet-1']);
  });
  it('evento do Google no horário (sem contar o próprio Meet): ocupado', async () => {
    const ignorados: string[] = [];
    const { p, apagados } = portas({ eventosGoogle: async (_i, _f, ignorar) => { ignorados.push(ignorar); return 1; } });
    await expect(reservarAgenda(banco().db, 'conta', 'conversa-a', INICIO, AGORA, CLIENTE, p)).rejects.toThrow('Esse horário acabou de ficar ocupado.');
    expect(ignorados).toEqual(['meet-1']);
    expect(apagados).toEqual(['meet-1']);
  });
  it('compromisso na cópia da agenda do ProJuris: ocupado', async () => {
    const copia = { versao: 1, compromissos: { lidaEm: new Date().toISOString(), ateMs: FIM_MS + 86400000, periodos: [{ inicioMs: INICIO_MS, fimMs: FIM_MS }] } };
    const { p } = portas();
    await expect(reservarAgenda(banco({ [ID_COPIA_AGENDA]: copia }).db, 'conta', 'conversa-a', INICIO, AGORA, CLIENTE, p)).rejects.toThrow('Esse horário acabou de ficar ocupado.');
  });
  it('sem provisória (Anne e secretaria, 11/12/2026): ProJuris fora, nada de reserva sem o ProJuris; o erro segue e o Meet é apagado', async () => {
    const { db, linhas } = banco();
    const { p, apagados } = portas({ semProvisoria: true });
    await expect(reservarAgenda(db, 'conta', 'conversa-a', INICIO, AGORA, CLIENTE, p)).rejects.toThrow('ProJuris fora do ar.');
    expect(apagados).toEqual(['meet-1']);
    expect(lerProvisorias(linhas.get(ID_RESERVAS_PROVISORIAS))).toEqual([]);
  });
  it('Google sem resposta: não vale como provisória e o erro do ProJuris segue para quem chamou', async () => {
    const { p, apagados } = portas({ eventosGoogle: async () => null });
    await expect(reservarAgenda(banco().db, 'conta', 'conversa-a', INICIO, AGORA, CLIENTE, p)).rejects.toThrow('ProJuris fora do ar.');
    expect(apagados).toEqual(['meet-1']);
  });
  it('dois clientes no mesmo horário ao mesmo tempo: uma provisória só', async () => {
    const { db, linhas } = banco();
    const { p } = portas();
    const r = await Promise.allSettled([
      reservarAgenda(db, 'conta', 'conversa-a', INICIO, AGORA, CLIENTE, p),
      reservarAgenda(db, 'conta', 'conversa-b', INICIO, AGORA, { ...CLIENTE, nome: 'João Teste' }, p),
    ]);
    expect(r.filter(x => x.status === 'fulfilled')).toHaveLength(1);
    expect(r.find(x => x.status === 'rejected')).toMatchObject({ reason: new Error('Esse horário acabou de ficar ocupado. Escolha outro horário.') });
    expect(lerProvisorias(linhas.get(ID_RESERVAS_PROVISORIAS))).toHaveLength(1);
  });
  it('cancelar a provisória libera o horário no registro', async () => {
    const { db, linhas } = banco();
    const { p } = portas({ legado: { ler: vi.fn(), remarcar: vi.fn(), cancelar: async () => 'cancelado' as const } });
    const reserva = await reservarAgenda(db, 'conta', 'conversa-a', INICIO, AGORA, CLIENTE, p);
    expect(await cancelarAgenda(db, 'conta', 'conversa-a', reserva, true, p)).toBe('cancelado');
    expect(lerProvisorias(linhas.get(ID_RESERVAS_PROVISORIAS))).toEqual([]);
  });
});

describe('Google Agenda com tempo-limite', () => {
  const resposta = (items: unknown[]) => new Response(JSON.stringify({ items }), { status: 200 });
  beforeEach(() => {
    vi.stubEnv('LOVABLE_API_KEY', 'valor-de-teste');
    vi.stubEnv('GOOGLE_CALENDAR_API_KEY', 'valor-de-teste');
  });
  it('toda chamada leva o tempo-limite de 10 s', async () => {
    const f = vi.fn().mockResolvedValue(resposta([]));
    vi.stubGlobal('fetch', f);
    expect(await outrosEventosGoogle(INICIO, new Date(FIM_MS).toISOString(), 'meet-1')).toBe(0);
    const init = f.mock.calls[0]?.[1] as RequestInit;
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(TEMPO_GOOGLE_MS).toBe(10000);
    expect(String(f.mock.calls[0]?.[0])).toContain('singleEvents=true');
  });
  it('não conta o próprio Meet, eventos cancelados nem marcados como livres; conta o resto que cruza o horário', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(resposta([
      { id: 'meet-1', status: 'confirmed', start: { dateTime: INICIO }, end: { dateTime: new Date(FIM_MS).toISOString() } },
      { id: 'cancelado', status: 'cancelled', start: { dateTime: INICIO }, end: { dateTime: new Date(FIM_MS).toISOString() } },
      { id: 'livre', status: 'confirmed', transparency: 'transparent', start: { dateTime: INICIO }, end: { dateTime: new Date(FIM_MS).toISOString() } },
      { id: 'encostado', status: 'confirmed', start: { dateTime: new Date(FIM_MS).toISOString() }, end: { dateTime: new Date(FIM_MS + 1800000).toISOString() } },
      { id: 'outra-consulta', status: 'confirmed', start: { dateTime: new Date(INICIO_MS + 600000).toISOString() }, end: { dateTime: new Date(FIM_MS + 600000).toISOString() } },
      { id: 'dia-todo', status: 'confirmed', start: { date: '2026-10-26' }, end: { date: '2026-10-27' } },
    ])));
    expect(await outrosEventosGoogle(INICIO, new Date(FIM_MS).toISOString(), 'meet-1')).toBe(2);
  });
  it('Google lento ou fora: null (a provisória não é feita)', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(Object.assign(new Error('tempo'), { name: 'TimeoutError' })));
    expect(await outrosEventosGoogle(INICIO, new Date(FIM_MS).toISOString(), 'meet-1')).toBeNull();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('erro', { status: 500 })));
    expect(await outrosEventosGoogle(INICIO, new Date(FIM_MS).toISOString(), 'meet-1')).toBeNull();
  });
});
