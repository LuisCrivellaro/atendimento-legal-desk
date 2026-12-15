// Correção da consulta processual da Anne (03/12/2026): clientes que perguntavam pelo processo ficavam sem resposta,
// inclusive no Híbrido. 38 cenários numerados a partir das categorias do pedido (intenção, Híbrido, identificação,
// quantidade de processos, cenários A–G, falha do ProJuris, mensagem mista, deduplicação e recuperação). Nenhum
// disparo real: ProJuris, modelo, UltraMsg e banco substituídos por dados fictícios.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';
import { type Conversa, type Mensagem } from '@/lib/mock-data';
import { conversas } from '@/test/dados-ficticios';
import { defaultState } from '@/lib/office';
import type { AnaResult } from '@/lib/atendimento/ana-rules';
import { processoDe } from '@/lib/projuris/mapeamento';
import type { AndamentoPJ } from '@/lib/projuris/processos';
import { identificarEstrito, type IdentificacaoEstrita, type PessoaComTelefones } from '@/lib/projuris/identificacao';
import { formaTelefone, mesmoTelefoneEstrito, telefoneDoRemetente, telefoneProvavel } from '@/lib/projuris/telefone';
import { classificarIntencao, normalizarPedido, pedidoAndamentoForte, type ContextoIntencao } from '@/lib/atendimento/consulta-processual/intencao';
import type { ProcessoLido } from '@/lib/atendimento/consulta-processual/dados';
import { conferirDecisao, decidirConsultaProcessual, permissaoConversa, type DecisaoConsulta, type PortasConsultaProcessual } from '@/lib/atendimento/consulta-processual/fluxo';
import { verificarResposta } from '@/lib/atendimento/consulta-processual/verificacao';
import { configEfetivaEscritorio, lerConfigConsultaProcessual, numeroTesteValido } from '@/lib/atendimento/consulta-processual/config';
import { reservarConsulta, type EsperaCpf, type SelecaoProcesso } from '@/lib/atendimento/consulta-processual/estado';
import { ASSINATURA, mensagemEncaminhamentoCurta, mensagemPedirCpf, TEXTO_DUVIDA_JUNTO, TEXTO_ENCAMINHAR_ADVOGADO, TEXTO_FECHAMENTO } from '@/lib/atendimento/consulta-processual/mensagens';
import { pedidoSemResposta } from '@/lib/atendimento/consulta-processual/recuperacao';
import { recuperarPedidosSemResposta } from '@/lib/atendimento/consulta-processual/recuperacao.server';
import { tentarConsultaProcessual } from '@/lib/atendimento/consulta-processual/fluxo.server';
import { novaAutomacao } from '@/lib/atendimento/secretaria/automacoes';
import { horarioDaRespostaNumerica } from '@/lib/atendimento/botoes-horario';
import { pendenciasFernando } from '@/lib/atendimento/relatorio-fernando';
import { processarAna } from '@/lib/atendimento/ana.server';

const mocks = vi.hoisted(() => ({
  indice: vi.fn(), leve: vi.fn(), leveCache: vi.fn(), ativos: vi.fn(), processos: vi.fn(), pessoa: vi.fn(), movimentos: vi.fn(), cpf: vi.fn(),
  gerar: vi.fn(), enviar: vi.fn(), base: vi.fn(), fluxoAntigo: vi.fn(), reservarCodigo: vi.fn(), revisora: vi.fn(),
}));
vi.mock('@/lib/projuris/indice.server', () => ({ identificarClienteProjuris: mocks.indice, indiceCompletoEmCache: () => undefined, indiceLeveEmCache: () => mocks.leveCache(), indiceLeveComPrazo: mocks.leve }));
vi.mock('@/lib/projuris/consultas.server', () => ({ criarConsultasProjuris: () => ({ processosAtivos: mocks.ativos, processosDoCliente: mocks.processos, pessoaAtual: mocks.pessoa, pessoasPorCpf: mocks.cpf }) }));
vi.mock('@/lib/projuris/base.server', () => ({ lerBase: mocks.base, lerTodosAndamentos: mocks.movimentos }));
vi.mock('@/lib/atendimento/ana.functions', () => ({ gerarRespostaAna: mocks.gerar }));
vi.mock('@/lib/atendimento/envio.functions', () => ({ enviarMensagemSistema: mocks.enviar }));
vi.mock('@/lib/atendimento/consulta-processo.server', async importOriginal => ({ ...(await importOriginal<object>()), fluxoProcessoReal: mocks.fluxoAntigo, reservarCodigo: mocks.reservarCodigo }));
vi.mock('@/lib/atendimento/canais/ultramsg', async importOriginal => ({ ...(await importOriginal<object>()), enviarTextoRevisora: mocks.revisora }));
afterEach(() => { vi.useRealTimers(); });

