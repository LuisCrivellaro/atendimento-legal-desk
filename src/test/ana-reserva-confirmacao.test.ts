import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';
import { processarAna } from '@/lib/atendimento/ana.server';
import { conversas } from '@/test/dados-ficticios';
import { defaultState } from '@/lib/office';
import type { Conversa } from '@/lib/mock-data';

/**
 * Revisão de 30/11/2026: a Anne reservava a consulta e o cliente não recebia a confirmação quando escrevia de novo
 * durante a reserva (ou quando o envio era barrado); e o aviso de falha da reserva nunca saía (conversa já com a equipe).
 */
const mocks = vi.hoisted(() => ({ gerar: vi.fn(), reservar: vi.fn(), enviar: vi.fn(), ocupados: vi.fn() }));
vi.mock('@/lib/atendimento/ana-relacionamento.server', () => ({ reconhecerRelacionamentoAna: async () => ({ identidade: { tipo: 'nao_encontrado' }, rel: { situacao: 'novo_lead', consultaInicial: true, quantidadeProcessos: 0 }, nome: '' }) }));
vi.mock('@/lib/atendimento/ana.functions', () => ({ gerarRespostaAna: mocks.gerar }));
vi.mock('@/lib/atendimento/google-calendar.server', () => ({ ocupadosGoogleCalendar: mocks.ocupados }));
vi.mock('@/lib/atendimento/projuris-agenda.server', () => ({
  reservarAgenda: (_d: unknown, _o: unknown, ...a: unknown[]) => (mocks.reservar as (...x: unknown[]) => unknown)(...a),
  ocupadosAgenda: (_d: unknown, _o: unknown, ...a: unknown[]) => (mocks.ocupados as (...x: unknown[]) => unknown)(...a),
  remarcarAgenda: vi.fn(), cancelarAgenda: vi.fn(),
}));
vi.mock('@/lib/atendimento/envio.functions', () => ({ enviarMensagemSistema: mocks.enviar }));

const telefone = '5511999600306';
const inicio = '2026-10-26T14:00:00.000Z';
const messageId = `ultramsg:${telefone}:escolha-1`;
let saved: Conversa;

function db() {
  return {
    from(table: string) {
      let patch: { dados: Conversa } | undefined;
      let updating = false;
      const result = () => {
        if (table === 'casos') {
          if (patch) saved = patch.dados;
          return { error: null, data: updating ? [{ id: 'caso-teste' }] : { owner_id: 'owner-teste', dados: saved, updated_at: 'revision' } };
        }
        return { error: null, data: table === 'checklist_itens' ? [] : table === 'office_workspace' ? { dados: defaultState } : table === 'atendimento_canal_config' ? { agente_ativo: true, canal_ativo: 'ultramsg', modo_teste: true } : { contato_externo: telefone, telefone_ficticio: telefone, status: 'liberado' } };
      };
      const query = {
        select: () => query, eq: () => query,
        update: (value: { dados: Conversa }) => { patch = value; updating = true; return query; },
        single: async () => result(), maybeSingle: async () => result(),
        then: (resolve: (value: ReturnType<typeof result>) => unknown) => Promise.resolve(result()).then(resolve),
      };
      return query;
    },
    rpc: async () => ({ error: null }),
  } as unknown as SupabaseClient<Database>;
}

