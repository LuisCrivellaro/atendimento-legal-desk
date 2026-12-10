import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';
import { processarAna } from '@/lib/atendimento/ana.server';
import { type Conversa, type Mensagem } from '@/lib/mock-data';
import { conversas } from '@/test/dados-ficticios';
import { defaultState, type OfficeState } from '@/lib/office';

// Caso real de 10/12/2026 (docs/ANNE_INTENCAO_CONSULTA_2026-12-10.md), com dados fictícios: cliente com consulta
// marcada para quinta-feira, 10/12, às 15h30 escreveu "Posso tirar uma dúvida ??" e recebeu "Deseja remarcar ou
// cancelar esse agendamento?". Aqui o caminho inteiro do servidor (processarAna), sem WhatsApp nem agenda reais.

const mocks = vi.hoisted(() => ({ gerar: vi.fn(), enviar: vi.fn(), cancelar: vi.fn(), remarcar: vi.fn(), reservar: vi.fn(), ocupados: vi.fn() }));
vi.mock('@/lib/atendimento/ana-relacionamento.server', () => ({ reconhecerRelacionamentoAna: async () => ({ identidade: { tipo: 'nao_encontrado' }, rel: { situacao: 'novo_lead', consultaInicial: true, quantidadeProcessos: 0 }, nome: '' }) }));
vi.mock('@/lib/atendimento/ana.functions', () => ({ gerarRespostaAna: mocks.gerar }));
vi.mock('@/lib/atendimento/envio.functions', () => ({ enviarMensagemSistema: mocks.enviar }));
vi.mock('@/lib/atendimento/consulta-processo.server', () => ({ fluxoProcessoReal: async () => false, enviarAvisoProcesso: vi.fn() }));
vi.mock('@/lib/atendimento/projuris-agenda.server', () => ({
  cancelarAgenda: (...a: unknown[]) => (mocks.cancelar as (...x: unknown[]) => unknown)(...a),
  remarcarAgenda: (...a: unknown[]) => (mocks.remarcar as (...x: unknown[]) => unknown)(...a),
  reservarAgenda: (...a: unknown[]) => (mocks.reservar as (...x: unknown[]) => unknown)(...a),
  ocupadosAgenda: (...a: unknown[]) => (mocks.ocupados as (...x: unknown[]) => unknown)(...a),
}));

const telefone = '5511900000077';
const inicio = '2026-12-10T18:30:00.000Z';
const LINK = 'https://meet.google.com/abc-defg-hij';
const fixtureBruta = conversas[1];
if (!fixtureBruta) throw new Error('fixture');
const fixture: Conversa = fixtureBruta;

const TEXTO_EQUIPE = (nome?: string) => `${nome ? `Claro, ${nome}! 😊` : 'Claro! 😊'}\n\nVou encaminhar seu atendimento para a equipe da Dra. Carolina, que dará continuidade por aqui.\n\nEquipe CS LAWYERS\nwww.carolinasantos.com.br`;
const PERGUNTA_ERRADA = /remarcar ou cancelar/i;

interface Opcoes { nome?: string; semNome?: boolean; link?: boolean; estado?: Partial<OfficeState>; textos?: string[] }