// ---------- Dados fictícios ----------
const AGORA = new Date('2026-11-30T14:00:00Z'); // segunda-feira, 11h em São Paulo
const TEL = '5511990000001';
const TEL_PT = '351912345678';
const PESSOA = { codigo: 101, nome: 'MARINA FICTÍCIA SOUZA' };
const CPF_FICTICIO = '529.982.247-25';
const ABERTURA = 'Certo, Marina. Sou membro da equipe da Dra Carolina, e já verifiquei a situação de seu processo.';
const parte = (codigo: number, nome: string, participacao: string, cliente = false) => ({ codigoPessoaEnvolvido: codigo, nomePessoaEnvolvido: nome, participacao, flagCliente: cliente });
function bruto(codigo: number, numero: string, classe: string, contraria: string): Record<string, unknown> {
  return {
    codigoProcesso: codigo, processoNumeroWs: [{ numeroDoProcesso: numero, principal: true }], classeCnj: { chave: 1, valor: classe },
    situacaoProcesso: { chave: 7, valor: 'Ativo' }, segredoJustica: false,
    processoEnvolvidoSimplificadoWs: [parte(101, 'MARINA FICTÍCIA SOUZA', 'PARTE_ATIVA', true), parte(900 + codigo, contraria, 'PARTE_PASSIVA')],
  };
}
const lido = (raw: Record<string, unknown>): ProcessoLido => ({ processo: processoDe(raw)!, bruto: raw, ativo: true });
const baseCom = (lista: { codigo: number; nome: string; telefone: string | null }[]) => ({ lista: lista.map(p => ({ ...p, tipo: '', cpfCnpj: null, email: null, endereco: null, cidade: null, estado: null, nascimento: null, classificacoes: null, habilitado: true, incluidoEm: '2025-02-01' })), processos: {}, nomes: {}, semData: 0, em: AGORA.toISOString() });
const P1 = bruto(1001, '1000001-11.2026.5.02.0001', 'Reclamação Trabalhista', 'EMPRESA FICTÍCIA LTDA');
const P2 = bruto(1002, '1000002-22.2026.8.26.0100', 'Alimentos', 'JOÃO FICTÍCIO');
const P3 = bruto(1003, '1000003-33.2026.8.26.0100', 'Procedimento Comum Cível', 'BANCO FICTÍCIO S.A.');
const mov = (codigo: number, data: string, descricao: string): AndamentoPJ => ({ codigo, data, descricao, privado: false });
const JUNTADA = mov(11, '2026-11-20', 'Juntada de Petição de Manifestação');
const CONCLUSOS = mov(12, '2026-11-25', 'Conclusos para despacho');
const DECISAO = mov(13, '2026-11-26', 'Decisão: DEFIRO a tutela de urgência para determinar o restabelecimento do benefício.');
const AUDIENCIA = mov(18, '2026-11-27', 'Audiência de instrução designada para 10/12/2026 às 14h30, por videoconferência.');

const base0 = conversas[0]!;
const { contrato: _c, ...limpa } = base0;
const conversa = (extra: Partial<Conversa> = {}): Conversa => ({ ...limpa, id: '22222222-2222-4222-8222-222222222222', telefone: TEL, etapa: 'ativo', processos: [], mensagens: [], timeline: [], agenteAna: {}, modoIA: 'Automática', ...extra });
const ctxBase: ContextoIntencao = { agendaEmCurso: false };

function portasFake(o: { id?: IdentificacaoEstrita; pessoa?: PessoaComTelefones; processos?: ProcessoLido[] | Error; movimentos?: Record<number, AndamentoPJ[] | Error>; cpf?: { codigo: number; nome: string; cpf?: string }[] } = {}) {
  const chamadas = { processos: 0, movimentos: [] as number[], cpf: 0 };
  const p: PortasConsultaProcessual = {
    agora: () => AGORA,
    identificar: async () => o.id ?? { tipo: 'unico', pessoa: PESSOA },
    pessoaAtual: async () => o.pessoa ?? { ...PESSOA, telefones: [{ numero: '(11) 99000-0001', principal: true }] },
    processos: async () => { chamadas.processos++; if (o.processos instanceof Error) throw o.processos; return o.processos ?? [lido(P1)]; },
    movimentos: async c => { chamadas.movimentos.push(c); const m = o.movimentos?.[c]; if (m instanceof Error) throw m; return m ?? [JUNTADA]; },
    pessoasPorCpf: async () => { chamadas.cpf++; return o.cpf ?? []; },
  };
  return { p, chamadas };
}
async function decidir(texto: string, o: Parameters<typeof portasFake>[0] = {}, extra: { conversa?: Conversa; ctx?: Partial<ContextoIntencao>; selecao?: SelecaoProcesso; esperaCpf?: EsperaCpf } = {}) {
  const intencao = classificarIntencao(texto, { ...ctxBase, ...(extra.selecao ? { opcoesSelecao: extra.selecao.opcoes.length } : {}), ...extra.ctx });
  const { p, chamadas } = portasFake(o);
  const d = conferirDecisao(await decidirConsultaProcessual({ conversa: extra.conversa ?? conversa(), telefone: TEL, texto, intencao, selecao: extra.selecao, esperaCpf: extra.esperaCpf }, p));
  return { d, chamadas, intencao };
}
const responder = (d: DecisaoConsulta) => { if (d.acao !== 'responder') throw new Error(`esperava responder, veio ${d.acao}: ${'motivo' in d ? d.motivo : ''}`); return d; };
const encaminhar = (d: DecisaoConsulta) => { if (d.acao !== 'encaminhar') throw new Error(`esperava encaminhar, veio ${d.acao}: ${'motivo' in d ? d.motivo : ''}`); return d; };
const andamentoClaro = (t: string) => classificarIntencao(t, ctxBase);

