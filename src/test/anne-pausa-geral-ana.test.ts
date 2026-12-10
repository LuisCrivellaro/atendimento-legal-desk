import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type Conversa } from '@/lib/mock-data';
import { conversas } from '@/test/dados-ficticios';
import { defaultState } from '@/lib/office';
import { processarAna } from '@/lib/atendimento/ana.server';
import { idAvisoPausa } from '@/lib/atendimento/pausa-geral';
import { bancoPausa } from './helpers/banco-pausa-anne';

const mocks = vi.hoisted(() => ({ gerar: vi.fn(), enviar: vi.fn() }));
vi.mock('@/lib/atendimento/ana-relacionamento.server', () => ({ reconhecerRelacionamentoAna: async () => ({ identidade: { tipo: 'nao_encontrado' }, rel: { situacao: 'novo_lead', consultaInicial: true, quantidadeProcessos: 0 }, nome: '' }) }));
vi.mock('@/lib/atendimento/ana.functions', () => ({ gerarRespostaAna: mocks.gerar }));
vi.mock('@/lib/atendimento/envio.functions', () => ({ enviarMensagemSistema: mocks.enviar }));
vi.mock('@/lib/atendimento/consulta-processo.server', () => ({ fluxoProcessoReal: async () => false, enviarAvisoProcesso: vi.fn() }));
vi.mock('@/lib/atendimento/projuris-agenda.server', () => ({ cancelarAgenda: vi.fn(), remarcarAgenda: vi.fn(), reservarAgenda: vi.fn(), ocupadosAgenda: vi.fn() }));

/**
 * Anne pausada pelo botão geral (07/12/2026): o webhook não responde nada (nem o texto fixo, que não usa o modelo),
 * a mensagem fica com a equipe com aviso, e a retomada volta a responder as mensagens novas. Mesmo cenário da
 * confirmação de presença de `pausa-ia.test.ts`. Dados fictícios; nenhum envio real nem chamada ao Claude.
 */
const AGORA = new Date('2026-11-25T16:47:00.000Z');
const telefone = '5511900000001';
const fixture = conversas[0];
if (!fixture) throw new Error('fixture');
const base: Conversa = fixture;
const INICIO_PAUSA = '2026-11-25T16:20:00.000Z';
const inicio = '2026-11-25T17:30:00.000Z';

// Mensagem que só o modelo responde. Desde 10/12/2026 uma pergunta de quem tem consulta marcada ("Qual documento
// preciso levar?") vai para a equipe pelo servidor, sem modelo (intencao-consulta-agendada.ts).
const SO_MODELO = 'Meu filho vai comigo também.';
function cenario(texto: string, o: { agenteAtivo: boolean; registro?: boolean }) {
  const messageId = `ultramsg:${telefone}:resp-1`;
  const conversa: Conversa = {
    ...base, id: 'caso-conf', modoIA: 'Automática', tipoClienteAgenda: 'novo', consultaAgendada: inicio, timeline: [], avisosEquipe: [],
    agenteAna: {
      apresentado: true, telefone, tipoCliente: 'novo', dados: { nome: 'Maria Teste', cpf: '', assunto: 'Consulta', email: '' },
      reservaCalendar: { id: 'evt-1', inicio, fim: '2026-11-25T18:00:00.000Z' },
      confirmacao40: { inicio, reservadoEm: '2026-11-25T16:45:00.000Z', enviadoEm: '2026-11-25T16:45:00.000Z', idExterno: 'wamid-conf' },
    },
    mensagens: [
      { id: 'conf', de: 'escritorio', canal: 'ultramsg', texto: 'Olá\nBoa tarde ! 😊\n📍Passando para confirmar o seu atendimento hoje às 14h30, ok?!\nEquipe CS Advocacia ⚖️\nLawyers', hora: '13:45', idExterno: 'wamid-conf', status: 'enviada' },
      { id: messageId, de: 'cliente', canal: 'ultramsg', texto, hora: '13:47', dataHora: AGORA.toISOString() },
    ],
  };
  const b = bancoPausa({
    casos: [{ id: 'caso-conf', owner_id: 'owner-1', dados: conversa, updated_at: 'rev-0' }],
    atendimento_canal_config: [{ id: true, canal_ativo: 'ultramsg', agente_ativo: o.agenteAtivo, modo_teste: true, atualizado_em: INICIO_PAUSA }],
    atendimento_contatos_teste: [{ conversa_id: 'caso-conf', canal: 'ultramsg', status: 'liberado', contato_externo: telefone, telefone_ficticio: telefone }],
    office_workspace: [{ owner_id: 'owner-1', dados: defaultState, updated_at: 'ws-rev' }],
    ana_monitoramento: o.registro ? [{ id: 'anne-pausa-geral', estado: { versao: 1, pausada: true, desde: INICIO_PAUSA, porNome: 'Dra. Teste Sênior', origem: 'botao' }, verificado_em: INICIO_PAUSA }] : [],
    checklist_itens: [],
  });
  const ler = () => b.tabelas['casos']![0]!['dados'] as Conversa;
  return { ...b, ler, messageId };
}

