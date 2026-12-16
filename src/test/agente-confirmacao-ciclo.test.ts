import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';
import type { Conversa, Mensagem } from '@/lib/mock-data';
import { conversas } from '@/test/dados-ficticios';
import { defaultState, type OfficeState } from '@/lib/office';
import { TEXTOS_AGENTE } from '@/lib/atendimento/agente-confirmacao-textos';
import { executarAgenteConfirmacao, type DepsAgente } from '@/lib/atendimento/agente-confirmacao.server';
import { enviarConfirmacoesConsulta } from '@/lib/atendimento/confirmacao-consulta.server';
import { enviarLembretesConsulta } from '@/lib/atendimento/lembrete-consulta.server';
import { conferirReservaEnvio, conferirReservaOperacional, tratarMensagemOperacional } from '@/lib/atendimento/secretaria/operacional';
import { contextoSecretaria, portasSupabase } from '@/lib/atendimento/secretaria/secretaria.server';
import { situacaoConsulta } from '@/lib/atendimento/situacao-consulta';
import type { TarefaOperacional } from '@/lib/atendimento/operacional/tarefas';
import { comMonitoramento } from './helpers/ana-monitoramento-memoria';

/**
 * Agente de Confirmação do agendador ao grupo, com banco, WhatsApp e agenda em memória (nada real). O envio falso aplica
 * a mesma conferência final de `envio-nucleo.ts`.
 */
const mocks = vi.hoisted(() => ({ enviar: vi.fn(), ocupados: vi.fn(), remarcar: vi.fn() }));
vi.mock('@/lib/atendimento/envio.functions', () => ({ enviarMensagemSistema: mocks.enviar }));
vi.mock('@/lib/atendimento/instrucoes-operacionais.server', () => ({ ocupadosAgendaAnne: mocks.ocupados, revalidarInstrucoes: () => async () => undefined }));
vi.mock('@/lib/atendimento/projuris-agenda.server', () => ({ remarcarAgenda: mocks.remarcar }));

// 16/12/2026 é quarta-feira; São Paulo = UTC-3.
const DIA = '2026-12-16';
const SP = (hhmm: string, dia = DIA) => new Date(`${dia}T${hhmm}:00-03:00`);
const iso = (hhmm: string, dia = DIA) => SP(hhmm, dia).toISOString();
const INICIO = iso('14:00');
const LINK = 'https://meet.google.com/abc-defg-hij';
const CONTATO = '5511900000001';
const base = conversas[0] as Conversa;
const copia = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

function conversa(id: string, inicio: string, nome = 'Maria Teste', extra: Partial<Conversa> = {}, agente: Partial<NonNullable<Conversa['agenteAna']>> = {}): Conversa {
  return {
    ...base, id, nome, telefone: CONTATO, modoIA: 'Automática', consultaAgendada: inicio, mensagens: [], avisosEquipe: [],
    timeline: [{ data: iso('15:00', '2026-12-15'), evento: 'Consulta confirmada na agenda do ProJuris · 16/12' }],
    agenteAna: { reservaCalendar: { id: `pj:${id}`, inicio, fim: new Date(Date.parse(inicio) + 1800000).toISOString(), meetUrl: LINK }, dados: { nome, cpf: '', assunto: '', email: '' }, ...agente },
    ...extra,
  };
}