// ---------- Ambiente de servidor (processarAna, consulta, recuperação) ----------
const resultadoModelo = (mensagem: string, intencao: AnaResult['intencao']): AnaResult => ({ acao: 'enviar', mensagem, motivo_aprovacao: '', intencao, urgente: false, encaminhar_humano: false, dados_coletados: { nome: '', cpf: '', assunto: '', email: '' }, proximo_passo: '' });
interface OpcoesAmbiente { conversa?: Partial<Conversa>; cp?: Record<string, unknown>; outrasContas?: Record<string, unknown>[]; agenteAtivo?: boolean; estado?: Record<string, unknown> }
function ambiente(o: OpcoesAmbiente = {}) {
  vi.clearAllMocks(); vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(AGORA);
  const cp = o.cp ?? { modo: 'automatico', telefonesTeste: [] };
  const estado = { ...defaultState, ...o.estado, secretaria: { consultaProcessual: cp } } as unknown as Record<string, unknown>;
  let saved: Conversa = conversa({ id: '33333333-3333-4333-8333-333333333333', ...o.conversa });
  let seq = 0, envios = 0;
  const auditoria: string[] = [];
  mocks.base.mockResolvedValue({ base: baseCom([{ codigo: 101, nome: 'MARINA FICTÍCIA SOUZA', telefone: '(11) 99000-0001' }]) });
  mocks.leve.mockRejectedValue(new Error('busca leve não deveria ser necessária'));
  mocks.leveCache.mockReturnValue(undefined);
  mocks.indice.mockResolvedValue({ tipo: 'unico', pessoa: PESSOA });
  mocks.pessoa.mockResolvedValue({ ...PESSOA, telefones: [{ numero: '(11) 99000-0001', principal: true }] });
  mocks.ativos.mockResolvedValue([processoDe(P1)]);
  mocks.processos.mockResolvedValue([lido(P1)]);
  mocks.movimentos.mockResolvedValue([JUNTADA]);
  mocks.cpf.mockResolvedValue([]);
  mocks.gerar.mockResolvedValue(resultadoModelo('Texto do modelo que nunca deve sair.', 'outro'));
  mocks.fluxoAntigo.mockResolvedValue(true);
  mocks.reservarCodigo.mockResolvedValue([]);
  mocks.revisora.mockResolvedValue({ ok: true });
  mocks.enviar.mockImplementation(async (d: { texto: string; motivo: string; mensagemOrigem?: string; controleHumanoEm?: string; permitirEncaminhamento?: boolean }) => {
    if (d.motivo === 'ana') {
      const c = saved;
      const ok = c.mensagens.at(-1)?.id === d.mensagemOrigem && !c.agenteAna?.pausa && c.agenteAna?.controleHumanoEm === d.controleHumanoEm && (!c.agenteAna?.humano || d.permitirEncaminhamento) && !c.mensagens.some(m => m.respostaAnaDe === d.mensagemOrigem);
      if (!ok) throw Object.assign(new Error('Conversa assumida ou alterada; Ana não enviou.'), { code: 'ana_envio_bloqueado' });
    }
    return { simulado: false, idExterno: `wa-${++envios}` };
  });
  const db = { from(table: string) {
    let patch: { dados: Conversa } | undefined; let update = false; let lista = false; let colunas = '';
    const result = () => {
      if (table === 'casos') {
        if (patch) saved = patch.dados;
        if (update) return { error: null, data: [{ id: saved.id }] };
        return { error: null, data: lista ? [{ id: saved.id, owner_id: 'owner', dados: saved }] : { owner_id: 'owner', dados: saved, updated_at: 'rev' } };
      }
      // Chave da consulta de todas as contas do escritório (a própria e as outras), todas de gestor (A02).
      if (table === 'office_workspace') return { error: null, data: colunas.includes('cfg:') ? [cp, ...(o.outrasContas ?? [])].map((cfg, i) => ({ owner_id: i ? `outra-${i}` : 'owner', cfg })) : { dados: estado } };
      if (table === 'user_roles') return { error: null, data: ['owner', ...(o.outrasContas ?? []).map((_, i) => `outra-${i + 1}`)].map(user_id => ({ user_id, role: 'advogada_senior' })) };
      if (table === 'atendimento_canal_config') return { error: null, data: { agente_ativo: o.agenteAtivo ?? true, canal_ativo: 'ultramsg', modo_teste: true } };
      if (table === 'checklist_itens') return { error: null, data: [] };
      if (table === 'atendimento_contatos_teste' && lista) return { error: null, data: [{ conversa_id: saved.id, contato_externo: saved.telefone }] };
      return { error: null, data: { contato_externo: saved.telefone, status: 'liberado' } };
    };
    const query = {
      select: (c?: string) => { colunas = c ?? ''; return query; }, eq: () => query, order: () => query, range: () => query,
      in: () => { if (table === 'atendimento_contatos_teste') lista = true; return query; },
      gte: () => { lista = true; return query; }, limit: () => { lista = true; return query; },
      update: (value: { dados: Conversa }) => { patch = value; update = true; return query; },
      single: async () => result(), maybeSingle: async () => result(),
      then: (resolve: (v: ReturnType<typeof result>) => unknown) => Promise.resolve(result()).then(resolve),
    };
    return query;
  }, rpc: async (_f: string, args?: Record<string, unknown>) => { auditoria.push(String(args?.['p_resumo'] ?? '')); return { error: null }; } } as unknown as SupabaseClient<Database>;
  const h = {
    db, auditoria, estado, get saved() { return saved; }, set saved(v: Conversa) { saved = v; },
    novaMensagem(texto: string, de: Mensagem['de'] = 'cliente', extra: Partial<Mensagem> = {}) { const id = de === 'cliente' ? `ultramsg:${saved.telefone}:${++seq}` : `equipe-${++seq}`; saved = { ...saved, mensagens: [...saved.mensagens, { id, de, canal: 'ultramsg', tipo: 'texto', texto, hora: '', dataHora: new Date().toISOString(), ...extra }] }; return id; },
    async receber(texto: string) { const id = h.novaMensagem(texto); await processarAna(db, saved.id, id, new Request('http://localhost:8080')); return id; },
    enviados: () => mocks.enviar.mock.calls.map(c => (c[0] as { texto: string }).texto),
  };
  return h;
}
const HIBRIDO: Partial<Conversa> = { agenteAna: { humano: true, controleHumanoEm: 'c1' } };
const equipeHa = (min: number): Mensagem => ({ id: `eq-${min}`, de: 'escritorio', texto: 'Oi, aqui é a equipe.', hora: '', canal: 'ultramsg', autor: 'Fernando', dataHora: new Date(AGORA.getTime() - min * 60000).toISOString() });

