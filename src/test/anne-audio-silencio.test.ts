// A Anne nunca responde áudio (07/12/2026, pedido da Dra. Carolina): "Quando o cliente mandar um áudio, ele
// simplesmente não fala nada." Nem "não respondo áudio por aqui", nem pedido para escrever. Registro em
// docs/ANNE_AUDIO_SILENCIO_2026-12-07.md.
//
// Regras puras (`audio-anne.ts`, turno, recuperação, retomada da pausa da IA) e a Anne de ponta a ponta com banco em
// memória, modelo, agenda e WhatsApp simulados (o mesmo banco de anne-turno-agendamento.test.ts).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';
import { processarAna } from '@/lib/atendimento/ana.server';
import { type Conversa, type Mensagem } from '@/lib/mock-data';
import { conversas } from '@/test/dados-ficticios';
import { defaultState } from '@/lib/office';
import { needsReply } from '@/lib/atendimento';
import { aguardarAgrupamento, decidirAgrupamento } from '@/lib/atendimento/turno-cliente';
import { motivoEsgotada, precisaRecuperar } from '@/lib/atendimento/ana-recovery.server';
import { mensagemParaRetomar } from '@/lib/atendimento/pausa-ia';
import { autorizaEnvioAna } from '@/lib/atendimento/ana-execution';
import { contextoPersistente } from '@/lib/atendimento/ana-contexto';
import { pedidoSemResposta } from '@/lib/atendimento/consulta-processual/recuperacao';
import { avisosPendentes, resolverAviso } from '@/lib/atendimento/avisos-equipe';
import { fraseSobreAudio, idAvisoRespostaAudio, PREFIXO_AVISO_AUDIO, registrarAvisoAudio, semMencaoAudio, textoAvisoAudio, TEXTO_AVISO_RESPOSTA_AUDIO, ultimaParaAnne } from '@/lib/atendimento/audio-anne';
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
/** Qualquer frase sobre áudio que a Dra. não quer ver sair. */
const SOBRE_AUDIO = /[áa]udio|mensage(?:m|ns) de voz|ouvir|escutar|por escrito/i;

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
const audio = (quando: string, extra: Partial<Mensagem> = {}): Mensagem => ({ id: `ultramsg:${TEL}:a${++seq}`, de: 'cliente', canal: 'ultramsg', tipo: 'audio', texto: '', arquivo: '[audio recebido pelo WhatsApp]', hora: '11:50', dataHora: quando, recebidaEm: quando, ...extra });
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
  const h = {
    estado, db: db as unknown as SupabaseClient<Database>, rpc: db.rpc,
    get c() { return estado.conversa; },
    /** Grava mensagens como o webhook, sem chamar a Anne. */
    gravar(...ms: Mensagem[]) { estado.conversa = { ...estado.conversa, mensagens: [...estado.conversa.mensagens, ...ms] }; estado.versao++; return ms.map(m => m.id); },
    anne() { return estado.conversa.mensagens.filter(m => m.de === 'escritorio' && m.id !== 'oferta'); },
  };
  return h;
}
const req = () => new Request('http://localhost:8080');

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

