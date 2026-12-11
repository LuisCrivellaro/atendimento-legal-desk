// A Anne nunca usa o que o cliente apagou para todos no WhatsApp (11/12/2026). Registro em
// docs/ATENDIMENTO_MENSAGEM_APAGADA_2026-12-11.md; regras em `exclusao-whatsapp.ts` e `turno-cliente.ts`.
//
// Regras puras (turno, contexto, nome, recuperação, cobrança de horário) e a Anne de ponta a ponta com o banco em
// memória, modelo, agenda e WhatsApp simulados (o mesmo de anne-audio-silencio.test.ts).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';
import { processarAna } from '@/lib/atendimento/ana.server';
import { type Conversa, type Mensagem } from '@/lib/mock-data';
import { conversas } from '@/test/dados-ficticios';
import { defaultState } from '@/lib/office';
import { decidirAgrupamento, soltarAgrupadasCom, substitutaDaApagada, turnoDoCliente } from '@/lib/atendimento/turno-cliente';
import { precisaRecuperar } from '@/lib/atendimento/ana-recovery.server';
import { podeExecutarAna } from '@/lib/atendimento/ana-execution';
import { contextoPersistente, historicoContato, nomeConhecido } from '@/lib/atendimento/ana-contexto';
import { pedidoSemResposta } from '@/lib/atendimento/consulta-processual/recuperacao';
import { ultimaParaAnne } from '@/lib/atendimento/audio-anne';
import { decidirFollowupVendedor } from '@/lib/atendimento/vendedor';
import { APAGADA_PELO_WHATSAPP } from '@/lib/atendimento/exclusao-whatsapp';
import type { AnaResult } from '@/lib/atendimento/ana-rules';

const mocks = vi.hoisted(() => ({ gerar: vi.fn(), reservar: vi.fn(), enviar: vi.fn(), remarcar: vi.fn(), cancelar: vi.fn(), ocupados: vi.fn() }));
vi.mock('@/lib/atendimento/ana-relacionamento.server', () => ({ reconhecerRelacionamentoAna: async () => ({ identidade: { tipo: 'nao_encontrado' }, rel: { situacao: 'novo_lead', consultaInicial: true, quantidadeProcessos: 0 }, nome: '' }) }));
vi.mock('@/lib/atendimento/ana.functions', () => ({ gerarRespostaAna: mocks.gerar }));
vi.mock('@/lib/atendimento/projuris-agenda.server', () => ({
  cancelarAgenda: (_d: unknown, _o: unknown, ...a: unknown[]) => (mocks.cancelar as (...x: unknown[]) => unknown)(...a),
  remarcarAgenda: (_d: unknown, _o: unknown, ...a: unknown[]) => (mocks.remarcar as (...x: unknown[]) => unknown)(...a),
  reservarAgenda: (_d: unknown, _o: unknown, ...a: unknown[]) => (mocks.reservar as (...x: unknown[]) => unknown)(...a),
  ocupadosAgenda: (_d: unknown, _o: unknown, ...a: unknown[]) => (mocks.ocupados as (...x: unknown[]) => unknown)(...a),
}));
vi.mock('@/lib/atendimento/envio.functions', () => ({ enviarMensagemSistema: mocks.enviar }));

// Segunda-feira, 30/11/2026, 11:50 em São Paulo.
const AGORA = new Date('2026-11-30T14:50:00.000Z');
const HOJE_14 = '2026-11-30T17:00:00.000Z';
const TER_9 = '2026-12-01T12:00:00.000Z';
const TER_1730 = '2026-12-01T20:30:00.000Z';
const OFERTA = [HOJE_14, TER_9, TER_1730];
const TEL = '5511999600306';
const OFERTA_TEXTO = 'Nossa primeira consulta é on-line e gratuita.\nTemos horários hoje (segunda-feira, 30/11) às 14h, ou terça-feira (01/12) às 9h ou às 17h30.\nQual fica melhor para você?';
const APAGADA = { em: '2026-11-30T14:50:30.000Z', por: APAGADA_PELO_WHATSAPP };