interface Opts { casos: Conversa[]; contatos?: Record<string, string>; secretaria?: Record<string, unknown>; canal?: string; agente?: boolean }
function criar(o: Opts) {
  const cfg = { canal_ativo: o.canal ?? 'ultramsg', agente_ativo: o.agente ?? true };
  const workspace = { ...defaultState, secretaria: { ativa: true, agenteConfirmacao: { ativo: true }, ...o.secretaria } } as unknown as OfficeState;
  const store = new Map(o.casos.map(c => [c.id, { dados: copia(c), rev: 0 }]));
  const contatos = o.contatos ?? Object.fromEntries(o.casos.map((c, i) => [c.id, `55119000000${String(i + 1).padStart(2, '0')}`]));
  const audit: { p_resumo: string; p_status: string }[] = [];
  const consulta = (table: string) => {
    const f: { col: string; op: string; val: unknown }[] = [];
    let cols = '', patch: { dados: Conversa } | undefined;
    const exec = (single: boolean) => {
      const id = f.find(x => x.col === 'id' && x.op === 'eq')?.val as string | undefined;
      const ids = f.find(x => x.op === 'in')?.val as string[] | undefined;
      if (table === 'atendimento_canal_config') return { error: null, data: { ...cfg } };
      if (table === 'office_workspace' && cols.includes('secretaria:')) return { error: null, data: [{ owner_id: 'o1', secretaria: (workspace as unknown as { secretaria: unknown }).secretaria }] };
      if (table === 'office_workspace') return { error: null, data: single ? { dados: workspace } : [{ owner_id: 'o1', dados: workspace }] };
      if (table === 'atendimento_contatos_teste') {
        const um = f.find(x => x.col === 'conversa_id' && x.op === 'eq')?.val as string | undefined;
        const l = Object.entries(contatos).map(([conversa_id, contato_externo]) => ({ conversa_id, contato_externo })).filter(c => (!ids || ids.includes(c.conversa_id)) && (!um || c.conversa_id === um));
        return { error: null, data: single ? l[0] ?? null : l };
      }
      if (table !== 'casos') return { error: null, data: single ? null : [] };
      if (patch && id) {
        const r = store.get(id), rev = f.find(x => x.col === 'updated_at')?.val;
        if (!r || (rev !== undefined && rev !== String(r.rev))) return { error: null, data: [] };
        r.dados = copia(patch.dados); r.rev++;
        return { error: null, data: [{ id }] };
      }
      const linha = ([k, r]: [string, { dados: Conversa; rev: number }]) => ({ id: k, owner_id: 'o1', dados: copia(r.dados), updated_at: String(r.rev) });
      if (id) { const r = store.get(id); return { error: null, data: r ? linha([id, r]) : null }; }
      const min = f.find(x => x.op === 'gte')?.val as string | undefined;
      if (cols.includes('consulta:')) return { error: null, data: [...store].filter(([, r]) => r.dados.consultaAgendada && (!min || r.dados.consultaAgendada >= min)).map(([k, r]) => ({ id: k, consulta: r.dados.consultaAgendada })) };
      return { error: null, data: [...store].filter(([k]) => !ids || ids.includes(k)).map(linha) };
    };
    const q = {
      select: (c?: string) => { if (c) cols = c; return q; },
      eq: (col: string, val: unknown) => { f.push({ col, op: 'eq', val }); return q; },
      gte: (col: string, val: unknown) => { f.push({ col, op: 'gte', val }); return q; },
      in: (col: string, val: unknown) => { f.push({ col, op: 'in', val }); return q; },
      order: () => q, range: () => q, limit: () => q, not: () => q,
      update: (v: { dados: Conversa }) => { patch = v; return q; },
      single: async () => exec(true), maybeSingle: async () => exec(true),
      then: (ok: (v: unknown) => unknown, erro?: (e: unknown) => unknown) => Promise.resolve(exec(false)).then(ok, erro),
    };
    return q;
  };
  const m = comMonitoramento({ from: consulta, rpc: async (_: string, a: { p_resumo: string; p_status: string }) => { audit.push(a); return { error: null }; } });
  const db = m.db as unknown as SupabaseClient<Database>;
  const enviados: { id: string; texto: string; ref?: string | undefined }[] = [];
  const grupo: string[] = [];
  mocks.enviar.mockImplementation(async (p: { conversaId: string; texto: string; automacaoId: string; operacional?: boolean; referenceId?: string }) => {
    const c = store.get(p.conversaId)?.dados as Conversa;
    const ok = p.operacional ? conferirReservaOperacional(c, p, new Date()) : conferirReservaEnvio(c, p, 'Automática', new Date());
    if (!ok.ok) throw Object.assign(new Error('Automação barrada na conferência final; nada foi enviado.'), { code: 'ana_envio_bloqueado' });
    enviados.push({ id: p.conversaId, texto: p.texto, ref: p.referenceId });
    return { ok: true, simulado: false, canal: 'ultramsg', idExterno: `w${enviados.length}` };
  });
  const deps: DepsAgente = {
    esperar: async () => undefined, conferir: async () => ({ estado: 'indeterminado', motivo: 'teste' }),
    enviarGrupo: vi.fn(async (t: string) => { grupo.push(t); return { ok: true, idExterno: `g${grupo.length}` }; }),
  };
  return {
    db, cfg, workspace, contatos, audit, enviados, grupo, deps,
    ler: (id = 'c1') => store.get(id)?.dados as Conversa,
    alterar: (id: string, fn: (c: Conversa) => Conversa) => { const r = store.get(id); if (r) { r.dados = copia(fn(r.dados)); r.rev++; } },
    tarefas: (p = 'tarefa:agente:') => m.tarefa<TarefaOperacional>(p),
    rodar: async (hhmm: string, d: DepsAgente = {}) => { vi.setSystemTime(SP(hhmm)); return executarAgenteConfirmacao(db, SP(hhmm), () => 0, { ...deps, ...d }); },
    responder: async (hhmm: string, texto: string, id = 'c1') => {
      vi.setSystemTime(SP(hhmm));
      const m2: Mensagem = { id: `m-${hhmm}-${texto}`, de: 'cliente', texto, hora: '', dataHora: iso(hhmm), canal: 'ultramsg' };
      const r = store.get(id);
      if (r) { r.dados = { ...r.dados, mensagens: [...r.dados.mensagens, m2] }; r.rev++; }
      return tratarMensagemOperacional(portasSupabase(db, 'o1', id), await contextoSecretaria(db, id), id, m2.id);
    },
  };
}
const comCampos = (t: string, nome = 'Maria', hora = '14h00') => t.replaceAll('{NOME}', nome).replaceAll('{HORA}', hora).replaceAll('{LINK}', LINK);
const avisos = (c: Conversa) => (c.avisosEquipe ?? []).filter(a => !a.resolvidoEm).map(a => a.texto);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  mocks.enviar.mockReset(); mocks.ocupados.mockReset().mockResolvedValue([]);
  mocks.remarcar.mockReset().mockImplementation(async (_db: unknown, _o: string, _c: string, atual: { id: string }, novo: string) => ({ id: `${atual.id}-novo`, inicio: novo, fim: new Date(Date.parse(novo) + 1800000).toISOString(), meetUrl: LINK }));
});
afterEach(() => { vi.useRealTimers(); });

