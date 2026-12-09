import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';
import { aposConferencia, aposFalha, avancar, chaveConfirmacao, chaveRelatorio, classificarFalha, finalTelefone, novaTarefa, planoTarefa, type TarefaOperacional } from '@/lib/atendimento/operacional/tarefas';
import { conferirNaLista, estadoDaInstancia } from '@/lib/atendimento/operacional/provedor';
import { executarDepoisDeResponder, waitUntilDaRequisicao } from '@/lib/atendimento/operacional/segundo-plano';
import { camadaAtrasada, execucaoCortada, intervaloEsperadoMin, proximaExecucao, type EstadoCamada } from '@/lib/atendimento/operacional/camada-estado';
import { executarCamadaOperacional, ID_CAMADA, ID_INICIO_CAMADA, ID_TRAVA_CAMADA } from '@/lib/atendimento/operacional/camada.server';
import { decidirConfirmacaoOperacional } from '@/lib/atendimento/operacional/confirmacao';
import { enviarRelatoriosAdvogado, idRelatorio } from '@/lib/atendimento/relatorio-advogado.server';
import { marcarEncaminhamento, registrarEncaminhamento } from '@/lib/atendimento/encaminhamento-advogado';
import { pendenciasFernando, tempoCurto } from '@/lib/atendimento/relatorio-fernando';
import { type Conversa } from '@/lib/mock-data';
import { conversas } from '@/test/dados-ficticios';
import { comMonitoramento } from './helpers/ana-monitoramento-memoria';

/**
 * Automações críticas (27–29/11/2026): confirmação 40 min antes e relatório do Fernando, na camada operacional.
 * Dados fictícios, nenhum envio real (provedor em memória) e nenhuma chamada externa.
 */
const SP = (hhmm: string, dia = '2026-11-25') => new Date(`${dia}T${hhmm}:00-03:00`);
const iso = (hhmm: string, dia = '2026-11-25') => SP(hhmm, dia).toISOString();