// ---------- Intenção ----------
describe('Intenção: o pedido de andamento é reconhecido em qualquer forma', () => {
  it('1 · variações claras de pedido de andamento', () => {
    for (const t of ['Como anda minha ação?', 'Tem novidade do meu processo?', 'Meu processo andou?', 'Queria saber do processo', 'Alguma notícia da audiência?', 'Em que pé está o processo?', 'Alguém pode ver meu processo?', 'Dá uma olhada na minha ação pra mim?']) {
      expect(andamentoClaro(t), t).toMatchObject({ tipo: 'andamento', generico: false });
    }
  });
  it('2 · erros de digitação', () => {
    for (const t of ['como ta meu prosseso?', 'alguma novidadi do processo?', 'tem atualizaçao do procesu?', 'qual o andamentu do processo?', 'teve movimentaçao no procesoo?']) {
      expect(andamentoClaro(t), t).toMatchObject({ tipo: 'andamento', generico: false });
    }
    expect(normalizarPedido('prosseso')).toBe('processo');
  });
  it('3 · linguagem informal e abreviações', () => {
    for (const t of ['oq tem de novo no meu proc?', 'vc sabe como ta minha acao?', 'e ai, alguma nvd do processo?', 'td certo com meu processo? alguma att?']) {
      expect(andamentoClaro(t), t).toMatchObject({ tipo: 'andamento' });
    }
  });
  it('4 · texto no formato de áudio transcrito (fala corrida, sem pontuação)', () => {
    const t = 'oi doutora tudo bem então eu queria saber como é que tá o meu processo se já tem alguma coisa nova porque faz tempo que eu não tenho notícia';
    expect(pedidoAndamentoForte(t)).toBe(true);
    expect(andamentoClaro(t)).toMatchObject({ tipo: 'andamento', generico: false });
  });
  it('5 · mensagem em várias partes é um pedido só, respondido uma vez', async () => {
    const h = ambiente();
    h.novaMensagem('Oi, boa tarde');
    h.novaMensagem('tudo bem?');
    await h.receber('queria saber do meu processo');
    expect(h.enviados()).toEqual([[ABERTURA, '🔎 Em 20/11/2026, foi juntada (anexada) uma nova petição.', TEXTO_FECHAMENTO, ASSINATURA].join('\n\n')]);
  });
  it('6 · mensagem curta lida pelo contexto da conversa', () => {
    expect(andamentoClaro('E o meu processo?')).toMatchObject({ tipo: 'andamento', generico: false });
    expect(classificarIntencao('Alguma novidade?', { agendaEmCurso: false, assuntoRecente: 'processo' })).toMatchObject({ tipo: 'andamento' });
    expect(classificarIntencao('Alguma novidade?', { agendaEmCurso: false, assuntoRecente: 'outro' })).toEqual({ tipo: 'nenhuma' });
  });
  it('7 · outros assuntos não viram consulta processual', () => {
    for (const t of ['Quero marcar uma consulta', 'Vou mandar os documentos do processo amanhã', 'Obrigada pela atualização!', 'Bom dia, tudo bem?', 'Qual o valor dos honorários?']) {
      expect(pedidoAndamentoForte(t), t).toBe(false);
    }
  });
  it('8 · dinheiro, previsão de resultado e estratégia são dúvida jurídica (Dra. Carolina)', () => {
    for (const t of ['Quando vou receber os atrasados?', 'Vai dar certo?', 'Quanto tempo falta pra acabar o processo?', 'Vamos ganhar essa ação?', 'Qual a estratégia da doutora?']) {
      expect(classificarIntencao(t, ctxBase), t).toEqual({ tipo: 'duvida_juridica' });
    }
  });
});

