// Regressão do erro de produção de 07/12/2026: identificação do nome do cliente pela Anne.
//
// Cliente: "Olá! Gostaria de Agendar uma Consulta. Venho pelo site!"
// Anne: saudação oficial com "Temos horários segunda-feira (07/12) às 9h ou às 17h" e "O que fica melhor para você?"
// Cliente: "Siim está ótimo"
// Anne: "Obrigada, Siim está ótimo. Qual das opções já apresentadas fica melhor para você?"
//
// Causa raiz: a saudação contava como pedido de nome (a versão antiga terminava com "Qual o seu nome?"), a validação
// aceitava qualquer frase de duas ou mais palavras só com letras e o nome do modelo também era gravado. O nome errado
// ia para `agenteAna.dados.nome` e `nomeInformado` e seguia para agenda, relatórios e textos oficiais.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';
import { processarAna } from '@/lib/atendimento/ana.server';
import { type Conversa, type Mensagem } from '@/lib/mock-data';
import { conversas } from '@/test/dados-ficticios';
import { defaultState } from '@/lib/office';
import { PEDIDO_NOME_AGENDA_ANA, primeiraMensagemAna, validarNome, nomePrimeiroContatoAna, nomeParaHorarioPendenteAna, aceiteSemEscolhaAna, type AnaResult } from '@/lib/atendimento/ana-rules';
import { diagnosticoNome, nomeApresentado, nomeConfiavel, nomeDePessoa, nomeNaResposta, nomeParaCliente, pedidoDeNome, sanearNomesConversa, semVocativoNaoVerificado } from '@/lib/atendimento/nome-cliente';
import { nomeConhecido } from '@/lib/atendimento/ana-contexto';
import { nomeVerificado } from '@/lib/atendimento/biblioteca/selecao';
import { nomeDoContato } from '@/lib/atendimento/consulta-processual/fluxo';
import { nomeExibicaoContato } from '@/lib/atendimento/nomes-contatos';

const mocks = vi.hoisted(() => ({ gerar: vi.fn(), reservar: vi.fn(), enviar: vi.fn(), remarcar: vi.fn(), cancelar: vi.fn(), ocupados: vi.fn(), relacionamento: vi.fn() }));
vi.mock('@/lib/atendimento/ana-relacionamento.server', () => ({ reconhecerRelacionamentoAna: (...a: unknown[]) => (mocks.relacionamento as (...x: unknown[]) => unknown)(...a) }));
vi.mock('@/lib/atendimento/ana.functions', () => ({ gerarRespostaAna: mocks.gerar }));
vi.mock('@/lib/atendimento/projuris-agenda.server', () => ({
  cancelarAgenda: (_d: unknown, _o: unknown, ...a: unknown[]) => (mocks.cancelar as (...x: unknown[]) => unknown)(...a),
  remarcarAgenda: (_d: unknown, _o: unknown, ...a: unknown[]) => (mocks.remarcar as (...x: unknown[]) => unknown)(...a),
  reservarAgenda: (_d: unknown, _o: unknown, ...a: unknown[]) => (mocks.reservar as (...x: unknown[]) => unknown)(...a),
  ocupadosAgenda: (_d: unknown, _o: unknown, ...a: unknown[]) => (mocks.ocupados as (...x: unknown[]) => unknown)(...a),
}));
vi.mock('@/lib/atendimento/envio.functions', () => ({ enviarMensagemSistema: mocks.enviar }));

// Domingo, 06/12/2026, 20h em São Paulo: a saudação ofereceu segunda (07/12) às 11h ou às 17h. No caso real era às 9h,
// horário que deixou de existir para cliente novo em 15/12/2026.
const AGORA = new Date('2026-12-06T23:00:00.000Z');
const SEG_11 = '2026-12-07T14:00:00.000Z';
const SEG_17 = '2026-12-07T20:00:00.000Z';
const OFERTA = [SEG_11, SEG_17];
const TEL = '5511999600306';
const SAUDACAO = primeiraMensagemAna(OFERTA, AGORA);
const NOVO_LEAD = { identidade: { tipo: 'nao_encontrado' }, rel: { situacao: 'novo_lead', consultaInicial: true, quantidadeProcessos: 0 }, nome: '' };

