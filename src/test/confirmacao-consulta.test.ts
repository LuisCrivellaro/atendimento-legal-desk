import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';
import { type Conversa } from '@/lib/mock-data';
import { conversas } from '@/test/dados-ficticios';
import { defaultState, type OfficeState } from '@/lib/office';
import {
  MODELO_CONFIRMACAO_CONSULTA, confirmacao40Respondivel, decidirConfirmacao40, faseConfirmacao, mensagemConfirmacaoConsulta,
  registrarRespostaConfirmacao40, respostaConfirmacao40, saudacaoPorHorario, textoConfirmacao40,
} from '@/lib/atendimento/confirmacao-consulta';
import { enviarConfirmacoesConsulta, manterTarefasConfirmacao } from '@/lib/atendimento/confirmacao-consulta.server';
import { enviarLembretesConsulta } from '@/lib/atendimento/lembrete-consulta.server';
import { mensagemLembreteAna } from '@/lib/atendimento/lembrete-consulta';
import { mergeReplies } from '@/lib/respostas-prontas';
import { fillCalendarReply } from '@/lib/atendimento/quick-reply-calendar';
import { programmed, defaultAutomations } from '@/lib/atendimento';
import { buildAssessor } from '@/lib/assessor';
import { comMonitoramento } from './helpers/ana-monitoramento-memoria';
import type { TarefaOperacional } from '@/lib/atendimento/operacional/tarefas';

const SEM_ESPERA = { esperar: async () => undefined, conferir: async () => ({ estado: 'indeterminado' as const, motivo: 'teste' }) };
const falhaProvedor = (erroProvedor: string, ambiguo = false) => Object.assign(new Error('O envio pelo WhatsApp não foi concluído.'), { code: 'envio_canal_falhou', ambiguo, erroProvedor });

const mocks = vi.hoisted(() => ({ enviar: vi.fn() }));
vi.mock('@/lib/atendimento/envio.functions', () => ({ enviarMensagemSistema: mocks.enviar }));

// Dados fictícios. 25/11/2026 é quarta-feira; São Paulo = UTC-3.
const SP = (hhmm: string, dia = '2026-11-25') => new Date(`${dia}T${hhmm}:00-03:00`);
const iso = (hhmm: string, dia = '2026-11-25') => SP(hhmm, dia).toISOString();
const fixture = conversas[0];
if (!fixture) throw new Error('fixture');
const base: Conversa = fixture;

function conversa(inicio: string | undefined, extra: Partial<Conversa> = {}): Conversa {
  return {
    ...base, id: 'c-conf', modoIA: 'Automática', consultaAgendada: inicio, mensagens: [], timeline: [],
    agenteAna: inicio ? { reservaCalendar: { id: 'evt-1', inicio, fim: new Date(Date.parse(inicio) + 30 * 60000).toISOString() }, dados: { nome: 'Maria Teste', cpf: '', assunto: '', email: '' } } : {},
    ...extra,
  };
}

/** Banco falso com CAS simples e os filtros usados pelas rotinas; tarefas em `ana_monitoramento` em memória. */
function criarDb(opts: { casos: Record<string, Conversa>; contatos?: { conversa_id: string; contato_externo: string }[]; workspace?: OfficeState; canal?: string; agente?: boolean }) {
  const b = criarDbBase(opts);
  const m = comMonitoramento(b.db);
  return { ...b, db: m.db, tarefas: () => m.tarefa<TarefaOperacional>('tarefa:confirmacao:'), linhas: m.linhas };
}
function criarDbBase(opts: { casos: Record<string, Conversa>; contatos?: { conversa_id: string; contato_externo: string }[]; workspace?: OfficeState; canal?: string; agente?: boolean }) {
  const store = new Map(Object.entries(opts.casos).map(([id, dados]) => [id, { owner_id: 'owner-1', dados: JSON.parse(JSON.stringify(dados)) as Conversa, rev: 0 }]));
  const audit: Record<string, unknown>[] = [];
  const contatos = opts.contatos ?? [...store.keys()].map(id => ({ conversa_id: id, contato_externo: '5511900000001' }));
  const db = {
    from(table: string) {
      const filtros: { col: string; op: string; val: unknown }[] = [];
      let cols = '';
      let patch: { dados: Conversa } | undefined;
      const exec = (single: boolean) => {
        if (table === 'atendimento_canal_config') return { error: null, data: { canal_ativo: opts.canal ?? 'ultramsg', agente_ativo: opts.agente ?? true } };
        if (table === 'atendimento_contatos_teste') {
          const ids = filtros.find(f => f.op === 'in')?.val as string[] | undefined;
          return { error: null, data: contatos.filter(c => !ids || ids.includes(c.conversa_id)) };
        }
        if (table === 'office_workspace') return { error: null, data: single ? { dados: opts.workspace ?? defaultState } : [{ owner_id: 'owner-1', dados: opts.workspace ?? defaultState }] };
        if (table === 'casos') {
          const id = filtros.find(f => f.col === 'id' && f.op === 'eq')?.val as string | undefined;
          if (patch && id) {
            const row = store.get(id);
            if (!row) return { error: null, data: [] };
            row.dados = JSON.parse(JSON.stringify(patch.dados)) as Conversa; row.rev++;
            return { error: null, data: [{ id }] };
          }
          if (single && id) { const row = store.get(id); return { error: null, data: row ? { owner_id: row.owner_id, dados: JSON.parse(JSON.stringify(row.dados)) as Conversa, updated_at: String(row.rev) } : null }; }
          if (cols.includes('consulta:')) return { error: null, data: [...store].filter(([, r]) => r.dados.consultaAgendada).map(([id2, r]) => ({ id: id2, consulta: r.dados.consultaAgendada })) };
          const ids = filtros.find(f => f.op === 'in')?.val as string[] | undefined;
          return { error: null, data: [...store].filter(([id2]) => !ids || ids.includes(id2)).map(([id2, r]) => ({ id: id2, owner_id: r.owner_id, dados: JSON.parse(JSON.stringify(r.dados)) as Conversa })) };
        }
        return { error: null, data: null };
      };
      const q = {
        select: (c?: string) => { if (c) cols = c; return q; },
        eq: (col: string, val: unknown) => { filtros.push({ col, op: 'eq', val }); return q; },
        not: (col: string, _op: string, val: unknown) => { filtros.push({ col, op: 'not', val }); return q; },
        gte: (col: string, val: unknown) => { filtros.push({ col, op: 'gte', val }); return q; }, order: () => q, range: () => q, limit: () => q,
        in: (col: string, val: unknown) => { filtros.push({ col, op: 'in', val }); return q; },
        update: (v: { dados: Conversa }) => { patch = v; return q; },
        single: async () => exec(true), maybeSingle: async () => exec(true),
        then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve(exec(false)).then(res, rej),
      };
      return q;
    },
    rpc: async (_nome: string, args: Record<string, unknown>) => { audit.push(args); return { error: null }; },
  };
  return { db: db as unknown as SupabaseClient<Database>, ler: (id = 'c-conf') => store.get(id)?.dados as Conversa, audit, alterar: (id: string, fn: (c: Conversa) => Conversa) => { const r = store.get(id); if (r) r.dados = fn(r.dados); } };
}