describe('para a Anne, o áudio do cliente não existe (regras puras)', () => {
  it('a última mensagem que conta pula o áudio do cliente; o áudio da equipe conta', () => {
    const t = texto('Oi', seg(0)); const a = audio(seg(1));
    expect(ultimaParaAnne([t, a])?.id).toBe(t.id);
    expect(ultimaParaAnne([a])).toBeUndefined();
    const daEquipe: Mensagem = { id: 'voz-equipe', de: 'escritorio', tipo: 'audio', texto: '', hora: '11:51' };
    expect(ultimaParaAnne([t, a, daEquipe])?.id).toBe('voz-equipe');
  });

  it('texto e logo depois áudio: o webhook do texto continua na vez (antes ele cedia ao áudio e ninguém respondia)', () => {
    const c = conversaInicial(); const t = texto('Quero marcar uma consulta', seg(0)); const a = audio(seg(1));
    c.mensagens.push(t, a);
    const opcoes = { janelaMs: 4000, maximoMs: 12000 };
    expect(decidirAgrupamento(c, 'ultramsg', t.id, AGORA.getTime() + 2000, opcoes)).toMatchObject({ acao: 'esperar' });
    expect(decidirAgrupamento(c, 'ultramsg', t.id, AGORA.getTime() + 5000, opcoes)).toEqual({ acao: 'processar', mensagemId: t.id, mensagens: 1 });
    // O próprio áudio nunca processa nada, nem repetido.
    expect(decidirAgrupamento(c, 'ultramsg', a.id, AGORA.getTime() + 5000, opcoes)).toEqual({ acao: 'encerrar', motivo: 'audio' });
  });

  it('texto, áudio e outro texto: a mensagem mais nova responde ao turno dos dois textos, sem o áudio', () => {
    const c = conversaInicial(); const t1 = texto('Boa tarde', seg(0)); const a = audio(seg(1)); const t2 = texto('Hoje às 14h', seg(2));
    c.mensagens.push(t1, a, t2);
    expect(decidirAgrupamento(c, 'ultramsg', t1.id, AGORA.getTime() + 8000, { janelaMs: 4000 })).toEqual({ acao: 'encerrar', motivo: 'mais_nova' });
    expect(decidirAgrupamento(c, 'ultramsg', t2.id, AGORA.getTime() + 8000, { janelaMs: 4000 })).toEqual({ acao: 'processar', mensagemId: t2.id, mensagens: 2 });
  });

  it('áudio que chega durante a espera do agrupamento não tira a vez do texto', async () => {
    const c = conversaInicial(); const t = texto('Quero marcar uma consulta', seg(0));
    c.mensagens.push(t);
    let relogio = AGORA.getTime() + 500;
    const r = await aguardarAgrupamento({
      ler: async () => c, canal: 'ultramsg', mensagemId: t.id, opcoes: { janelaMs: 4000, maximoMs: 12000 }, agora: () => relogio,
      dormir: async ms => { if (!c.mensagens.some(m => m.tipo === 'audio')) c.mensagens.push(audio(seg(1))); relogio += ms; },
    });
    expect(r).toMatchObject({ mensagemId: t.id, motivo: 'processar' });
  });

  it('recuperação do monitor: o texto antes do áudio é recuperado; o áudio sozinho, nunca', () => {
    const c = conversaInicial(); const t = texto('Quero marcar uma consulta', seg(0)); c.mensagens.push(t, audio(seg(5)));
    expect(precisaRecuperar(c, AGORA.getTime() + 91_000)).toBe(true);
    const so = conversaInicial(); so.mensagens.push(audio(seg(0)));
    expect(precisaRecuperar(so, AGORA.getTime() + 91_000)).toBe(false);
    // Três tentativas esgotadas no texto, com áudio depois: a conversa passa para a equipe com o motivo.
    const esgotada = conversaInicial();
    esgotada.mensagens.push(texto('Oi?', seg(0), { iaProcessada: true, iaExecucao: { estado: 'executando', tentativas: 3, desde: seg(0) } }), audio(seg(5)));
    expect(motivoEsgotada(esgotada, AGORA.getTime() + 120_000)).toMatch(/3 tentativas/);
  });

  it('retomada da pausa da IA e consulta processual pendente também pulam o áudio', () => {
    const c = conversaInicial(); const t = texto('Quero marcar uma consulta', seg(0)); c.mensagens.push(t, audio(seg(5)));
    expect(mensagemParaRetomar(c, { desde: seg(-60) }, AGORA.getTime() + 60_000)).toBe(t.id);
    const so = conversaInicial(); so.mensagens.push(audio(seg(0)));
    expect(mensagemParaRetomar(so, { desde: seg(-60) }, AGORA.getTime() + 60_000)).toBeUndefined();
    expect(pedidoSemResposta(so, new Date(AGORA.getTime() + 10 * 60_000))).toBeUndefined();
  });

  it('o envio da Anne vale para o texto mesmo com áudio depois; texto novo depois ainda barra', () => {
    const c = conversaInicial(); const t = texto('Quero marcar uma consulta', seg(0)); c.mensagens.push(t, audio(seg(5)));
    expect(autorizaEnvioAna(c, t.id, undefined)).toBe(true);
    c.mensagens.push(texto('Alô?', seg(9)));
    expect(autorizaEnvioAna(c, t.id, undefined)).toBe(false);
  });

  it('o modelo não recebe o áudio do cliente no histórico (o da equipe continua)', () => {
    const c = conversaInicial(); const a = audio(seg(0)); const t = texto('Bom dia', seg(1));
    c.mensagens.push(a, t, { id: 'voz-equipe', de: 'escritorio', canal: 'ultramsg', tipo: 'audio', texto: '', arquivo: 'Mensagem de voz (0:05)', hora: '11:52', autor: 'Equipe' });
    const ids = contextoPersistente(c, 'ultramsg').historico.map(m => m.id);
    expect(ids).not.toContain(a.id);
    expect(ids).toContain(t.id);
    expect(ids).toContain('voz-equipe');
  });
});