const resultado = (mensagem: string, intencao: AnaResult['intencao'] = 'agendamento', nome = ''): AnaResult => ({ acao: 'enviar', mensagem, motivo_aprovacao: '', intencao, urgente: false, encaminhar_humano: false, dados_coletados: { nome, cpf: '', assunto: '', email: '' }, proximo_passo: '' });

function conversaInicial(extra: Partial<Conversa> = {}, agente: Partial<NonNullable<Conversa['agenteAna']>> = {}): Conversa {
  const fixture = conversas[0]!;
  return {
    ...fixture, nome: 'WhatsApp ••••0306', consultaAgendada: undefined, modoIA: 'Automática', tipoClienteAgenda: 'novo', etapa: 'inicial', avisosEquipe: [], timeline: [],
    agenteAna: { apresentado: true, agendaReal: true, tipoCliente: 'novo', telefone: TEL, horariosTeste: OFERTA, horariosApresentados: OFERTA, listasHorarios: 1, dados: { nome: '', cpf: '', assunto: '', email: '' }, ...agente },
    mensagens: [
      { id: `ultramsg:${TEL}:oi`, de: 'cliente', canal: 'ultramsg', texto: 'Olá! Gostaria de Agendar uma Consulta. Venho pelo site!', hora: '19:58', dataHora: '2026-12-06T22:58:00.000Z', iaProcessada: true, iaExecucao: { estado: 'concluida', tentativas: 1, desde: '2026-12-06T22:58:01.000Z' } },
      { id: 'oferta', de: 'escritorio', canal: 'ultramsg', texto: SAUDACAO, hora: '19:58', dataHora: '2026-12-06T22:58:05.000Z', autor: 'Ana · assistente virtual', respostaAnaDe: `ultramsg:${TEL}:oi`, status: 'enviada' },
    ],
    ...extra,
  };
}

let seq = 0;
/** Banco em memória com gravação condicional por versão (como `.eq('updated_at', ...)` no Supabase). */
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
    rpc: async () => ({ error: null }),
  };
  const h = {
    get c() { return estado.conversa; },
    async turno(textos: string[]) {
      const base = Date.now();
      const ids = textos.map((texto, i) => {
        const quando = new Date(base - (textos.length - 1 - i) * 1500).toISOString();
        const m: Mensagem = { id: `ultramsg:${TEL}:m${++seq}`, de: 'cliente', canal: 'ultramsg', texto, hora: '20:00', dataHora: quando, recebidaEm: quando };
        estado.conversa = { ...estado.conversa, mensagens: [...estado.conversa.mensagens, m] };
        estado.versao++;
        return m.id;
      });
      await processarAna(db as unknown as SupabaseClient<Database>, 'caso-teste', ids.at(-1)!, new Request('http://localhost:8080'));
    },
    anne() { return estado.conversa.mensagens.filter(m => m.de === 'escritorio').map(m => m.texto); },
    ultimaAnne() { return h.anne().at(-1) ?? ''; },
  };
  return h;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(AGORA);
  mocks.relacionamento.mockResolvedValue(NOVO_LEAD);
  mocks.gerar.mockResolvedValue(resultado('Claro! Vou ver os horários livres para você.'));
  mocks.reservar.mockImplementation(async (_id: string, inicio: string) => ({ id: `evento-${inicio}`, inicio, meetUrl: 'https://meet.google.com/abc-defg-hij' }));
  mocks.ocupados.mockResolvedValue([]);
  let envio = 0;
  mocks.enviar.mockImplementation(async () => ({ simulado: false, idExterno: `envio-${++envio}` }));
});
afterEach(() => { vi.useRealTimers(); });

const PERGUNTA_ESCOLHA = 'Perfeito! 😊 Qual horário fica melhor para você: às 11h ou às 17h?';