function cenario(texto: string, o: Opcoes = {}) {
  const textos = o.textos ?? [texto];
  const ids = textos.map((_, i) => `ultramsg:${telefone}:msg-${i + 1}`);
  const messageId = ids.at(-1)!;
  const nome = o.semNome ? '' : o.nome ?? 'Natally Aparecida Osório Carvalho';
  let saved: Conversa = {
    ...fixture, id: 'caso-natally', nome: o.semNome ? `+${telefone}` : nome, cpf: '', telefone: `+${telefone}`, etapa: 'inicial', modoIA: 'Automática', tipoClienteAgenda: 'novo', consultaAgendada: inicio, timeline: [],
    agenteAna: {
      apresentado: true, telefone, tipoCliente: 'novo', agendaReal: true, dados: { nome, cpf: '', assunto: 'Consulta', email: '' },
      reservaCalendar: { id: 'evt-natally', inicio, fim: '2026-12-10T19:00:00.000Z', ...(o.link ? { meetUrl: LINK } : {}) },
    },
    mensagens: [
      { id: 'confirmacao-reserva', de: 'escritorio', canal: 'ultramsg', texto: 'Sua consulta inicial com a Dra. Carolina está agendada! Data: 10/12 Horário: 15h30', hora: '18:02', dataHora: '2026-12-09T21:02:00.000Z', idExterno: 'wamid-reserva', status: 'enviada', autor: 'Ana · assistente virtual' },
      ...textos.map((t, i): Mensagem => ({ id: ids[i]!, de: 'cliente', canal: 'ultramsg', texto: t, hora: '08:59', dataHora: new Date(Date.parse('2026-12-10T11:59:00.000Z') + i * 2000).toISOString() })),
    ],
  };
  const config = { agente_ativo: true, canal_ativo: 'ultramsg', modo_teste: true };
  const contato = { contato_externo: telefone, telefone_ficticio: telefone, status: 'liberado' };
  const estado = { ...defaultState, ...(o.estado ?? {}) };
  const db = {
    from(table: string) {
      let patch: { dados: Conversa } | undefined;
      const result = () => {
        if (table === 'casos') {
          if (patch) { saved = JSON.parse(JSON.stringify(patch.dados)) as Conversa; return { error: null, data: [{ id: 'caso-natally' }] }; }
          return { error: null, data: { owner_id: 'owner-1', dados: JSON.parse(JSON.stringify(saved)) as Conversa, updated_at: 'rev' } };
        }
        return { error: null, data: table === 'checklist_itens' ? [] : table === 'office_workspace' ? { dados: estado } : table === 'atendimento_canal_config' ? config : contato };
      };
      const q = {
        select: () => q, eq: () => q, in: () => q, order: () => q, limit: () => q,
        update: (v: { dados: Conversa }) => { patch = v; return q; },
        single: async () => result(), maybeSingle: async () => result(),
        then: (res: (v: unknown) => unknown) => Promise.resolve(result()).then(res),
      };
      return q;
    },
    rpc: async () => ({ error: null }),
  };
  const nova = (t: string, id = `ultramsg:${telefone}:msg-nova`) => { saved = { ...saved, mensagens: [...saved.mensagens, { id, de: 'cliente', canal: 'ultramsg', texto: t, hora: '09:05', dataHora: '2026-12-10T12:05:00.000Z' }] }; return id; };
  return { db: db as unknown as SupabaseClient<Database>, ler: () => saved, messageId, nova };
}

const rodar = (c: ReturnType<typeof cenario>, id = c.messageId) => processarAna(c.db, 'caso-natally', id, new Request('http://localhost'));
const enviados = () => mocks.enviar.mock.calls.map(x => (x[0] as { texto: string }).texto);
const semAgenda = () => {
  expect(mocks.cancelar).not.toHaveBeenCalled();
  expect(mocks.remarcar).not.toHaveBeenCalled();
  expect(mocks.reservar).not.toHaveBeenCalled();
  expect(mocks.ocupados).not.toHaveBeenCalled();
};
const consultaIntacta = (c: Conversa) => {
  expect(c.consultaAgendada).toBe(inicio);
  expect(c.agenteAna?.reservaCalendar?.id).toBe('evt-natally');
  expect(c.agenteAna?.reservaCalendar?.inicio).toBe(inicio);
  expect(c.agenteAna?.situacaoConsulta?.estado).not.toBe('cancelada');
  expect(c.agenteAna?.alteracaoConsulta).toBeUndefined();
};
const avisosConsulta = (c: Conversa) => (c.avisosEquipe ?? []).filter(a => a.id.startsWith('consulta-agendada-equipe:'));

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-10T12:00:00.000Z'));
  mocks.enviar.mockResolvedValue({ ok: true, simulado: false, canal: 'ultramsg', idExterno: 'wamid-resp' });
  mocks.gerar.mockResolvedValue({ acao: 'enviar', mensagem: 'Entendi.', motivo_aprovacao: '', intencao: 'duvida_geral', urgente: false, encaminhar_humano: false, dados_coletados: { nome: '', cpf: '', assunto: '', email: '' }, proximo_passo: '' });
});
afterEach(() => { vi.useRealTimers(); });