describe('Anne pausada pelo botão geral', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(AGORA);
    mocks.enviar.mockResolvedValue({ ok: true, simulado: false, canal: 'ultramsg', idExterno: 'wamid-resp' });
    mocks.gerar.mockResolvedValue({ acao: 'enviar', mensagem: 'Entendi.', motivo_aprovacao: '', intencao: 'duvida_geral', urgente: false, encaminhar_humano: false, dados_coletados: { nome: 'Maria Teste', cpf: '', assunto: '', email: '' }, proximo_passo: '' });
  });
  afterEach(() => { vi.useRealTimers(); });

  it('nada sai, nem o texto fixo da confirmação; a mensagem fica com a equipe, com aviso e auditoria', async () => {
    for (const texto of ['ok', 'Qual documento preciso levar?']) {
      vi.clearAllMocks();
      const s = cenario(texto, { agenteAtivo: false, registro: true });
      await processarAna(s.db, 'caso-conf', s.messageId, new Request('http://localhost'));
      expect(mocks.gerar).not.toHaveBeenCalled();
      expect(mocks.enviar).not.toHaveBeenCalled();
      const c = s.ler();
      expect(c.mensagens.at(-1)).toMatchObject({ iaProcessada: true, recebidaNaPausaAnne: INICIO_PAUSA });
      expect(c.mensagens.at(-1)?.iaExecucao).toBeUndefined();
      expect(c.avisosEquipe).toEqual([expect.objectContaining({ id: idAvisoPausa(INICIO_PAUSA), tipo: 'pausa', prioridade: true })]);
      // A confirmação continua registrada como estava: ninguém marcou presença por ela.
      expect(c.agenteAna?.confirmacao40?.resposta).toBeUndefined();
      expect(s.audit).toEqual([expect.objectContaining({ p_acao: 'anneMensagemNaPausa', p_status: 'bloqueado' })]);
    }
  });

  it('segunda mensagem na mesma pausa não repete o aviso; pausa sem registro usa a hora da chave', async () => {
    const s = cenario('Oi?', { agenteAtivo: false });
    await processarAna(s.db, 'caso-conf', s.messageId, new Request('http://localhost'));
    const segunda = `ultramsg:${telefone}:resp-2`;
    s.tabelas['casos']![0]!['dados'] = { ...s.ler(), mensagens: [...s.ler().mensagens, { id: segunda, de: 'cliente', canal: 'ultramsg', texto: 'Alguém aí?', hora: '13:48', dataHora: AGORA.toISOString() }] };
    await processarAna(s.db, 'caso-conf', segunda, new Request('http://localhost'));
    const c = s.ler();
    expect(c.avisosEquipe).toHaveLength(1);
    expect(c.avisosEquipe?.[0]?.id).toBe(idAvisoPausa(INICIO_PAUSA));
    expect(c.mensagens.filter(m => m.recebidaNaPausaAnne)).toHaveLength(2);
    expect(s.audit.filter(a => a['p_acao'] === 'anneMensagemNaPausa')).toHaveLength(1);
    expect(mocks.enviar).not.toHaveBeenCalled();
  });

  it('pausada enquanto a resposta era escrita: a resposta não sai e a equipe é avisada', async () => {
    const s = cenario(SO_MODELO, { agenteAtivo: true });
    mocks.gerar.mockImplementation(async () => {
      // A Dra. clica em "Pausar a Anne" durante a geração.
      Object.assign(s.config()!, { agente_ativo: false, atualizado_em: AGORA.toISOString() });
      return { acao: 'enviar', mensagem: 'Entendi.', motivo_aprovacao: '', intencao: 'duvida_geral', urgente: false, encaminhar_humano: false, dados_coletados: { nome: 'Maria Teste', cpf: '', assunto: '', email: '' }, proximo_passo: '' };
    });
    await processarAna(s.db, 'caso-conf', s.messageId, new Request('http://localhost'));
    expect(mocks.gerar).toHaveBeenCalledOnce();
    expect(mocks.enviar).not.toHaveBeenCalled();
    const m = s.ler().mensagens.at(-1);
    expect(m).toMatchObject({ recebidaNaPausaAnne: AGORA.toISOString() });
    expect(m?.iaExecucao?.estado).toBe('concluida');
    expect(s.ler().avisosEquipe?.some(a => a.tipo === 'pausa' && a.prioridade)).toBe(true);
  });

  it('envio barrado pela porta central (pausa no último instante): encerra e avisa a equipe', async () => {
    const s = cenario(SO_MODELO, { agenteAtivo: true });
    mocks.enviar.mockImplementation(async () => {
      Object.assign(s.config()!, { agente_ativo: false, atualizado_em: AGORA.toISOString() });
      throw Object.assign(new Error('Anne pausada; nada foi enviado.'), { code: 'ana_envio_bloqueado' });
    });
    await processarAna(s.db, 'caso-conf', s.messageId, new Request('http://localhost'));
    const m = s.ler().mensagens.at(-1);
    expect(m?.iaExecucao?.estado).toBe('concluida');
    expect(m?.recebidaNaPausaAnne).toBe(AGORA.toISOString());
    expect(s.ler().avisosEquipe?.some(a => a.tipo === 'pausa')).toBe(true);
    expect(s.ler().mensagens.filter(x => x.de === 'escritorio')).toHaveLength(1);
  });

  it('retomada: mensagem nova volta a ser respondida pela Anne', async () => {
    const s = cenario('ok', { agenteAtivo: true });
    await processarAna(s.db, 'caso-conf', s.messageId, new Request('http://localhost'));
    expect(mocks.enviar).toHaveBeenCalledOnce();
    expect(mocks.enviar.mock.calls[0]?.[0]).toMatchObject({ motivo: 'ana', texto: 'Presença confirmada! Sua consulta continua hoje, às 14h30.' });
    expect(s.ler().mensagens.at(-2)?.recebidaNaPausaAnne).toBeUndefined();
    expect(s.ler().avisosEquipe ?? []).toEqual([]);
  });
});