// ---------- Tabela pedida (seção 8) e variações ----------
describe('leitura das mensagens do cliente', () => {
  it('a saudação atual não pede o nome; a antiga e o pedido da agenda pedem', () => {
    expect(pedidoDeNome(SAUDACAO)).toBe(false);
    expect(pedidoDeNome(PEDIDO_NOME_AGENDA_ANA)).toBe(true);
    expect(pedidoDeNome('Olá,\n\nSeja bem vindo (a)😊\n\nVou te ajudar!\n\nQual o seu nome?')).toBe(true);
    expect(pedidoDeNome('Perfeito! Poderia me informar seu nome completo, por gentileza?')).toBe(true);
    expect(pedidoDeNome('A consulta fica no nome de quem tem o caso.')).toBe(false);
  });

  it.each([
    ['Siim está ótimo', 'confirmação'], ['Pode ser às 9h', 'escolha de horário'], ['Obrigada', 'agradecimento'], ['Boa tarde', 'saudação'],
  ])('"%s" é %s, nunca nome (nem depois da saudação, nem depois do pedido do nome)', (texto) => {
    expect(nomePrimeiroContatoAna(texto, SAUDACAO)).toBe('');
    expect(nomePrimeiroContatoAna(texto, PEDIDO_NOME_AGENDA_ANA)).toBe('');
    expect(validarNome(texto)).toBe('');
  });

  it('"Siim está ótimo" é aceite sem escolha; "Obrigada" e "Boa tarde" não são aceite', () => {
    expect(aceiteSemEscolhaAna('Siim está ótimo')).toBe(true);
    for (const t of ['Pode ser', 'Esse horário está bom', 'Pode marcar', 'Ok 👍', '👍', 'Simmm', 'Tá ótimo', 'Combinado!', 'Quero agendar']) expect(aceiteSemEscolhaAna(t), t).toBe(true);
    for (const t of ['Obrigada', 'Boa tarde', 'Não posso', 'Pode ser às 9h', 'Tem às 10h?', 'Amanhã', 'Maria Silva']) expect(aceiteSemEscolhaAna(t), t).toBe(false);
  });

  it('apresentação explícita identifica o nome', () => {
    expect(nomeApresentado('Meu nome é Mariana Silva')).toBe('Mariana Silva');
    expect(nomeApresentado('Me chamo Ana Paula')).toBe('Ana Paula');
    expect(validarNome('Meu nome é Mariana Silva')).toBe('Mariana Silva');
    expect(nomeApresentado('Olá! meu nome é Mariana Silva e gostaria de agendar uma consulta')).toBe('Mariana Silva');
    expect(nomeApresentado('Bom dia. É o Paulo.')).toBe('Paulo');
    expect(nomeApresentado('Oi, aqui é a Joana falando')).toBe('Joana');
    for (const t of ['sou casada', 'Sou a mãe do João', 'É a primeira vez', 'Sou eu mesma', 'é o seguinte', 'Sou cliente da Dra']) expect(nomeApresentado(t), t).toBe('');
  });

  it('na resposta à saudação só vale a mensagem inteira com nome e sobrenome', () => {
    expect(nomePrimeiroContatoAna('Mariana Souza Lima', SAUDACAO)).toBe('Mariana Souza Lima');
    expect(nomePrimeiroContatoAna('Maria', SAUDACAO)).toBe('');
    expect(nomePrimeiroContatoAna('Siim está ótimo', SAUDACAO)).toBe('');
    expect(nomePrimeiroContatoAna('Mariana Souza Lima', 'A consulta é online e gratuita.')).toBe('');
  });

  it('"Maria" em resposta ao pedido do nome identifica Maria; "Sim" não', () => {
    expect(nomePrimeiroContatoAna('Maria', PEDIDO_NOME_AGENDA_ANA)).toBe('Maria');
    expect(nomePrimeiroContatoAna('Sim', PEDIDO_NOME_AGENDA_ANA)).toBe('');
    expect(nomeNaResposta('Siim, Maria Silva')).toBe('Maria Silva');
    expect(nomeNaResposta('Prazer, Joana')).toBe('Joana');
  });

  it.each([
    // Seção 4 do pedido.
    'Sim', 'Siim', 'Siim está ótimo', 'Está ótimo', 'Pode ser', 'Claro', 'Tudo bem', 'Boa tarde', 'Bom dia', 'Obrigada', 'Perfeito', 'Combinado',
    'Amanhã', 'Às 9h', 'Às 17h', 'Quero agendar', 'Pode marcar', 'Esse horário está bom', 'Vou verificar', 'Ok', '👍',
    // Variações, erros de digitação e abreviações.
    'simmm', 'okk', 'Obrigadaaa', 'obrigadq', 'perfeiot', 'blz', 'td bem', 'tá ótimo', 'Show de bola', 'Fechou!', 'Pode sim 😊', 'De acordo',
    'Beleza então', 'Ótimo, obrigada!', 'Tô de acordo', 'Valeu', 'Por mim tudo bem', 'Fica ótimo', 'Sim sim', 'Uhum', 'Certinho', 'Na segunda',
    'De manhã', 'Prefiro à tarde', 'Tanto faz', 'Qualquer um', 'Agradeço desde já', 'Vou ver e te falo', 'Já volto', 'Um momento', 'Desculpa',
    'Entendi', 'Aguardo', 'Paz e amor', 'Deus é fiel', 'Gratidão sempre', 'Amor da minha vida',
  ])('"%s" nunca vira nome, mesmo em resposta ao pedido do nome', (texto) => {
    expect(nomePrimeiroContatoAna(texto, PEDIDO_NOME_AGENDA_ANA)).toBe('');
    expect(nomeParaHorarioPendenteAna(texto)).toBe('');
    expect(nomeDePessoa(texto)).toBe('');
  });

  it.each([
    'Maria', 'Fernando', 'Vitória', 'Maria das Graças', 'Maria do Socorro Silva', 'José Dias Filho', 'Felipe Massa', 'Clara Beatriz', 'Horácio Lima',
    'Amanda Souza', 'Ana Paula', 'João de Deus', "Joana D'Arc", 'Glória Maria', 'maria aparecida souza', 'Hedléia Moraes Olentino',
  ])('nome real "%s" continua aceito em resposta ao pedido do nome', (nome) => {
    expect(nomePrimeiroContatoAna(nome, PEDIDO_NOME_AGENDA_ANA)).toBe(nome);
    expect(diagnosticoNome(nome)).toBe('valido');
  });

  it('nome registrado que é frase de conversa não é usado e é removido com registro', () => {
    expect(diagnosticoNome('Siim está ótimo')).toBe('conversa');
    expect(diagnosticoNome('Maria 2')).toBe('conversa');
    expect(diagnosticoNome('Xx_yy')).toBe('duvidoso');
    expect(nomeConfiavel('Siim está ótimo')).toBe('');
    const c = { agenteAna: { dados: { nome: 'Siim está ótimo', cpf: '' } }, nomeInformado: { nome: 'Siim está ótimo', em: '', mensagem: 'm' }, timeline: [] as { data: string; evento: string }[] };
    const s = sanearNomesConversa(c, AGORA);
    expect(s.agenteAna?.dados?.nome).toBe('');
    expect(s.agenteAna?.dados?.cpf).toBe('');
    expect(s.nomeInformado).toBeUndefined();
    expect(s.timeline).toEqual([{ data: AGORA.toISOString(), evento: 'Nome removido (conferência automática): "Siim está ótimo" era resposta de conversa, não nome do cliente.' }]);
    const valido = { ...c, agenteAna: { dados: { nome: 'Maria Souza' } }, nomeInformado: { nome: 'Maria Souza', em: '', mensagem: 'm' } };
    expect(sanearNomesConversa(valido, AGORA)).toBe(valido);
  });

  it('vocativo com nome não conferido sai da resposta; nome conferido fica', () => {
    expect(semVocativoNaoVerificado('Obrigada, Siim está ótimo. Qual das opções fica melhor?', [], ['Siim está ótimo'])).toBe('Obrigada. Qual das opções fica melhor?');
    expect(semVocativoNaoVerificado('Perfeito, Joana! A consulta é online.', [])).toBe('Perfeito! A consulta é online.');
    expect(semVocativoNaoVerificado('Perfeito, Joana! A consulta é online.', ['Joana Souza'])).toBe('Perfeito, Joana! A consulta é online.');
    expect(semVocativoNaoVerificado('Olá, tudo bem? Posso ajudar?', [])).toBe('Olá, tudo bem? Posso ajudar?');
    expect(semVocativoNaoVerificado(SAUDACAO, [])).toBe(SAUDACAO);
  });

  it('nome de perfil do WhatsApp que é frase nunca é nome confirmado', () => {
    const c: Conversa = { ...conversaInicial(), nome: 'Deus é fiel 🙏', nomePerfilWhatsApp: 'Deus é fiel 🙏', tipoClienteAgenda: 'cadastrado' };
    expect(nomeConhecido(c, 'ultramsg')).toBe('');
    expect(nomeVerificado(c)).toBeUndefined();
    expect(nomeDoContato(c)).toBeUndefined();
    const perfilNome: Conversa = { ...c, nome: 'Mari Souza', nomePerfilWhatsApp: 'Mari Souza' };
    expect(nomeConhecido(perfilNome, 'ultramsg')).toBe('');
    // Na lista da equipe (10/12/2026): sem nome salvo no WhatsApp do escritório aparece o número, nunca o perfil nem
    // o nome informado; o nome informado conferido só vale para falar com o cliente.
    const comInformado = (nome: string) => ({ nome: 'x', telefone: TEL, nomePerfilWhatsApp: 'Deus é fiel', nomeInformado: { nome } });
    expect(nomeExibicaoContato(comInformado('Siim está ótimo'))).toBe('+55 11 99960-0306');
    expect(nomeExibicaoContato(comInformado('Maria Souza'))).toBe('+55 11 99960-0306');
    expect(nomeParaCliente({ nome: 'Deus é fiel', nomePerfilWhatsApp: 'Deus é fiel', nomeInformado: { nome: 'Siim está ótimo' } })).toBe('');
    expect(nomeParaCliente({ nome: 'Deus é fiel', nomePerfilWhatsApp: 'Deus é fiel', nomeInformado: { nome: 'Maria Souza' } })).toBe('Maria Souza');
  });

  it('nome do cadastro do ProJuris (identificação pelo telefone) tem prioridade', () => {
    const c: Conversa = { ...conversaInicial({}, { dados: { nome: 'Maria Souza', cpf: '', assunto: '', email: '' } }) };
    expect(nomeConhecido(c, 'ultramsg', 'MARIA DA SILVA SANTOS')).toBe('MARIA DA SILVA SANTOS');
    expect(nomeConhecido(c, 'ultramsg')).toBe('Maria Souza');
  });
});