describe('as três mensagens do dia', () => {
  it('início do dia, 3 h e 30 min (com o link), cada uma uma vez, com a mesma versão', async () => {
    const t = criar({ casos: [conversa('c1', INICIO)] });
    for (const h of ['07:20', '07:25', '07:30', '08:00', '10:50', '10:55', '11:30', '13:25', '13:26']) await t.rodar(h);
    // Dia 16, 1ª consulta do dia: versão C.
    expect(t.enviados.map(e => e.texto)).toEqual((['inicio_dia', 'tres_horas', 'trinta_min'] as const).map(e => comCampos(TEXTOS_AGENTE.etapas[e].C)));
    const c = t.ler();
    expect(c.mensagens.filter(m => m.de === 'escritorio')).toHaveLength(3);
    expect(c.agenteAna?.secretaria?.automacoes?.filter(a => a.estado === 'aguardando_resposta').map(a => a.id)).toEqual([`agente_confirmacao:trinta_min:${INICIO}`]);
    expect(t.tarefas().map(x => x.status)).toEqual(['enviada', 'enviada', 'enviada']);
    expect(JSON.stringify(t.audit)).not.toContain('Maria');
  });

  it('a versão segue a ordem no dia e não muda se outra consulta entrar', async () => {
    const t = criar({ casos: [conversa('c1', INICIO), conversa('c2', iso('15:00'), 'João Teste')] });
    await t.rodar('07:25');
    expect(t.enviados.map(e => e.texto)).toEqual([comCampos(TEXTOS_AGENTE.etapas.inicio_dia.C), comCampos(TEXTOS_AGENTE.etapas.inicio_dia.A, 'João', '15h00')]);
    t.alterar('c1', c => ({ ...c, consultaAgendada: undefined }));
    await t.rodar('12:00');
    expect(t.enviados.at(-1)?.texto).toBe(comCampos(TEXTOS_AGENTE.etapas.tres_horas.A, 'João', '15h00'));
  });

  it('duas execuções ao mesmo tempo mandam uma vez só', async () => {
    const t = criar({ casos: [conversa('c1', INICIO)] });
    await Promise.all([t.rodar('07:25'), t.rodar('07:25'), t.rodar('07:25')]);
    expect(t.enviados).toHaveLength(1);
  });

  it('mesmo telefone em duas conversas com a mesma consulta: uma mensagem', async () => {
    const t = criar({ casos: [conversa('c1', INICIO), conversa('c2', INICIO)], contatos: { c1: CONTATO, c2: CONTATO } });
    await t.rodar('07:25');
    expect(t.enviados).toHaveLength(1);
  });

  it('recibo do WhatsApp vira "entregue"', async () => {
    const t = criar({ casos: [conversa('c1', INICIO)] });
    await t.rodar('07:25');
    t.alterar('c1', c => ({ ...c, mensagens: c.mensagens.map(m => ({ ...m, status: 'entregue' as const })) }));
    expect((await t.rodar('07:30')).entregues).toBe(1);
    expect(t.tarefas()[0]?.status).toBe('entregue');
  });
});

