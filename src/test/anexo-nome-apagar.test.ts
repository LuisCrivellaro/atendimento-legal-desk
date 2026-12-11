// Anexo da equipe no Atendimento (11/12/2026, pedido da Dra.): apagar o PDF enviado e escolher o nome do arquivo antes
// de enviar ao cliente. Regras puras, localização no WhatsApp e servidor do envio. Dados fictícios.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { anexoGuardadoSemEnvio, motivoNaoApagaParaTodos, PRAZO_APAGAR_PARA_TODOS_MS, temMenuMensagem } from '@/lib/atendimento/apagar-mensagem';
import { NOME_ANEXO_MAX, nomeFinalAnexo, problemaNomeAnexo, separarNomeArquivo } from '@/lib/atendimento/nome-anexo';
import type { Conversa, Mensagem } from '@/lib/mock-data';

const AGORA = new Date('2026-12-12T15:00:00Z');
const antes = (ms: number) => new Date(AGORA.getTime() - ms).toISOString();
const TEL = '5511999600306';
const cred = { instancia: 'test', token: 'token-test' };
const CASO = '00000000-0000-4000-8000-000000000001';

/** PDF guardado pela equipe na conversa (ainda não enviado). */
const guardado: Mensagem = { id: 'pdf1', de: 'escritorio', texto: '', hora: '11:00', dataHora: antes(3 * 3_600_000), tipo: 'documento', arquivo: 'Procuração assinada.pdf', path: `owner/${CASO}/pdf1/procuracao-assinada.pdf`, salvoStart: true, autor: 'Dra. Carolina Santos' };
/** O mesmo PDF depois do envio ao cliente (recibo do UltraMsg; o eco pode ou não ter chegado). */
const enviado: Mensagem = { ...guardado, canal: 'ultramsg', idExterno: '48213', status: 'enviada', envioAnexo: { reservadoEm: antes(10 * 60_000 + 3000), enviadoEm: antes(10 * 60_000) } };
const segundosDe = (iso: string, mais = 0) => Date.parse(iso) / 1000 + mais;

describe('nome do arquivo para o cliente', () => {
  it('separa nome e extensão; extensão estranha fica no nome', () => {
    expect(separarNomeArquivo('Procuração assinada.pdf')).toEqual({ base: 'Procuração assinada', extensao: '.pdf' });
    expect(separarNomeArquivo('CONTRATO.PDF')).toEqual({ base: 'CONTRATO', extensao: '.pdf' });
    expect(separarNomeArquivo('sem extensao')).toEqual({ base: 'sem extensao', extensao: '' });
    expect(separarNomeArquivo('.oculto')).toEqual({ base: '.oculto', extensao: '' });
    expect(separarNomeArquivo('nota fiscal 12.2026 v.final versão')).toEqual({ base: 'nota fiscal 12.2026 v.final versão', extensao: '' });
  });

  it('o nome final mantém a extensão guardada, tira espaços sobrando e não repete a extensão', () => {
    expect(nomeFinalAnexo('  Procuração   Maria Souza ', '.pdf')).toBe('Procuração Maria Souza.pdf');
    expect(nomeFinalAnexo('Contrato.PDF', '.pdf')).toBe('Contrato.pdf');
    expect(nomeFinalAnexo('Contrato', '')).toBe('Contrato');
  });

  it('nome vazio, com caractere proibido, quebra de linha ou longo demais não serve', () => {
    expect(problemaNomeAnexo('   ', '.pdf')).toBe('Escreva o nome do arquivo.');
    expect(problemaNomeAnexo('.pdf', '.pdf')).toBe('Escreva o nome do arquivo.');
    expect(problemaNomeAnexo('...', '.pdf')).toBe('Escreva o nome do arquivo.');
    expect(problemaNomeAnexo('Contrato/2026', '.pdf')).toMatch(/não pode ter/);
    expect(problemaNomeAnexo('Contrato: final?', '.pdf')).toMatch(/não pode ter/);
    expect(problemaNomeAnexo('Contrato\nfinal', '.pdf')).toMatch(/quebra de linha/);
    expect(problemaNomeAnexo('a'.repeat(NOME_ANEXO_MAX + 1), '.pdf')).toMatch(/longo demais/);
    expect(problemaNomeAnexo('a'.repeat(NOME_ANEXO_MAX), '.pdf')).toBeNull();
    expect(problemaNomeAnexo('Procuração - Maria (2ª via) 12-2026', '.pdf')).toBeNull();
  });
});