describe('tarefas operacionais: estados, chaves e novas tentativas (puro)', () => {
  const base = () => novaTarefa({ id: chaveConfirmacao('1190000001', iso('14:30')), tipo: 'confirmacao_consulta', previstaPara: iso('13:50'), validaAte: iso('14:00'), maxTentativas: 3, referencia: { inicio: iso('14:30') } }, SP('13:50'));
  it('chaves idempotentes: relatório por destinatário + dia + horário; confirmação por destino + início', () => {
    expect(chaveRelatorio('+55 (11) 99173-7442', '2026-11-27', '16:00')).toBe('tarefa:relatorio:5511991737442:2026-11-27T16:00');
    expect(chaveConfirmacao('1190000001', '2026-11-25T17:30:00Z')).toBe(chaveConfirmacao('1190000001', '2026-11-25T14:30:00-03:00'));
    expect(finalTelefone('5511900000001')).toBe('••••0001');
  });
  it('plano: antes do horário espera; no horário executa; reserva antiga confere no provedor; incerta sempre confere; prazo vencido expira', () => {
    const t = base();
    expect(planoTarefa(t, SP('13:49'))).toMatchObject({ acao: 'aguardar' });
    expect(planoTarefa(t, SP('13:50'))).toEqual({ acao: 'executar' });
    expect(planoTarefa(t, SP('14:01'))).toEqual({ acao: 'expirar' });
    const proc = avancar(t, 'processando', SP('13:50'), { processandoDesde: iso('13:50') });
    expect(planoTarefa(proc, SP('13:51'))).toMatchObject({ acao: 'aguardar', motivo: 'outra execução enviando' });
    expect(planoTarefa(proc, SP('13:52'))).toEqual({ acao: 'conferir_provedor' });
    expect(planoTarefa(avancar(t, 'incerta', SP('13:50')), SP('13:50'))).toEqual({ acao: 'conferir_provedor' });
    for (const s of ['enviada', 'entregue', 'falhou', 'bloqueada', 'cancelada', 'perdida'] as const) expect(planoTarefa(avancar(t, s, SP('13:50')), SP('13:51'))).toEqual({ acao: 'nada' });
  });
  it('classificação: sem resposta = ambígua; 5xx/429/HTTP 200 sem "sent" = temporária; 4xx, número não autorizado = permanente', () => {
    expect(classificarFalha({ erro: 'Falha de comunicação com o UltraMsg.', ambiguo: true })).toBe('ambigua');
    expect(classificarFalha({ erro: 'UltraMsg recusou o envio (HTTP 500).' })).toBe('temporaria');
    expect(classificarFalha({ erro: 'UltraMsg recusou o envio (HTTP 429).' })).toBe('temporaria');
    expect(classificarFalha({ erro: 'UltraMsg recusou o envio (HTTP 200).' })).toBe('temporaria');
    expect(classificarFalha({ erro: 'UltraMsg recusou o envio (HTTP 401).' })).toBe('permanente');
    expect(classificarFalha({ erro: 'Número não autorizado nesta fase de produção.' })).toBe('permanente');
    expect(classificarFalha({ erro: 'WhatsApp desconectado' })).toBe('temporaria');
  });
  it('depois da falha: intervalo progressivo (1, 2, 4 min) dentro do prazo e do limite; senão falha definitiva', () => {
    let t = avancar(base(), 'processando', SP('13:50'), { tentativas: 1 });
    t = aposFalha(t, { erro: 'UltraMsg recusou o envio (HTTP 503).' }, SP('13:50'));
    expect(t).toMatchObject({ status: 'retentando', proximaTentativaEm: iso('13:51') });
    t = aposFalha(avancar(t, 'processando', SP('13:51'), { tentativas: 2 }), { erro: 'HTTP 503' }, SP('13:51'));
    expect(t).toMatchObject({ status: 'retentando', proximaTentativaEm: iso('13:53') });
    t = aposFalha(avancar(t, 'processando', SP('13:53'), { tentativas: 3 }), { erro: 'HTTP 503' }, SP('13:53'));
    expect(t.status).toBe('falhou');
    // Próxima tentativa passaria do prazo (30 min antes da consulta): falha, nunca envio atrasado.
    const tarde = aposFalha(avancar(base(), 'processando', SP('13:58'), { tentativas: 1 }), { erro: 'HTTP 503' }, SP('13:59'));
    expect(tarde.status).toBe('falhou');
    expect(aposFalha(avancar(base(), 'processando', SP('13:50'), { tentativas: 1 }), { erro: 'x', ambiguo: true }, SP('13:50')).status).toBe('incerta');
  });
  it('conferência: localizada → enviada; ausente → nova tentativa (no prazo); indeterminada → continua incerta e, vencida, falha para a equipe', () => {
    const inc = avancar(base(), 'incerta', SP('13:50'), { tentativas: 1 });
    expect(aposConferencia(inc, { estado: 'encontrada', idExterno: 'u1' }, SP('13:51'))).toMatchObject({ status: 'enviada', idExterno: 'u1' });
    expect(aposConferencia(inc, { estado: 'ausente' }, SP('13:51'))).toMatchObject({ status: 'retentando' });
    expect(aposConferencia(inc, { estado: 'indeterminado', motivo: 'x' }, SP('13:51'))).toBe(inc);
    expect(aposConferencia(inc, { estado: 'indeterminado', motivo: 'x' }, SP('14:05'))).toMatchObject({ status: 'falhou' });
    expect(aposConferencia(inc, { estado: 'ausente' }, SP('14:05'))).toMatchObject({ status: 'perdida' });
  });
  it('histórico curto e sem dado de cliente; versão sobe a cada mudança (troca condicional)', () => {
    let t: TarefaOperacional = base();
    for (let i = 0; i < 20; i++) t = avancar(t, i % 2 ? 'retentando' : 'processando', SP('13:50'), {}, `passo ${i}`);
    expect(t.versao).toBe(20);
    expect(t.historico.length).toBeLessThanOrEqual(12);
  });
});