describe('confirmação da consulta reservada pela Anne', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-10-23T04:06:00Z'));
    const fixture = conversas[0];
    if (!fixture) throw new Error('Fixture missing');
    saved = {
      ...fixture, consultaAgendada: undefined, modoIA: 'Automática', tipoClienteAgenda: 'novo',
      agenteAna: { apresentado: true, agendaReal: true, horariosTeste: [inicio], dados: { nome: 'Maria Teste', cpf: '', assunto: 'Consulta', email: '' } },
      mensagens: [{ id: messageId, de: 'cliente', canal: 'ultramsg', texto: '26/10 às 11h', hora: '01:06' }],
    };
    mocks.gerar.mockResolvedValue({ acao: 'enviar', mensagem: 'Vou verificar.', motivo_aprovacao: '', intencao: 'agendamento', urgente: false, encaminhar_humano: false, dados_coletados: { nome: '', cpf: '', assunto: '', email: '' }, proximo_passo: '' });
    mocks.ocupados.mockResolvedValue([]);
    mocks.enviar.mockResolvedValue({ simulado: false, idExterno: 'envio-teste' });
  });
  afterEach(() => { vi.useRealTimers(); });

  it('cliente escreve durante a reserva: a confirmação sai como resposta à mensagem nova', async () => {
    const nova = `ultramsg:${telefone}:obrigada`;
    mocks.reservar.mockImplementation(async () => {
      saved = { ...saved, mensagens: [...saved.mensagens, { id: nova, de: 'cliente', canal: 'ultramsg', texto: 'obrigada', hora: '01:07' }] };
      return { id: 'pj:1', inicio, fim: '2026-10-26T14:30:00.000Z' };
    });
    await processarAna(db(), 'caso-teste', messageId, new Request('http://localhost:8080'));
    expect(saved.consultaAgendada).toBe(inicio);
    expect(mocks.enviar).toHaveBeenCalledOnce();
    expect(mocks.enviar.mock.calls[0]?.[0]).toMatchObject({ mensagemOrigem: nova });
    expect(saved.mensagens.at(-1)).toMatchObject({ de: 'escritorio', respostaAnaDe: nova });
    expect(saved.mensagens.at(-1)?.texto).toContain('agendada');
    expect(saved.avisosEquipe?.some(a => a.id.startsWith('confirmacao-reserva-nao-enviada:'))).toBeFalsy();
  });

  it('equipe escreveu durante a reserva: nada sai e a equipe recebe aviso prioritário com a confirmação retida', async () => {
    mocks.reservar.mockImplementation(async () => {
      saved = { ...saved, mensagens: [...saved.mensagens, { id: 'equipe-1', de: 'escritorio', texto: 'Oi, aqui é a equipe', hora: '01:07' }] };
      return { id: 'pj:1', inicio, fim: '2026-10-26T14:30:00.000Z' };
    });
    await processarAna(db(), 'caso-teste', messageId, new Request('http://localhost:8080'));
    expect(saved.consultaAgendada).toBe(inicio);
    expect(mocks.enviar).not.toHaveBeenCalled();
    expect(saved.avisosEquipe?.find(a => a.id === `confirmacao-reserva-nao-enviada:${inicio}`)).toMatchObject({ prioridade: true });
    expect(saved.iaRetida).toContain('agendada');
  });

  it('envio barrado depois da reserva: aviso prioritário, nunca silêncio', async () => {
    mocks.reservar.mockResolvedValue({ id: 'pj:1', inicio, fim: '2026-10-26T14:30:00.000Z' });
    mocks.enviar.mockRejectedValue(Object.assign(new Error('Conversa assumida; Ana não enviou.'), { code: 'ana_envio_bloqueado' }));
    await processarAna(db(), 'caso-teste', messageId, new Request('http://localhost:8080'));
    expect(saved.consultaAgendada).toBe(inicio);
    expect(saved.avisosEquipe?.find(a => a.id === `confirmacao-reserva-nao-enviada:${inicio}`)).toMatchObject({ prioridade: true, tipo: 'confirmacao40' });
    expect(saved.iaRetida).toContain('agendada');
    expect(saved.agenteAna?.erro).toMatch(/confirmação ao cliente não enviada/);
  });

  it('falha de auditoria depois da reserva não vira "não consegui reservar"', async () => {
    mocks.reservar.mockResolvedValue({ id: 'pj:1', inicio, fim: '2026-10-26T14:30:00.000Z' });
    const base = db();
    let chamadas = 0;
    (base as unknown as { rpc: () => Promise<unknown> }).rpc = async () => (++chamadas === 1 ? { error: { message: 'falha' } } : { error: null });
    await processarAna(base, 'caso-teste', messageId, new Request('http://localhost:8080'));
    expect(saved.consultaAgendada).toBe(inicio);
    expect(saved.mensagens.at(-1)?.texto).toContain('agendada');
    expect(saved.mensagens.at(-1)?.texto).not.toMatch(/Não consegui concluir a reserva/);
  });

  it('mensagem que a Anne decide não responder ("ok") fica concluída, não "em andamento"', async () => {
    saved = { ...saved, mensagens: [{ id: messageId, de: 'cliente', canal: 'ultramsg', texto: 'ok', hora: '01:06' }] };
    await processarAna(db(), 'caso-teste', messageId, new Request('http://localhost:8080'));
    expect(mocks.enviar).not.toHaveBeenCalled();
    expect(saved.mensagens.find(x => x.id === messageId)?.iaExecucao?.estado).toBe('concluida');
  });

  it('envio barrado (equipe assumiu) sem reserva: concluída, sem aviso de consulta', async () => {
    mocks.enviar.mockRejectedValue(Object.assign(new Error('Conversa assumida; Ana não enviou.'), { code: 'ana_envio_bloqueado' }));
    saved = { ...saved, agenteAna: { ...saved.agenteAna, horariosTeste: [] }, mensagens: [{ id: messageId, de: 'cliente', canal: 'ultramsg', texto: 'Qual o endereço do escritório?', hora: '01:06' }] };
    mocks.gerar.mockResolvedValue({ acao: 'enviar', mensagem: 'Atendemos on-line.', motivo_aprovacao: '', intencao: 'duvida_geral', urgente: false, encaminhar_humano: false, dados_coletados: { nome: '', cpf: '', assunto: '', email: '' }, proximo_passo: '' });
    await processarAna(db(), 'caso-teste', messageId, new Request('http://localhost:8080'));
    expect(saved.mensagens.find(x => x.id === messageId)?.iaExecucao?.estado).toBe('concluida');
    expect(saved.avisosEquipe?.some(a => a.id.startsWith('confirmacao-reserva-nao-enviada:'))).toBeFalsy();
  });

  it('falha na reserva: o aviso ao cliente sai mesmo com a conversa passando para a equipe', async () => {
    mocks.reservar.mockRejectedValue(new Error('Reserva não concluída'));
    await processarAna(db(), 'caso-teste', messageId, new Request('http://localhost:8080'));
    expect(mocks.enviar).toHaveBeenCalledOnce();
    expect(mocks.enviar.mock.calls[0]?.[0]).toMatchObject({ permitirEncaminhamento: true });
    expect(saved.agenteAna?.humano).toBe(true);
    // A05: a conversa vai para a equipe com aviso prioritário, não só com o erro na faixa da Anne.
    expect(saved.avisosEquipe?.find(a => a.id === `falha-reserva:${messageId}`)).toMatchObject({ tipo: 'projuris', prioridade: true });
  });
});