// ---------- Conversa completa (banco em memória, modelo e agenda simulados) ----------
describe('erro real de 07/12/2026: "Siim está ótimo" depois da saudação', () => {
  it('não vira nome, nada é gravado e a Anne pergunta o horário: "Perfeito! 😊 Qual horário fica melhor para você: às 11h ou às 17h?"', async () => {
    const h = criarBanco(conversaInicial());
    // Pior caso: o modelo também lê a frase como nome e a usa no texto.
    mocks.gerar.mockResolvedValueOnce(resultado('Obrigada, Siim está ótimo! Qual horário prefere?', 'agendamento', 'Siim está ótimo'));
    await h.turno(['Siim está ótimo']);
    expect(h.ultimaAnne()).toBe(PERGUNTA_ESCOLHA);
    expect(h.c.agenteAna?.dados?.nome).toBe('');
    expect(h.c.nomeInformado).toBeUndefined();
    expect(h.c.agenteAna?.horarioPendente).toBeUndefined();
    expect(mocks.reservar).not.toHaveBeenCalled();
  });

  it('mensagens seguidas ("Siim" + "está ótimo"), depois a escolha e o nome em partes: reserva com o nome certo', async () => {
    const h = criarBanco(conversaInicial());
    await h.turno(['Siim', 'está ótimo']);
    expect(h.ultimaAnne()).toBe(PERGUNTA_ESCOLHA);
    expect(h.c.agenteAna?.dados?.nome).toBe('');
    await h.turno(['Às 11h']);
    expect(h.c.agenteAna?.horarioPendente).toBe(SEG_11);
    expect(h.ultimaAnne()).toBe(PEDIDO_NOME_AGENDA_ANA);
    await h.turno(['Mariana', 'Silva']);
    expect(mocks.reservar).toHaveBeenCalledTimes(1);
    expect(mocks.reservar.mock.calls[0]?.[1]).toBe(SEG_11);
    expect(mocks.reservar.mock.calls[0]?.[3]).toMatchObject({ nome: 'Mariana Silva' });
    expect(h.c.agenteAna?.dados?.nome).toBe('Mariana Silva');
    expect(h.c.nomeInformado?.nome).toBe('Mariana Silva');
  });

  it('"Maria" depois do pedido do nome identifica Maria e conclui a reserva; "Sim" não é gravado como nome', async () => {
    const h = criarBanco(conversaInicial());
    await h.turno(['Às 11h']);
    expect(h.ultimaAnne()).toBe(PEDIDO_NOME_AGENDA_ANA);
    await h.turno(['Sim']);
    expect(h.c.agenteAna?.dados?.nome).toBe('');
    expect(h.c.nomeInformado).toBeUndefined();
    expect(mocks.reservar).not.toHaveBeenCalled();
    expect(h.ultimaAnne()).not.toMatch(/obrigada, sim/i);
    await h.turno(['Maria']);
    expect(mocks.reservar.mock.calls[0]?.[3]).toMatchObject({ nome: 'Maria' });
    expect(h.c.agenteAna?.dados?.nome).toBe('Maria');
  });

  it('"Meu nome é Mariana Silva" identifica a cliente sem pedido de nome', async () => {
    const h = criarBanco(conversaInicial());
    await h.turno(['Meu nome é Mariana Silva']);
    expect(h.c.agenteAna?.dados?.nome).toBe('Mariana Silva');
    expect(h.c.nomeInformado?.nome).toBe('Mariana Silva');
  });

  it('cliente já identificado responde "Perfeito": o nome registrado é preservado e o do modelo é ignorado', async () => {
    const h = criarBanco(conversaInicial({}, { dados: { nome: 'Maria Souza', cpf: '', assunto: '', email: '' } }));
    // "Perfeito" sozinho não pede resposta (regra anterior a esta correção): nada muda.
    await h.turno(['Perfeito']);
    expect(mocks.gerar).not.toHaveBeenCalled();
    expect(h.c.agenteAna?.dados?.nome).toBe('Maria Souza');
    // Com o modelo rodando e devolvendo "Perfeito" como nome, o nome registrado continua.
    mocks.gerar.mockResolvedValueOnce(resultado('Combinado!', 'duvida_geral', 'Perfeito'));
    await h.turno(['Perfeito, pode marcar']);
    expect(mocks.gerar.mock.calls[0]?.[1].cliente.nome).toBe('Maria Souza');
    expect(h.c.agenteAna?.dados?.nome).toBe('Maria Souza');
    expect(h.ultimaAnne()).toBe(PERGUNTA_ESCOLHA);
    expect(h.anne().join('\n')).not.toMatch(/nome completo/i);
  });

  it('cliente identificado no ProJuris pelo telefone: a Anne usa o nome do cadastro', async () => {
    mocks.relacionamento.mockResolvedValue({ ...NOVO_LEAD, nome: 'Maria da Silva Santos' });
    const h = criarBanco(conversaInicial());
    await h.turno(['Pode ser']);
    expect(mocks.gerar.mock.calls[0]?.[1].cliente.nome).toBe('Maria da Silva Santos');
    expect(h.c.agenteAna?.dados?.nome).toBe('Maria da Silva Santos');
  });

  it('cliente sem nome identificado: atendimento segue sem nome e sem parar para perguntar', async () => {
    const h = criarBanco(conversaInicial());
    mocks.gerar.mockResolvedValueOnce(resultado('Claro, Joana! Fico à disposição.', 'duvida_geral'));
    await h.turno(['Entendi']);
    expect(h.ultimaAnne()).toBe('Claro!\nFico à disposição.');
    expect(h.c.agenteAna?.dados?.nome).toBe('');
  });

  it('nome errado gravado antes da correção: não é usado, sai com registro e a Anne pede o nome na hora da reserva', async () => {
    const h = criarBanco(conversaInicial({ nomeInformado: { nome: 'Siim está ótimo', em: '2026-12-06T22:59:00.000Z', mensagem: 'antiga' } }, { dados: { nome: 'Siim está ótimo', cpf: '', assunto: '', email: '' } }));
    await h.turno(['Às 11h']);
    expect(h.ultimaAnne()).toBe(PEDIDO_NOME_AGENDA_ANA);
    expect(h.c.agenteAna?.dados?.nome).toBe('');
    expect(h.c.nomeInformado).toBeUndefined();
    expect(h.c.timeline.at(-1)?.evento).toMatch(/Nome removido .*"Siim está ótimo"/);
    expect(h.anne().join('\n')).not.toMatch(/siim/i);
  });
});