describe('o que impede o envio', () => {
  it('desligado (padrão), secretaria desligada ou chave mestra: nada sai', async () => {
    for (const secretaria of [{ agenteConfirmacao: undefined }, { agenteConfirmacao: { ativo: false } }, { ativa: false }]) {
      const t = criar({ casos: [conversa('c1', INICIO)], secretaria });
      await t.rodar('07:25');
      expect(t.enviados).toHaveLength(0);
      expect(avisos(t.ler())).toHaveLength(0);
    }
    vi.stubEnv('ANNE_AGENTE_CONFIRMACAO_DESLIGADA', '1');
    const t = criar({ casos: [conversa('c1', INICIO)] });
    await t.rodar('07:25');
    vi.unstubAllEnvs();
    expect(t.enviados).toHaveLength(0);
  });

  it('ligado, a confirmação de 40 min e o lembrete das 08h não saem; desligado, saem como antes', async () => {
    const ligado = criar({ casos: [conversa('c1', INICIO)] });
    vi.setSystemTime(SP('13:22'));
    await enviarConfirmacoesConsulta(ligado.db, SP('13:22'), () => 0, { esperar: async () => undefined });
    vi.setSystemTime(SP('08:05'));
    await enviarLembretesConsulta(ligado.db, SP('08:05'));
    expect(ligado.enviados).toHaveLength(0);
    const desligado = criar({ casos: [conversa('c1', INICIO)], secretaria: { agenteConfirmacao: { ativo: false } } });
    vi.setSystemTime(SP('13:22'));
    await enviarConfirmacoesConsulta(desligado.db, SP('13:22'), () => 0, { esperar: async () => undefined });
    expect(desligado.enviados).toHaveLength(1);
  });

  it('consulta cancelada, modo de teste ou instrução: nada sai e ninguém é incomodado', async () => {
    const cancelada = criar({ casos: [conversa('c1', INICIO, 'Maria Teste', {}, { situacaoConsulta: { inicio: INICIO, estado: 'cancelada', em: iso('07:00'), por: 'equipe' } })] });
    await cancelada.rodar('07:25');
    const teste = criar({ casos: [conversa('c1', INICIO)], secretaria: { testeAutomacoes: { ativo: true, numero: '5511988887777' } } });
    await teste.rodar('07:25'); await teste.rodar('08:10');
    for (const t of [cancelada, teste]) { expect(t.enviados).toHaveLength(0); expect(avisos(t.ler())).toHaveLength(0); }
    expect(teste.grupo).toHaveLength(0);
  });

  it('sem recibo da agenda ou sem contato vinculado: aviso à equipe, um por consulta', async () => {
    const semRecibo = criar({ casos: [conversa('c1', INICIO, 'Maria Teste', {}, { reservaCalendar: undefined })] });
    const semContato = criar({ casos: [conversa('c1', INICIO)], contatos: {} });
    for (const t of [semRecibo, semContato]) {
      for (const h of ['07:25', '07:30', '10:55', '13:26']) await t.rodar(h);
      expect(t.enviados).toHaveLength(0);
      expect(avisos(t.ler())).toHaveLength(1);
    }
  });

  it('Anne pausada: aviso com o texto pronto, e a mensagem não sai depois da retomada', async () => {
    const t = criar({ casos: [conversa('c1', INICIO)], agente: false });
    await t.rodar('07:25');
    expect(t.ler().avisosEquipe?.[0]).toMatchObject({ textoPronto: comCampos(TEXTOS_AGENTE.etapas.inicio_dia.C) });
    t.cfg.agente_ativo = true;
    await t.rodar('07:30');
    expect(t.enviados).toHaveLength(0);
    await t.rodar('10:55');
    expect(t.enviados).toHaveLength(1);
  });

  it('nome que só existe no perfil do WhatsApp não é usado: aviso, nada improvisado', async () => {
    const t = criar({ casos: [conversa('c1', INICIO, 'Mah 🌸', { nomePerfilWhatsApp: 'Mah 🌸' }, { dados: { nome: '', cpf: '', assunto: '', email: '' } })] });
    await t.rodar('07:25');
    expect(t.enviados).toHaveLength(0);
    expect(avisos(t.ler())[0]).toContain('falta o nome confirmado do cliente');
  });

  it('sem link do Meet, a de 30 min vira aviso; se o link aparece a tempo, ela sai', async () => {
    const t = criar({ casos: [conversa('c1', INICIO)] });
    t.alterar('c1', c => ({ ...c, agenteAna: { ...c.agenteAna, reservaCalendar: { id: 'pj:c1', inicio: INICIO, fim: INICIO } } }));
    await t.rodar('13:26');
    expect(t.enviados).toHaveLength(0);
    expect(avisos(t.ler())[0]).toContain('falta o link do Google Meet');
    t.alterar('c1', c => ({ ...c, agenteAna: { ...c.agenteAna, reservaCalendar: { id: 'pj:c1', inicio: INICIO, fim: INICIO, meetUrl: LINK } } }));
    await t.rodar('13:31');
    expect(t.enviados.map(e => e.texto)).toEqual([comCampos(TEXTOS_AGENTE.etapas.trinta_min.C)]);
  });

  it('rotina parada na hora do link: aviso antes do início, sem envio atrasado', async () => {
    const t = criar({ casos: [conversa('c1', INICIO)] });
    await t.rodar('13:53');
    expect(t.enviados).toHaveLength(0);
    expect(avisos(t.ler())[0]).toContain('não saiu no horário e não será enviada atrasada');
    await t.rodar('13:57');
    expect(avisos(t.ler())).toHaveLength(1);
  });
});