// ---------- Híbrido ----------
describe('Híbrido: a pergunta de andamento é respondida, os bloqueios explícitos continuam', () => {
  it('9 · equipe escreveu fora da janela de prioridade humana (2 h atrás): a Anne responde o andamento', async () => {
    const h = ambiente({ conversa: { ...HIBRIDO, mensagens: [equipeHa(120)] } });
    await h.receber('Como está meu processo?');
    expect(h.enviados()).toHaveLength(1);
    expect(h.enviados()[0]).toContain(ABERTURA);
    expect(mocks.enviar.mock.calls[0]?.[0]).toMatchObject({ permitirEncaminhamento: true, controleHumanoEm: 'c1' });
    expect(mocks.gerar).not.toHaveBeenCalled();
  });
  it('10 · intervenção humana ativa (equipe há 10 min, ou depois do pedido): nada sai', async () => {
    const h = ambiente({ conversa: { ...HIBRIDO, mensagens: [equipeHa(10)] } });
    await h.receber('Como está meu processo?');
    expect(h.enviados()).toHaveLength(0);
    expect(mocks.processos).not.toHaveBeenCalled();
    const c = conversa({ ...HIBRIDO, mensagens: [equipeHa(5)] });
    expect(permissaoConversa(c, { modoPadrao: 'Automática', secretariaLigada: true, agora: AGORA, janelaHumanaMin: 1, turnoDesde: new Date(AGORA.getTime() - 10 * 60000).toISOString() })).toEqual({ ok: false, motivo: 'equipe_respondeu_o_pedido' });
  });
  it('11 · automação aguardando resposta não cala o pedido claro de andamento', async () => {
    const automacao = novaAutomacao({ id: 'confirmacao_consulta:x', tipo: 'confirmacao_consulta', estado: 'aguardando_resposta', expiraEm: new Date(AGORA.getTime() + 3600000).toISOString(), referencia: { inicio: new Date(AGORA.getTime() + 2400000).toISOString() }, iniciadaPor: 'rotina', mensagem: { texto: 'Confirma sua consulta?', idExterno: 'wa-conf' } }, AGORA);
    const aviso: Mensagem = { id: 'conf', de: 'escritorio', texto: 'Confirma sua consulta?', hora: '', canal: 'ultramsg', idExterno: 'wa-conf', autor: 'Ana · assistente virtual', dataHora: new Date(AGORA.getTime() - 60 * 60000).toISOString() };
    const h = ambiente({ conversa: { agenteAna: { humano: true, controleHumanoEm: 'c1', secretaria: { automacoes: [automacao] } }, mensagens: [aviso] } });
    await h.receber('Como está meu processo?');
    expect(h.enviados()[0]).toContain(ABERTURA);
  });
  it('12 · com automação aguardando: a confirmação e a pergunta genérica ficam com ela; texto misto segue a Anne', async () => {
    const automacao = novaAutomacao({ id: 'confirmacao_consulta:x', tipo: 'confirmacao_consulta', estado: 'aguardando_resposta', expiraEm: new Date(AGORA.getTime() + 3600000).toISOString(), referencia: {}, iniciadaPor: 'rotina', mensagem: { texto: 'Confirma sua consulta?', idExterno: 'wa-conf' } }, AGORA);
    const aviso: Mensagem = { id: 'conf', de: 'escritorio', texto: 'Confirma sua consulta?', hora: '', canal: 'ultramsg', idExterno: 'wa-conf', autor: 'Ana · assistente virtual', dataHora: new Date(AGORA.getTime() - 60 * 60000).toISOString() };
    const h = ambiente({ conversa: { agenteAna: { humano: true, controleHumanoEm: 'c1', secretaria: { automacoes: [automacao] } }, mensagens: [aviso] } });
    const tentar = (texto: string) => { const id = h.novaMensagem(texto); return tentarConsultaProcessual(h.db, { conversaId: h.saved.id, owner: 'owner', mensagemId: id, telefone: TEL, contato: TEL, texto, turnoIds: [], fase: 'hibrido', state: h.estado }); };
    expect(await tentar('Sim, confirmo minha presença')).toBe('ignorada');
    expect(await tentar('Alguma novidade?')).toBe('ignorada');
    expect(h.enviados()).toHaveLength(0);
    expect(mocks.processos).not.toHaveBeenCalled();
    // A automação só reconhece texto feito apenas de confirmação (`respostaConfirmacao40`); com a pergunta junto, a
    // mensagem já seguia o fluxo normal, e agora a parte do processo é respondida.
    expect(await tentar('Confirmo, estarei lá. E meu processo, alguma novidade?')).toBe('tratada');
    expect(h.enviados()[0]).toContain(ABERTURA);
  });
  it('13 · o Híbrido não vira Automático para o resto (outro assunto: nada da Anne, nada do modelo)', async () => {
    const h = ambiente({ conversa: HIBRIDO });
    await h.receber('Preciso remarcar minha consulta de sexta');
    expect(mocks.processos).not.toHaveBeenCalled();
    expect(mocks.gerar).not.toHaveBeenCalled();
    expect(h.enviados().some(t => t.includes('Sou membro da equipe'))).toBe(false);
  });
  it('14 · Híbrido com a consulta desligada: aviso de encaminhamento e pendência do Fernando, sem consultar nada', async () => {
    const h = ambiente({ conversa: HIBRIDO, cp: { modo: 'desligado', telefonesTeste: [] } });
    await h.receber('Como está meu processo?');
    expect(h.enviados()).toEqual([mensagemEncaminhamentoCurta('Mariana')]);
    expect(h.saved.encaminhamentos?.[0]).toMatchObject({ destinos: ['fernando'], motivoRelatorio: 'Andamento do processo: responder ao cliente', origemFluxo: 'consulta_processual' });
    expect(mocks.processos).not.toHaveBeenCalled();
    expect(mocks.fluxoAntigo).not.toHaveBeenCalled();
  });
  it('15 · bloqueios explícitos: Humano, Bloqueado, Anne pausada e agente desligado', async () => {
    for (const modo of ['humano', 'bloqueado'] as const) {
      const h = ambiente({ conversa: { agenteAna: { humano: true, controleHumanoEm: 'c1', secretaria: { modo: { modo, definidoEm: AGORA.toISOString(), definidoPor: 'equipe' } } } } });
      await h.receber('Como está meu processo?');
      expect(h.enviados(), modo).toHaveLength(0);
    }
    const pausada = ambiente({ conversa: { agenteAna: { pausa: true } } });
    await pausada.receber('Como está meu processo?');
    expect(pausada.enviados()).toHaveLength(0);
    const desligado = ambiente({ agenteAtivo: false });
    await desligado.receber('Como está meu processo?');
    expect(desligado.enviados()).toHaveLength(0);
    expect(mocks.processos).not.toHaveBeenCalled();
  });
});