beforeEach(() => { mocks.enviar.mockReset(); mocks.enviar.mockResolvedValue({ ok: true, simulado: false, canal: 'ultramsg', idExterno: 'wamid-1' }); });
afterEach(() => { vi.useRealTimers(); });

describe('texto oficial da confirmação de 40 min (D1)', () => {
  it('saudação pelo horário de São Paulo e hora no formato 14h30', () => {
    expect(saudacaoPorHorario(SP('11:59'))).toBe('Bom dia');
    expect(saudacaoPorHorario(SP('12:00'))).toBe('Boa tarde');
    expect(saudacaoPorHorario(SP('17:59'))).toBe('Boa tarde');
    expect(saudacaoPorHorario(SP('18:00'))).toBe('Boa noite');
    expect(mensagemConfirmacaoConsulta(iso('14:30'), SP('13:45'))).toBe('Olá\nBoa tarde ! 😊\n📍Passando para confirmar o seu atendimento hoje às 14h30, ok?!\nEquipe CS Advocacia ⚖️\nLawyers');
    expect(mensagemConfirmacaoConsulta(iso('09:00'), SP('08:15'))).toContain('Bom dia ! 😊');
    expect(mensagemConfirmacaoConsulta(iso('09:00'), SP('08:15'))).toContain('hoje às 9h, ok?!');
    expect(mensagemConfirmacaoConsulta(iso('14:30'), SP('13:45'))).not.toMatch(/\d{4}-\d{2}|:\d{2}:\d{2}/);
  });
  it('mensagem pronta /confirmar usa o mesmo modelo e só preenche com reserva real', () => {
    const r = mergeReplies().find(x => x.atalho === 'confirmar');
    expect(r?.texto).toBe(MODELO_CONFIRMACAO_CONSULTA);
    const reserva = { id: 'evt', inicio: iso('14:30'), fim: iso('15:00') };
    expect(fillCalendarReply(MODELO_CONFIRMACAO_CONSULTA, { reserva }, SP('13:45'))).toBe(mensagemConfirmacaoConsulta(iso('14:30'), SP('13:45')));
    expect(fillCalendarReply(MODELO_CONFIRMACAO_CONSULTA, {}, SP('13:45'))).toContain('{horadaconsulta}');
  });
  it('janela padrão (regra da Dra., 27/11/2026): 40 min antes e mais de 30 min; nunca com 30 min ou menos', () => {
    expect(faseConfirmacao(iso('14:30'), SP('13:49'))).toBe('cedo');
    expect(faseConfirmacao(iso('14:30'), SP('13:50'))).toBe('janela');
    expect(faseConfirmacao(iso('14:30'), SP('13:59'))).toBe('janela');
    expect(faseConfirmacao(iso('14:30'), SP('14:00'))).toBe('perdida');
    expect(faseConfirmacao(iso('14:30'), SP('14:30'))).toBe('passada');
    // Exemplos da Dra.: 10h → 9h20; 14h → 13h20; 16h30 → 15h50.
    expect(faseConfirmacao(iso('10:00'), SP('09:19'))).toBe('cedo');
    expect(faseConfirmacao(iso('10:00'), SP('09:20'))).toBe('janela');
    expect(faseConfirmacao(iso('14:00'), SP('13:20'))).toBe('janela');
    expect(faseConfirmacao(iso('16:30'), SP('15:50'))).toBe('janela');
    expect(faseConfirmacao(iso('16:30'), SP('15:49'))).toBe('cedo');
  });
  it('antecedência configurável (1 h e 40 min)', () => {
    expect(faseConfirmacao(iso('14:30'), SP('13:20'), 60)).toBe('cedo');
    expect(faseConfirmacao(iso('14:30'), SP('13:30'), 60)).toBe('janela');
    expect(faseConfirmacao(iso('14:30'), SP('13:45'), 40)).toBe('cedo');
    expect(faseConfirmacao(iso('14:30'), SP('13:50'), 40)).toBe('janela');
  });
  it('automação exibida como confirmação de presença 40 min antes', () => {
    expect(programmed(conversa(iso('14:30')), defaultAutomations).find(j => j.key === 'consulta')).toMatchObject({ title: 'Confirmação de presença (40 min antes)', when: iso('13:50') });
  });
});

