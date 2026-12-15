/* eslint-disable @typescript-eslint/no-explicit-any -- dublês do Supabase e do UltraMsg, como nos demais testes de servidor. */
// Anne de ponta a ponta (15/12/2026): os 22 cenários pedidos na correção crítica, do webhook do UltraMsg até o pedido
// HTTP de envio e o recibo gravado na conversa. Registro em docs/ANNE_SEM_SILENCIO_2026-12-15.md.
//
// Roda o código real do webhook, da triagem, da Anne, da porta central de envio e da recuperação do monitor. São
// simulados: o banco (em memória), o UltraMsg (no HTTP), a agenda do ProJuris, a identificação do cliente e o modelo.
// Nada sai do computador: qualquer outra chamada externa faz o teste falhar.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bancoEmMemoria, ultramsgSimulado } from './helpers/ambiente-anne';

const mocks = vi.hoisted(() => ({ admin: {} as any, gerar: vi.fn(), ocupados: vi.fn(), reservar: vi.fn(), cancelar: vi.fn(), acesso: vi.fn(), rel: vi.fn() }));
vi.mock('@tanstack/react-router', () => ({ createFileRoute: () => (options: unknown) => options }));
vi.mock('@/integrations/supabase/client.server', () => ({ supabaseAdmin: new Proxy({}, { get: (_a, p) => mocks.admin[p] }) }));
vi.mock('@/lib/atendimento/email.server', () => ({ registrarEmailConversa: vi.fn() }));
vi.mock('@/lib/documentos.server', () => ({ analisarAnexoDoCaso: vi.fn() }));
vi.mock('@/lib/atendimento/ana.functions', () => ({ gerarRespostaAna: mocks.gerar }));
vi.mock('@/lib/atendimento/ana-relacionamento.server', () => ({ reconhecerRelacionamentoAna: (...a: unknown[]) => mocks.rel(...a) }));
vi.mock('@/lib/projuris/acesso.server', () => ({ conferirAcessoProjuris: (...a: unknown[]) => mocks.acesso(...a) }));
vi.mock('@/lib/atendimento/google-calendar.server', () => ({ cancelarGoogleCalendar: vi.fn(), remarcarGoogleCalendar: vi.fn(), reservarGoogleCalendar: vi.fn(), ocupadosGoogleCalendar: vi.fn() }));
vi.mock('@/lib/atendimento/projuris-agenda.server', () => ({
  cancelarAgenda: (_d: unknown, _o: unknown, ...a: unknown[]) => mocks.cancelar(...a), remarcarAgenda: vi.fn(),
  reservarAgenda: (_d: unknown, _o: unknown, ...a: unknown[]) => mocks.reservar(...a),
  ocupadosAgenda: (_d: unknown, _o: unknown, ...a: unknown[]) => mocks.ocupados(...a),
}));

import '@/integrations/supabase/client.server';
import { Route } from '@/routes/api/public/atendimento/whatsapp';
import { processarAna } from '@/lib/atendimento/ana.server';
import { recuperarAgendaAdiada, recuperarAna } from '@/lib/atendimento/ana-recovery.server';
import { resgatarMensagensWhatsApp } from '@/lib/atendimento/resgate-mensagens.server';
import { PERGUNTA_HORARIO_ANA, SAUDACAO_CLIENTE_NOVO } from '@/lib/atendimento/ana-rules';
import { defaultState } from '@/lib/office';
import { reiniciarAvisoBanco } from '@/lib/monitoramento/aviso-banco.server';
import { ErroProjuris } from '@/lib/projuris/erros';
import type { Conversa } from '@/lib/mock-data';

const ESCRITORIO = '5511900000000';
const CLIENTE = '5588900000000';
/** Terça-feira, 15/12/2026, 10h em São Paulo. */
const TER_10H = new Date('2026-12-15T13:00:00Z');
const post = (Route as any).server.handlers.POST as (a: { request: Request }) => Promise<Response>;