describe('apagar o anexo da equipe (regras)', () => {
  it('PDF guardado e ainda não enviado tem menu: só "apagar para mim", com o motivo de "para todos"', () => {
    expect(anexoGuardadoSemEnvio(guardado)).toBe(true);
    expect(temMenuMensagem(guardado)).toBe(true);
    expect(motivoNaoApagaParaTodos(guardado, AGORA)).toBe('Arquivo ainda não enviado ao cliente: só aparece aqui.');
    // Anexo do cliente ou da Anne não é "guardado pela equipe".
    expect(anexoGuardadoSemEnvio({ ...guardado, de: 'cliente' })).toBe(false);
    expect(temMenuMensagem({ ...guardado, de: 'cliente' })).toBe(false);
  });

  it('PDF enviado com recibo pode ser apagado para todos', () => {
    expect(anexoGuardadoSemEnvio(enviado)).toBe(false);
    expect(temMenuMensagem(enviado)).toBe(true);
    expect(motivoNaoApagaParaTodos(enviado, AGORA)).toBeNull();
  });

  it('o prazo de 2 dias conta do envio ao cliente, não de quando o arquivo foi guardado', () => {
    const guardadoHaTresDias: Mensagem = { ...enviado, dataHora: antes(3 * 24 * 3_600_000) };
    expect(motivoNaoApagaParaTodos(guardadoHaTresDias, AGORA)).toBeNull();
    const enviadoHaTresDias: Mensagem = { ...guardadoHaTresDias, envioAnexo: { reservadoEm: antes(PRAZO_APAGAR_PARA_TODOS_MS + 120_000), enviadoEm: antes(PRAZO_APAGAR_PARA_TODOS_MS + 60_000) } };
    expect(motivoNaoApagaParaTodos(enviadoHaTresDias, AGORA)).toMatch(/2 dias/);
  });
});

const localizarNoWhatsApp = async (...a: Parameters<typeof import('@/lib/atendimento/apagar-mensagem.server').localizarNoWhatsApp>) =>
  (await vi.importActual<typeof import('@/lib/atendimento/apagar-mensagem.server')>('@/lib/atendimento/apagar-mensagem.server')).localizarNoWhatsApp(...a);
const chat = (itens: object[]) => vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(Response.json(itens)));
const noEnvio = segundosDe(enviado.envioAnexo!.enviadoEm!, 4);