describe('respostas à confirmação', () => {
  it.each(['ok', 'OK!', 'Sim', 'confirmo', 'Confirmado', '👍', '👍🏻', 'estarei aí', 'Ok, obrigada', 'sim, estarei aí 😊', 'Combinado ✅'])('"%s" confirma presença', t => expect(respostaConfirmacao40(t)).toBe('sim'));
  it.each(['não', 'Não vou conseguir', 'vou atrasar uns 10 min', 'preciso remarcar', 'não posso hoje', 'tive um imprevisto'])('"%s" nunca cancela: vai para remarcação', t => expect(respostaConfirmacao40(t)).toBe('nao'));
  it.each(['Qual o link?', 'bom dia', 'ok, mas qual é o link da reunião?', '😢', 'pode me ligar antes?'])('"%s" segue o fluxo normal', t => expect(respostaConfirmacao40(t)).toBeUndefined());
  it('só vale enquanto a confirmação for a última mensagem do escritório', () => {
    const inicio = iso('14:30');
    const c = conversa(inicio, { mensagens: [{ id: 'conf', de: 'escritorio', canal: 'ultramsg', texto: 'x', hora: '', idExterno: 'wamid-1' }] });
    c.agenteAna = { ...c.agenteAna, confirmacao40: { inicio, reservadoEm: iso('13:45'), enviadoEm: iso('13:45'), idExterno: 'wamid-1' } };
    expect(confirmacao40Respondivel(c, 'ultramsg', SP('13:47'))).toBe(true);
    const depois = { ...c, mensagens: [...c.mensagens, { id: 'outra', de: 'escritorio' as const, canal: 'ultramsg', texto: 'Quer mesmo cancelar?', hora: '', idExterno: 'wamid-2' }] };
    expect(confirmacao40Respondivel(depois, 'ultramsg', SP('13:47'))).toBe(false);
    const respondida = registrarRespostaConfirmacao40(c, 'sim', SP('13:47'));
    expect(confirmacao40Respondivel(respondida, 'ultramsg', SP('13:48'))).toBe(false);
  });
  it('"não" vira aviso prioritário e nada é cancelado', () => {
    const inicio = iso('14:30');
    const c = conversa(inicio);
    c.agenteAna = { ...c.agenteAna, confirmacao40: { inicio, enviadoEm: iso('13:45') } };
    const r = registrarRespostaConfirmacao40(c, 'nao', SP('13:47'));
    expect(r.consultaAgendada).toBe(inicio);
    expect(r.agenteAna?.reservaCalendar?.inicio).toBe(inicio);
    expect(r.avisosEquipe?.[0]).toMatchObject({ prioridade: true, tipo: 'confirmacao40' });
    expect(r.agenteAna?.confirmacao40).toMatchObject({ resposta: 'nao' });
  });
});