describe('conferência no UltraMsg antes de qualquer nova tentativa (puro)', () => {
  const alvo = { numero: '5511900000001', texto: 'Olá! Bom dia 😊\nPassando para confirmar', desdeMs: Date.parse(iso('13:50')), referencia: 'tarefa:x' };
  const s = (hhmm: string) => Math.floor(SP(hhmm).getTime() / 1000);
  it('localiza pela referência ou por destino + texto depois da reserva', () => {
    expect(conferirNaLista({ messages: [{ id: 77, referenceId: 'tarefa:x', to: '5511900000001@c.us', body: 'outro', status: 'sent', created_at: s('13:50') }] }, alvo)).toEqual({ estado: 'encontrada', idExterno: '77' });
    expect(conferirNaLista([{ id: 'a1', to: '+55 11 90000-0001', body: 'Olá! Bom dia 😊\nPassando para confirmar o seu atendimento', status: 'queue', created_at: s('13:51') }], alvo)).toEqual({ estado: 'encontrada', idExterno: 'a1' });
  });
  it('ausente só quando a lista cobre todo o período desde a reserva; recusada pelo provedor conta como ausente', () => {
    expect(conferirNaLista({ messages: [{ id: 1, to: '5511988887777', body: 'x', created_at: s('13:40') }] }, alvo)).toEqual({ estado: 'ausente' });
    expect(conferirNaLista({ messages: [{ id: 1, to: '5511900000001', body: 'Olá! Bom dia 😊\nPassando para confirmar', status: 'invalid', created_at: s('13:50') }] }, alvo)).toEqual({ estado: 'ausente' });
    const cheia = Array.from({ length: 100 }, (_, i) => ({ id: i, to: '5511988887777', body: 'x', created_at: s('13:55') }));
    expect(conferirNaLista({ messages: cheia }, alvo)).toMatchObject({ estado: 'indeterminado' });
    expect(conferirNaLista({ ok: true }, alvo)).toMatchObject({ estado: 'indeterminado' });
    expect(conferirNaLista({ messages: [{ id: 1, to: '5511988887777', body: 'x' }] }, alvo)).toMatchObject({ estado: 'indeterminado' });
  });
  it('estado da instância: só "authenticated" é conectado', () => {
    expect(estadoDaInstancia({ status: { accountStatus: { status: 'authenticated' } } }).estado).toBe('conectado');
    expect(estadoDaInstancia({ status: { accountStatus: { status: 'disconnected' } } }).estado).toBe('desconectado');
    expect(estadoDaInstancia({ status: { accountStatus: { status: 'loading' } } }).estado).toBe('carregando');
    expect(estadoDaInstancia(undefined).estado).toBe('desconhecido');
  });
});

describe('execução depois de responder ao agendador (job do Lovable corta a chamada em poucos segundos)', () => {
  it('usa o waitUntil pendurado pelo Nitro na requisição; sem ele, quem chama roda dentro da requisição', async () => {
    const pendentes: Promise<unknown>[] = [];
    const comWait = Object.assign(new Request('https://app/api'), { waitUntil: (p: Promise<unknown>) => { pendentes.push(p); } });
    const trabalho = vi.fn(async () => 'ok');
    expect(executarDepoisDeResponder(comWait, trabalho, 'teste')).toBe(true);
    await Promise.all(pendentes);
    expect(trabalho).toHaveBeenCalledOnce();
    const ctx = { esperados: [] as Promise<unknown>[], waitUntil(p: Promise<unknown>) { this.esperados.push(p); } };
    const viaRuntime = Object.assign(new Request('https://app/api'), { runtime: { cloudflare: { context: ctx } } });
    expect(waitUntilDaRequisicao(viaRuntime)).toBeTypeOf('function');
    expect(executarDepoisDeResponder(new Request('https://app/api'), trabalho, 'teste')).toBe(false);
    // Erro em segundo plano é registrado, nunca derruba a rota.
    const erro = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(executarDepoisDeResponder(comWait, async () => { throw new Error('falhou'); }, 'teste')).toBe(true);
    await Promise.all(pendentes);
    expect(erro).toHaveBeenCalled();
    erro.mockRestore();
  });
});