// ---------- Conferência dos nomes já gravados (seção 7) ----------
describe('conferência dos nomes gravados nas conversas', () => {
  /** Tabela `casos` em memória: projeção dos campos de nome, páginas por `range` e gravação com trava de versão. */
  function bancoCasos(conversasPorId: Record<string, Conversa>) {
    const linhas = Object.entries(conversasPorId).map(([id, dados]) => ({ id, dados, updated_at: '1' }));
    const lidas: number[] = [];
    const db = {
      from() {
        const filtros: Record<string, unknown> = {};
        let patch: { dados: Conversa; updated_at: string } | undefined;
        let faixa: [number, number] | undefined;
        const q: Record<string, unknown> = {
          select: () => q, order: () => q,
          eq: (k: string, v: unknown) => { filtros[k] = v; return q; },
          range: (a: number, b: number) => { faixa = [a, b]; return q; },
          update: (v: { dados: Conversa; updated_at: string }) => { patch = v; return q; },
          single: async () => { const l = linhas.find(x => x.id === filtros['id'])!; return { error: null, data: { dados: JSON.parse(JSON.stringify(l.dados)), updated_at: l.updated_at } }; },
          then: (resolve: (v: unknown) => unknown) => {
            if (patch) {
              const l = linhas.find(x => x.id === filtros['id'])!;
              if (filtros['updated_at'] !== l.updated_at) return Promise.resolve({ error: null, data: [] }).then(resolve);
              l.dados = patch.dados; l.updated_at = String(Number(l.updated_at) + 1);
              return Promise.resolve({ error: null, data: [{ id: l.id }] }).then(resolve);
            }
            const [a, b] = faixa ?? [0, linhas.length - 1];
            const pagina = linhas.slice(a, b + 1);
            lidas.push(pagina.length);
            return Promise.resolve({ error: null, data: pagina.map(l => ({ id: l.id, rotulo: l.dados.nome, registrado: l.dados.agenteAna?.dados?.nome ?? null, informado: l.dados.nomeInformado?.nome ?? null })) }).then(resolve);
          },
        };
        return q;
      },
    };
    return { db: db as unknown as SupabaseClient<Database>, linhas, lidas };
  }
  const comNome = (nome: string, informado?: string): Conversa => ({ ...conversaInicial({}, { dados: { nome, cpf: '', assunto: '', email: '' } }), nome: `Rótulo ${nome}`, ...(informado ? { nomeInformado: { nome: informado, em: '', mensagem: 'm' } } : {}) });

  it('lista frases de conversa e nomes duvidosos, lê em páginas e não altera nada sem o pedido de correção', async () => {
    const { conferirNomesClientes } = await import('@/lib/atendimento/nomes-clientes.server');
    const conversasPorId: Record<string, Conversa> = { a: comNome('Siim está ótimo', 'Siim está ótimo'), b: comNome('Maria Souza'), c: comNome('Pode ser'), d: comNome('Xx_yy') };
    for (let i = 0; i < 250; i++) conversasPorId[`z${i}`] = comNome('');
    const b = bancoCasos(conversasPorId);
    const r = await conferirNomesClientes(b.db, 'owner', false);
    expect(r.conferidas).toBe(254);
    expect(b.lidas).toEqual([200, 54]);
    expect(r.suspeitos.map(s => `${s.conversaId}:${s.campo}:${s.diagnostico}`)).toEqual(['a:registrado:conversa', 'a:informado:conversa', 'c:registrado:conversa', 'd:registrado:duvidoso']);
    expect(r.corrigidos).toBe(0);
    expect(b.linhas.find(l => l.id === 'a')?.dados.agenteAna?.dados?.nome).toBe('Siim está ótimo');
  });

  it('com o pedido, corrige só o comprovado, registra na linha do tempo e preserva o resto', async () => {
    const { conferirNomesClientes } = await import('@/lib/atendimento/nomes-clientes.server');
    const b = bancoCasos({ a: comNome('Siim está ótimo', 'Siim está ótimo'), b: comNome('Maria Souza'), d: comNome('Xx_yy') });
    const r = await conferirNomesClientes(b.db, 'owner', true);
    expect(r.corrigidos).toBe(2);
    const a = b.linhas.find(l => l.id === 'a')!.dados;
    expect(a.agenteAna?.dados?.nome).toBe('');
    expect(a.nomeInformado).toBeUndefined();
    expect(a.nome).toBe('Rótulo Siim está ótimo');
    expect(a.mensagens.length).toBe(2);
    expect(a.timeline.at(-1)?.evento).toBe('Nome removido (conferência de nomes pela equipe): "Siim está ótimo" era resposta de conversa, não nome do cliente.');
    expect(b.linhas.find(l => l.id === 'b')!.dados.agenteAna?.dados?.nome).toBe('Maria Souza');
    expect(b.linhas.find(l => l.id === 'd')!.dados.agenteAna?.dados?.nome).toBe('Xx_yy');
  });
});