describe('falhas do WhatsApp', () => {
  const falha = (erroProvedor: string, ambiguo = false) => Object.assign(new Error('O envio pelo WhatsApp não foi concluído.'), { code: 'envio_canal_falhou', ambiguo, erroProvedor });
  it('temporária: tenta de novo e manda uma vez', async () => {
    const t = criar({ casos: [conversa('c1', INICIO)] });
    mocks.enviar.mockRejectedValueOnce(falha('HTTP 503'));
    expect((await t.rodar('07:25')).falhas).toBe(1);
    await t.rodar('07:30');
    expect(t.enviados).toHaveLength(1);
    expect(t.tarefas()[0]).toMatchObject({ status: 'enviada', tentativas: 2 });
  });
  it('definitiva: equipe avisada com o texto pronto, sem insistir', async () => {
    const t = criar({ casos: [conversa('c1', INICIO)] });
    mocks.enviar.mockRejectedValueOnce(falha('HTTP 400'));
    await t.rodar('07:25'); await t.rodar('07:30');
    expect(t.enviados).toHaveLength(0);
    expect(t.ler().avisosEquipe?.[0]?.textoPronto).toContain('Maria');
  });
  it('sem resposta: confere antes; achou, não reenvia', async () => {
    const t = criar({ casos: [conversa('c1', INICIO)] });
    mocks.enviar.mockRejectedValueOnce(falha('sem resposta', true));
    await t.rodar('07:25');
    expect(t.tarefas()[0]?.status).toBe('incerta');
    const conferir = vi.fn(async () => ({ estado: 'encontrada' as const, idExterno: 'w9' }));
    await t.rodar('07:30', { conferir });
    await t.rodar('07:35', { conferir });
    expect(t.enviados).toHaveLength(0);
    expect(t.tarefas()[0]).toMatchObject({ status: 'enviada', idExterno: 'w9' });
    // A resposta do cliente é reconhecida mesmo assim.
    expect(await t.responder('07:40', 'ok')).toMatchObject({ tratada: true, enviada: true });
    expect(situacaoConsulta(t.ler()).estado).toBe('confirmada');
  });
  it('sem resposta e sem como conferir: nunca reenvia; no fim da janela, aviso', async () => {
    const t = criar({ casos: [conversa('c1', INICIO)] });
    mocks.enviar.mockRejectedValueOnce(falha('sem resposta', true));
    for (const h of ['07:25', '07:30', '08:30', '09:05']) await t.rodar(h);
    expect(t.enviados).toHaveLength(0);
    expect(avisos(t.ler())[0]).toContain('não foi possível saber se a mensagem');
  });
});