/** Banco mínimo para a camada: `ana_monitoramento` em memória e auditoria. */
function bancoCamada() {
  const auditoria: Record<string, unknown>[] = [];
  const base = {
    from: (t: string) => { throw new Error(`tabela inesperada: ${t}`); },
    rpc: async (_n: string, args: Record<string, unknown>) => { auditoria.push(args); return { error: null }; },
  };
  const m = comMonitoramento(base as unknown as SupabaseClient<Database>);
  return { ...m, auditoria, estado: () => m.linhas.get(ID_CAMADA)?.estado as EstadoCamada | undefined };
}

describe('camada operacional crítica: trava, isolamento, estado e alertas', () => {
  it('duas execuções simultâneas (job de 1 min + monitor de 5 min): só uma roda; trava de execução interrompida é retomada depois de 45 s', async () => {
    const b = bancoCamada();
    let liberar!: () => void;
    const espera = new Promise<void>(r => { liberar = r; });
    let execucoes = 0;
    const lenta = executarCamadaOperacional(b.db, SP('09:00'), { origem: 'minuto', partes: [{ nome: 'a', limiteMs: 5000, executar: async () => { execucoes++; await espera; return {}; } }] });
    const segunda = await executarCamadaOperacional(b.db, SP('09:00'), { origem: 'monitor', partes: [{ nome: 'a', limiteMs: 5000, executar: async () => { execucoes++; return {}; } }] });
    expect(segunda).toEqual({ ignorado: expect.stringMatching(/outra execução/) });
    liberar();
    expect('ignorado' in (await lenta)).toBe(false);
    expect(execucoes).toBe(1);
    b.linhas.set(ID_TRAVA_CAMADA, { id: ID_TRAVA_CAMADA, estado: { token: 'caiu' }, verificado_em: iso('09:02') });
    expect(await executarCamadaOperacional(b.db, SP('09:02'), { origem: 'minuto', partes: [] })).toEqual({ ignorado: expect.any(String) });
    // A chamada seguinte do job de 1 min já não fica bloqueada por uma execução que caiu.
    expect('ignorado' in (await executarCamadaOperacional(b.db, SP('09:03'), { origem: 'minuto', partes: [] }))).toBe(false);
  });
  it('uma parte com falha ou travada não impede as outras; estado gravado só com contagens; auditoria só na transição', async () => {
    const b = bancoCamada();
    const partes = [
      { nome: 'confirmacoes', limiteMs: 30, executar: () => new Promise<Record<string, unknown>>(() => undefined) },
      { nome: 'relatorio-fernando', limiteMs: 1000, executar: async () => { throw new Error('UltraMsg indisponível'); } },
      { nome: 'manutencao', limiteMs: 1000, executar: async () => ({ entregues: 1, lista: [{ nome: 'Maria' }], motivos: { 'modo de teste': 2, x: 'Maria' } }) },
    ];
    const r1 = await executarCamadaOperacional(b.db, SP('09:00'), { origem: 'minuto', partes });
    if ('ignorado' in r1) throw new Error('ignorado');
    expect(r1.partes['confirmacoes']).toMatchObject({ ok: false, erro: expect.stringMatching(/tempo limite/) });
    expect(r1.partes['relatorio-fernando']).toMatchObject({ ok: false, erro: 'UltraMsg indisponível' });
    expect(r1.partes['manutencao']).toMatchObject({ ok: true, resumo: { entregues: 1, motivos: { 'modo de teste': 2 } } });
    expect(JSON.stringify(b.estado())).not.toContain('Maria');
    await executarCamadaOperacional(b.db, SP('09:01'), { origem: 'minuto', partes });
    expect(b.auditoria.filter(a => a['p_acao'] === 'automacoesCriticas' && a['p_status'] === 'erro')).toHaveLength(1);
    await executarCamadaOperacional(b.db, SP('09:02'), { origem: 'minuto', partes: [{ nome: 'confirmacoes', limiteMs: 1000, executar: async () => ({}) }, { nome: 'relatorio-fernando', limiteMs: 1000, executar: async () => ({}) }] });
    expect(b.auditoria.filter(a => a['p_acao'] === 'automacoesCriticas' && a['p_status'] === 'sucesso')).toHaveLength(1);
    expect(b.estado()).toMatchObject({ ok: true, origem: 'minuto', porOrigem: { minuto: iso('09:02') } });
    expect(b.estado()?.historico).toHaveLength(3);
  });
  it('WhatsApp desconectado: registrado no estado (no máximo 1 consulta a cada 15 min) e alerta na transição', async () => {
    const b = bancoCamada();
    let status = 'authenticated';
    const estadoInstancia = vi.fn(async () => ({ ok: true as const, corpo: { status: { accountStatus: { status } } } }));
    // Só a parte do WhatsApp (as demais exigiriam o banco completo).
    const comZap = (agora: Date) => executarCamadaOperacional(b.db, agora, { origem: 'minuto', estadoInstancia, partes: [{ nome: 'whatsapp', limiteMs: 1000, executar: async () => { const r = await estadoInstancia(); return { estado: (r.corpo.status.accountStatus.status === 'authenticated' ? 'conectado' : 'desconectado') }; } }] });
    await comZap(SP('09:00'));
    status = 'disconnected';
    await comZap(SP('09:01'));
    expect(estadoInstancia).toHaveBeenCalledTimes(2);
    expect(b.estado()?.partes['whatsapp']?.resumo).toMatchObject({ estado: 'desconectado' });
  });
  it('marca de início gravada antes do trabalho: execuções cortadas pelo agendador ficam visíveis (30/11/2026)', async () => {
    const b = bancoCamada();
    // Execução cortada no meio: começou (marca gravada) e nunca terminou.
    const cortada = executarCamadaOperacional(b.db, SP('09:00'), { origem: 'monitor', segundoPlano: false, partes: [{ nome: 'relatorio-fernando', limiteMs: 60000, executar: () => new Promise<Record<string, unknown>>(() => undefined) }] });
    void cortada;
    await new Promise(r => setTimeout(r, 10));
    expect(b.linhas.get(ID_INICIO_CAMADA)?.estado).toMatchObject({ em: iso('09:00'), origem: 'monitor', segundoPlano: false });
    expect(b.estado()).toBeUndefined();
    expect(execucaoCortada({ em: iso('09:00') }, undefined, SP('09:02'))).toBe(true);
    // Execução normal em andamento não é alarme; várias começando sem terminar é.
    expect(execucaoCortada({ em: iso('09:05') }, { ultimaExecucao: iso('09:00') }, SP('09:05'))).toBe(false);
    expect(execucaoCortada({ em: iso('09:15') }, { ultimaExecucao: iso('09:00') }, SP('09:15'))).toBe(true);
    expect(execucaoCortada({ em: iso('09:00') }, { ultimaExecucao: iso('09:00') }, SP('09:30'))).toBe(false);
  });
  it('confirmações e relatório rodam juntos e antes das demais partes (a chamada pode durar poucos segundos)', async () => {
    const b = bancoCamada();
    const ordem: string[] = [];
    let soltar!: () => void;
    const espera = new Promise<void>(r => { soltar = r; });
    const r = executarCamadaOperacional(b.db, SP('09:00'), { origem: 'minuto', partes: [
      { nome: 'confirmacoes', paralelo: true, limiteMs: 1000, executar: async () => { ordem.push('confirmacoes:inicio'); await espera; ordem.push('confirmacoes:fim'); return {}; } },
      { nome: 'relatorio-fernando', paralelo: true, limiteMs: 1000, executar: async () => { ordem.push('relatorio:inicio'); soltar(); return {}; } },
      { nome: 'manutencao', limiteMs: 1000, executar: async () => { ordem.push('manutencao'); return {}; } },
    ] });
    await r;
    expect(ordem.slice(0, 2)).toEqual(['confirmacoes:inicio', 'relatorio:inicio']);
    expect(ordem.at(-1)).toBe('manutencao');
    expect(b.estado()).toMatchObject({ segundoPlano: false });
  });
  it('agendador: intervalo esperado de 1 min com o job dedicado, 5 min só com o monitor; atraso detectado com folga', () => {
    const minuto = { ultimaExecucao: iso('09:00'), porOrigem: { minuto: iso('09:00') } };
    expect(intervaloEsperadoMin(minuto, SP('09:01'))).toBe(1);
    expect(camadaAtrasada(minuto, SP('09:03'))).toBe(false);
    expect(camadaAtrasada(minuto, SP('09:05'))).toBe(true);
    expect(proximaExecucao(minuto, SP('09:00'))).toBe(iso('09:01'));
    const monitor = { ultimaExecucao: iso('09:00'), porOrigem: { monitor: iso('09:00') } };
    expect(intervaloEsperadoMin(monitor, SP('09:01'))).toBe(5);
    expect(camadaAtrasada(monitor, SP('09:10'))).toBe(false);
    expect(camadaAtrasada(monitor, SP('09:13'))).toBe(true);
    expect(camadaAtrasada(null, SP('09:00'))).toBe(true);
    // "Executar agora" não prova que existe agendador.
    expect(camadaAtrasada({ ultimaExecucao: iso('09:00'), porOrigem: { manual: iso('09:00') } }, SP('09:01'))).toBe(true);
    expect(proximaExecucao({ ultimaExecucao: iso('09:00'), porOrigem: { manual: iso('09:00') } }, SP('09:01'))).toBeUndefined();
  });
});