describe('localizar o PDF enviado no WhatsApp antes de apagar', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('com o id do eco, vale o id exato', async () => {
    chat([{ id: `true_${TEL}@c.us_ECO`, type: 'document', fromMe: true, timestamp: noEnvio }]);
    await expect(localizarNoWhatsApp({ ...enviado, idWhatsApp: `true_${TEL}@c.us_ECO` }, TEL, cred)).resolves.toBe(`true_${TEL}@c.us_ECO`);
  });

  it('sem o eco: o único documento enviado por nós no intervalo do envio, com o mesmo nome', async () => {
    chat([
      { id: `false_${TEL}@c.us_CLIENTE`, type: 'document', fromMe: false, timestamp: noEnvio },
      { id: `true_${TEL}@c.us_TEXTO`, type: 'chat', body: 'Segue', fromMe: true, timestamp: noEnvio },
      { id: `true_${TEL}@c.us_ANTIGO`, type: 'document', fromMe: true, timestamp: noEnvio - 3600 },
      { id: `true_${TEL}@c.us_PDF`, type: 'document', filename: 'Procuração assinada.pdf', fromMe: true, timestamp: noEnvio },
    ]);
    await expect(localizarNoWhatsApp(enviado, TEL, cred)).resolves.toBe(`true_${TEL}@c.us_PDF`);
  });

  it('dois documentos no intervalo: nada é apagado', async () => {
    chat([
      { id: `true_${TEL}@c.us_A`, type: 'document', fromMe: true, timestamp: noEnvio },
      { id: `true_${TEL}@c.us_B`, type: 'document', fromMe: true, timestamp: noEnvio + 20 },
    ]);
    await expect(localizarNoWhatsApp(enviado, TEL, cred)).rejects.toThrow('segurança');
  });

  it('nome diferente no chat, id de outra mensagem da conversa ou fora do intervalo: nada é apagado', async () => {
    chat([{ id: `true_${TEL}@c.us_OUTRO`, type: 'document', filename: 'Contrato.pdf', fromMe: true, timestamp: noEnvio }]);
    await expect(localizarNoWhatsApp(enviado, TEL, cred)).rejects.toThrow('segurança');
    chat([{ id: `true_${TEL}@c.us_JA`, type: 'document', fromMe: true, timestamp: noEnvio }]);
    await expect(localizarNoWhatsApp(enviado, TEL, cred, new Set([`true_${TEL}@c.us_JA`]))).rejects.toThrow('segurança');
    chat([{ id: `true_${TEL}@c.us_TARDE`, type: 'document', fromMe: true, timestamp: noEnvio + 600 }]);
    await expect(localizarNoWhatsApp(enviado, TEL, cred)).rejects.toThrow('segurança');
  });

  it('foto enviada pelo MANAGER ADV: só mensagem do tipo imagem', async () => {
    const foto: Mensagem = { ...enviado, tipo: 'imagem', arquivo: 'foto.jpg' };
    chat([{ id: `true_${TEL}@c.us_DOC`, type: 'document', fromMe: true, timestamp: noEnvio }, { id: `true_${TEL}@c.us_FOTO`, type: 'image', fromMe: true, timestamp: noEnvio }]);
    await expect(localizarNoWhatsApp(foto, TEL, cred)).resolves.toBe(`true_${TEL}@c.us_FOTO`);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Servidor: envio com o nome escolhido e exclusão com os ids das outras mensagens.
const mocks = vi.hoisted(() => ({ conversa: undefined as unknown, enviarArquivo: vi.fn(), apagar: vi.fn(), auditoria: [] as unknown[] }));
vi.mock('@tanstack/react-start', () => ({ createServerFn: () => { const b = { middleware: () => b, inputValidator: () => b, handler: (fn: unknown) => fn }; return b; } }));
vi.mock('@/integrations/supabase/auth-middleware', () => ({ requireSupabaseAuth: {} }));
vi.mock('@/lib/escritorio', () => ({ conversaDoEscritorio: async () => ({ ownerId: 'owner' }), contaDoEscritorio: async () => 'owner' }));
vi.mock('@/lib/atendimento/envio-nucleo', () => ({
  atorDoUsuario: async () => ({ id: 'owner', nome: 'Dra. Carolina Santos', perfil: 'advogada_senior' }),
  carregarConfig: async () => ({ canal_ativo: 'ultramsg' }),
  destinoUltramsg: async () => ({ contato: { contato_externo: TEL, telefone_ficticio: TEL }, entradaAberta: true }),
  auditar: async (..._a: unknown[]) => { mocks.auditoria.push(_a); },
  exigirGestor: vi.fn(), emailDoLogin: vi.fn(), enviarComRegras: vi.fn(), enviarTextoEquipe: vi.fn(),
}));
vi.mock('@/lib/atendimento/ana.server', () => ({
  atualizarConversa: async (_db: unknown, _id: string, fn: (c: Conversa) => Conversa) => { mocks.conversa = fn(mocks.conversa as Conversa); return mocks.conversa; },
}));
vi.mock('@/lib/atendimento/canais/ultramsg', async orig => ({ ...(await orig<object>()), enviarArquivoUltramsg: mocks.enviarArquivo }));
vi.mock('@/lib/atendimento/apagar-mensagem.server', async orig => ({ ...(await orig<object>()), apagarNoWhatsApp: mocks.apagar }));
const { enviarAnexoCanal } = await import('@/lib/atendimento/envio.functions');
const { apagarMensagemAgente } = await import('@/lib/atendimento/apagar-mensagem.functions');
type Handler = (arg: unknown) => Promise<{ ok: boolean }>;
const enviarH = enviarAnexoCanal as unknown as Handler;
const apagarH = apagarMensagemAgente as unknown as Handler;

const conversa = (mensagens: Mensagem[]): Conversa => ({ id: CASO, nome: 'Cliente Fictício', cpf: '', telefone: TEL, atendimento: 'AT-1', etapa: 'inicial', naoLidas: 0, etapaPipeline: 0, syncs: [], processos: [], documentos: [], mensagens, timeline: [] });
function banco() {
  const tabela = (t: string) => {
    const result = t === 'casos' ? { data: { owner_id: 'owner', dados: mocks.conversa }, error: null }
      : t === 'user_roles' ? { data: [{ role: 'advogada_senior' }], error: null }
      : t === 'atendimento_contatos_teste' ? { data: { contato_externo: TEL }, error: null }
      : { data: null, error: null };
    const q = { select: () => q, eq: () => q, single: async () => result, maybeSingle: async () => result, then: (resolve: (x: unknown) => unknown) => Promise.resolve(result).then(resolve) };
    return q;
  };
  return {
    from: tabela,
    rpc: async () => ({ data: null, error: null }),
    storage: { from: () => ({ createSignedUrl: async () => ({ data: { signedUrl: 'https://storage.exemplo/assinada?token=x' }, error: null }) }) },
  };
}
const ctx = () => ({ userId: 'owner', supabase: banco(), claims: {} });
const atual = () => (mocks.conversa as Conversa).mensagens.find(m => m.id === 'pdf1')!;

describe('servidor: enviar o PDF com o nome escolhido', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: AGORA, toFake: ['Date'] });
    mocks.conversa = conversa([guardado]);
    mocks.auditoria = [];
    mocks.enviarArquivo.mockReset().mockResolvedValue({ ok: true, idExterno: '48213' });
  });
  afterEach(() => vi.useRealTimers());

  it('o cliente recebe o nome escolhido com a extensão guardada; a conversa mostra esse nome e guarda o original', async () => {
    await enviarH({ data: { conversaId: CASO, mensagemId: 'pdf1', nome: 'Procuração - Maria Souza' }, context: ctx() });
    expect(mocks.enviarArquivo).toHaveBeenCalledWith(TEL, expect.objectContaining({ tipo: 'documento', nome: 'Procuração - Maria Souza.pdf' }), expect.anything(), true);
    expect(atual()).toMatchObject({ arquivo: 'Procuração - Maria Souza.pdf', arquivoOriginal: 'Procuração assinada.pdf', status: 'enviada', path: guardado.path });
    expect((mocks.conversa as Conversa).timeline.at(-1)?.evento).toBe('Anexo enviado ao cliente pelo WhatsApp: Procuração - Maria Souza.pdf (guardado como Procuração assinada.pdf)');
  });

  it('sem mudar o nome, nada muda no registro', async () => {
    await enviarH({ data: { conversaId: CASO, mensagemId: 'pdf1', nome: 'Procuração assinada' }, context: ctx() });
    expect(mocks.enviarArquivo).toHaveBeenCalledWith(TEL, expect.objectContaining({ nome: 'Procuração assinada.pdf' }), expect.anything(), true);
    expect(atual().arquivo).toBe('Procuração assinada.pdf');
    expect(atual().arquivoOriginal).toBeUndefined();
  });

  it('nome inválido: recusa antes de reservar ou enviar', async () => {
    await expect(enviarH({ data: { conversaId: CASO, mensagemId: 'pdf1', nome: 'a/b' }, context: ctx() })).rejects.toThrow('Nada foi enviado');
    await expect(enviarH({ data: { conversaId: CASO, mensagemId: 'pdf1', nome: '  ' }, context: ctx() })).rejects.toThrow('Escreva o nome');
    expect(mocks.enviarArquivo).not.toHaveBeenCalled();
    expect(atual().envioAnexo).toBeUndefined();
  });

  it('foto não tem nome no WhatsApp: o nome mandado é ignorado', async () => {
    mocks.conversa = conversa([{ ...guardado, tipo: 'imagem', arquivo: 'foto.jpg', path: `owner/${CASO}/pdf1/foto.jpg` }]);
    await enviarH({ data: { conversaId: CASO, mensagemId: 'pdf1', nome: 'Outro nome' }, context: ctx() });
    expect(mocks.enviarArquivo).toHaveBeenCalledWith(TEL, expect.objectContaining({ tipo: 'imagem', nome: 'foto.jpg' }), expect.anything(), true);
    expect(atual().arquivo).toBe('foto.jpg');
  });
});