const resultado = (mensagem: string, intencao: AnaResult['intencao'] = 'duvida_geral'): AnaResult => ({ acao: 'enviar', mensagem, motivo_aprovacao: '', intencao, urgente: false, encaminhar_humano: false, dados_coletados: { nome: '', cpf: '', assunto: '', email: '' }, proximo_passo: '' });

function conversaInicial(extra: Partial<Conversa> = {}): Conversa {
  const fixture = conversas[0]!;
  return {
    ...fixture, consultaAgendada: undefined, modoIA: 'Automática', tipoClienteAgenda: 'novo', etapa: 'inicial', avisosEquipe: [],
    agenteAna: { apresentado: true, agendaReal: true, tipoCliente: 'novo', telefone: TEL, horariosTeste: OFERTA, horariosApresentados: OFERTA, listasHorarios: 1, dados: { nome: '', cpf: '', assunto: '', email: '' } },
    mensagens: [
      { id: `ultramsg:${TEL}:oi`, de: 'cliente', canal: 'ultramsg', texto: 'Oi, boa tarde', hora: '11:40', dataHora: '2026-11-30T14:40:00.000Z', iaProcessada: true, iaExecucao: { estado: 'concluida', tentativas: 1, desde: '2026-11-30T14:40:01.000Z' } },
      { id: 'oferta', de: 'escritorio', canal: 'ultramsg', texto: OFERTA_TEXTO, hora: '11:40', dataHora: '2026-11-30T14:40:05.000Z', autor: 'Ana · assistente virtual', respostaAnaDe: `ultramsg:${TEL}:oi`, status: 'enviada' },
    ],
    ...extra,
  };
}

let seq = 0;
const texto = (t: string, quando: string, extra: Partial<Mensagem> = {}): Mensagem => ({ id: `ultramsg:${TEL}:t${++seq}`, de: 'cliente', canal: 'ultramsg', texto: t, hora: '11:50', dataHora: quando, recebidaEm: quando, ...extra });
const seg = (s: number) => new Date(AGORA.getTime() + s * 1000).toISOString();

/** Banco em memória com gravação condicional por versão (igual a `.eq('updated_at', ...)` no Supabase). */
function criarBanco(inicial: Conversa) {
  const estado = { conversa: JSON.parse(JSON.stringify(inicial)) as Conversa, versao: 1 };
  const config = { agente_ativo: true, canal_ativo: 'ultramsg', modo_teste: true };
  const contato = { contato_externo: TEL, telefone_ficticio: TEL, status: 'liberado' };
  const db = {
    from(table: string) {
      let patch: { dados: Conversa } | undefined;
      let atualizando = false;
      const filtros: Record<string, unknown> = {};
      const resultadoConsulta = () => {
        if (table === 'casos') {
          if (atualizando && patch) {
            if (filtros['updated_at'] !== undefined && filtros['updated_at'] !== String(estado.versao)) return { error: null, data: [] };
            estado.conversa = JSON.parse(JSON.stringify(patch.dados)) as Conversa; estado.versao++;
            return { error: null, data: [{ id: 'caso-teste' }] };
          }
          return { error: null, data: { owner_id: 'owner-teste', dados: JSON.parse(JSON.stringify(estado.conversa)) as Conversa, updated_at: String(estado.versao) } };
        }
        return { error: null, data: table === 'checklist_itens' ? [] : table === 'office_workspace' ? { dados: defaultState } : table === 'atendimento_canal_config' ? config : contato };
      };
      const query: Record<string, unknown> = {
        select: () => query, eq: (k: string, v: unknown) => { filtros[k] = v; return query; }, gte: () => query, order: () => query, limit: () => query, in: () => query,
        update: (v: { dados: Conversa }) => { patch = v; atualizando = true; return query; },
        single: async () => resultadoConsulta(), maybeSingle: async () => resultadoConsulta(),
        then: (resolve: (v: unknown) => unknown) => Promise.resolve(resultadoConsulta()).then(resolve),
      };
      return query;
    },
    rpc: vi.fn(async () => ({ error: null })),
  };
  return {
    estado, db: db as unknown as SupabaseClient<Database>,
    get c() { return estado.conversa; },
    /** Grava mensagens como o webhook, sem chamar a Anne. */
    gravar(...ms: Mensagem[]) { estado.conversa = { ...estado.conversa, mensagens: [...estado.conversa.mensagens, ...ms] }; estado.versao++; return ms.map(m => m.id); },
    /** O cliente apagou para todos no WhatsApp (como a leitura do chat grava). */
    apagar(id: string) { estado.conversa = { ...estado.conversa, mensagens: estado.conversa.mensagens.map(m => m.id === id ? { ...m, apagadaParaTodos: APAGADA } : m) }; estado.versao++; },
    anne() { return estado.conversa.mensagens.filter(m => m.de === 'escritorio' && m.id !== 'oferta'); },
  };
}
const req = () => new Request('http://localhost:8080');
const historicoDoModelo = (chamada: number) => (mocks.gerar.mock.calls[chamada]![1] as { historico: { id: string; texto: string }[] }).historico;

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(AGORA);
  mocks.gerar.mockResolvedValue(resultado('Claro! Nossa consulta inicial é on-line e gratuita.'));
  mocks.reservar.mockImplementation(async (_id: string, inicio: string) => ({ id: `evento-${inicio}`, inicio, meetUrl: 'https://meet.google.com/abc-defg-hij' }));
  mocks.ocupados.mockResolvedValue([]);
  let envio = 0;
  mocks.enviar.mockImplementation(async () => ({ simulado: false, idExterno: `envio-${++envio}` }));
});
afterEach(() => { vi.useRealTimers(); });