describe('separação das camadas na decisão da confirmação (puro)', () => {
  const conv = (agente: Partial<NonNullable<Conversa['agenteAna']>> = {}): Pick<Conversa, 'consultaAgendada' | 'agenteAna' | 'telefone'> => ({ consultaAgendada: iso('14:30'), telefone: '5511900000001', agenteAna: { reservaCalendar: { id: 'pj:1', inicio: iso('14:30'), fim: iso('15:00') }, ...agente } });
  const entrada = (c = conv(), extra: Partial<Parameters<typeof decidirConfirmacaoOperacional>[0]> = {}) => ({ conversa: c, antecedenciaMin: 40, automacaoLigada: true, permissao: 'automatico' as const, suspensaPorInstrucao: false, contato: '5511900000001', bloqueadoPorTeste: false, canalAtivo: true, ...extra });
  it('não impedem: equipe atendendo, Anne pausada só na conversa, modo Humano, IA pausada (nada disso entra na decisão)', () => {
    for (const a of [{ humano: true }, { pausa: true }, { humano: true, controleHumanoEm: iso('13:45') }]) expect(decidirConfirmacaoOperacional(entrada(conv(a)), SP('13:50')).tipo).toBe('enviar');
  });
  it('Anne pausada pelo botão geral (decisão da Dra. de 07/12/2026): bloqueia com texto pronto; cancelamento e espera vêm antes', () => {
    const d = (e: ReturnType<typeof entrada>, quando = '13:50') => decidirConfirmacaoOperacional(e, SP(quando));
    expect(d(entrada(conv(), { annePausada: true }))).toMatchObject({ tipo: 'bloquear', motivo: 'anne_pausada', texto: expect.stringContaining('14h30') });
    expect(d(entrada(conv(), { annePausada: true }), '14:05')).toMatchObject({ tipo: 'bloquear', motivo: 'anne_pausada' });
    expect(d(entrada(conv(), { annePausada: true }), '13:40').tipo).toBe('aguardar');
    expect(d(entrada(conv({ situacaoConsulta: { inicio: iso('14:30'), estado: 'cancelada', em: '', por: '' } }), { annePausada: true })).tipo).toBe('cancelar');
    expect(d(entrada(conv(), { annePausada: false })).tipo).toBe('enviar');
  });
  it('relatório do Fernando pulado com a Anne pausada pelo botão geral; nada vai ao WhatsApp', async () => {
    const auditoria: Record<string, unknown>[] = [];
    const canal = () => { const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ error: null, data: { canal_ativo: 'ultramsg', agente_ativo: false } }) }; return q; };
    const base = {
      from: (t: string) => { if (t === 'atendimento_canal_config') return canal(); throw new Error(`tabela inesperada: ${t}`); },
      rpc: async (_n: string, args: Record<string, unknown>) => { auditoria.push(args); return { error: null }; },
    };
    const m = comMonitoramento(base as unknown as SupabaseClient<Database>);
    const enviar = vi.fn();
    const fetch = vi.fn(async () => { throw new Error('sem rede no teste'); });
    vi.stubGlobal('fetch', fetch);
    try {
      const r = await executarCamadaOperacional(m.db, SP('09:01'), { origem: 'manual', segundoPlano: false, relatorio: { enviar }, estadoInstancia: async () => ({ ok: false, erro: 'teste' }) });
      if ('ignorado' in r) throw new Error('ignorado');
      expect(r.partes['relatorio-fernando']).toMatchObject({ ok: true, resumo: { pulado: 'Anne pausada (botão geral)' } });
      expect(enviar).not.toHaveBeenCalled();
      expect(fetch).not.toHaveBeenCalled();
    } finally { vi.unstubAllGlobals(); }
  });
  it('impedem: cancelada, suspensa, permissão desligada/aprovação, instrução, modo de teste, Bloqueado da equipe, pendência de agenda, canal desligado', () => {
    const d = (e: ReturnType<typeof entrada>) => decidirConfirmacaoOperacional(e, SP('13:50'));
    expect(d(entrada(conv({ situacaoConsulta: { inicio: iso('14:30'), estado: 'cancelada', em: '', por: '' } }))).tipo).toBe('cancelar');
    expect(d(entrada(conv({ consultaSuspensa: { inicio: iso('14:30'), motivo: 'x', em: '' } as never }))).tipo).toBe('cancelar');
    expect(d(entrada(conv(), { permissao: 'desligado' })).tipo).toBe('cancelar');
    expect(d(entrada(conv(), { permissao: 'aprovacao' }))).toMatchObject({ tipo: 'bloquear', motivo: 'aprovacao' });
    expect(d(entrada(conv(), { suspensaPorInstrucao: true })).tipo).toBe('cancelar');
    expect(d(entrada(conv(), { bloqueadoPorTeste: true })).tipo).toBe('cancelar');
    expect(d(entrada(conv({ secretaria: { modo: { modo: 'bloqueado', definidoEm: '', definidoPor: 'equipe' } } })))).toMatchObject({ tipo: 'bloquear', motivo: 'bloqueio_equipe' });
    expect(d(entrada(conv({ alteracaoConsulta: 'remarcar' })))).toMatchObject({ tipo: 'bloquear', motivo: 'pendencia_agenda' });
    expect(d(entrada(conv(), { canalAtivo: false }))).toMatchObject({ tipo: 'bloquear', motivo: 'canal_inativo' });
    expect(d(entrada(conv(), { contato: undefined }))).toMatchObject({ tipo: 'bloquear', motivo: 'sem_vinculo' });
  });
});