describe('cliente confirma', () => {
  it.each([['Automático', false], ['Híbrido', true]] as const)('modo %s: presença registrada, resposta aprovada e só o link depois', async (_modo, humano) => {
    const t = criar({ casos: [conversa('c1', INICIO, 'Maria Teste', {}, { humano })] });
    await t.rodar('07:25');
    expect(await t.responder('07:30', 'OK')).toMatchObject({ tratada: true, enviada: true });
    expect(t.enviados.at(-1)?.texto).toBe('Presença confirmada! Sua consulta continua hoje, às 14h.');
    expect(situacaoConsulta(t.ler()).estado).toBe('confirmada');
    // Um segundo "ok" não gera nova resposta.
    expect(await t.responder('07:31', 'ok 👍')).toMatchObject({ tratada: true });
    expect(t.enviados).toHaveLength(2);
    for (const h of ['10:55', '11:30', '13:26', '13:35', '13:40']) await t.rodar(h);
    expect(t.enviados.slice(2).map(e => e.texto)).toEqual([comCampos(TEXTOS_AGENTE.etapas.trinta_min.C)]);
    expect(await t.responder('13:41', 'obrigada, ok')).toMatchObject({ tratada: true });
    expect(t.enviados).toHaveLength(3);
  });

  it('modo Humano: ninguém responde pelo escritório, mas a confirmação vale (sem lembrete de 3 h, sem oferta, na lista)', async () => {
    const t = criar({ casos: [conversa('c1', INICIO, 'Maria Teste', { modoIA: 'Sugerir' })] });
    await t.rodar('07:25');
    await t.responder('07:40', 'OK');
    for (const h of ['08:10', '10:55', '13:26', '13:32']) await t.rodar(h);
    expect(t.enviados.map(e => e.texto)).toEqual([comCampos(TEXTOS_AGENTE.etapas.inicio_dia.C), comCampos(TEXTOS_AGENTE.etapas.trinta_min.C)]);
    expect(t.grupo).toHaveLength(1);
    expect(t.grupo[0]).toContain('✅ *Confirmados*\n• 14h00');
  });

  it('confirmou e depois pediu para remarcar: a Anne oferece os horários', async () => {
    const t = criar({ casos: [conversa('c1', INICIO)] });
    await t.rodar('07:25');
    await t.responder('07:30', 'confirmo');
    expect(await t.responder('09:30', '2')).toMatchObject({ tratada: false });
    expect(await t.responder('09:31', 'tive um imprevisto, preciso remarcar')).toMatchObject({ tratada: true, enviada: true });
    expect(t.enviados.at(-1)?.texto).toContain('Entendido! Vamos remarcar a sua consulta de hoje, às 14h00.');
  });
});