// ---------- Identificação ----------
describe('Identificação pelo número do WhatsApp (inclusive de outros países)', () => {
  it('16 · número de Portugal (+351) cadastrado com DDI: identifica e responde', async () => {
    const h = ambiente({ conversa: { telefone: TEL_PT } });
    mocks.base.mockResolvedValue({ base: baseCom([{ codigo: 101, nome: 'MARINA FICTÍCIA SOUZA', telefone: '+351 912 345 678' }]) });
    mocks.pessoa.mockResolvedValue({ ...PESSOA, telefones: [{ numero: '+351 912 345 678', principal: true }] });
    await h.receber('Como está meu processo?');
    expect(h.enviados()[0]).toContain(ABERTURA);
  });
  it('17 · número estrangeiro cadastrado sem DDI: só provável, pede a confirmação segura (CPF) e nada do processo', async () => {
    const h = ambiente({ conversa: { telefone: TEL_PT } });
    mocks.base.mockResolvedValue({ base: baseCom([{ codigo: 101, nome: 'MARINA FICTÍCIA SOUZA', telefone: '912 345 678' }]) });
    await h.receber('Como está meu processo?');
    expect(h.enviados()).toEqual([mensagemPedirCpf('Mariana')]);
    expect(h.saved.agenteAna?.consultaProcessual?.aguardandoCpf).toMatchObject({ codigos: [101], motivo: 'telefone_provavel' });
    expect(mocks.processos).not.toHaveBeenCalled();
  });
  it('18 · formatos internacionais: DDI escrito, 00, (0) de tronco; sem DDI nunca identifica sozinho', () => {
    expect(mesmoTelefoneEstrito('14155550123', '+1 (415) 555-0123')).toBe(true);
    expect(mesmoTelefoneEstrito('442079460000', '+44 (0) 20 7946 0000')).toBe(true);
    expect(formaTelefone('0044 20 7946 0000')).toEqual({ tipo: 'internacional', digitos: '442079460000' });
    expect(telefoneDoRemetente(`${TEL_PT}@c.us`)).toBe('+351912345678');
    expect(telefoneDoRemetente(TEL)).toBe(TEL);
    expect(mesmoTelefoneEstrito(TEL_PT, '912 345 678')).toBe(false);
    expect(telefoneProvavel('+351912345678', '912 345 678')).toBe(true);
    const p = (codigo: number, numero: string): PessoaComTelefones => ({ codigo, nome: `P${codigo}`, telefones: [{ numero, principal: true }] });
    expect(identificarEstrito('+351912345678', [p(1, '912 345 678')])).toEqual({ tipo: 'provavel', codigos: [1] });
    expect(numeroTesteValido(TEL_PT)).toBe(true);
    expect(numeroTesteValido('12345')).toBe(false);
  });
  it('19 · CPF que a conversa já tem: nunca é pedido de novo; conferido, vira vínculo pendente para a equipe', async () => {
    const c = conversa({ agenteAna: { dados: { nome: '', cpf: CPF_FICTICIO, assunto: '', email: '' } } });
    const { d, chamadas } = await decidir('Como está meu processo?', { id: { tipo: 'duplicado', codigos: [101, 102] }, cpf: [{ codigo: 101, nome: 'MARINA FICTÍCIA SOUZA', cpf: '52998224725' }] }, { conversa: c });
    const e = encaminhar(d);
    expect(e).toMatchObject({ motivo: 'confirmar_vinculo_cpf', texto: mensagemEncaminhamentoCurta(undefined), vinculo: { codigoPessoa: 101, status: 'pendente', cpfMascarado: '***.982.247-**' } });
    expect(chamadas).toMatchObject({ cpf: 1, processos: 0 });
  });
  it('20 · CPF informado que não confere com os cadastros candidatos: Fernando, sem vínculo', async () => {
    const esperaCpf: EsperaCpf = { mensagemId: 'm0', desde: AGORA.toISOString(), codigos: [101, 102], motivo: 'telefone_compartilhado' };
    const { d } = await decidir(`meu cpf é ${CPF_FICTICIO}`, { cpf: [{ codigo: 300, nome: 'OUTRA PESSOA', cpf: '52998224725' }] }, { esperaCpf });
    const e = encaminhar(d);
    expect(e).toMatchObject({ motivo: 'cpf_nao_confere', encerrarEsperaCpf: true });
    expect(e.vinculo).toBeUndefined();
  });
  it('21 · nunca dado de outro cliente: processo de outra pessoa, vínculo divergente e pedido de terceiro', async () => {
    expect(encaminhar((await decidir('Qual o andamento do processo 5000123-45.2025.8.26.0001?')).d).motivo).toBe('processo_nao_vinculado');
    const divergente = conversa({ agenteAna: { vinculoProjuris: { codigoPessoa: 999, nome: 'OUTRA', status: 'confirmado', origem: 'telefone', desde: AGORA.toISOString() } } });
    expect(encaminhar((await decidir('Como está meu processo?', {}, { conversa: divergente })).d).motivo).toBe('vinculo_divergente');
    expect(encaminhar((await decidir('Como está o processo da minha irmã?')).d).motivo).toBe('pedido_de_terceiro');
  });
  it('22 · CPF pedido e o cliente pergunta de novo sem informar: Fernando confere (não pede outra vez)', async () => {
    const esperaCpf: EsperaCpf = { mensagemId: 'm0', desde: AGORA.toISOString(), codigos: [], motivo: 'nao_localizado' };
    const { d } = await decidir('E o meu processo?', { id: { tipo: 'nao_encontrado' } }, { esperaCpf });
    expect(encaminhar(d)).toMatchObject({ motivo: 'cpf_sem_resposta', encerrarEsperaCpf: true });
  });
});

// ---------- Quantidade de processos ----------
describe('Quantidade de processos', () => {
  it('23 · um processo: responde sobre ele, com o estado rastreável do pedido', async () => {
    const h = ambiente();
    const id = await h.receber('Como está meu processo?');
    expect(h.enviados()).toEqual([[ABERTURA, '🔎 Em 20/11/2026, foi juntada (anexada) uma nova petição.', TEXTO_FECHAMENTO, ASSINATURA].join('\n\n')]);
    const pedido = h.saved.agenteAna?.consultaProcessual?.pedidos?.find(p => p.mensagemId === id);
    expect(pedido).toMatchObject({ estado: 'respondida', origem: 'webhook' });
    expect(pedido?.etapas[0]?.estado).toBe('recebida');
  });
  it('24 · dois processos: os dois numa mensagem (cenário G)', async () => {
    const r = responder((await decidir('Como está meu processo?', { processos: [lido(P1), lido(P2)], movimentos: { 1001: [JUNTADA], 1002: [CONCLUSOS] } })).d);
    expect(r.texto).toBe([
      'Certo, Marina. Sou membro da equipe da Dra Carolina, e já verifiquei a situação de seus processos.',
      '🔎 *1. Reclamação Trabalhista*\nProcesso: 1000001-11.2026.5.02.0001\nEm 20/11/2026, foi juntada (anexada) uma nova petição.',
      '🔎 *2. Alimentos*\nProcesso: 1000002-22.2026.8.26.0100\nEm 25/11/2026, o processo foi encaminhado ao juiz para análise. Atualmente, o processo aguarda a decisão do juiz.',
      TEXTO_FECHAMENTO, ASSINATURA,
    ].join('\n\n'));
  });
  it('25 · três ou mais: lista com número, tipo e parte contrária; "2" responde o escolhido', async () => {
    const h = ambiente();
    mocks.processos.mockResolvedValue([lido(P1), lido(P2), lido(P3)]);
    await h.receber('Como está meu processo?');
    expect(h.enviados()[0]).toContain('2. Processo II\nTipo: Alimentos\nProcesso: 1000002-22.2026.8.26.0100\nParte contrária: JOÃO FICTÍCIO');
    expect(mocks.movimentos).not.toHaveBeenCalled();
    mocks.movimentos.mockResolvedValue([CONCLUSOS]);
    await h.receber('2');
    expect(mocks.movimentos).toHaveBeenLastCalledWith(1002);
    expect(h.enviados()[1]).toContain('🔎 Em 25/11/2026, o processo foi encaminhado ao juiz para análise.');
  });
  it('26 · três ou mais com o contexto claro ("o trabalhista"): responde só aquele, sem lista', async () => {
    const { d, chamadas } = await decidir('Como está o processo trabalhista?', { processos: [lido(P1), lido(P2), lido(P3)] });
    expect(responder(d).citados).toEqual([1001]);
    expect(chamadas.movimentos).toEqual([1001]);
  });
});