describe('aviso interno à equipe (nada vai ao cliente)', () => {
  it('áudio no Automático ou no Híbrido: um aviso prioritário, um só por vez; depois de resolvido, o próximo abre outro', () => {
    const a1 = audio(seg(0), { hora: '11:50' }); const a2 = audio(seg(30), { hora: '11:51' });
    let c = conversaInicial({ mensagens: [...conversaInicial().mensagens, a1] });
    c = registrarAvisoAudio(c, a1.id, 'Automática', AGORA);
    expect(avisosPendentes(c)).toEqual([expect.objectContaining({ id: `${PREFIXO_AVISO_AUDIO}${a1.id}`, tipo: 'audio', prioridade: true, texto: textoAvisoAudio('11:50') })]);
    expect(textoAvisoAudio('11:50')).toBe('O cliente mandou um áudio às 11:50. A Anne não responde áudio: ouça e responda pela conversa.');
    c = registrarAvisoAudio({ ...c, mensagens: [...c.mensagens, a2] }, a2.id, 'Automática', AGORA);
    expect(avisosPendentes(c)).toHaveLength(1);
    c = resolverAviso(c, `${PREFIXO_AVISO_AUDIO}${a1.id}`, 'Equipe');
    c = registrarAvisoAudio(c, a2.id, 'Automática', AGORA);
    expect(avisosPendentes(c).map(a => a.id)).toEqual([`${PREFIXO_AVISO_AUDIO}${a2.id}`]);
    // Nenhum aviso vira mensagem: a conversa não ganha mensagem do escritório nem entrada na linha do tempo.
    expect(c.mensagens.filter(m => m.de === 'escritorio')).toHaveLength(1);
    const hibrido = registrarAvisoAudio(conversaInicial({ agenteAna: { humano: true }, mensagens: [a1] }), a1.id, 'Automática', AGORA);
    expect(avisosPendentes(hibrido)).toHaveLength(1);
  });

  it('conversa com a equipe (Humano ou Bloqueado) não ganha aviso: o áudio já fica por último, aguardando resposta', () => {
    const a = audio(seg(0));
    const humano = registrarAvisoAudio(conversaInicial({ modoIA: 'Sugerir', mensagens: [a] }), a.id, 'Automática', AGORA);
    const bloqueado = registrarAvisoAudio(conversaInicial({ agenteAna: { pausa: true }, mensagens: [a] }), a.id, 'Automática', AGORA);
    const padraoHumano = registrarAvisoAudio(conversaInicial({ modoIA: undefined, mensagens: [a] }), a.id, 'Sugerir', AGORA);
    for (const c of [humano, bloqueado, padraoHumano]) { expect(avisosPendentes(c)).toHaveLength(0); expect(needsReply(c)).toBe(true); }
    // Mensagem que não é áudio do cliente não gera aviso de áudio.
    const t = texto('Oi', seg(0));
    expect(avisosPendentes(registrarAvisoAudio(conversaInicial({ mensagens: [t] }), t.id, 'Automática', AGORA))).toHaveLength(0);
  });
});

describe('resposta da Anne sem frase sobre áudio', () => {
  it.each([
    'Não respondo áudio por aqui.',
    'Não consigo ouvir áudios.',
    'Infelizmente não consigo ouvir sua mensagem.',
    'Recebi seu áudio!',
    'Por aqui não abrimos mensagens de voz.',
    'Pode me mandar por escrito?',
    'Poderia escrever em texto, por favor?',
  ])('"%s" é frase sobre áudio', frase => { expect(fraseSobreAudio(frase)).toBe(true); });

  it.each([
    'A Dra. Carolina vai ouvir você na consulta.',
    'Sua audiência está marcada para terça.',
    'O parecer sai por escrito depois da consulta.',
    'Temos horários hoje às 14h ou amanhã às 10h.',
  ])('"%s" fica', frase => { expect(fraseSobreAudio(frase)).toBe(false); });

  it('tira só as frases sobre áudio e mantém o resto do texto como estava', () => {
    expect(semMencaoAudio('Recebi seu áudio! Nossa consulta é on-line e gratuita.')).toEqual({ texto: 'Nossa consulta é on-line e gratuita.', removidas: 1 });
    expect(semMencaoAudio('Olá!\n\nNão consigo abrir mensagens de voz.\nTemos horários hoje às 14h.')).toEqual({ texto: 'Olá!\n\nTemos horários hoje às 14h.', removidas: 1 });
    const intacto = 'Olá, Dra. Carolina atende on-line.\nTemos horários hoje às 14h.';
    expect(semMencaoAudio(intacto)).toEqual({ texto: intacto, removidas: 0 });
  });

  it('resposta que só falava de áudio, ou que só sobra um cumprimento, fica vazia', () => {
    expect(semMencaoAudio('Não respondo áudio por aqui. Pode me mandar por escrito?').texto).toBe('');
    expect(semMencaoAudio('Olá, Maria! Não consigo ouvir áudios por aqui.').texto).toBe('');
    expect(semMencaoAudio('Oi! Não consigo ouvir áudio. Tudo bem?').texto).toBe('');
  });
});