describe('cliente pede para remarcar', () => {
  it('oferta com dois horários reais, aviso no grupo, escolha, novo horário e aviso final', async () => {
    const t = criar({ casos: [conversa('c1', INICIO)] });
    await t.rodar('07:25');
    expect(await t.responder('07:40', '2')).toMatchObject({ tratada: true, enviada: true });
    const oferta = t.enviados.at(-1)?.texto ?? '';
    expect(oferta).toContain('Entendido! Vamos remarcar a sua consulta de hoje, às 14h00. 😊');
    expect(oferta.match(/👉 \*[12]\* – .+, às \d\dh\d\d/g)).toHaveLength(2);
    expect(t.ler().consultaAgendada).toBe(INICIO);
    await t.rodar('07:45');
    expect(t.grupo).toEqual([TEXTOS_AGENTE.grupo.pediu_remarcacao.replace('{MARCACAO}', '*Dra. Carolina Santos*').replace('{NOME}', t.grupo[0]?.split('*')[3] ?? '').replace('{HORA}', '14h00')]);
    // Remarcação em andamento: nenhum outro lembrete sai.
    await t.rodar('10:55');
    expect(t.enviados).toHaveLength(2);
    expect(await t.responder('11:00', '1')).toMatchObject({ tratada: true, enviada: true });
    expect(mocks.remarcar).toHaveBeenCalledTimes(1);
    expect(mocks.remarcar.mock.calls[0]?.[8]).toMatchObject({ semProvisoria: true });
    const c = t.ler();
    expect(c.consultaAgendada).not.toBe(INICIO);
    expect(t.enviados.at(-1)?.texto).toContain('Prontinho, Maria! Sua consulta está remarcada.');
    expect(t.enviados.at(-1)?.texto).toContain(LINK);
    await t.rodar('11:05');
    expect(t.grupo).toHaveLength(2);
    expect(t.grupo[1]).toContain('remarcou para');
    expect(t.grupo[1]).not.toContain('lançar no ProJuris');
    // Nada mais sai sobre o horário antigo.
    const antes = t.enviados.length;
    for (const h of ['11:10', '13:26', '13:35']) await t.rodar(h);
    expect(t.enviados).toHaveLength(antes);
  });

  it('horário ocupado na hora da escolha: nova oferta com dois horários, sem remarcar às cegas', async () => {
    const t = criar({ casos: [conversa('c1', INICIO)] });
    await t.rodar('07:25'); await t.responder('07:40', 'remarcar');
    mocks.remarcar.mockRejectedValueOnce(new Error('Esse horário acabou de ficar ocupado.'));
    await t.responder('07:50', '2');
    expect(t.ler().consultaAgendada).toBe(INICIO);
    expect(t.ler().agenteAna?.secretaria?.automacoes?.find(a => a.tipo === 'reagendamento')?.etapa?.opcoes).toHaveLength(2);
    await t.responder('07:55', '1');
    expect(mocks.remarcar).toHaveBeenCalledTimes(2);
    expect(t.enviados.at(-1)?.texto).toContain('está remarcada');
  });

  it('agenda indisponível: nada é prometido nem avisado ao grupo; a equipe assume', async () => {
    const t = criar({ casos: [conversa('c1', INICIO)] });
    await t.rodar('07:25');
    mocks.ocupados.mockResolvedValue(null);
    await t.responder('07:40', '2');
    await t.rodar('07:45');
    expect(t.grupo).toHaveLength(0);
    expect(avisos(t.ler()).join(' ')).toMatch(/pediu para remarcar/i);
    expect(t.enviados.slice(1).map(e => e.texto).join(' ')).not.toMatch(/Escolha um destes|separamos dois/i);
  });

  it('escolha que não dá para entender: equipe, sem resposta ao cliente', async () => {
    const t = criar({ casos: [conversa('c1', INICIO)] });
    await t.rodar('07:25'); await t.responder('07:40', '2');
    const antes = t.enviados.length;
    expect(await t.responder('07:50', 'vou ver com meu marido')).toMatchObject({ tratada: true });
    expect(t.enviados).toHaveLength(antes);
    expect(avisos(t.ler()).join(' ')).toContain('resposta à oferta de remarcação não reconhecida');
  });
});

describe('cliente não responde', () => {
  it('30 min antes: oferta com a abertura certa e "Não confirmou" no grupo, uma vez', async () => {
    const t = criar({ casos: [conversa('c1', INICIO)] });
    for (const h of ['07:25', '10:55', '13:26', '13:31', '13:36', '13:41']) await t.rodar(h);
    expect(t.enviados).toHaveLength(4);
    expect(t.enviados[3]?.texto).toContain('Ainda não recebemos a sua confirmação para a consulta de hoje, às 14h00.');
    expect(t.grupo.filter(g => g.includes('ainda não confirmou'))).toHaveLength(1);
    expect(t.ler().consultaAgendada).toBe(INICIO);
  });

  it('respondeu "estarei lá" à oferta: consulta mantida e equipe avisada', async () => {
    const t = criar({ casos: [conversa('c1', INICIO)] });
    for (const h of ['10:55', '13:26', '13:31']) await t.rodar(h);
    expect(await t.responder('13:33', 'Confirmo, estarei lá')).toMatchObject({ tratada: true, enviada: true });
    expect(mocks.remarcar).not.toHaveBeenCalled();
    expect(situacaoConsulta(t.ler()).estado).toBe('confirmada');
    expect(avisos(t.ler()).join(' ')).toContain('o horário continua ocupado');
  });

  it.each(['modo Humano', 'mensagem do cliente sem leitura', 'menos de dois horários livres'])('%s: aviso em vez de oferta', async caso => {
    const t = criar({ casos: [conversa('c1', INICIO, 'Maria Teste', caso === 'modo Humano' ? { modoIA: 'Sugerir' } : {})] });
    await t.rodar('10:55'); await t.rodar('13:26');
    if (caso === 'mensagem do cliente sem leitura') t.alterar('c1', c => ({ ...c, mensagens: [...c.mensagens, { id: 'x', de: 'cliente', texto: 'Meu filho pode participar?', hora: '', dataHora: iso('11:10'), canal: 'ultramsg' }] }));
    if (caso === 'menos de dois horários livres') mocks.ocupados.mockResolvedValue([{ start: iso('00:00'), end: iso('00:00', '2027-06-01') }]);
    expect(t.enviados).toHaveLength(2);
    await t.rodar('13:32'); await t.rodar('13:37');
    expect(t.enviados).toHaveLength(2);
    expect(avisos(t.ler()).join(' ')).toContain('ainda não confirmou');
    expect(t.grupo.filter(g => g.includes('ainda não confirmou'))).toHaveLength(0);
  });
});