// ---------- Cenários do modelo oficial ----------
describe('Modelo oficial: cenários B a F', () => {
  it('27 · B · sem movimentação nova desde a última informada', async () => {
    const c = conversa({ agenteAna: { consultaProcessual: { informados: [{ codigo: 1001, andamento: 11, data: '20/11/2026', em: AGORA.toISOString() }] } } });
    const r = responder((await decidir('Alguma novidade no processo?', {}, { conversa: c })).d);
    expect(r.texto).toBe([ABERTURA, '🔎 Até o momento, não houve nova movimentação no seu processo. A última atualização foi em 20/11/2026, referente à juntada (anexação) de uma nova petição.', TEXTO_FECHAMENTO, ASSINATURA].join('\n\n'));
  });
  it('28 · C · aguardando a decisão do juiz', async () => {
    const r = responder((await decidir('Como está meu processo?', { movimentos: { 1001: [JUNTADA, CONCLUSOS] } })).d);
    expect(r.texto).toBe([ABERTURA, '🔎 Em 25/11/2026, o processo foi encaminhado ao juiz para análise. Atualmente, o processo aguarda a decisão do juiz.', TEXTO_FECHAMENTO, ASSINATURA].join('\n\n'));
  });
  it('29 · D · audiência futura com 📆 ⏰ 📍 Modalidade', async () => {
    const r = responder((await decidir('Tem audiência marcada?', { movimentos: { 1001: [JUNTADA, AUDIENCIA] } })).d);
    expect(r.texto).toBe([ABERTURA, '🔎 Em 27/11/2026, foi marcada uma audiência no processo.', 'Próxima audiência:\n📆 Data: 10/12/2026\n⏰ Horário: 14h30\n📍 Modalidade: Por videoconferência', TEXTO_FECHAMENTO, ASSINATURA].join('\n\n'));
  });
  it('30 · E · decisão: só existência e data; o advogado responsável explica', async () => {
    const r = responder((await decidir('Saiu alguma decisão?', { movimentos: { 1001: [JUNTADA, DECISAO] } })).d);
    expect(r.texto).toBe([ABERTURA, '🔎 Em 26/11/2026, houve uma decisão no seu processo.', TEXTO_ENCAMINHAR_ADVOGADO, TEXTO_FECHAMENTO, ASSINATURA].join('\n\n'));
    expect(r.texto).not.toMatch(/DEFIRO|tutela|restabelecimento/i);
    expect(r.encaminhamentos).toEqual([expect.objectContaining({ destino: 'advogado_responsavel' })]);
  });
  it('31 · F · ProJuris fora: não diz que verificou, Fernando, aviso prioritário e relatório das 09h/16h', async () => {
    const h = ambiente();
    mocks.processos.mockRejectedValue(Object.assign(new Error('timeout'), { tipo: 'tempo' }));
    const id = await h.receber('Como está meu processo?');
    expect(h.enviados()).toEqual([mensagemEncaminhamentoCurta('Marina')]);
    expect(h.enviados()[0]).not.toMatch(/verifiquei|movimenta/i);
    expect(h.saved.encaminhamentos?.[0]).toMatchObject({ destinos: ['fernando'], motivosInternos: ['falha_consulta'] });
    expect(h.saved.avisosEquipe?.some(a => a.prioridade && a.texto.startsWith('Consulta processual não concluída'))).toBe(true);
    expect(pendenciasFernando([{ id: h.saved.id, conversa: h.saved, nome: 'Marina', situacao: 'ativo' }], AGORA).itens.map(p => p.descricao)).toEqual(['Andamento do processo']);
    expect(h.saved.agenteAna?.consultaProcessual?.pedidos?.find(p => p.mensagemId === id)?.estado).toBe('encaminhada');
  });
  it('32 · F · ProJuris lento além do prazo total: Fernando, nunca silêncio', async () => {
    const h = ambiente();
    const id = h.novaMensagem('Como está meu processo?');
    const { p } = portasFake();
    const lento: PortasConsultaProcessual = { ...p, processos: () => new Promise(() => undefined) };
    const r = await tentarConsultaProcessual(h.db, { conversaId: h.saved.id, owner: 'owner', mensagemId: id, telefone: TEL, contato: TEL, texto: 'Como está meu processo?', turnoIds: [], fase: 'antes_modelo', state: h.estado, portas: lento, prazoMs: 30, marcarEfeito: async () => undefined });
    expect(r).toBe('tratada');
    expect(h.enviados()).toEqual([mensagemEncaminhamentoCurta('Mariana')]);
    expect(h.auditoria.some(a => a.includes('falha_consulta · total:prazo'))).toBe(true);
  });
  it('33 · nunca diz que consultou o tribunal; falha de integração nunca vira "sem movimentação"', async () => {
    const ctx = { nomeCliente: 'Marina', processos: [], citados: [], datas: ['20/11/2026'], horas: [], textosDados: [] };
    expect(verificarResposta('Certo, Marina. Consultei o site do tribunal e em 20/11/2026 houve juntada.', ctx).problemas).toContain('consulta_ao_tribunal');
    expect(verificarResposta('Certo, Marina. Verifiquei no PJe hoje.', ctx).problemas).toContain('consulta_ao_tribunal');
    const e = encaminhar((await decidir('Como está meu processo?', { movimentos: { 1001: new Error('502') } })).d);
    expect(e.motivo).toBe('falha_consulta');
    expect(e.texto).not.toMatch(/movimenta|verifiquei/i);
  });
});