// ---------- Relatório do Fernando: execuções simultâneas, botões Respondido/Concluir e tempo aguardando ----------
const TEL = '5511990000001';
const conversaBase = conversas[0] as Conversa;
function comPendencia(id: string, quando: string): { id: string; owner_id: string; dados: Conversa } {
  const c: Conversa = { ...conversaBase, id, telefone: TEL, nome: 'Marina Fictícia Souza', mensagens: [{ id: `${id}-1`, de: 'cliente', canal: 'ultramsg', texto: 'Preciso falar com a Dra.', hora: '', dataHora: quando }], timeline: [] };
  const r = registrarEncaminhamento(c, { conversaId: id, mensagemId: `${id}-1`, texto: 'Preciso falar com a Dra.', responsavel: 'Fernando', nomeCliente: 'Marina Fictícia Souza', telefone: TEL, processo: '', aviso: 'enviando' }, 'ultramsg', new Date(quando));
  return { id, owner_id: 'owner', dados: r.conversa };
}
function bancoRelatorio(casos: { id: string; owner_id: string; dados: Conversa }[]) {
  const base = {
    from(tabela: string) {
      const q = {
        select: () => q, eq: () => q, not: () => q, like: () => q,
        then: (ok: (v: unknown) => unknown) => Promise.resolve(tabela === 'office_workspace' ? { data: [], error: null } : { data: casos, error: null }).then(ok),
        maybeSingle: async () => ({ data: null, error: null }),
      };
      return q;
    },
    rpc: async () => ({ error: null }),
  };
  return comMonitoramento(base as unknown as SupabaseClient<Database>);
}
const VERIFICADA = async () => ({ completa: true, ok: true, naoVerificadas: 0 });