describe('para a Anne, o que o cliente apagou não existe (regras puras)', () => {
  it('a última mensagem que conta pula a apagada do cliente; a apagada da equipe continua contando', () => {
    const t1 = texto('Oi', seg(0)); const t2 = texto('Meu CPF é 123', seg(1), { apagadaParaTodos: APAGADA });
    expect(ultimaParaAnne([t1, t2])?.id).toBe(t1.id);
    expect(ultimaParaAnne([t2])).toBeUndefined();
    // Resposta da equipe apagada depois: o cliente já foi atendido; a Anne não volta a responder o texto dele.
    const daEquipe: Mensagem = { id: 'equipe', de: 'escritorio', texto: 'Já te respondo', hora: '11:51', apagadaParaTodos: APAGADA };
    expect(ultimaParaAnne([t1, daEquipe])?.id).toBe('equipe');
  });

  it('a apagada nunca é executada nem retomada pela recuperação', () => {
    expect(podeExecutarAna(texto('Oi', seg(0), { apagadaParaTodos: APAGADA }))).toBe(false);
    expect(podeExecutarAna(texto('Oi', seg(0), { apagadaParaTodos: APAGADA, iaExecucao: { estado: 'aguardando', tentativas: 1, desde: seg(0), retryEm: seg(1) } }), AGORA.getTime() + 60_000)).toBe(false);
    const so = conversaInicial(); so.mensagens.push(texto('Quero marcar', seg(0), { apagadaParaTodos: APAGADA }));
    expect(precisaRecuperar(so, AGORA.getTime() + 91_000)).toBe(false);
    // O texto real antes da apagada continua recuperável.
    const c = conversaInicial(); const t = texto('Quero marcar uma consulta', seg(0)); c.mensagens.push(t, texto('esquece', seg(3), { apagadaParaTodos: APAGADA }));
    expect(precisaRecuperar(c, AGORA.getTime() + 91_000)).toBe(true);
    expect(pedidoSemResposta(so, new Date(AGORA.getTime() + 10 * 60_000))).toBeUndefined();
  });

  it('agrupamento: a apagada encerra a própria vez e devolve a vez ao texto que sobrou', () => {
    const c = conversaInicial(); const t1 = texto('Boa tarde', seg(0)); const t2 = texto('Hoje às 14h', seg(2), { apagadaParaTodos: APAGADA });
    c.mensagens.push(t1, t2);
    const opcoes = { janelaMs: 4000, maximoMs: 12000 };
    expect(decidirAgrupamento(c, 'ultramsg', t2.id, AGORA.getTime() + 8000, opcoes)).toEqual({ acao: 'processar', mensagemId: t1.id, mensagens: 1 });
    expect(decidirAgrupamento(c, 'ultramsg', t1.id, AGORA.getTime() + 8000, opcoes)).toEqual({ acao: 'processar', mensagemId: t1.id, mensagens: 1 });
    // Sozinha (ou depois de uma resposta), a apagada não faz ninguém responder.
    const so = conversaInicial(); const a = texto('Hoje às 14h', seg(0), { apagadaParaTodos: APAGADA }); so.mensagens.push(a);
    expect(decidirAgrupamento(so, 'ultramsg', a.id, AGORA.getTime() + 8000, opcoes)).toEqual({ acao: 'encerrar', motivo: 'apagada' });
  });

  it('turno e histórico do modelo não levam o texto apagado; a apresentação apagada não vira nome', () => {
    const c = conversaInicial(); const t1 = texto('Meu nome é Joana Prado', seg(0), { apagadaParaTodos: APAGADA }); const t2 = texto('Quero marcar uma consulta', seg(2));
    c.mensagens.push(t1, t2);
    expect(turnoDoCliente(c, 'ultramsg', t2.id).ids).toEqual([t2.id]);
    expect(historicoContato(c, 'ultramsg').map(m => m.id)).not.toContain(t1.id);
    const historico = contextoPersistente(c, 'ultramsg').historico;
    expect(historico.map(m => m.id)).not.toContain(t1.id);
    expect(JSON.stringify(historico)).not.toMatch(/Joana|Mensagem apagada/);
    expect(nomeConhecido(c, 'ultramsg')).toBe('');
    const { apagadaParaTodos: _apagada, ...original } = t1;
    const semApagar = conversaInicial(); semApagar.mensagens.push(original);
    expect(nomeConhecido(semApagar, 'ultramsg')).toMatch(/Joana/);
  });

  it('substituta: só o texto real mais novo, ainda sem resposta (livre ou agrupado com a apagada)', () => {
    const c = conversaInicial(); const t1 = texto('Boa tarde', seg(0), { iaProcessada: true }); const t2 = texto('Hoje às 14h', seg(2), { apagadaParaTodos: APAGADA });
    c.mensagens.push(t1, t2);
    // t1 já processada por outra vez (não agrupada com t2): nada a responder de novo.
    expect(substitutaDaApagada(c, 'ultramsg', t2.id)).toBeUndefined();
    c.mensagens[c.mensagens.length - 2] = { ...t1, agrupadaCom: t2.id };
    expect(substitutaDaApagada(c, 'ultramsg', t2.id)).toBe(t1.id);
    const solta = soltarAgrupadasCom(c, t2.id).mensagens.find(m => m.id === t1.id)!;
    expect(solta.iaProcessada).toBeUndefined();
    expect(solta.agrupadaCom).toBeUndefined();
    // Mensagem da equipe depois da apagada: o turno já foi atendido.
    c.mensagens.push({ id: 'equipe', de: 'escritorio', canal: 'ultramsg', texto: 'Oi!', hora: '11:52' });
    expect(substitutaDaApagada(c, 'ultramsg', t2.id)).toBeUndefined();
  });

  it('cobrança de horário: a resposta apagada não conta como resposta, mas uma recusa apagada ainda impede a cobrança', () => {
    const depois = new Date('2026-12-01T15:00:00.000Z');
    const base = conversaInicial();
    const resposta = conversaInicial({ mensagens: [...base.mensagens, texto('Hoje às 14h', '2026-11-30T14:45:00.000Z', { apagadaParaTodos: APAGADA })] });
    expect(decidirFollowupVendedor({ ligado: true, modo: 'Automática', conversa: resposta }, depois)).toEqual({ ofertaEm: '2026-11-30T14:40:05.000Z' });
    const recusa = conversaInicial({ mensagens: [...base.mensagens, texto('Não tenho interesse, obrigada', '2026-11-30T14:45:00.000Z', { apagadaParaTodos: APAGADA })] });
    expect(decidirFollowupVendedor({ ligado: true, modo: 'Automática', conversa: recusa }, depois)).toBeUndefined();
  });
});