const LEAD = { identidade: { tipo: 'nao_encontrado' }, rel: { situacao: 'novo_lead', consultaInicial: true, quantidadeProcessos: 0 }, nome: '' };
const ATIVO = { identidade: { tipo: 'unico', pessoa: { codigo: 7, nome: 'Mariana Exemplo' } }, rel: { situacao: 'ativo', consultaInicial: false, quantidadeProcessos: 1 }, nome: 'Mariana Exemplo' };
/** Leitura recusada como em produção em 15/12/2026, 15:01 (falha de autenticação que passa sozinha). */
const projurisFora = async (_a: unknown, _d: unknown, p: any) => { p?.aoFalhar?.({ tipo: 'autenticacao', status: 403 }); return null; };
const doModelo = (mensagem: string, extra: object = {}) => ({ acao: 'enviar', mensagem, intencao: 'outro', encaminhar_humano: false, motivo_aprovacao: '', urgente: false, dados_coletados: { nome: '', cpf: '', email: '', assunto: '' }, proximo_passo: '', ...extra });
/** Nada disto pode sair para um cliente novo. */
const PROIBIDAS = /vou verificar os hor[aá]rios|posso verificar|quer que eu consulte|gostaria de agendar uma consulta|vou confirmar|entrar[aá] em contato|foi direcionado|aguarde o retorno|deseja remarcar ou cancelar|nova demanda/i;
/** O padrão pedido pela CS Advocacia, com dois horários ou mais. */
const MENSAGEM_INICIAL = /^Olá!\n+Seja bem vindo 😊\n+À Equipe CS Advocacia ?\n+www\.carolinasantos\.com\.br\n+Vou te ajudar!\n+Nossa primeira consulta é on-line e gratuita\.\n+Temos horários .+ ou .+\.\n+O que fica melhor para você\?$/;

let banco: ReturnType<typeof bancoEmMemoria>;
let ultra: ReturnType<typeof ultramsgSimulado>;
let registros: any[];
let n = 0;

