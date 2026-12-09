// Editar e apagar mensagens da equipe no Atendimento (07/12/2026): regra pura, conferência no WhatsApp e servidor.
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import {
  mensagemDaEquipe, motivoNaoApagaParaTodos, motivoNaoEdita, podeEditar, problemaTextoEdicao, registrarApagadaParaTodos,
  temMenuMensagem, PRAZO_APAGAR_PARA_TODOS_MS, PRAZO_EDITAR_MS,
} from '@/lib/atendimento/apagar-mensagem';
import type { Conversa, Mensagem } from '@/lib/mock-data';

const AGORA = new Date('2026-12-07T15:00:00Z');
const antes = (ms: number) => new Date(AGORA.getTime() - ms).toISOString();
const equipe: Mensagem = { id: 'e1', de: 'escritorio', texto: 'Sua consulta é amanhã às 10h.', hora: '11:55', dataHora: antes(5 * 60_000), autor: 'Dra. Carolina Santos', canal: 'ultramsg', idExterno: '901', idWhatsApp: 'true_5511999600306@c.us_EQUIPE', status: 'entregue' };
const anne: Mensagem = { ...equipe, id: 'a1', autor: 'Ana · assistente virtual', respostaAnaDe: 'c0' };
const cred = { instancia: 'test', token: 'token-test' };

afterEach(() => vi.unstubAllGlobals());

describe('regra pura: quem tem menu, apagar para todos e editar', () => {
  it('mensagem da equipe é separada da Anne e do cliente', () => {
    expect(mensagemDaEquipe(equipe)).toBe(true);
    expect(mensagemDaEquipe(anne)).toBe(false);
    expect(mensagemDaEquipe({ ...equipe, autor: 'IA (automático)' })).toBe(false);
    expect(mensagemDaEquipe({ ...equipe, de: 'cliente' })).toBe(false);
  });

  it('menu só em mensagens do escritório; da equipe só com resultado do canal', () => {
    expect(temMenuMensagem(equipe)).toBe(true);
    expect(temMenuMensagem(anne)).toBe(true);
    expect(temMenuMensagem({ ...equipe, de: 'cliente' })).toBe(false);
    expect(temMenuMensagem({ ...equipe, status: undefined, envio: { estado: 'enviando', reservadoEm: antes(1000) } })).toBe(false);
    expect(temMenuMensagem({ ...equipe, apagadaParaTodos: { em: antes(0), por: 'u' } })).toBe(false);
  });

  it('apagar para todos exige recibo real do WhatsApp e respeita o prazo de 2 dias', () => {
    expect(motivoNaoApagaParaTodos(equipe, AGORA)).toBeNull();
    expect(motivoNaoApagaParaTodos({ ...equipe, status: 'simulada' }, AGORA)).toMatch(/simulada/);
    expect(motivoNaoApagaParaTodos({ ...equipe, status: undefined }, AGORA)).toMatch(/recibo/);
    expect(motivoNaoApagaParaTodos({ ...equipe, canal: 'simulador' }, AGORA)).toMatch(/conferido/);
    expect(motivoNaoApagaParaTodos({ ...equipe, idExterno: undefined, idWhatsApp: undefined }, AGORA)).toMatch(/conferido/);
    expect(motivoNaoApagaParaTodos({ ...equipe, dataHora: undefined }, AGORA)).toMatch(/data/);
    expect(motivoNaoApagaParaTodos({ ...equipe, dataHora: antes(PRAZO_APAGAR_PARA_TODOS_MS - 1000) }, AGORA)).toBeNull();
    expect(motivoNaoApagaParaTodos({ ...equipe, dataHora: antes(PRAZO_APAGAR_PARA_TODOS_MS + 1000) }, AGORA)).toMatch(/2 dias/);
    expect(motivoNaoApagaParaTodos({ ...equipe, de: 'cliente' }, AGORA)).toMatch(/escritório/);
  });

  it('editar: só texto da equipe, com recibo, até 15 minutos', () => {
    expect(podeEditar(equipe, AGORA)).toBe(true);
    expect(motivoNaoEdita(anne, AGORA)).toMatch(/equipe/);
    expect(motivoNaoEdita({ ...equipe, tipo: 'audio', texto: '', path: 'x/voz.ogg' }, AGORA)).toMatch(/texto/);
    expect(motivoNaoEdita({ ...equipe, arquivo: 'contrato.pdf', path: 'x/contrato.pdf' }, AGORA)).toMatch(/texto/);
    expect(motivoNaoEdita({ ...equipe, status: 'simulada' }, AGORA)).toMatch(/simulada/);
    expect(motivoNaoEdita({ ...equipe, dataHora: antes(PRAZO_EDITAR_MS - 1000) }, AGORA)).toBeNull();
    expect(motivoNaoEdita({ ...equipe, dataHora: antes(PRAZO_EDITAR_MS + 1000) }, AGORA)).toMatch(/15 minutos/);
  });

  it('texto corrigido precisa mudar e caber num envio', () => {
    expect(problemaTextoEdicao('Olá', '  ')).toMatch(/Escreva/);
    expect(problemaTextoEdicao('Olá', ' Olá ')).toMatch(/não mudou/);
    expect(problemaTextoEdicao('Olá', 'x'.repeat(4097))).toMatch(/longa/);
    expect(problemaTextoEdicao('Olá', 'Olá, Maria')).toBeNull();
  });

  it('registro da exclusão guarda o texto original e anota na linha do tempo', () => {
    const c = { mensagens: [equipe], timeline: [] as { data: string; evento: string }[] };
    const r = registrarApagadaParaTodos(c, 'e1', 'user-1', AGORA.toISOString());
    expect(r.mensagens[0]).toMatchObject({ texto: equipe.texto, apagadaParaTodos: { em: AGORA.toISOString(), por: 'user-1' } });
    expect(r.timeline.at(-1)?.evento).toBe('Mensagem da equipe apagada no WhatsApp por confirmação do provedor.');
    expect(registrarApagadaParaTodos(r, 'e1', 'user-2', 'depois')).toBe(r);
  });
});