describe('a Anne de ponta a ponta com mensagem apagada', () => {
  it('a única mensagem nova foi apagada: nada sai, o modelo e a agenda não são chamados, a conversa não muda', async () => {
    const h = criarBanco(conversaInicial());
    const [tId] = h.gravar(texto('Quero marcar para hoje às 14h', seg(0), { apagadaParaTodos: APAGADA }));
    const antes = JSON.stringify(h.c);
    await processarAna(h.db, 'caso-teste', tId!, req());
    expect(mocks.gerar).not.toHaveBeenCalled();
    expect(mocks.ocupados).not.toHaveBeenCalled();
    expect(mocks.reservar).not.toHaveBeenCalled();
    expect(mocks.enviar).not.toHaveBeenCalled();
    expect(JSON.stringify(h.c)).toBe(antes);
  });

  it('o cliente escreveu duas mensagens e apagou a segunda antes da resposta: a Anne responde à primeira, sem ver a apagada', async () => {
    const h = criarBanco(conversaInicial());
    const [t1, t2] = h.gravar(texto('Vocês atendem por vídeo?', seg(0)), texto('Meu CPF é 123.456.789-00', seg(2)));
    h.apagar(t2!);
    await processarAna(h.db, 'caso-teste', t2!, req());
    expect(mocks.gerar).toHaveBeenCalledTimes(1);
    expect(historicoDoModelo(0).map(m => m.id)).not.toContain(t2);
    expect(JSON.stringify(mocks.gerar.mock.calls[0])).not.toContain('123.456.789-00');
    expect(mocks.enviar).toHaveBeenCalledTimes(1);
    expect(mocks.enviar.mock.calls[0]![0]).toMatchObject({ mensagemOrigem: t1 });
    expect(h.anne()[0]?.respostaAnaDe).toBe(t1);
    // A apagada continua no mesmo lugar, com o texto guardado, e nunca é respondida.
    expect(h.c.mensagens.find(m => m.id === t2)).toMatchObject({ texto: 'Meu CPF é 123.456.789-00', apagadaParaTodos: APAGADA });
    expect(h.c.mensagens.some(m => m.respostaAnaDe === t2)).toBe(false);
  });

  it('o cliente apagou enquanto a resposta era escrita: a resposta escrita com o texto apagado não sai; o que sobrou é respondido uma vez', async () => {
    const h = criarBanco(conversaInicial());
    const [t1, t2] = h.gravar(texto('Vocês atendem por vídeo?', seg(0)), texto('Tenho uma dívida de 50 mil', seg(2)));
    mocks.gerar
      .mockImplementationOnce(async () => { h.apagar(t2!); return resultado('Sobre a dívida de 50 mil, a Dra. Carolina pode ajudar.'); })
      .mockResolvedValueOnce(resultado('Sim! Nossa consulta inicial é on-line e gratuita.'));
    await processarAna(h.db, 'caso-teste', t2!, req());
    expect(mocks.gerar).toHaveBeenCalledTimes(2);
    expect(historicoDoModelo(1).map(m => m.id)).not.toContain(t2);
    expect(mocks.enviar).toHaveBeenCalledTimes(1);
    const enviado = mocks.enviar.mock.calls[0]![0] as { texto: string; mensagemOrigem: string };
    expect(enviado.mensagemOrigem).toBe(t1);
    expect(enviado.texto).not.toMatch(/dívida|50 mil/);
    expect(h.anne()).toHaveLength(1);
    expect(h.c.mensagens.find(m => m.id === t2)?.iaExecucao?.estado).toBe('concluida');
    // Webhook repetido da apagada: nada de novo sai.
    await processarAna(h.db, 'caso-teste', t2!, req());
    expect(mocks.enviar).toHaveBeenCalledTimes(1);
  });

  it('mensagem já respondida e apagada depois: a Anne não responde de novo', async () => {
    const h = criarBanco(conversaInicial());
    const [t1] = h.gravar(texto('Vocês atendem por vídeo?', seg(0)));
    await processarAna(h.db, 'caso-teste', t1!, req());
    expect(mocks.enviar).toHaveBeenCalledTimes(1);
    h.apagar(t1!);
    await processarAna(h.db, 'caso-teste', t1!, req());
    expect(mocks.gerar).toHaveBeenCalledTimes(1);
    expect(mocks.enviar).toHaveBeenCalledTimes(1);
  });
});