describe('dificuldade, atraso e cancelamento', () => {
  it.each([['não consigo entrar na sala', 'dificuldade para entrar'], ['vou me atrasar uns minutos', 'vai se atrasar'], ['quero cancelar a consulta', 'cancelar a consulta']])('Híbrido, "%s": equipe avisada, nada alterado', async (texto, esperado) => {
    const t = criar({ casos: [conversa('c1', INICIO, 'Maria Teste', {}, { humano: true })] });
    await t.rodar('13:26');
    const antes = t.enviados.length;
    expect(await t.responder('13:30', texto)).toMatchObject({ tratada: true });
    expect(t.enviados).toHaveLength(antes);
    expect(avisos(t.ler()).join(' ')).toContain(esperado);
    expect(t.ler().consultaAgendada).toBe(INICIO);
  });
  it('Automático: a Anne continua respondendo a esses assuntos', async () => {
    const t = criar({ casos: [conversa('c1', INICIO)] });
    await t.rodar('13:26');
    for (const x of ['não consigo entrar na sala', 'quero cancelar a consulta', 'Posso tirar uma dúvida?']) expect(await t.responder('13:30', x)).toMatchObject({ tratada: false });
  });
});

describe('grupo EQUIPE CS', () => {
  it('lista da manhã uma vez e outra a cada rodada de 3 horas, com a situação de cada um', async () => {
    const t = criar({ casos: [conversa('c1', INICIO), conversa('c2', iso('15:00'), 'João Teste')] });
    await t.rodar('07:25'); await t.responder('07:40', 'ok');
    await t.rodar('08:05');
    expect(t.grupo).toHaveLength(0);
    for (const h of ['08:10', '08:15', '08:55']) await t.rodar(h);
    expect(t.grupo).toHaveLength(1);
    expect(t.grupo[0]).toMatch(/✅ \*Confirmados\*\n• 14h00 — .+\n\n⏳ \*Aguardando confirmação\*\n• 15h00 — .+\n\n💪/);
    await t.rodar('11:55'); await t.rodar('12:00');
    expect(t.grupo).toHaveLength(2);
  });
  it('sem consultas no dia: nada vai para o grupo', async () => {
    const t = criar({ casos: [conversa('c1', iso('14:00', '2026-12-17'))] });
    await t.rodar('08:10');
    expect(t.grupo).toHaveLength(0);
    expect(t.enviados).toHaveLength(0);
  });
  it('falha temporária tenta de novo; resultado incerto nunca é repetido', async () => {
    const t = criar({ casos: [conversa('c1', INICIO)] });
    const enviarGrupo = vi.fn<NonNullable<DepsAgente['enviarGrupo']>>().mockResolvedValueOnce({ ok: false, erro: 'Lista de grupos do WhatsApp indisponível (HTTP 503).' }).mockResolvedValueOnce({ ok: false, erro: 'sem resposta', ambiguo: true }).mockResolvedValue({ ok: true });
    for (const h of ['08:10', '08:15', '08:20', '08:25']) await t.rodar(h, { enviarGrupo });
    expect(enviarGrupo).toHaveBeenCalledTimes(2);
    expect(t.tarefas('tarefa:agente-grupo:lista')[0]?.status).toBe('falhou');
  });
});