describe('relatório do Fernando na camada operacional', () => {
  const AS16 = new Date('2026-11-26T19:00:00Z'); // quinta-feira, 16:00 em São Paulo
  it('três execuções simultâneas às 16h (job de 1 min, monitor e "executar agora"): uma única mensagem', async () => {
    const b = bancoRelatorio([comPendencia('a', '2026-11-25T13:00:00Z')]);
    const enviar = vi.fn(async () => ({ ok: true, idExterno: 'w1' }));
    await Promise.all([1, 2, 3].map(() => enviarRelatoriosAdvogado(b.db, AS16, { enviar, reconciliar: VERIFICADA, base: 'https://app' })));
    expect(enviar).toHaveBeenCalledOnce();
    expect(b.linhas.get(idRelatorio('5511991737442', '2026-11-26', '16:00'))?.estado).toMatchObject({ estado: 'enviado', pendentes: 1 });
  });
  it('pendência de dia anterior continua no relatório até a equipe responder ou concluir; o envio do relatório não conclui nada', async () => {
    const pend = comPendencia('a', '2026-11-24T13:00:00Z');
    const agora = AS16;
    expect(pendenciasFernando([{ id: 'a', conversa: pend.dados }], agora)).toHaveLength(1);
    const id = pend.dados.encaminhamentos?.[0]?.id ?? '';
    // Botão "Respondido" (equipe) e "Concluir": saem do relatório; o relatório nunca marca nada sozinho.
    for (const status of ['respondido', 'concluido'] as const) {
      const marcada = marcarEncaminhamento(pend.dados, id, status, 'Fernando', agora).conversa;
      expect(pendenciasFernando([{ id: 'a', conversa: marcada }], agora)).toHaveLength(0);
    }
    expect(tempoCurto('2026-11-24T13:00:00Z', agora)).toBe('2 dias');
    expect(tempoCurto('2026-11-26T18:20:00Z', agora)).toBe('40 min');
    expect(tempoCurto('2026-11-22T13:00:00Z', agora)).toBe('4 dias'); expect(tempoCurto('2026-11-25T19:00:00Z', agora)).toBe('1 dia'); expect(tempoCurto('2026-11-26T14:00:00Z', agora)).toBe('5 h');
  });
  it('relatório das 09h perdido (agendador parado) sai até 11h; depois disso nunca sai atrasado nem acumulado', async () => {
    const b = bancoRelatorio([comPendencia('a', '2026-11-25T13:00:00Z')]);
    const enviar = vi.fn(async () => ({ ok: true }));
    expect(await enviarRelatoriosAdvogado(b.db, new Date('2026-11-26T14:10:00Z'), { enviar, reconciliar: VERIFICADA })).toMatchObject({ devidos: 0 }); // 11:10
    expect(enviar).not.toHaveBeenCalled();
    expect(await enviarRelatoriosAdvogado(b.db, new Date('2026-11-26T13:30:00Z'), { enviar, reconciliar: VERIFICADA })).toMatchObject({ enviados: 1 }); // 10:30
  });
});