describe('caso real: "Posso tirar uma dúvida ??" com consulta marcada', () => {
  it('passa de fato para a equipe com o texto fixo, sem modelo, sem agenda e sem pergunta de alteração', async () => {
    const c = cenario('Posso tirar uma dúvida ??');
    await rodar(c);
    expect(mocks.gerar).not.toHaveBeenCalled();
    semAgenda();
    expect(enviados()).toEqual([TEXTO_EQUIPE('Natally')]);
    expect(mocks.enviar.mock.calls[0]?.[0]).toMatchObject({ permitirEncaminhamento: true, mensagemOrigem: c.messageId, contatoEsperado: telefone });
    const s = c.ler();
    consultaIntacta(s);
    // Passagem real: conversa com a equipe, aviso prioritário único com a consulta mantida, linha do tempo.
    expect(s.agenteAna?.humano).toBe(true);
    expect(s.agenteAna?.proximoPasso).toMatch(/consulta marcada para 10\/12\/2026 às 15h30 \(mantida\)/);
    const avisos = avisosConsulta(s);
    expect(avisos).toHaveLength(1);
    expect(avisos[0]).toMatchObject({ tipo: 'triagem', prioridade: true });
    expect(avisos[0]?.texto).toContain('Posso tirar uma dúvida ??');
    expect(avisos[0]?.texto).toMatch(/consulta continua marcada/);
    expect(s.timeline.some(t => t.evento.startsWith('Aviso para a equipe: Cliente com consulta marcada'))).toBe(true);
    // A resposta fica na conversa, ligada à mensagem do cliente, e a mensagem do cliente fica concluída.
    const resposta = s.mensagens.find(m => m.respostaAnaDe === c.messageId);
    expect(resposta?.texto).toBe(TEXTO_EQUIPE('Natally'));
    expect(resposta?.idExterno).toBe('wamid-resp');
    expect(s.mensagens.find(m => m.id === c.messageId)?.iaExecucao?.estado).toBe('concluida');
  });

  it('depois da passagem, a Anne não responde mais nesta conversa e não abre outro aviso', async () => {
    const c = cenario('Posso tirar uma dúvida ??');
    await rodar(c);
    mocks.enviar.mockClear();
    const id = c.nova('É sobre a pensão do meu filho');
    await rodar(c, id);
    expect(mocks.enviar).not.toHaveBeenCalled();
    expect(mocks.gerar).not.toHaveBeenCalled();
    expect(avisosConsulta(c.ler())).toHaveLength(1);
    consultaIntacta(c.ler());
  });

  it('sem nome confiável o texto começa só com "Claro! 😊"', async () => {
    const c = cenario('Posso tirar uma dúvida ??', { semNome: true });
    await rodar(c);
    expect(enviados()).toEqual([TEXTO_EQUIPE()]);
  });

  it('com a IA pausada a passagem também acontece (texto fixo, sem modelo)', async () => {
    const c = cenario('Posso tirar uma dúvida ??', { estado: { anaPausa: { ativa: true, desde: '2026-12-10T11:00:00.000Z', motivo: 'teste' } } as Partial<OfficeState> });
    await rodar(c);
    expect(mocks.gerar).not.toHaveBeenCalled();
    expect(enviados()).toEqual([TEXTO_EQUIPE('Natally')]);
    expect(c.ler().agenteAna?.humano).toBe(true);
  });
});