describe('rotina de confirmação 40 min (camada operacional, regra da Dra. de 27/11/2026)', () => {
  const T082 = 'Olá! 👋🏻\nTudo bem? 😊\n📍 Estamos passando para confirmar a sua consulta.\n📆 Agendada para hoje, quarta-feira, 25/11/2026, às 14h30. ✅\nCaso haja alguma alteração, pedimos a gentileza de avisar com antecedência. 🙏🏻\nEquipe CS Advocacia\ncarolinasantos.com.br';
  it('1. consulta às 14h30: 13h49 não envia; 13h50 envia o texto oficial exato; 13h55 não repete; tarefa "aceita pelo WhatsApp"', async () => {
    const { db, ler, tarefas } = criarDb({ casos: { 'c-conf': conversa(iso('14:30')) } });
    expect(await enviarConfirmacoesConsulta(db, SP('13:49'), undefined, SEM_ESPERA)).toMatchObject({ enviados: 0 });
    expect(mocks.enviar).not.toHaveBeenCalled();
    expect(tarefas()).toHaveLength(0);
    expect(await enviarConfirmacoesConsulta(db, SP('13:50'), undefined, SEM_ESPERA)).toMatchObject({ enviados: 1 });
    expect(mocks.enviar).toHaveBeenCalledOnce();
    expect(mocks.enviar.mock.calls[0]?.[0]).toMatchObject({ conversaId: 'c-conf', motivo: 'confirmacao', contatoEsperado: '5511900000001', operacional: true, automacaoId: `confirmacao_consulta:${iso('14:30')}`, texto: T082 });
    expect(await enviarConfirmacoesConsulta(db, SP('13:55'), undefined, SEM_ESPERA)).toMatchObject({ enviados: 0 });
    expect(mocks.enviar).toHaveBeenCalledOnce();
    const c = ler();
    expect(c.mensagens.at(-1)).toMatchObject({ autor: 'Ana · assistente virtual', canal: 'ultramsg', idExterno: 'wamid-1', status: 'enviada', modeloOficial: { id: 'T08.2', versao: 1 } });
    expect(c.timeline.at(-1)?.evento).toBe('Confirmação de presença enviada pela Anne (40 min antes)');
    expect(c.agenteAna?.confirmacao40).toMatchObject({ inicio: iso('14:30'), enviadoEm: SP('13:50').toISOString(), idExterno: 'wamid-1', modelo: { id: 'T08.2' } });
    expect(tarefas()).toEqual([expect.objectContaining({ status: 'enviada', tentativas: 1, idExterno: 'wamid-1', previstaPara: SP('13:50').toISOString(), validaAte: SP('14:00').toISOString() })]);
    // Privacidade: o registro guarda só os 4 últimos dígitos.
    expect(JSON.stringify(tarefas())).not.toContain('5511900000001');
  });
  it('exemplos da Dra.: 10h → 9h20 ("Bom dia", modelo 02), 14h → 13h20, 16h30 → 15h50', async () => {
    for (const [consulta, envio, modelo] of [['10:00', '09:20', 'T02'], ['14:00', '13:20', 'T08.2'], ['16:30', '15:50', 'T08.2']] as const) {
      mocks.enviar.mockClear();
      const { db } = criarDb({ casos: { 'c-conf': conversa(iso(consulta)) } });
      const minutoAntes = new Date(SP(envio).getTime() - 60000);
      expect(await enviarConfirmacoesConsulta(db, minutoAntes, undefined, SEM_ESPERA)).toMatchObject({ enviados: 0 });
      expect(await enviarConfirmacoesConsulta(db, SP(envio), undefined, SEM_ESPERA)).toMatchObject({ enviados: 1 });
      expect(String(mocks.enviar.mock.calls[0]?.[0].texto)).toContain(modelo === 'T02' ? 'Bom dia' : 'Estamos passando para confirmar');
    }
  });
  it('consulta às 10h: lembrete do dia (01) às 08:00 e a confirmação (02) às 9h20 — a regra antiga dos 90 min não cala mais', async () => {
    const dez = conversa(iso('10:00'));
    dez.agenteAna = { ...dez.agenteAna, telefone: '5511900000001' };
    const { db, ler } = criarDb({ casos: { 'c-conf': dez } });
    expect(await enviarLembretesConsulta(db, SP('08:00'))).toMatchObject({ enviados: 1 });
    expect(mocks.enviar.mock.calls[0]?.[0]).toMatchObject({ motivo: 'lembrete' });
    expect(await enviarConfirmacoesConsulta(db, SP('09:20'), undefined, SEM_ESPERA)).toMatchObject({ enviados: 1 });
    expect(mocks.enviar.mock.calls[1]?.[0].texto).toBe('Olá! Bom dia 😊\nPassando para confirmar o seu atendimento hoje às 10h ✅, ok?\nEquipe CS Advocacia ⚖️');
    const c = ler();
    expect(c.mensagens.map(m => m.modeloOficial?.id)).toEqual(['T01', 'T02']);
    // O modelo 01 não pede SIM/NÃO: nenhum consentimento de cancelamento fica gravado.
    expect(c.agenteAna?.confirmacaoCancelamento).toBeUndefined();
  });
  it('4. execução às 14h05 (25 min) sem envio anterior: nunca sai atrasada; aviso prioritário e auditoria, uma vez', async () => {
    const { db, ler, audit, tarefas } = criarDb({ casos: { 'c-conf': conversa(iso('14:30')) } });
    expect(await enviarConfirmacoesConsulta(db, SP('14:05'), undefined, SEM_ESPERA)).toMatchObject({ enviados: 0, avisos: 1 });
    expect(mocks.enviar).not.toHaveBeenCalled();
    expect(ler().avisosEquipe?.[0]).toMatchObject({ tipo: 'confirmacao40', prioridade: true, texto: 'Confirmação da consulta das 14h30 não saiu até 30 min antes: não será enviada atrasada. Confirmar por telefone.' });
    expect(audit.some(a => a['p_acao'] === 'confirmacaoConsulta' && a['p_status'] === 'erro')).toBe(true);
    expect(tarefas()[0]).toMatchObject({ status: 'perdida', equipeAvisada: true });
    expect(await enviarConfirmacoesConsulta(db, SP('14:10'), undefined, SEM_ESPERA)).toMatchObject({ avisos: 0 });
    expect(ler().avisosEquipe).toHaveLength(1);
    const a = buildAssessor([{ id: 'c-conf', nome: 'Maria', mine: true, pipeline: 0, prazos: [], avisosEquipe: ler().avisosEquipe ?? [] }], '2026-11-25');
    expect(a.tasks.some(t => t.urgent && t.label.includes('não saiu até 30 min antes'))).toBe(true);
  });
  it('5. várias execuções na janela (1 min ou 5 min): uma só mensagem', async () => {
    const { db } = criarDb({ casos: { 'c-conf': conversa(iso('14:30')) } });
    for (const h of ['13:50', '13:51', '13:52', '13:55', '13:59']) await enviarConfirmacoesConsulta(db, SP(h), undefined, SEM_ESPERA);
    expect(mocks.enviar).toHaveBeenCalledOnce();
  });
  it('duas execuções simultâneas (job de 1 min e monitor de 5 min ao mesmo tempo): uma só mensagem', async () => {
    const { db } = criarDb({ casos: { 'c-conf': conversa(iso('14:30')) } });
    await Promise.all([enviarConfirmacoesConsulta(db, SP('13:50'), undefined, SEM_ESPERA), enviarConfirmacoesConsulta(db, SP('13:50'), undefined, SEM_ESPERA), enviarConfirmacoesConsulta(db, SP('13:50'), undefined, SEM_ESPERA)]);
    expect(mocks.enviar).toHaveBeenCalledOnce();
  });
  it('6. equipe atendendo (controle humano, secretaria desligada): a confirmação sai assim mesmo', async () => {
    const c = conversa(iso('14:30'));
    c.agenteAna = { ...c.agenteAna, humano: true, controleHumanoEm: SP('13:45').toISOString() };
    const { db } = criarDb({ casos: { 'c-conf': c }, workspace: { ...defaultState, secretaria: { ativa: false } } as OfficeState });
    expect(await enviarConfirmacoesConsulta(db, SP('13:50'), undefined, SEM_ESPERA)).toMatchObject({ enviados: 1, avisos: 0 });
  });
  it('6a. IA da Anne pausada (chave do Claude recusada): a confirmação oficial sai', async () => {
    const pausada = criarDb({ casos: { 'c-conf': conversa(iso('14:30')) }, workspace: { ...defaultState, anaPausa: { ativa: true, motivo: 'teste', desde: SP('13:00').toISOString() } } });
    expect(await enviarConfirmacoesConsulta(pausada.db, SP('13:50'), undefined, SEM_ESPERA)).toMatchObject({ enviados: 1, avisos: 0 });
  });
  it('6b. Anne pausada só nesta conversa (modo Desligada, pausa da conversa): a confirmação sai', async () => {
    const pausadaConversa = criarDb({ casos: { 'c-conf': conversa(iso('14:30'), { modoIA: 'Desligada' }) } });
    pausadaConversa.alterar('c-conf', x => ({ ...x, agenteAna: { ...x.agenteAna, pausa: true } }));
    expect(await enviarConfirmacoesConsulta(pausadaConversa.db, SP('13:50'), undefined, SEM_ESPERA)).toMatchObject({ enviados: 1 });
  });
  it('6b2. Anne pausada pelo botão geral (decisão da Dra. de 07/12/2026): não envia; aviso com texto pronto; não sai depois da retomada', async () => {
    const opts = { casos: { 'c-conf': conversa(iso('14:30')) }, agente: false };
    const { db, ler, tarefas, audit } = criarDb(opts);
    expect(await enviarConfirmacoesConsulta(db, SP('13:50'), undefined, SEM_ESPERA)).toMatchObject({ enviados: 0, avisos: 1 });
    expect(mocks.enviar).not.toHaveBeenCalled();
    expect(tarefas()[0]).toMatchObject({ status: 'bloqueada', motivo: 'anne_pausada' });
    const aviso = ler().avisosEquipe?.[0];
    expect(aviso).toMatchObject({ tipo: 'confirmacao40', prioridade: true, textoPronto: textoConfirmacao40(iso('14:30'), SP('13:50')).texto });
    expect(aviso?.texto).toContain('Anne pausada, confirmação não enviada (não sai depois da retomada)');
    expect(audit).toEqual([expect.objectContaining({ p_acao: 'confirmacaoConsulta', p_status: 'bloqueado' })]);
    // Ainda pausada: nada se repete.
    expect(await enviarConfirmacoesConsulta(db, SP('13:52'), undefined, SEM_ESPERA)).toMatchObject({ enviados: 0, avisos: 0 });
    // Retomada dentro da janela: a equipe pode já ter confirmado à mão, então a confirmação barrada não sai.
    opts.agente = true;
    const depois = await enviarConfirmacoesConsulta(db, SP('13:55'), undefined, SEM_ESPERA);
    expect(depois).toMatchObject({ enviados: 0, avisos: 0, motivos: { 'barrada pela pausa da Anne': 1 } });
    // Nem vira "perdida" com um segundo registro quando passa o prazo.
    expect(await enviarConfirmacoesConsulta(db, SP('14:01'), undefined, SEM_ESPERA)).toMatchObject({ enviados: 0, avisos: 0 });
    expect(mocks.enviar).not.toHaveBeenCalled();
    expect(tarefas()[0]).toMatchObject({ status: 'bloqueada', motivo: 'anne_pausada' });
    expect(ler().avisosEquipe).toHaveLength(1);
    expect(audit).toHaveLength(1);
  });
  it('6b3. pausa antes do horário da confirmação e retomada antes dele: a confirmação sai normalmente', async () => {
    const opts = { casos: { 'c-conf': conversa(iso('14:30')) }, agente: false };
    const { db } = criarDb(opts);
    expect(await enviarConfirmacoesConsulta(db, SP('13:40'), undefined, SEM_ESPERA)).toMatchObject({ enviados: 0, avisos: 0 });
    opts.agente = true;
    expect(await enviarConfirmacoesConsulta(db, SP('13:50'), undefined, SEM_ESPERA)).toMatchObject({ enviados: 1 });
  });
  it('6b4. pausa clicada no instante do envio (porta central barra): tarefa barrada pela pausa, aviso com texto pronto, sem nova tentativa', async () => {
    mocks.enviar.mockRejectedValueOnce(Object.assign(new Error('Anne pausada; nada foi enviado.'), { code: 'ana_envio_bloqueado' }));
    const { db, ler, tarefas } = criarDb({ casos: { 'c-conf': conversa(iso('14:30')) } });
    expect(await enviarConfirmacoesConsulta(db, SP('13:50'), undefined, SEM_ESPERA)).toMatchObject({ enviados: 0, falhas: 0, avisos: 1 });
    expect(tarefas()[0]).toMatchObject({ status: 'bloqueada', motivo: 'anne_pausada' });
    expect(ler().avisosEquipe?.[0]).toMatchObject({ textoPronto: textoConfirmacao40(iso('14:30'), SP('13:50')).texto });
    // Retomada logo depois: a confirmação barrada não é enviada.
    expect(await enviarConfirmacoesConsulta(db, SP('13:51'), undefined, SEM_ESPERA)).toMatchObject({ enviados: 0 });
    expect(mocks.enviar).toHaveBeenCalledOnce();
  });
  it('6b5. consulta cancelada com a confirmação barrada pela pausa: o cancelamento continua registrado', async () => {
    const opts = { casos: { 'c-conf': conversa(iso('14:30')) }, agente: false };
    const { db, tarefas, alterar } = criarDb(opts);
    await enviarConfirmacoesConsulta(db, SP('13:50'), undefined, SEM_ESPERA);
    alterar('c-conf', x => ({ ...x, agenteAna: { ...x.agenteAna, situacaoConsulta: { estado: 'cancelada', inicio: iso('14:30'), em: iso('13:51'), por: 'equipe' } } }));
    expect(await enviarConfirmacoesConsulta(db, SP('13:52'), undefined, SEM_ESPERA)).toMatchObject({ cancelados: 1 });
    expect(tarefas()[0]).toMatchObject({ status: 'cancelada' });
  });
  it('6c. bloqueios específicos de envio: automação desligada pelo escritório, instrução suspendendo e modo de teste não enviam', async () => {
    const semAutomacao = criarDb({ casos: { 'c-conf': conversa(iso('14:30')) }, workspace: { ...defaultState, automations: { ...defaultAutomations, lembreteConsulta: false } } });
    expect(await enviarConfirmacoesConsulta(semAutomacao.db, SP('13:50'), undefined, SEM_ESPERA)).toMatchObject({ enviados: 0, cancelados: 1 });
    expect(semAutomacao.tarefas()[0]).toMatchObject({ status: 'cancelada', motivo: 'confirmação desligada nas automações do escritório' });
    const teste = criarDb({ casos: { 'c-conf': conversa(iso('14:30')) }, workspace: { ...defaultState, secretaria: { ativa: true, testeAutomacoes: { ativo: true, numero: '5511988887777' } } } as OfficeState });
    expect(await enviarConfirmacoesConsulta(teste.db, SP('13:50'), undefined, SEM_ESPERA)).toMatchObject({ enviados: 0 });
    expect(mocks.enviar).not.toHaveBeenCalled();
  });
  it('6d. conversa colocada pela equipe no modo Bloqueado ("nenhuma automação"): não envia; aviso com texto pronto', async () => {
    const c = conversa(iso('14:30'));
    c.agenteAna = { ...c.agenteAna, secretaria: { modo: { modo: 'bloqueado', definidoEm: SP('09:00').toISOString(), definidoPor: 'equipe' } } };
    const { db, ler, tarefas } = criarDb({ casos: { 'c-conf': c } });
    expect(await enviarConfirmacoesConsulta(db, SP('13:50'), undefined, SEM_ESPERA)).toMatchObject({ enviados: 0, avisos: 1 });
    expect(ler().avisosEquipe?.[0]?.textoPronto).toBe(textoConfirmacao40(iso('14:30'), SP('13:50')).texto);
    expect(tarefas()[0]).toMatchObject({ status: 'bloqueada', motivo: 'bloqueio_equipe' });
  });
  it('sem recibo da agenda ou sem contato liberado e vinculado: não envia e avisa a equipe', async () => {
    const semRecibo = conversa(iso('14:30'));
    semRecibo.agenteAna = {};
    const a = criarDb({ casos: { 'c-conf': semRecibo } });
    await enviarConfirmacoesConsulta(a.db, SP('13:50'), undefined, SEM_ESPERA);
    expect(a.ler().avisosEquipe?.[0]?.texto).toContain('sem recibo da agenda oficial');
    const b = criarDb({ casos: { 'c-conf': conversa(iso('14:30')) }, contatos: [] });
    await enviarConfirmacoesConsulta(b.db, SP('13:50'), undefined, SEM_ESPERA);
    expect(b.ler().avisosEquipe?.[0]?.texto).toContain('sem contato de WhatsApp');
    expect(mocks.enviar).not.toHaveBeenCalled();
  });
  it('contato vinculado depois do aviso, ainda dentro do prazo: a tarefa reabre e a confirmação sai uma vez', async () => {
    // Telefone da conversa = número do WhatsApp (como na produção): a chave da tarefa é a mesma antes e depois do vínculo.
    const b = criarDb({ casos: { 'c-conf': conversa(iso('14:30'), { telefone: '5511900000001' }) }, contatos: [] });
    await enviarConfirmacoesConsulta(b.db, SP('13:50'), undefined, SEM_ESPERA);
    expect(b.tarefas()[0]).toMatchObject({ status: 'bloqueada' });
    const c = criarDbBase({ casos: { 'c-conf': conversa(iso('14:30')) } });
    // Mesmo banco de tarefas, agora com o contato liberado.
    const comContato = comMonitoramento(c.db, [...b.linhas.values()]);
    c.alterar('c-conf', () => b.ler());
    expect(await enviarConfirmacoesConsulta(comContato.db, SP('13:53'), undefined, SEM_ESPERA)).toMatchObject({ enviados: 1 });
    expect(comContato.tarefa<TarefaOperacional>('tarefa:confirmacao:')[0]).toMatchObject({ status: 'enviada' });
  });
  it('9. remarcação depois do envio: nova confirmação no novo horário (16h → 15h20)', async () => {
    const { db, alterar } = criarDb({ casos: { 'c-conf': conversa(iso('14:30')) } });
    await enviarConfirmacoesConsulta(db, SP('13:50'), undefined, SEM_ESPERA);
    alterar('c-conf', c => ({ ...c, consultaAgendada: iso('16:00'), agenteAna: { ...c.agenteAna, reservaCalendar: { id: 'evt-2', inicio: iso('16:00'), fim: iso('16:30') } } }));
    await enviarConfirmacoesConsulta(db, SP('15:20'), undefined, SEM_ESPERA);
    expect(mocks.enviar).toHaveBeenCalledTimes(2);
    expect(mocks.enviar.mock.calls[1]?.[0].texto).toContain('Agendada para hoje, quarta-feira, 25/11/2026, às 16h. ✅');
  });
  it('9b. remarcada com nova tentativa pendente do horário antigo: a manutenção cancela a tarefa antiga', async () => {
    mocks.enviar.mockRejectedValueOnce(falhaProvedor('UltraMsg recusou o envio (HTTP 503).'));
    const { db, alterar, tarefas } = criarDb({ casos: { 'c-conf': conversa(iso('14:30')) } });
    await enviarConfirmacoesConsulta(db, SP('13:50'), undefined, SEM_ESPERA);
    expect(tarefas()[0]).toMatchObject({ status: 'retentando' });
    alterar('c-conf', c => ({ ...c, consultaAgendada: iso('17:00'), agenteAna: { ...c.agenteAna, reservaCalendar: { id: 'evt-3', inicio: iso('17:00'), fim: iso('17:30') } } }));
    expect(await manterTarefasConfirmacao(db, SP('13:52'), SEM_ESPERA)).toMatchObject({ canceladas: 1 });
    expect(tarefas()[0]).toMatchObject({ status: 'cancelada', motivo: 'consulta remarcada ou desmarcada' });
    await enviarConfirmacoesConsulta(db, SP('13:53'), undefined, SEM_ESPERA);
    expect(mocks.enviar).toHaveBeenCalledOnce();
  });
  it('10. consulta cancelada ou registrada como cancelada: nada sai', async () => {
    const { db } = criarDb({ casos: { 'c-conf': conversa(undefined) } });
    expect(await enviarConfirmacoesConsulta(db, SP('13:50'), undefined, SEM_ESPERA)).toMatchObject({ enviados: 0, avisos: 0 });
    const c = conversa(iso('14:30'));
    c.agenteAna = { ...c.agenteAna, situacaoConsulta: { inicio: iso('14:30'), estado: 'cancelada', em: SP('11:00').toISOString(), por: 'Equipe' } };
    const cancelada = criarDb({ casos: { 'c-conf': c } });
    expect(await enviarConfirmacoesConsulta(cancelada.db, SP('13:50'), undefined, SEM_ESPERA)).toMatchObject({ enviados: 0, cancelados: 1 });
    expect(mocks.enviar).not.toHaveBeenCalled();
  });
  it('12a. falha temporária do UltraMsg: nova tentativa com intervalo progressivo, uma mensagem só ao final', async () => {
    mocks.enviar.mockRejectedValueOnce(falhaProvedor('UltraMsg recusou o envio (HTTP 500).'));
    const { db, tarefas, ler } = criarDb({ casos: { 'c-conf': conversa(iso('14:30')) } });
    expect(await enviarConfirmacoesConsulta(db, SP('13:50'), undefined, SEM_ESPERA)).toMatchObject({ enviados: 0, falhas: 1 });
    expect(tarefas()[0]).toMatchObject({ status: 'retentando', tentativas: 1, tipoFalha: 'temporaria', proximaTentativaEm: new Date(SP('13:50').getTime() + 60000).toISOString() });
    expect(ler().mensagens).toHaveLength(0);
    await enviarConfirmacoesConsulta(db, new Date(SP('13:50').getTime() + 30000), undefined, SEM_ESPERA); // antes do intervalo
    expect(mocks.enviar).toHaveBeenCalledOnce();
    expect(await enviarConfirmacoesConsulta(db, SP('13:51'), undefined, SEM_ESPERA)).toMatchObject({ enviados: 1 });
    expect(mocks.enviar).toHaveBeenCalledTimes(2);
    expect(tarefas()[0]).toMatchObject({ status: 'enviada', tentativas: 2 });
    expect(ler().mensagens).toHaveLength(1);
  });
  it('12b. sem resposta do provedor (pode ter saído): "incerta", conferida antes de qualquer nova tentativa; sem certeza, não reenvia', async () => {
    mocks.enviar.mockRejectedValueOnce(falhaProvedor('Falha de comunicação com o UltraMsg.', true));
    const { db, tarefas } = criarDb({ casos: { 'c-conf': conversa(iso('14:30')) } });
    expect(await enviarConfirmacoesConsulta(db, SP('13:50'), undefined, SEM_ESPERA)).toMatchObject({ incertos: 1 });
    expect(tarefas()[0]).toMatchObject({ status: 'incerta', tipoFalha: 'ambigua' });
    const conferir = vi.fn(async () => ({ estado: 'indeterminado' as const, motivo: 'lista indisponível' }));
    await enviarConfirmacoesConsulta(db, SP('13:52'), undefined, { ...SEM_ESPERA, conferir });
    expect(conferir).toHaveBeenCalledOnce();
    expect(mocks.enviar).toHaveBeenCalledOnce();
    // Encontrada na lista do UltraMsg: vira enviada sem reenvio.
    await enviarConfirmacoesConsulta(db, SP('13:54'), undefined, { ...SEM_ESPERA, conferir: async () => ({ estado: 'encontrada' as const, idExterno: 'uid-9' }) });
    expect(tarefas()[0]).toMatchObject({ status: 'enviada', idExterno: 'uid-9' });
    expect(mocks.enviar).toHaveBeenCalledOnce();
  });
  it('12c. incerta e o provedor confirma que não saiu: uma nova tentativa (nunca às cegas)', async () => {
    mocks.enviar.mockRejectedValueOnce(falhaProvedor('Falha de comunicação com o UltraMsg.', true));
    const { db, tarefas } = criarDb({ casos: { 'c-conf': conversa(iso('14:30')) } });
    await enviarConfirmacoesConsulta(db, SP('13:50'), undefined, SEM_ESPERA);
    await enviarConfirmacoesConsulta(db, SP('13:51'), undefined, { ...SEM_ESPERA, conferir: async () => ({ estado: 'ausente' as const }) });
    expect(tarefas()[0]).toMatchObject({ status: 'retentando' });
    await enviarConfirmacoesConsulta(db, SP('13:52'), undefined, SEM_ESPERA);
    expect(mocks.enviar).toHaveBeenCalledTimes(2);
    expect(tarefas()[0]).toMatchObject({ status: 'enviada', tentativas: 2 });
  });
  it('12d. falha definitiva (número não autorizado): sem nova tentativa; aviso à equipe e auditoria', async () => {
    mocks.enviar.mockRejectedValue(new Error('Número não autorizado nesta fase de produção.'));
    const { db, tarefas, ler, audit } = criarDb({ casos: { 'c-conf': conversa(iso('14:30')) } });
    expect(await enviarConfirmacoesConsulta(db, SP('13:50'), undefined, SEM_ESPERA)).toMatchObject({ falhas: 1 });
    await enviarConfirmacoesConsulta(db, SP('13:55'), undefined, SEM_ESPERA);
    expect(mocks.enviar).toHaveBeenCalledOnce();
    expect(tarefas()[0]).toMatchObject({ status: 'falhou', tipoFalha: 'permanente' });
    expect(ler().avisosEquipe?.[0]?.texto).toContain('não foi enviada pelo WhatsApp');
    expect(audit.some(a => a['p_acao'] === 'confirmacaoConsulta' && a['p_status'] === 'erro')).toBe(true);
  });
  it('reinício no meio do envio: tarefa "processando" vencida com eco do webhook vira enviada sem reenvio', async () => {
    const c = conversa(iso('14:30'));
    const { db, alterar, tarefas, linhas } = criarDb({ casos: { 'c-conf': c } });
    // Primeira execução reservou e caiu (simulado: a chamada nunca volta, a tarefa fica "processando").
    mocks.enviar.mockImplementationOnce(() => new Promise(() => undefined));
    void enviarConfirmacoesConsulta(db, SP('13:50'), undefined, SEM_ESPERA);
    await new Promise(r => setTimeout(r, 20));
    expect(tarefas()[0]).toMatchObject({ status: 'processando' });
    // O eco do próprio envio chegou pelo webhook.
    alterar('c-conf', x => ({ ...x, agenteAna: { ...x.agenteAna, confirmacao40: { ...x.agenteAna!.confirmacao40!, ecoEm: SP('13:50').toISOString(), idWhatsApp: 'wa-eco' } } }));
    expect(linhas.size).toBeGreaterThan(0);
    await enviarConfirmacoesConsulta(db, SP('13:53'), undefined, SEM_ESPERA);
    expect(tarefas()[0]).toMatchObject({ status: 'enviada', idExterno: 'wa-eco' });
    expect(mocks.enviar).toHaveBeenCalledOnce();
  });
  it('mesma consulta em duas conversas do mesmo telefone (ProJuris + Google/duplicada): uma confirmação só', async () => {
    const a = conversa(iso('14:30'));
    const b = { ...conversa(iso('14:30')), id: 'c-dup' };
    const { db } = criarDb({ casos: { 'c-conf': a, 'c-dup': b }, contatos: [{ conversa_id: 'c-conf', contato_externo: '5511900000001' }, { conversa_id: 'c-dup', contato_externo: '5511900000001' }] });
    await enviarConfirmacoesConsulta(db, SP('13:50'), undefined, SEM_ESPERA);
    await enviarConfirmacoesConsulta(db, SP('13:51'), undefined, SEM_ESPERA);
    expect(mocks.enviar).toHaveBeenCalledOnce();
  });
  it('várias consultas no mesmo horário: cada cliente recebe a sua, com intervalo entre os envios', async () => {
    const casos = Object.fromEntries(['a', 'b', 'c'].map(id => [id, { ...conversa(iso('14:30')), id, telefone: `551190000000${id === 'a' ? 1 : id === 'b' ? 2 : 3}` }]));
    const contatos = ['a', 'b', 'c'].map((id, i) => ({ conversa_id: id, contato_externo: `551190000000${i + 1}` }));
    const esperar = vi.fn(async () => undefined);
    const { db } = criarDb({ casos, contatos });
    expect(await enviarConfirmacoesConsulta(db, SP('13:50'), undefined, { ...SEM_ESPERA, esperar })).toMatchObject({ enviados: 3 });
    expect(mocks.enviar.mock.calls.map(c => (c[0] as { contatoEsperado: string }).contatoEsperado)).toEqual(['5511900000001', '5511900000002', '5511900000003']);
    expect(esperar).toHaveBeenCalledTimes(2);
  });
  it('WhatsApp desligado no Manager: nada sai; equipe avisada', async () => {
    const { db, ler } = criarDb({ casos: { 'c-conf': conversa(iso('14:30')) }, canal: 'desligado' });
    expect(await enviarConfirmacoesConsulta(db, SP('13:50'), undefined, SEM_ESPERA)).toMatchObject({ enviados: 0, avisos: 1 });
    expect(ler().avisosEquipe?.[0]?.texto).toContain('WhatsApp desligado no Manager');
    expect(mocks.enviar).not.toHaveBeenCalled();
  });
  it('recibo de entrega do WhatsApp: a manutenção marca "entregue" só com o recibo gravado na mensagem', async () => {
    const { db, alterar, tarefas } = criarDb({ casos: { 'c-conf': conversa(iso('14:30')) } });
    await enviarConfirmacoesConsulta(db, SP('13:50'), undefined, SEM_ESPERA);
    expect(await manterTarefasConfirmacao(db, SP('13:51'), SEM_ESPERA)).toMatchObject({ entregues: 0 });
    alterar('c-conf', x => ({ ...x, mensagens: x.mensagens.map(m => m.idExterno === 'wamid-1' ? { ...m, status: 'entregue' as const } : m) }));
    expect(await manterTarefasConfirmacao(db, SP('13:52'), SEM_ESPERA)).toMatchObject({ entregues: 1 });
    expect(tarefas()[0]).toMatchObject({ status: 'entregue' });
  });
  it('decisão pura: consulta de outro dia é ignorada', () => {
    expect(decidirConfirmacao40({ consultaAgendada: iso('14:30', '2026-11-26'), reservaInicio: iso('14:30', '2026-11-26'), modo: 'Automática', automacaoLigada: true, contatoLiberado: true }, SP('13:45')).tipo).toBe('ignorar');
  });
});