describe('servidor: apagar o PDF da equipe', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: AGORA, toFake: ['Date'] });
    mocks.apagar.mockReset().mockResolvedValue(undefined);
  });
  afterEach(() => vi.useRealTimers());

  it('enviado: apaga para todos e passa os ids das outras mensagens; o arquivo continua guardado', async () => {
    const outra: Mensagem = { id: 'texto1', de: 'escritorio', texto: 'Segue o documento', hora: '11:01', canal: 'ultramsg', idWhatsApp: `true_${TEL}@c.us_TEXTO`, idExterno: '48212', status: 'enviada' };
    mocks.conversa = conversa([outra, enviado]);
    await apagarH({ data: { conversaId: CASO, mensagemId: 'pdf1', paraTodos: true }, context: ctx() });
    expect(mocks.apagar).toHaveBeenCalledWith(expect.objectContaining({ id: 'pdf1' }), TEL, expect.anything(), new Set([`true_${TEL}@c.us_TEXTO`, '48212']));
    expect(atual()).toMatchObject({ path: guardado.path, arquivo: guardado.arquivo, apagadaParaTodos: { por: 'owner' } });
  });

  it('guardado e não enviado: "apagar para mim" esconde da conta; "para todos" é recusado sem chamar o WhatsApp', async () => {
    mocks.conversa = conversa([guardado]);
    await expect(apagarH({ data: { conversaId: CASO, mensagemId: 'pdf1', paraTodos: true }, context: ctx() })).rejects.toThrow('ainda não enviado');
    expect(mocks.apagar).not.toHaveBeenCalled();
    await apagarH({ data: { conversaId: CASO, mensagemId: 'pdf1', paraTodos: false }, context: ctx() });
    expect(atual()).toMatchObject({ ocultaPara: ['owner'], path: guardado.path });
  });
});