// ---------- Mensagem mista, deduplicação e recuperação ----------
describe('Mensagem mista, deduplicação e recuperação', () => {
  it('34 · mensagem mista: responde o andamento e encaminha só a dúvida à Dra. Carolina', async () => {
    const r = responder((await decidir('Como está meu processo? E quando vou receber os atrasados?')).d);
    expect(r.texto).toContain('🔎 Em 20/11/2026, foi juntada (anexada) uma nova petição.');
    expect(r.texto).toContain(TEXTO_DUVIDA_JUNTO);
    expect(r.encaminhamentos.map(x => x.destino)).toEqual(['dra_carolina']);
  });
  it('35 · deduplicação: webhook repetido e consulta em curso nunca respondem duas vezes', async () => {
    const h = ambiente();
    const id = await h.receber('Como está meu processo?');
    await processarAna(h.db, h.saved.id, id, new Request('http://localhost:8080'));
    expect(h.enviados()).toHaveLength(1);
    const a = reservarConsulta(conversa(), 'm1', AGORA);
    expect(reservarConsulta(a.conversa, 'm2', AGORA).ok).toBe(false);
  });
  it('36 · recuperação: pedido sem resposta há mais de 3 min é tentado uma vez pelo monitor', async () => {
    const h = ambiente();
    const pedido: Mensagem = { id: `ultramsg:${TEL}:900`, de: 'cliente', canal: 'ultramsg', tipo: 'texto', texto: 'Como está meu processo?', hora: '', dataHora: new Date(AGORA.getTime() - 10 * 60000).toISOString(), iaProcessada: true };
    h.saved = { ...h.saved, mensagens: [pedido] };
    // O seletor: jovem demais, áudio, já respondido ou em execução não entram.
    expect(pedidoSemResposta(h.saved, AGORA)).toMatchObject({ mensagemId: pedido.id });
    expect(pedidoSemResposta(h.saved, new Date(AGORA.getTime() - 8 * 60000))).toBeUndefined();
    expect(pedidoSemResposta({ ...h.saved, mensagens: [{ ...pedido, tipo: 'audio' }] }, AGORA)).toBeUndefined();
    expect(pedidoSemResposta({ ...h.saved, mensagens: [{ ...pedido, iaExecucao: { estado: 'enviando', tentativas: 1, desde: AGORA.toISOString() } }] }, AGORA)).toBeUndefined();
    const r = await recuperarPedidosSemResposta(h.db, AGORA);
    expect(r).toMatchObject({ recuperadas: 1 });
    expect(h.enviados()).toEqual([[ABERTURA, '🔎 Em 20/11/2026, foi juntada (anexada) uma nova petição.', TEXTO_FECHAMENTO, ASSINATURA].join('\n\n')]);
    expect(h.saved.agenteAna?.consultaProcessual?.pedidos?.find(p => p.mensagemId === pedido.id)).toMatchObject({ estado: 'respondida', origem: 'recuperacao' });
    // Uma tentativa só por mensagem.
    expect(await recuperarPedidosSemResposta(h.db, AGORA)).toMatchObject({ candidatas: 0 });
    expect(h.enviados()).toHaveLength(1);
  });
  it('37 · webhook: "2" com a lista de processos vigente nunca vira escolha de horário', () => {
    const horario = new Date(AGORA.getTime() + 86400000).toISOString();
    const lista: Mensagem = { id: 'lista', de: 'escritorio', texto: 'Localizamos os seguintes processos…', hora: '', canal: 'ultramsg', dataHora: AGORA.toISOString() };
    const selecao: SelecaoProcesso = { opcoes: [1001, 1002, 1003], codigoPessoa: 101, incluirEncerrados: false, origemId: 'x', listaMensagemId: 'lista', criadaEm: AGORA.toISOString(), expiraEm: new Date(AGORA.getTime() + 3600000).toISOString(), tentativasInvalidas: 0 };
    const comLista = conversa({ horariosOfertados: [horario, horario], mensagens: [lista], agenteAna: { consultaProcessual: { selecao } } });
    expect(horarioDaRespostaNumerica(comLista, '2', AGORA)).toBeUndefined();
    expect(horarioDaRespostaNumerica(conversa({ horariosOfertados: [horario, horario] }), '2', AGORA)).toBe(horario);
  });
  it('38 · caso real de 30/11 (dados fictícios): chave ligada em outra conta, número de Portugal, Automático → responde; sem fluxo que responda, encaminha em vez de rascunho silencioso', async () => {
    const outra = { modo: 'automatico', telefonesTeste: [], alteradoPor: 'Dra. Carolina', alteradoEm: '2026-11-30T10:00:00.000Z' };
    expect(configEfetivaEscritorio(lerConfigConsultaProcessual({ modo: 'desligado' }), [lerConfigConsultaProcessual(outra)])).toMatchObject({ modo: 'automatico', origem: 'escritorio' });
    const h = ambiente({ conversa: { telefone: TEL_PT, nome: 'Cliente Fictícia' }, cp: { modo: 'desligado', telefonesTeste: [] }, outrasContas: [outra] });
    mocks.base.mockResolvedValue({ base: baseCom([{ codigo: 101, nome: 'MARINA FICTÍCIA SOUZA', telefone: '+351 912 345 678' }]) });
    mocks.pessoa.mockResolvedValue({ ...PESSOA, telefones: [{ numero: '+351 912 345 678', principal: true }] });
    h.novaMensagem('Boa tarde');
    await h.receber('Gostaria de saber como está o meu processo');
    expect(h.enviados()[0]).toContain(ABERTURA);
    expect(mocks.fluxoAntigo).not.toHaveBeenCalled();
    // Chave desligada em todas as contas, o fluxo anterior não respondeu e o modelo leu "consulta_processo": antes
    // virava rascunho silencioso; agora o cliente recebe o aviso de encaminhamento e a pendência vai ao Fernando.
    const s = ambiente({ cp: { modo: 'desligado', telefonesTeste: [] } });
    mocks.fluxoAntigo.mockResolvedValue(false);
    mocks.gerar.mockResolvedValue(resultadoModelo('Rascunho do modelo', 'consulta_processo'));
    await s.receber('Como está meu processo?');
    expect(s.enviados()).toHaveLength(1);
    expect(s.enviados()[0]).not.toContain('Rascunho do modelo');
    expect(s.saved.encaminhamentos).toHaveLength(1);
    expect(s.saved.iaRetida).toBeUndefined();
  });
});