describe('tabela obrigatória pelo servidor', () => {
  it.each([
    'Posso tirar uma dúvida?', 'Queria perguntar uma coisa', 'Tenho uma dúvida sobre meu processo', 'Posso falar com a doutora?',
    'Preciso de ajuda', 'Minha dúvida é sobre pensão', 'Não quero cancelar, só tirar uma dúvida',
  ])('"%s" → equipe', async texto => {
    const c = cenario(texto);
    await rodar(c);
    expect(mocks.gerar).not.toHaveBeenCalled();
    semAgenda();
    expect(enviados()).toEqual([TEXTO_EQUIPE('Natally')]);
    expect(c.ler().agenteAna?.humano).toBe(true);
    expect(avisosConsulta(c.ler())).toHaveLength(1);
    consultaIntacta(c.ler());
  });

  it('"Qual é o horário da minha consulta?" → horário do recibo, sem passar para a equipe', async () => {
    const c = cenario('Qual é o horário da minha consulta?');
    await rodar(c);
    expect(mocks.gerar).not.toHaveBeenCalled();
    semAgenda();
    expect(enviados()).toEqual(['Sua consulta com a Dra. Carolina está marcada para hoje, quinta-feira, 10/12, às 15h30.']);
    expect(mocks.enviar.mock.calls[0]?.[0].permitirEncaminhamento).toBe(false);
    expect(c.ler().agenteAna?.humano).toBeFalsy();
    expect(avisosConsulta(c.ler())).toHaveLength(0);
    consultaIntacta(c.ler());
  });

  it('"Pode me mandar o link?" → link do recibo', async () => {
    const c = cenario('Pode me mandar o link?', { link: true });
    await rodar(c);
    expect(enviados()).toEqual([`Segue o link da sua consulta com a Dra. Carolina, marcada para hoje, quinta-feira, 10/12, às 15h30:\n${LINK}`]);
    expect(c.ler().agenteAna?.humano).toBeFalsy();
  });

  it('"Pode me mandar o link?" sem link no recibo → equipe, sem inventar link', async () => {
    const c = cenario('Pode me mandar o link?');
    await rodar(c);
    expect(enviados()).toEqual([TEXTO_EQUIPE('Natally')]);
    expect(avisosConsulta(c.ler())[0]?.texto).toMatch(/link da consulta/);
  });

  it('"Quero remarcar minha consulta" → fluxo de remarcação de sempre (nunca a equipe nem a pergunta)', async () => {
    mocks.ocupados.mockResolvedValue([]);
    const c = cenario('Quero remarcar minha consulta');
    await rodar(c);
    expect(enviados()).not.toContain(TEXTO_EQUIPE('Natally'));
    expect(enviados().some(t => PERGUNTA_ERRADA.test(t))).toBe(false);
    expect(mocks.cancelar).not.toHaveBeenCalled();
    expect(c.ler().agenteAna?.alteracaoConsulta).toBe('remarcar');
    expect(c.ler().consultaAgendada).toBe(inicio);
  });

  it('"Preciso cancelar minha consulta" → cancelamento com confirmação (nada cancelado ainda)', async () => {
    const c = cenario('Preciso cancelar minha consulta');
    await rodar(c);
    expect(enviados()).toHaveLength(1);
    expect(enviados()[0]).toMatch(/^Quer mesmo cancelar a sua consulta de quinta-feira, 10\/12, às 15h30\?/);
    expect(mocks.cancelar).not.toHaveBeenCalled();
    expect(c.ler().consultaAgendada).toBe(inicio);
    expect(c.ler().agenteAna?.humano).toBeFalsy();
  });

  it('"Obrigada" → sem resposta (regra de sempre para agradecimento curto), consulta intacta', async () => {
    const c = cenario('Obrigada');
    await rodar(c);
    expect(mocks.enviar).not.toHaveBeenCalled();
    expect(mocks.gerar).not.toHaveBeenCalled();
    consultaIntacta(c.ler());
    expect(c.ler().agenteAna?.humano).toBeFalsy();
  });

  it('"Muito obrigada, doutora!" → resposta de contexto', async () => {
    const c = cenario('Muito obrigada, doutora!');
    await rodar(c);
    expect(enviados()).toEqual(['Por nada! 😊 Sua consulta com a Dra. Carolina continua marcada para hoje, quinta-feira, 10/12, às 15h30.']);
  });

  it('"Até mais tarde" → resposta de contexto', async () => {
    const c = cenario('Até mais tarde');
    await rodar(c);
    expect(mocks.gerar).not.toHaveBeenCalled();
    expect(enviados()).toEqual(['Até lá! 😊 Sua consulta com a Dra. Carolina continua marcada para hoje, quinta-feira, 10/12, às 15h30.']);
    consultaIntacta(c.ler());
  });
});