const avancar = (ms: number) => vi.setSystemTime(new Date(Date.now() + ms));
const conversaDe = (numero = CLIENTE): Conversa | undefined => {
  const ct = banco.tabelas['atendimento_contatos_teste']!.find(c => c['contato_externo'] === numero);
  return banco.tabelas['casos']!.find(c => c['id'] === ct?.['conversa_id'])?.['dados'] as Conversa | undefined;
};
const gravar = (fn: (c: Conversa) => Conversa, numero = CLIENTE) => {
  const ct = banco.tabelas['atendimento_contatos_teste']!.find(c => c['contato_externo'] === numero);
  const l = banco.tabelas['casos']!.find(c => c['id'] === ct?.['conversa_id'])!;
  l['dados'] = fn(l['dados']); l['updated_at'] = new Date().toISOString();
};
const evento = (event_type: string, data: object) => post({ request: new Request('http://localhost/api/public/atendimento/whatsapp?s=segredo', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ instanceId: 'inst', event_type, data }) }) });
/** Mensagem do cliente como o WhatsApp entrega: entra no chat e, se o webhook chegar, no sistema. */
async function cliente(body: string, extra: Record<string, unknown> = {}, o: { numero?: string; webhook?: boolean } = {}) {
  const numero = o.numero ?? CLIENTE, id = `false_${numero}@c.us_MSG${++n}`;
  ultra.noChat(numero, { id, body, type: String(extra['type'] ?? 'chat'), from: `${numero}@c.us` });
  if (o.webhook === false) return { id, resposta: undefined };
  return { id, resposta: await evento('message_received', { id, from: `${numero}@c.us`, to: `${ESCRITORIO}@c.us`, type: 'chat', body, time: Math.floor(Date.now() / 1000), ...extra }) };
}
const enviados = (numero = CLIENTE) => ultra.textosPara(numero);
const ultimaDoCliente = (numero = CLIENTE) => [...(conversaDe(numero)?.mensagens ?? [])].reverse().find(m => m.de === 'cliente');
const etapas = (etapa: string) => registros.filter(r => r.evento === 'anne_rastreio' && r.etapa === etapa);
const monitor = async () => {
  await recuperarAgendaAdiada(mocks.admin, new Request('http://localhost'), new Date()).catch(() => undefined);
  return recuperarAna(mocks.admin, new Request('http://localhost'), new Date());
};
/** Mensagem inicial: uma só, no padrão, com os horários da agenda, enviada de verdade (HTTP) e com recibo na conversa. */
function conferirInicial(numero = CLIENTE) {
  expect(enviados(numero)).toHaveLength(1);
  const texto = enviados(numero)[0]!;
  expect(texto).toMatch(MENSAGEM_INICIAL);
  expect(texto).not.toMatch(PROIBIDAS);
  const c = conversaDe(numero)!;
  expect(c.agenteAna?.horariosTeste?.length).toBeGreaterThanOrEqual(2);
  expect(c.agenteAna?.humano).not.toBe(true);
  const gravada = c.mensagens.find(m => m.de === 'escritorio')!;
  expect(gravada.texto).toBe(texto);
  expect(gravada.idExterno).toBe(ultra.enviados.find(e => e.to === numero)!.id);
  expect(ultimaDoCliente(numero)?.iaExecucao?.estado).toBe('concluida');
  expect(etapas('recebida').length).toBeGreaterThan(0);
  expect(etapas('gravada').length).toBeGreaterThan(0);
  expect(etapas('envio').some(r => r.motivo === 'enviada')).toBe(true);
  return texto;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(TER_10H);
  for (const [k, v] of Object.entries({ ULTRAMSG_WEBHOOK_SECRET: 'segredo', ULTRAMSG_INSTANCE_ID: 'inst', ULTRAMSG_TOKEN: 'token-de-teste', ANNE_AGRUPAMENTO_MS: '0', WHATSAPP_ESPERA_MANUAL_MS: '0', ANNE_REENVIO_ESPERAS_MS: '0,0', MANAGER_AVISO_ROTINAS_WHATSAPP: '', REVISORA_WHATSAPP: '' })) vi.stubEnv(k, v);
  reiniciarAvisoBanco();
  banco = bancoEmMemoria({
    atendimento_canal_config: [{ id: true, canal_ativo: 'ultramsg', agente_ativo: true, modo_teste: false, fonte_sugestoes: 'ia' }],
    office_workspace: [{ owner_id: 'dono', dados: { ...defaultState, entradaWhatsApp: { ativa: true } } }],
    user_roles: [{ user_id: 'dono', role: 'advogada_senior' }],
    casos: [], atendimento_contatos_teste: [], ana_monitoramento: [], checklist_itens: [],
  });
  mocks.admin = banco.cliente;
  ultra = ultramsgSimulado();
  vi.stubGlobal('fetch', ultra.fetch);
  registros = [];
  const guardar = (x: unknown) => { try { registros.push(JSON.parse(String(x))); } catch { /* texto comum */ } };
  for (const nivel of ['log', 'warn', 'error'] as const) vi.spyOn(console, nivel).mockImplementation(guardar);
  mocks.rel.mockReset().mockResolvedValue(LEAD);
  mocks.ocupados.mockReset().mockResolvedValue([]);
  mocks.acesso.mockReset().mockResolvedValue(undefined);
  mocks.cancelar.mockReset().mockResolvedValue('cancelado');
  mocks.gerar.mockReset().mockResolvedValue(doModelo('Posso ajudar com mais alguma informação sobre o atendimento?'));
  mocks.reservar.mockReset().mockImplementation(async (_id: string, inicio: string) => ({ id: 'projuris:900', inicio, fim: new Date(Date.parse(inicio) + 30 * 60000).toISOString(), meetUrl: 'https://meet.google.com/abc-defg-hij' }));
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('mensagem inicial (cenários 1 a 5)', () => {
  it.each([
    ['1. "Olá"', 'Olá'],
    ['2. consulta gratuita', 'Olá Dra. Carolina, gostaria de agendar uma consulta gratuita.'],
    ['3. pelo site', 'Olá! Vim pelo site e gostaria de mais informações.'],
    ['4. por anúncio', 'Olá! Vi o anúncio de vocês no Instagram e tenho interesse.'],
    ['5. explica o problema direto', 'Fui demitida grávida e a empresa não pagou nada, o que eu faço?'],
  ])('%s', async (_nome, texto) => {
    const { resposta } = await cliente(texto);
    expect(resposta!.status).toBe(200);
    conferirInicial();
    expect(mocks.ocupados).toHaveBeenCalled();
    expect(mocks.gerar).not.toHaveBeenCalled();
  });
});

describe('continuidade (cenários 6 a 11 e 22)', () => {
  it.each([['6. primeiro horário', 0], ['7. segundo horário', 1]] as const)('%s: escolhe, informa o nome, a reserva entra no ProJuris e a confirmação sai com recibo', async (_nome, i) => {
    await cliente('Olá');
    conferirInicial();
    const opcoes = conversaDe()!.agenteAna!.horariosTeste!;
    avancar(60000);
    await cliente(i === 0 ? 'O primeiro' : 'O segundo horário');
    expect(enviados()).toHaveLength(2);
    expect(enviados()[1]).toMatch(/nome completo/i);
    expect(mocks.reservar).not.toHaveBeenCalled();
    avancar(60000);
    await cliente('Mariana Exemplo da Silva');
    expect(mocks.reservar).toHaveBeenCalledTimes(1);
    expect(mocks.reservar.mock.calls[0]![1]).toBe(opcoes[i]);
    expect(enviados()).toHaveLength(3);
    const c = conversaDe()!;
    expect(c.consultaAgendada).toBe(opcoes[i]);
    expect(enviados()[2]).toContain('meet.google.com/abc-defg-hij');
    expect(c.mensagens.filter(m => m.de === 'escritorio')).toHaveLength(3);
    expect(enviados().filter(t => t.startsWith(SAUDACAO_CLIENTE_NOVO))).toHaveLength(1);
  });

  /** Caso real de 15/12/2026, 15h01 a 15h03: o ProJuris recusou a leitura feita dentro do webhook na hora de reservar. */
  const recusa = () => new ErroProjuris('sem_permissao', 'O usuário da integração não tem permissão para esta consulta no ProJuris.', 403, 'cloudflare FRA');
  const ateONome = async () => {
    await cliente('Olá Dra. Carolina, gostaria de agendar uma consulta gratuita.');
    const opcoes = conversaDe()!.agenteAna!.horariosTeste!;
    avancar(60000);
    await cliente('o primeiro');
    avancar(60000);
    await cliente('Mariana Exemplo da Silva');
    return opcoes;
  };

  it('6b. ProJuris recusa antes de gravar a reserva: nada é dito ao cliente e a recuperação reserva e confirma', async () => {
    mocks.reservar.mockRejectedValueOnce(recusa());
    const opcoes = await ateONome();
    expect(enviados()).toHaveLength(2);
    expect(conversaDe()!.agenteAna?.humano).not.toBe(true);
    expect(banco.audit.map(a => String(a['p_resumo'])).some(t => /sem acesso para reservar; nada gravado \(sem_permissao\).*HTTP 403 · cloudflare FRA · webhook/.test(t))).toBe(true);
    avancar(60000);
    await monitor();
    expect(mocks.reservar).toHaveBeenCalledTimes(2);
    expect(mocks.reservar.mock.calls.map(x => x[1])).toEqual([opcoes[0], opcoes[0]]);
    expect(enviados()).toHaveLength(3);
    expect(enviados()[2]).toContain('meet.google.com/abc-defg-hij');
    expect(conversaDe()!.consultaAgendada).toBe(opcoes[0]);
    expect(enviados().join('\n')).not.toMatch(/não consegui/i);
    avancar(5 * 60000);
    await monitor();
    expect(enviados()).toHaveLength(3);
  });

  it('6c. ProJuris recusa a reserva em todas as tentativas: o cliente é avisado uma vez e a equipe assume', async () => {
    mocks.reservar.mockImplementation(async () => { throw recusa(); });
    await ateONome();
    for (let i = 0; i < 4; i++) { avancar(5 * 60000); await monitor(); }
    expect(mocks.reservar).toHaveBeenCalledTimes(3);
    expect(enviados()).toHaveLength(3);
    expect(enviados()[2]).toMatch(/não considere o horário confirmado/);
    const c = conversaDe()!;
    expect(c.consultaAgendada).toBeUndefined();
    expect(c.agenteAna?.humano).toBe(true);
    expect((c.avisosEquipe ?? []).some(a => a.id.startsWith('falha-reserva:') && a.prioridade)).toBe(true);
  });

  it('6d. reserva com gravação incerta nunca é repetida: fica com a equipe', async () => {
    mocks.reservar.mockRejectedValueOnce(new Error('Reserva não confirmada no ProJuris (inconclusivo)'));
    await ateONome();
    for (let i = 0; i < 2; i++) { avancar(5 * 60000); await monitor(); }
    expect(mocks.reservar).toHaveBeenCalledTimes(1);
    expect(conversaDe()!.consultaAgendada).toBeUndefined();
    expect(conversaDe()!.agenteAna?.humano).toBe(true);
  });

  it('cancelamento com o ProJuris recusando: o turno espera e a consulta é cancelada uma vez, na recuperação', async () => {
    await ateONome();
    expect(conversaDe()!.consultaAgendada).toBeTruthy();
    avancar(60000);
    await cliente('Quero cancelar minha consulta');
    avancar(60000);
    const antes = enviados().length;
    mocks.acesso.mockResolvedValueOnce({ tipo: 'sem_permissao', status: 403 });
    await cliente('Sim, pode cancelar');
    expect(enviados()).toHaveLength(antes);
    expect(mocks.cancelar).not.toHaveBeenCalled();
    avancar(60000);
    await monitor();
    expect(mocks.cancelar).toHaveBeenCalledTimes(1);
    expect(enviados()).toHaveLength(antes + 1);
    expect(enviados().at(-1)).toMatch(/foi cancelada/);
    expect(conversaDe()!.consultaAgendada).toBeUndefined();
  });

  it('8. não pode nos horários oferecidos: recebe outros horários reais, sem repetir os recusados', async () => {
    await cliente('Olá');
    const antes = conversaDe()!.agenteAna!.horariosTeste!;
    avancar(60000);
    await cliente('Não consigo em nenhum desses horários');
    expect(enviados()).toHaveLength(2);
    const depois = conversaDe()!.agenteAna!.horariosTeste!;
    expect(depois.length).toBeGreaterThanOrEqual(2);
    expect(depois.filter(h => antes.includes(h))).toEqual([]);
    expect(enviados()[1]).not.toMatch(PROIBIDAS);
    expect(conversaDe()!.agenteAna?.humano).not.toBe(true);
  });

  it('9. várias mensagens seguidas: uma resposta só ao conjunto, sem duplicar a mensagem inicial', async () => {
    vi.stubEnv('ANNE_AGRUPAMENTO_MS', '120');
    await Promise.all([cliente('Oi'), new Promise(r => setTimeout(r, 20)).then(() => cliente('tudo bem?')), new Promise(r => setTimeout(r, 40)).then(() => cliente('queria marcar uma consulta'))]);
    conferirInicial();
    expect(conversaDe()!.mensagens.filter(m => m.de === 'cliente')).toHaveLength(3);
  });

  it.each([['10. volta horas depois', 5 * 3600000], ['11. volta no dia seguinte', 24 * 3600000]])('%s: a conversa continua de onde parou, sem recomeçar', async (_nome, ms) => {
    await cliente('Olá');
    avancar(ms);
    await cliente('Oi, ainda tem horário?');
    expect(enviados()).toHaveLength(2);
    expect(enviados()[1]).not.toContain(SAUDACAO_CLIENTE_NOVO);
    expect(enviados()[1]).not.toMatch(PROIBIDAS);
    // Os horários oferecidos agora são do futuro e foram lidos de novo na agenda.
    expect(conversaDe()!.agenteAna!.horariosTeste!.every(h => Date.parse(h) > Date.now())).toBe(true);
    expect(mocks.ocupados.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it('22. mensagem depois da inicial: responde a dúvida administrativa e não repete a mensagem inicial', async () => {
    await cliente('Olá');
    mocks.gerar.mockResolvedValue(doModelo('A primeira consulta é gratuita e por vídeo. Qual horário fica melhor para você?'));
    avancar(60000);
    await cliente('A consulta é por vídeo?');
    expect(enviados()).toHaveLength(2);
    expect(enviados()[1]).not.toContain(SAUDACAO_CLIENTE_NOVO);
    expect(enviados()[1]).not.toMatch(PROIBIDAS);
    expect(conversaDe()!.agenteAna?.humano).not.toBe(true);
  });
});

describe('clientes ativos, equipe e mensagens que a Anne não responde (cenários 12 a 15 e 20)', () => {
  it('12. cliente ativo pergunta do processo: é atendido sem a mensagem de captação e a equipe recebe a pendência', async () => {
    mocks.rel.mockResolvedValue(ATIVO);
    await cliente('Bom dia, como está o andamento do meu processo?');
    expect(enviados()).toHaveLength(1);
    expect(enviados()[0]).not.toContain('Nossa primeira consulta');
    expect(enviados()[0]).not.toMatch(PROIBIDAS);
    expect((conversaDe()!.avisosEquipe ?? []).length).toBeGreaterThan(0);
  });

  it('13. consulta marcada e uma dúvida: vai para a equipe, sem oferecer cancelar ou remarcar, e a consulta não muda', async () => {
    await cliente('Olá');
    const quando = '2026-12-16T14:00:00.000Z';
    gravar(c => ({ ...c, consultaAgendada: quando, agenteAna: { ...c.agenteAna, horariosTeste: [], horarioPendente: undefined, reservaCalendar: { id: 'projuris:900', inicio: quando, fim: '2026-12-16T14:30:00.000Z' } as any } }));
    avancar(3600000);
    await cliente('Posso tirar uma dúvida ??');
    expect(enviados()).toHaveLength(2);
    expect(enviados()[1]).not.toMatch(/remarcar|cancelar/i);
    expect(conversaDe()!.consultaAgendada).toBe(quando);
    expect(conversaDe()!.agenteAna?.humano).toBe(true);
    expect((conversaDe()!.avisosEquipe ?? []).some(a => a.prioridade)).toBe(true);
  });

  it('14. áudio: a Anne não responde e a equipe é avisada; imagem de cliente novo não é tratada como spam', async () => {
    await cliente('', { type: 'ptt' });
    expect(enviados()).toEqual([]);
    expect((conversaDe()!.avisosEquipe ?? []).filter(a => a.tipo === 'audio')).toHaveLength(1);
    expect(etapas('gravada').at(-1)).toMatchObject({ motivo: 'audio_com_a_equipe' });
    const OUTRO = '5588911111111';
    await cliente('', { type: 'image' }, { numero: OUTRO });
    expect(ultimaDoCliente(OUTRO)?.filtroComercial).toBeUndefined();
    expect(enviados(OUTRO).length + (conversaDe(OUTRO)!.avisosEquipe ?? []).length).toBeGreaterThan(0);
  });

  it('15. conta automática com propaganda: nada sai, nada é lido e o motivo fica registrado', async () => {
    await cliente('🔥 MEGA PROMOÇÃO! Só hoje: 50% OFF em todos os produtos. Compre agora pelo link https://loja.exemplo.com e use o cupom PROMO50. Para sair da lista responda SAIR.');
    expect(enviados()).toEqual([]);
    expect(mocks.ocupados).not.toHaveBeenCalled();
    expect(etapas('decisao').some(r => r.motivo === 'triagem')).toBe(true);
    avancar(3600000);
    await monitor();
    expect(enviados()).toEqual([]);
    expect((conversaDe()!.avisosEquipe ?? []).some(a => a.id.startsWith('sem-resposta:'))).toBe(false);
  });

  it('20. equipe atendendo: a Anne não interfere, nem na hora nem pela recuperação', async () => {
    await cliente('Olá');
    gravar(c => ({ ...c, agenteAna: { ...c.agenteAna, humano: true, controleHumanoEm: new Date().toISOString() } }));
    avancar(60000);
    await cliente('E quanto tempo demora?');
    expect(enviados()).toHaveLength(1);
    expect(etapas('decisao').at(-1)).toMatchObject({ modo: 'hibrido' });
    avancar(2 * 3600000);
    await monitor();
    expect(enviados()).toHaveLength(1);
  });
});

describe('quem não é cliente novo', () => {
  it('conversa que começa com agradecimento não recebe a mensagem inicial; o pedido seguinte recebe', async () => {
    await cliente('Obrigado, ótima semana');
    expect(enviados()).toEqual([]);
    expect(mocks.ocupados).not.toHaveBeenCalled();
    expect(etapas('decisao').at(-1)).toMatchObject({ motivo: 'nao_pede_resposta' });
    avancar(3600000);
    await cliente('Gostaria de agendar uma consulta');
    conferirInicial();
  });

  it('pedido à espera da agenda seguido de "Obrigada" não é tratado como agradecimento', async () => {
    mocks.ocupados.mockImplementationOnce(projurisFora);
    await cliente('Gostaria de agendar uma consulta');
    avancar(5000);
    await cliente('Obrigada');
    for (let i = 0; i < 2; i++) { avancar(5 * 60000); await monitor(); }
    conferirInicial();
  });
});

describe('falhas e recuperação (cenários 16 a 19 e 21)', () => {
  it('16. ProJuris fora do ar: nada é inventado, o turno espera e os horários reais saem na recuperação', async () => {
    mocks.ocupados.mockImplementationOnce(projurisFora);
    await cliente('Gostaria de agendar uma consulta');
    expect(enviados()).toEqual([]);
    expect(etapas('decisao').at(-1)).toMatchObject({ motivo: 'adiada_agenda_sem_leitura' });
    avancar(5 * 60000);
    await monitor();
    conferirInicial();
  });

  it('16b. ProJuris fora do ar por mais tempo que as tentativas: o cliente não é abandonado e a equipe é avisada', async () => {
    mocks.ocupados.mockImplementation(projurisFora);
    await cliente('Gostaria de agendar uma consulta');
    for (let i = 0; i < 4; i++) { avancar(5 * 60000); await monitor(); }
    expect(enviados()).toHaveLength(1);
    expect(enviados()[0]).not.toMatch(/\d{1,2}h/);
    expect((conversaDe()!.avisosEquipe ?? []).some(a => a.prioridade)).toBe(true);
  });

  it('17. UltraMsg recusa e volta: a mensagem inicial sai uma vez só, depois de conferir que não tinha saído', async () => {
    ultra.proximas.push('recusa', 'recusa');
    await cliente('Olá');
    conferirInicial();
    expect(ultra.tentativas()).toBe(3);
    expect(etapas('envio').filter(r => r.motivo === 'tentativa_falhou')).toHaveLength(2);
  });

  it('17b. UltraMsg recusa todas as tentativas do turno: o monitor tenta de novo e o cliente recebe', async () => {
    ultra.proximas.push('recusa', 'recusa', 'recusa');
    await cliente('Olá');
    expect(enviados()).toEqual([]);
    expect(conversaDe()!.agenteAna?.humano).not.toBe(true);
    expect(ultimaDoCliente()?.iaExecucao?.estado).toBe('aguardando');
    avancar(5 * 60000);
    await monitor();
    conferirInicial();
  });

  it('17c. UltraMsg não respondeu, mas a mensagem saiu: conta como enviada e não é repetida', async () => {
    ultra.proximas.push('queda_enviada');
    await cliente('Olá');
    conferirInicial();
    expect(ultra.tentativas()).toBe(1);
    avancar(5 * 60000);
    await monitor();
    expect(enviados()).toHaveLength(1);
  });

  it('17d. UltraMsg não respondeu e não há como ter certeza: nunca reenvia; a equipe confere', async () => {
    ultra.proximas.push('queda'); ultra.listaForaDoAr(true);
    await cliente('Olá');
    avancar(5 * 60000);
    await monitor();
    expect(ultra.tentativas()).toBe(1);
    expect(conversaDe()!.agenteAna?.humano).toBe(true);
  });

  it('18. webhook repetido: uma mensagem gravada e uma resposta', async () => {
    const { id } = await cliente('Olá');
    const corpo = { id, from: `${CLIENTE}@c.us`, to: `${ESCRITORIO}@c.us`, type: 'chat', body: 'Olá', time: Math.floor(Date.now() / 1000) };
    await evento('message_received', corpo);
    await evento('message_received', corpo);
    conferirInicial();
    expect(conversaDe()!.mensagens.filter(m => m.de === 'cliente')).toHaveLength(1);
    // A mesma mensagem assumida por duas execuções ao mesmo tempo (webhook e monitor): uma resposta só.
    const outro = await cliente('Bom dia', {}, { numero: '5588911111111', webhook: false });
    mocks.ocupados.mockImplementationOnce(async () => {
      const linha = banco.tabelas['casos']!.find(l => JSON.stringify(l).includes(outro.id))!;
      await processarAna(mocks.admin, linha['id'], `ultramsg:5588911111111:${outro.id}`, new Request('http://localhost'));
      return [];
    });
    await evento('message_received', { ...corpo, id: outro.id, from: '5588911111111@c.us', body: 'Bom dia' });
    expect(enviados('5588911111111')).toHaveLength(1);
  });

  it('19. turno preso em "executando" (servidor cortado no meio): o monitor retoma e responde', async () => {
    mocks.ocupados.mockImplementationOnce(() => { throw Object.assign(new Error('cortado'), { corte: true }); });
    await cliente('Olá');
    gravar(c => ({ ...c, agenteAna: { ...c.agenteAna, humano: false, erro: undefined } as any, avisosEquipe: [], mensagens: c.mensagens.filter(m => m.de === 'cliente').map(m => ({ ...m, iaProcessada: true, iaExecucao: { estado: 'executando' as const, tentativas: 1, desde: new Date().toISOString() } })) }));
    const antes = enviados().length;
    avancar(10 * 60000);
    await monitor();
    expect(enviados().length).toBe(antes + 1);
    expect(enviados().at(-1)).toMatch(MENSAGEM_INICIAL);
  });

  it.each([['domingo à noite', '2026-12-20T23:30:00Z'], ['madrugada', '2026-12-16T05:00:00Z']])('21. fora do horário comercial (%s): a mensagem inicial sai do mesmo jeito', async (_nome, quando) => {
    vi.setSystemTime(new Date(quando));
    await cliente('Olá, gostaria de uma consulta');
    conferirInicial();
  });
});

describe('banco de dados fora do ar (a parada de 14–15/12/2026)', () => {
  it('o webhook responde 503 (nunca 200), registra o motivo e nada se perde: na volta, a mensagem é buscada e respondida', async () => {
    banco.derrubar();
    const { resposta } = await cliente('Olá, gostaria de agendar uma consulta gratuita.');
    expect(resposta!.status).toBe(503);
    expect(etapas('recusada').at(-1)).toMatchObject({ motivo: 'banco_indisponivel_erro' });
    expect(enviados()).toEqual([]);
    avancar(2 * 3600000);
    banco.religar();
    const r = await resgatarMensagensWhatsApp(mocks.admin, new Date());
    expect(r).toMatchObject({ resgatadas: 1, novas: 1, falhas: 0 });
    expect(ultimaDoCliente()).toMatchObject({ texto: 'Olá, gostaria de agendar uma consulta gratuita.', resgatada: { em: expect.any(String) } });
    await monitor();
    expect(enviados()).toHaveLength(1);
    expect(enviados()[0]).toMatch(MENSAGEM_INICIAL);
    // Outra passada não duplica nada.
    avancar(11 * 60000);
    await resgatarMensagensWhatsApp(mocks.admin, new Date());
    await monitor();
    expect(enviados()).toHaveLength(1);
    expect(conversaDe()!.mensagens.filter(m => m.de === 'cliente')).toHaveLength(1);
  });

  it('a equipe respondeu pelo celular durante a parada: a resposta é recuperada e a Anne não fala por cima', async () => {
    banco.derrubar();
    await cliente('Olá, preciso de ajuda');
    avancar(10 * 60000);
    ultra.noChat(CLIENTE, { id: `true_${CLIENTE}@c.us_CEL1`, fromMe: true, body: 'Oi! Já te ligo.' });
    avancar(3600000);
    banco.religar();
    await resgatarMensagensWhatsApp(mocks.admin, new Date());
    await monitor();
    expect(enviados()).toEqual([]);
    expect(conversaDe()!.agenteAna?.humano).toBe(true);
    expect(conversaDe()!.mensagens.map(m => m.de)).toEqual(['cliente', 'escritorio']);
  });

  it('propaganda e conversa antiga resgatadas: a propaganda não vira aviso; quem já era atendido vai para a equipe', async () => {
    await cliente('Olá');
    gravar(c => ({ ...c, agenteAna: { ...c.agenteAna, horariosTeste: [], horariosOfertados: [] } as any }));
    avancar(3 * 24 * 3600000);
    banco.derrubar();
    await cliente('Vocês receberam o documento que mandei?');
    const ROBO = '5588922222222';
    await cliente('🔥 MEGA PROMOÇÃO! Só hoje: 50% OFF em todos os produtos. Compre agora pelo link https://loja.exemplo.com e use o cupom PROMO50. Para sair da lista responda SAIR.', {}, { numero: ROBO });
    avancar(26 * 3600000);
    banco.religar();
    await resgatarMensagensWhatsApp(mocks.admin, new Date());
    await monitor();
    expect(enviados()).toHaveLength(1);
    expect(enviados(ROBO)).toEqual([]);
    expect((conversaDe()!.avisosEquipe ?? []).filter(a => a.id.startsWith('sem-resposta:'))).toHaveLength(1);
    expect((conversaDe(ROBO)!.avisosEquipe ?? []).filter(a => a.id.startsWith('sem-resposta:'))).toEqual([]);
  });

  it('leitura que falha uma vez no meio do turno não derruba a resposta', async () => {
    await cliente('Olá');
    avancar(60000);
    banco.falhas['atendimento_canal_config'] = 1;
    await cliente('O primeiro');
    expect(enviados()).toHaveLength(2);
  });
});

describe('registros', () => {
  it('dizem o que aconteceu com cada mensagem sem telefone, nome nem texto do cliente', async () => {
    await cliente('Meu nome é Mariana Exemplo e fui demitida');
    avancar(60000);
    await cliente('O primeiro');
    const rastros = registros.filter(r => r.evento === 'anne_rastreio');
    expect(rastros.length).toBeGreaterThanOrEqual(6);
    expect(JSON.stringify(rastros)).not.toMatch(new RegExp(`${CLIENTE}|Mariana|demitida|primeiro`));
    expect(PERGUNTA_HORARIO_ANA).toBeTruthy();
  });
});