describe('a Anne de ponta a ponta: nada sai por causa de um áudio', () => {
  it('primeira mensagem do cliente novo só com áudio: nenhuma saudação, nenhum horário, nenhum modelo', async () => {
    const a = audio(seg(0));
    const h = criarBanco(conversaInicial({ agenteAna: {}, mensagens: [] }));
    h.gravar(a);
    const antes = JSON.stringify(h.c);
    await processarAna(h.db, 'caso-teste', a.id, req());
    expect(mocks.gerar).not.toHaveBeenCalled();
    expect(mocks.ocupados).not.toHaveBeenCalled();
    expect(mocks.enviar).not.toHaveBeenCalled();
    expect(JSON.stringify(h.c)).toBe(antes);
  });

  it('Automático, áudio e depois texto: a Anne responde ao texto sem citar o áudio, e o modelo nem vê o áudio', async () => {
    mocks.gerar.mockResolvedValue(resultado('Recebi seu áudio! Nossa consulta inicial é on-line e gratuita.'));
    const h = criarBanco(conversaInicial());
    const [aId, tId] = h.gravar(audio(seg(0)), texto('Vocês atendem por vídeo?', seg(3)));
    await processarAna(h.db, 'caso-teste', tId!, req());
    expect(mocks.gerar).toHaveBeenCalledTimes(1);
    const historico = (mocks.gerar.mock.calls[0]![1] as { historico: { id: string }[] }).historico.map(m => m.id);
    expect(historico).not.toContain(aId);
    expect(mocks.enviar).toHaveBeenCalledTimes(1);
    const enviado = (mocks.enviar.mock.calls[0]![0] as { texto: string }).texto;
    expect(enviado).toContain('on-line e gratuita');
    expect(enviado).not.toMatch(SOBRE_AUDIO);
    expect(h.c.mensagens.find(m => m.id === aId)).toMatchObject({ tipo: 'audio' });
    expect(h.c.mensagens.find(m => m.id === aId)?.iaProcessada).toBeUndefined();
  });

  it('Automático, texto e depois áudio: o texto é respondido e o áudio continua por último, aguardando a equipe', async () => {
    const h = criarBanco(conversaInicial());
    const [tId, aId] = h.gravar(texto('Vocês atendem por vídeo?', seg(0)), audio(seg(3)));
    await processarAna(h.db, 'caso-teste', tId!, req());
    expect(mocks.enviar).toHaveBeenCalledTimes(1);
    expect(mocks.enviar.mock.calls[0]![0]).toMatchObject({ mensagemOrigem: tId });
    const ids = h.c.mensagens.map(m => m.id);
    const resposta = h.anne()[0]!;
    expect(resposta.respostaAnaDe).toBe(tId);
    expect(ids.indexOf(resposta.id)).toBeLessThan(ids.indexOf(aId!));
    expect(ids.at(-1)).toBe(aId);
    expect(needsReply(h.c)).toBe(true);
    // O áudio nunca é reivindicado nem respondido pela Anne.
    await processarAna(h.db, 'caso-teste', aId!, req());
    expect(mocks.enviar).toHaveBeenCalledTimes(1);
  });

  it('modelo que responde falando de áudio: nada sai, o texto fica concluído e a equipe recebe aviso', async () => {
    mocks.gerar.mockResolvedValue(resultado('Olá! Não consigo ouvir áudios por aqui. Pode me mandar por escrito?'));
    const h = criarBanco(conversaInicial());
    const [, tId] = h.gravar(audio(seg(0)), texto('Ouviu meu recado?', seg(3)));
    await processarAna(h.db, 'caso-teste', tId!, req());
    expect(mocks.enviar).not.toHaveBeenCalled();
    expect(h.anne()).toHaveLength(0);
    expect(avisosPendentes(h.c)).toEqual(expect.arrayContaining([expect.objectContaining({ id: idAvisoRespostaAudio(tId!), prioridade: true, texto: TEXTO_AVISO_RESPOSTA_AUDIO })]));
    expect(h.c.mensagens.find(m => m.id === tId)?.iaExecucao?.estado).toBe('concluida');
    expect(h.rpc).toHaveBeenCalledWith('registrar_audit_log', expect.objectContaining({ p_acao: 'anneAudio', p_status: 'bloqueado' }));
  });

  it('Híbrido: áudio e texto não fazem a Anne falar (a equipe conduz)', async () => {
    const h = criarBanco(conversaInicial({ agenteAna: { ...conversaInicial().agenteAna, humano: true } }));
    const [aId, tId] = h.gravar(audio(seg(0)), texto('Oi, me responde', seg(3)));
    await processarAna(h.db, 'caso-teste', aId!, req());
    await processarAna(h.db, 'caso-teste', tId!, req());
    expect(mocks.gerar).not.toHaveBeenCalled();
    expect(mocks.enviar).not.toHaveBeenCalled();
  });
});