// O módulo é substituído mais abaixo para os testes do servidor; aqui vale o verdadeiro.
const localizarNoWhatsApp = async (...a: Parameters<typeof import('@/lib/atendimento/apagar-mensagem.server').localizarNoWhatsApp>) =>
  (await vi.importActual<typeof import('@/lib/atendimento/apagar-mensagem.server')>('@/lib/atendimento/apagar-mensagem.server')).localizarNoWhatsApp(...a);

describe('conferência no WhatsApp antes de apagar', () => {
  it('usa o id do eco (idWhatsApp) quando o UltraMsg o devolve no chat do contato', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(Response.json([{ id: 'true_5511999600306@c.us_EQUIPE', body: equipe.texto, fromMe: true, timestamp: 1 }]));
    vi.stubGlobal('fetch', fetcher);
    await expect(localizarNoWhatsApp(equipe, '5511999600306', cred)).resolves.toBe('true_5511999600306@c.us_EQUIPE');
  });

  it('id exato com texto diferente do registrado não é apagado', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(Response.json([{ id: 'true_5511999600306@c.us_EQUIPE', body: 'Outro texto', fromMe: true }])));
    await expect(localizarNoWhatsApp(equipe, '5511999600306', cred)).rejects.toThrow('não confere');
  });

  it('áudio sem id exato nunca é procurado por texto ou horário', async () => {
    const voz: Mensagem = { ...equipe, tipo: 'audio', texto: '', path: 'x/voz.ogg', idWhatsApp: undefined, idExterno: '902' };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(Response.json([{ id: 'true_x', body: '', fromMe: true, timestamp: Date.parse(voz.dataHora!) / 1000 }])));
    await expect(localizarNoWhatsApp(voz, '5511999600306', cred)).rejects.toThrow('segurança');
  });

  it('sem credenciais não chama o provedor', async () => {
    const fetcher = vi.fn(); vi.stubGlobal('fetch', fetcher);
    await expect(localizarNoWhatsApp(equipe, '5511999600306', { instancia: '', token: '' })).rejects.toThrow('não configurado');
    expect(fetcher).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Servidor: permissões, ordem das etapas e nada afirmado sem confirmação do UltraMsg.
const mocks = vi.hoisted(() => ({ localizar: vi.fn(), revogar: vi.fn(), apagar: vi.fn(), enviar: vi.fn(), conversa: undefined as unknown, auditoria: [] as unknown[] }));
vi.mock('@tanstack/react-start', () => ({ createServerFn: () => { const b = { middleware: () => b, inputValidator: () => b, handler: (fn: unknown) => fn }; return b; } }));
vi.mock('@/integrations/supabase/auth-middleware', () => ({ requireSupabaseAuth: {} }));
vi.mock('@/lib/atendimento/apagar-mensagem.server', async (orig) => ({ ...(await orig<object>()), localizarNoWhatsApp: mocks.localizar, revogarNoWhatsApp: mocks.revogar, apagarNoWhatsApp: mocks.apagar }));
vi.mock('@/lib/atendimento/envio.functions', () => ({ enviarTextoEquipe: mocks.enviar }));
vi.mock('@/lib/atendimento/ana.server', () => ({
  atualizarConversa: async (_db: unknown, _id: string, fn: (c: Conversa) => Conversa) => { mocks.conversa = fn(mocks.conversa as Conversa); return mocks.conversa; },
}));
const { apagarMensagemAgente, corrigirMensagemEquipe } = await import('@/lib/atendimento/apagar-mensagem.functions');
type Handler = (arg: unknown) => Promise<{ ok: boolean; originalApagada?: boolean; erro?: string }>;
const apagarH = apagarMensagemAgente as unknown as Handler;
const corrigirH = corrigirMensagemEquipe as unknown as Handler;

const CASO = '00000000-0000-4000-8000-000000000001';
const NOVA = '00000000-0000-4000-8000-0000000000aa';
function conversa(mensagens: Mensagem[]): Conversa {
  return { id: CASO, nome: 'Cliente', cpf: '', telefone: '', atendimento: '', etapa: 'inicial', naoLidas: 0, etapaPipeline: 0, syncs: [], processos: [], documentos: [], mensagens, timeline: [] };
}
function banco(opts: { roles?: string[]; canal?: string } = {}) {
  const tabela = (t: string) => {
    const result = t === 'casos' ? { data: { owner_id: 'owner', dados: mocks.conversa }, error: null }
      : t === 'user_roles' ? { data: (opts.roles ?? ['advogada_senior']).map(role => ({ role })), error: null }
      : t === 'atendimento_canal_config' ? { data: { canal_ativo: opts.canal ?? 'ultramsg' }, error: null }
      : t === 'atendimento_contatos_teste' ? { data: { contato_externo: '5511999600306' }, error: null }
      : { data: null, error: null };
    const q = { select: () => q, eq: () => q, single: async () => result, maybeSingle: async () => result, then: (resolve: (x: unknown) => unknown) => Promise.resolve(result).then(resolve) };
    return q;
  };
  return { from: tabela, rpc: async (_n: string, args: unknown) => { mocks.auditoria.push(args); return { data: null, error: null }; } };
}
const ctx = (db = banco()) => ({ userId: 'owner', supabase: db, claims: {} });

beforeEach(() => {
  vi.useFakeTimers({ now: AGORA, toFake: ['Date'] });
  mocks.localizar.mockReset().mockResolvedValue('true_5511999600306@c.us_EQUIPE');
  mocks.revogar.mockReset().mockResolvedValue(undefined);
  mocks.apagar.mockReset().mockResolvedValue(undefined);
  mocks.enviar.mockReset().mockImplementation(async (_c: unknown, d: { mensagemId: string; texto: string }) => {
    const nova: Mensagem = { id: d.mensagemId, de: 'escritorio', texto: d.texto, hora: '12:00', dataHora: AGORA.toISOString(), autor: 'Dra. Carolina Santos', canal: 'ultramsg', idExterno: '950', status: 'enviada' };
    mocks.conversa = { ...(mocks.conversa as Conversa), mensagens: [...(mocks.conversa as Conversa).mensagens, nova] };
    return { ok: true, repetida: false, mensagem: nova };
  });
  mocks.conversa = conversa([equipe]);
  mocks.auditoria = [];
});
afterEach(() => vi.useRealTimers());

describe('servidor: apagar mensagem da equipe', () => {
  it('apaga para todos com a confirmação do provedor e guarda o texto original', async () => {
    await apagarH({ data: { conversaId: CASO, mensagemId: 'e1', paraTodos: true }, context: ctx() });
    expect(mocks.apagar).toHaveBeenCalledOnce();
    const m = (mocks.conversa as Conversa).mensagens[0]!;
    expect(m.apagadaParaTodos?.por).toBe('owner');
    expect(m.texto).toBe(equipe.texto);
    expect(mocks.auditoria).toContainEqual(expect.objectContaining({ p_acao: 'apagarMensagemEquipe' }));
  });

  it('falha do provedor não marca nada como apagado', async () => {
    mocks.apagar.mockRejectedValueOnce(new Error('O WhatsApp não confirmou a exclusão (HTTP 400). A mensagem continua registrada.'));
    await expect(apagarH({ data: { conversaId: CASO, mensagemId: 'e1', paraTodos: true }, context: ctx() })).rejects.toThrow('não confirmou');
    expect((mocks.conversa as Conversa).mensagens[0]!.apagadaParaTodos).toBeUndefined();
  });

  it('fora do prazo de 2 dias recusa sem chamar o WhatsApp', async () => {
    mocks.conversa = conversa([{ ...equipe, dataHora: antes(PRAZO_APAGAR_PARA_TODOS_MS + 60_000) }]);
    await expect(apagarH({ data: { conversaId: CASO, mensagemId: 'e1', paraTodos: true }, context: ctx() })).rejects.toThrow('2 dias');
    expect(mocks.apagar).not.toHaveBeenCalled();
  });

  it('mensagem do cliente nunca é apagada', async () => {
    mocks.conversa = conversa([{ ...equipe, de: 'cliente' }]);
    await expect(apagarH({ data: { conversaId: CASO, mensagemId: 'e1', paraTodos: false }, context: ctx() })).rejects.toThrow('escritório');
  });

  it('apagar para mim só esconde da conta atual', async () => {
    await apagarH({ data: { conversaId: CASO, mensagemId: 'e1', paraTodos: false }, context: ctx(banco({ roles: ['atendente'] })) });
    expect((mocks.conversa as Conversa).mensagens[0]).toMatchObject({ ocultaPara: ['owner'] });
    expect(mocks.apagar).not.toHaveBeenCalled();
  });
});

describe('servidor: editar mensagem da equipe (correção + exclusão da original)', () => {
  const pedido = (texto = 'Sua consulta é amanhã às 11h.') => ({ data: { conversaId: CASO, mensagemId: 'e1', novaId: NOVA, texto }, context: ctx() });

  it('confere a original, envia a correção e só então apaga a original com confirmação', async () => {
    const ordem: string[] = [];
    mocks.localizar.mockImplementationOnce(async () => { ordem.push('localizar'); return 'true_5511999600306@c.us_EQUIPE'; });
    const enviar = mocks.enviar.getMockImplementation()!;
    mocks.enviar.mockImplementationOnce(async (...a: unknown[]) => { ordem.push('enviar'); return (enviar as (...x: unknown[]) => unknown)(...a); });
    mocks.revogar.mockImplementationOnce(async () => { ordem.push('revogar'); });
    const r = await corrigirH(pedido());
    expect(ordem).toEqual(['localizar', 'enviar', 'revogar']);
    expect(mocks.revogar).toHaveBeenCalledWith('true_5511999600306@c.us_EQUIPE', expect.anything());
    expect(r).toMatchObject({ ok: true, originalApagada: true });
    const [original, nova] = (mocks.conversa as Conversa).mensagens;
    expect(original).toMatchObject({ texto: equipe.texto, corrigidaPor: NOVA, apagadaParaTodos: { por: 'owner' } });
    expect(nova).toMatchObject({ id: NOVA, texto: 'Sua consulta é amanhã às 11h.', correcaoDe: 'e1' });
    expect((mocks.conversa as Conversa).timeline.at(-1)?.evento).toMatch(/corrigida/);
  });

  it('sem confirmação da exclusão: correção fica enviada, original intacta e o aviso diz que o cliente vê as duas', async () => {
    mocks.revogar.mockRejectedValueOnce(new Error('O WhatsApp não confirmou a exclusão (HTTP 500).'));
    const r = await corrigirH(pedido());
    expect(r).toMatchObject({ ok: true, originalApagada: false });
    expect(r.erro).toMatch(/pode ver as duas/);
    expect((mocks.conversa as Conversa).mensagens[0]!.apagadaParaTodos).toBeUndefined();
    expect(mocks.auditoria).toContainEqual(expect.objectContaining({ p_acao: 'corrigirMensagemEquipe', p_status: 'erro' }));
  });

  it('original não encontrada no WhatsApp: nada é enviado nem apagado', async () => {
    mocks.localizar.mockRejectedValueOnce(new Error('Não foi possível identificar com segurança esta mensagem no WhatsApp. Nada foi alterado.'));
    await expect(corrigirH(pedido())).rejects.toThrow('segurança');
    expect(mocks.enviar).not.toHaveBeenCalled();
    expect(mocks.revogar).not.toHaveBeenCalled();
  });

  it('correção que não sai não apaga a original', async () => {
    mocks.enviar.mockResolvedValueOnce({ ok: false, erro: 'O envio pelo WhatsApp não foi concluído.', ambiguo: false });
    const r = await corrigirH(pedido());
    expect(r).toMatchObject({ ok: false });
    expect(r.erro).toMatch(/original continua/);
    expect(mocks.revogar).not.toHaveBeenCalled();
  });

  it('correção simulada (canal desligado no meio) não apaga a original', async () => {
    mocks.enviar.mockImplementationOnce(async (_c: unknown, d: { mensagemId: string; texto: string }) => ({ ok: true, repetida: false, mensagem: { id: d.mensagemId, de: 'escritorio', texto: d.texto, hora: '', status: 'simulada' } }));
    const r = await corrigirH(pedido());
    expect(r).toMatchObject({ ok: true, originalApagada: false });
    expect(mocks.revogar).not.toHaveBeenCalled();
  });

  it('atendente não edita; nada é conferido nem enviado', async () => {
    await expect(corrigirH({ ...pedido(), context: ctx(banco({ roles: ['atendente'] })) })).rejects.toThrow('sênior');
    expect(mocks.localizar).not.toHaveBeenCalled();
    expect(mocks.enviar).not.toHaveBeenCalled();
  });

  it('WhatsApp desligado recusa antes de qualquer chamada', async () => {
    await expect(corrigirH({ ...pedido(), context: ctx(banco({ canal: 'desligado' })) })).rejects.toThrow('desligado');
    expect(mocks.localizar).not.toHaveBeenCalled();
  });

  it('depois de 15 minutos, mensagem da Anne ou texto igual: recusa sem tocar no WhatsApp', async () => {
    mocks.conversa = conversa([{ ...equipe, dataHora: antes(PRAZO_EDITAR_MS + 60_000) }]);
    await expect(corrigirH(pedido())).rejects.toThrow('15 minutos');
    mocks.conversa = conversa([{ ...anne, id: 'e1' }]);
    await expect(corrigirH(pedido())).rejects.toThrow('equipe');
    mocks.conversa = conversa([equipe]);
    await expect(corrigirH(pedido(equipe.texto))).rejects.toThrow('não mudou');
    expect(mocks.localizar).not.toHaveBeenCalled();
    expect(mocks.enviar).not.toHaveBeenCalled();
  });

  it('outra conta não edita conversa que não é dela', async () => {
    // A11: nem da própria conta nem da conta do escritório (antes do SQL da A11, a conta é a própria).
    const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: { owner_id: 'dona' }, error: null }), single: async () => ({ data: null, error: { message: 'denied' } }) };
    await expect(corrigirH({ ...pedido(), context: { userId: 'outra', supabase: { from: () => q, rpc: async () => ({ data: null, error: { code: 'PGRST202', message: 'Could not find the function' } }) }, claims: {} } })).rejects.toThrow('indisponível');
    expect(mocks.enviar).not.toHaveBeenCalled();
  });
});