describe('turno em pedaços e erros de digitação', () => {
  it('"Oi" + "posso" + "tirar uma duvda" → uma passagem só', async () => {
    const c = cenario('', { textos: ['Oi', 'posso', 'tirar uma duvda'] });
    await rodar(c);
    expect(enviados()).toEqual([TEXTO_EQUIPE('Natally')]);
    expect(avisosConsulta(c.ler())).toHaveLength(1);
  });
  it('"vc pode me ajuda?" → equipe', async () => {
    const c = cenario('vc pode me ajuda?');
    await rodar(c);
    expect(enviados()).toEqual([TEXTO_EQUIPE('Natally')]);
  });
});

describe('trava da resposta do modelo', () => {
  it('modelo que pergunta "remarcar ou cancelar" sem pedido do cliente: nada dele sai, a equipe assume', async () => {
    mocks.gerar.mockResolvedValue({ acao: 'enviar', mensagem: 'Você já tem uma consulta marcada para Quinta-feira, 10/12, às 15h30. Deseja remarcar ou cancelar esse agendamento?', motivo_aprovacao: '', intencao: 'duvida_geral', urgente: false, encaminhar_humano: false, dados_coletados: { nome: '', cpf: '', assunto: '', email: '' }, proximo_passo: '' });
    const c = cenario('Bom dia');
    await rodar(c);
    expect(mocks.gerar).toHaveBeenCalledOnce();
    expect(enviados()).toEqual([TEXTO_EQUIPE('Natally')]);
    expect(c.ler().agenteAna?.humano).toBe(true);
    consultaIntacta(c.ler());
  });
});

describe('falhas no envio da passagem', () => {
  it('canal desligado: a passagem fica gravada e o aviso diz que a mensagem não saiu', async () => {
    mocks.enviar.mockResolvedValue({ ok: true, simulado: true, canal: 'ultramsg' });
    const c = cenario('Posso tirar uma dúvida ??');
    await rodar(c);
    const s = c.ler();
    expect(s.agenteAna?.humano).toBe(true);
    expect(avisosConsulta(s)[0]?.texto).toMatch(/não saiu/);
    expect(s.mensagens.some(m => m.respostaAnaDe === c.messageId)).toBe(false);
  });
  it('falha incerta do canal: nunca reenvia sozinho e o aviso pede conferência no WhatsApp', async () => {
    mocks.enviar.mockRejectedValue(new Error('UltraMsg sem resposta'));
    const c = cenario('Posso tirar uma dúvida ??');
    await rodar(c);
    expect(mocks.enviar).toHaveBeenCalledOnce();
    const s = c.ler();
    expect(s.agenteAna?.humano).toBe(true);
    expect(avisosConsulta(s)).toHaveLength(1);
    expect(avisosConsulta(s)[0]?.texto).toMatch(/incerto/);
    expect(s.mensagens.find(m => m.id === c.messageId)?.iaExecucao?.estado).toBe('incerta');
    expect(s.mensagens.some(m => m.respostaAnaDe === c.messageId)).toBe(false);
  });
});
