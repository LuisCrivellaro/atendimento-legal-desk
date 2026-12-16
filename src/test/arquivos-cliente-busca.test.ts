/* eslint-disable @typescript-eslint/no-explicit-any -- dublês do Supabase e do UltraMsg, como nos demais testes de rota. */
// Arquivo do cliente que ficou sem o original (14/12/2026, docs/ARQUIVOS_CLIENTE_BUSCA_2026-12-14.md): a foto aparecia
// como "Pré-visualização indisponível", sem prévia, sem baixar e sem "Tentar de novo". Dados fictícios.
import { afterEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ salvar: vi.fn(), drive: vi.fn(), analisar: vi.fn() }));
vi.mock('@/lib/atendimento/ana.server', () => ({ atualizarConversa: mocks.salvar }));
vi.mock('@/lib/atendimento/arquivos-drive.server', () => ({ sincronizarArquivosDrive: mocks.drive }));
vi.mock('@/lib/documentos.server', () => ({ analisarAnexoDoCaso: mocks.analisar }));

import { aplicarArquivoCliente, arquivoChegando, buscaAutomaticaPendente, ESPERA_ARQUIVO_MS, ESPERA_NOVA_BUSCA_MS, marcarArquivosPendentes, MAX_BUSCAS_ARQUIVO, rotuloArquivo } from '@/lib/atendimento/arquivo-conversa';
import { buscarArquivosDaConversa, buscarArquivosPendentes } from '@/lib/atendimento/arquivos-pendentes.server';
import type { Conversa, Mensagem } from '@/lib/mock-data';

afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

const AGORA = Date.parse('2026-12-14T17:10:00.000Z');
const CONVERSA = 'aaaaaaaa-0000-4000-8000-000000000001';
const DONO = '11111111-1111-4111-8111-111111111111';
const foto = (id: string, extra: Partial<Mensagem> = {}): Mensagem => ({ id: `ultramsg:5511999600306:${id}`, de: 'cliente', tipo: 'imagem', texto: '', hora: '13:59', canal: 'ultramsg', idExterno: id, arquivo: '[imagem recebido pelo WhatsApp]', recebidaEm: new Date(AGORA - 10 * 60000).toISOString(), ...extra });
const conversa = (mensagens: Mensagem[], extra: Partial<Conversa> = {}): Conversa => ({ id: CONVERSA, nome: 'Cliente Fictício', cpf: '', telefone: '5511999600306', atendimento: 'AT-1', etapa: 'inicial', naoLidas: 0, etapaPipeline: 0, syncs: [], processos: [], documentos: [], mensagens, timeline: [], ...extra });

describe('regras: quando buscar o arquivo do cliente', () => {
  it('nos 2 primeiros minutos a chegada ainda guarda; depois a foto sem arquivo pode ser buscada', () => {
    const nova = foto('A', { recebidaEm: new Date(AGORA - 30000).toISOString() });
    expect(arquivoChegando(nova, AGORA)).toBe(true);
    expect(buscaAutomaticaPendente(nova, AGORA)).toBe(false);
    expect(arquivoChegando(nova, AGORA + ESPERA_ARQUIVO_MS)).toBe(false);
    expect(buscaAutomaticaPendente(nova, AGORA + ESPERA_ARQUIVO_MS)).toBe(true);
    // Mensagem antiga, gravada antes desta correção (sem horário de chegada): pode ser buscada já.
    expect(buscaAutomaticaPendente(foto('B', { recebidaEm: undefined }), AGORA)).toBe(true);
  });

  it('no máximo 3 buscas automáticas, com 5 min entre elas; o monitor só nas últimas 72 h', () => {
    const tentada = (n: number, haMin: number) => foto('C', { erroArquivo: 'Arquivo não guardado (x).', buscaArquivo: { tentativas: n, ultimaEm: new Date(AGORA - haMin * 60000).toISOString() } });
    expect(buscaAutomaticaPendente(tentada(1, 2), AGORA)).toBe(false);
    expect(buscaAutomaticaPendente(tentada(1, 5), AGORA)).toBe(true);
    expect(buscaAutomaticaPendente(tentada(MAX_BUSCAS_ARQUIVO, 60), AGORA)).toBe(false);
    const velha = foto('D', { recebidaEm: new Date(AGORA - 80 * 3600000).toISOString() });
    expect(buscaAutomaticaPendente(velha, AGORA, 72 * 3600000)).toBe(false);
    expect(buscaAutomaticaPendente(velha, AGORA)).toBe(true);
  });

  it('a marca do monitor existe enquanto há arquivo a buscar e some quando não há mais', () => {
    const chegou = new Date(AGORA - 30000).toISOString();
    const c = marcarArquivosPendentes(conversa([foto('E', { recebidaEm: chegou })]), new Date(AGORA));
    expect(c.arquivosPendentes?.proxima).toBe(new Date(Date.parse(chegou) + ESPERA_ARQUIVO_MS).toISOString());
    const guardada = aplicarArquivoCliente(c, foto('E').id, { situacao: 'guardado', nome: 'foto.jpg', path: `${DONO}/${CONVERSA}/u/foto.jpg`, mime: 'image/jpeg' }, new Date(AGORA));
    expect(guardada.arquivosPendentes).toBeUndefined();
  });

  it('nome para a tela nunca é a marcação entre colchetes', () => {
    expect(rotuloArquivo({ arquivo: '[imagem recebido pelo WhatsApp]', tipo: 'imagem' })).toBe('Foto do cliente');
    expect(rotuloArquivo({ arquivo: '[arquivo recebido pelo WhatsApp]', tipo: 'documento' })).toBe('Documento do cliente');
    expect(rotuloArquivo({ arquivo: 'RG.pdf', tipo: 'documento' })).toBe('RG.pdf');
  });
});

describe('regras: gravar o resultado na mensagem', () => {
  it('guardado: nome, caminho e tipo pelo arquivo; com pasta no Drive, a cópia fica marcada', () => {
    const c = conversa([foto('F')], { pastaDrive: { id: 'pasta', url: 'https://drive.test/pasta' } });
    const x = aplicarArquivoCliente(c, foto('F').id, { situacao: 'guardado', nome: 'foto.jpg', path: 'p/foto.jpg', mime: 'image/jpeg' }, new Date(AGORA), { automatica: true, evento: 'guardado' });
    expect(x.mensagens[0]).toMatchObject({ arquivo: 'foto.jpg', path: 'p/foto.jpg', salvoStart: true, tipo: 'imagem' });
    expect(x.mensagens[0]?.buscaArquivo).toBeUndefined();
    expect(x.driveSincronia?.proxima).toBe(new Date(AGORA).toISOString());
    expect(x.timeline.at(-1)?.evento).toBe('guardado');
  });

  it('falha automática conta a busca e escreve o motivo; leitura do WhatsApp que falhou só adia', () => {
    const c = conversa([foto('G')]);
    const falhou = aplicarArquivoCliente(c, foto('G').id, { situacao: 'falha', erro: 'o WhatsApp não devolveu mais esta mensagem' }, new Date(AGORA), { automatica: true });
    expect(falhou.mensagens[0]?.erroArquivo).toMatch(/não devolveu mais esta mensagem/);
    expect(falhou.mensagens[0]?.buscaArquivo?.tentativas).toBe(1);
    expect(falhou.arquivosPendentes?.proxima).toBe(new Date(AGORA + ESPERA_NOVA_BUSCA_MS).toISOString());
    const adiada = aplicarArquivoCliente(c, foto('G').id, 'adiar', new Date(AGORA), { automatica: true });
    expect(adiada.mensagens[0]?.buscaArquivo?.tentativas).toBe(0);
    expect(adiada.mensagens[0]?.erroArquivo).toBeUndefined();
  });

  it('nunca mexe em mensagem já guardada, apagada ou do escritório', () => {
    const guardada = foto('H', { path: 'p/x.jpg' });
    const c = conversa([guardada, foto('I', { apagadaParaTodos: { em: 'x', por: 'whatsapp' } }), { ...foto('J'), de: 'escritorio' }]);
    for (const m of c.mensagens) expect(aplicarArquivoCliente(c, m.id, { situacao: 'guardado', nome: 'n.jpg', path: 'p/n.jpg', mime: 'image/jpeg' }, new Date(AGORA))).toBe(c);
  });
});

/** Banco de mentira: uma conversa, o contato e a área de trabalho vazia; `atualizarConversa` aplica na memória. */
function cenario(c: Conversa, o: { contato?: string | null; buscaMonitor?: string[] } = {}) {
  let dados: any = c;
  const upload = vi.fn(async () => ({ error: null }));
  const rpc = vi.fn(async () => ({ error: null }));
  const db: any = {
    rpc,
    storage: { from: () => ({ upload }) },
    from: (tabela: string) => {
      const valor = () => tabela === 'casos' ? { id: CONVERSA, owner_id: DONO, dados } : tabela === 'atendimento_contatos_teste' ? (o.contato === null ? null : { contato_externo: o.contato ?? '5511999600306' }) : null;
      const q: any = { select: () => q, eq: () => q, gte: () => q, lte: () => q, order: () => q, limit: () => q, maybeSingle: async () => ({ data: valor(), error: null }), then: (ok: any) => Promise.resolve({ data: (o.buscaMonitor ?? []).map(id => ({ id })), error: null }).then(ok) };
      return q;
    },
  };
  mocks.salvar.mockImplementation(async (_db: unknown, _id: string, fn: (x: any) => any) => { dados = fn(dados); return dados; });
  mocks.drive.mockResolvedValue({ situacao: 'sem_pasta' });
  vi.stubGlobal('fetch', vi.fn(async () => new Response(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]), { headers: { 'content-type': 'image/jpeg' } })));
  return { db, upload, rpc, dados: () => dados as Conversa };
}

describe('busca no WhatsApp (monitor e conversa aberta)', () => {
  it('várias fotos sem arquivo: uma leitura do chat, cada foto guardada e ligada à mensagem', async () => {
    const t = cenario(conversa([foto('K'), foto('L'), foto('M', { recebidaEm: new Date(AGORA - 20000).toISOString() })]));
    const ler = vi.fn(async () => [{ id: 'K', fromMe: false, type: 'image', media: 'https://media.test/k.jpg' }, { id: 'L', fromMe: false, type: 'image', media: 'https://media.test/l.jpg' }]);
    const r = await buscarArquivosDaConversa(t.db, CONVERSA, { origem: 'monitor', agora: new Date(AGORA), janela: true, ler });
    expect(ler).toHaveBeenCalledOnce();
    expect(r).toMatchObject({ situacao: 'ok', guardados: 2, falhas: 0 });
    const [k, l, m] = t.dados().mensagens;
    expect(k?.path).toMatch(new RegExp(`^${DONO}/${CONVERSA}/`));
    expect(k?.tipo).toBe('imagem');
    expect(l?.path).toBeTruthy();
    // A terceira acabou de chegar (a chegada ainda guarda): fica para a próxima volta, com a marca do monitor.
    expect(m?.path).toBeUndefined();
    expect(t.dados().arquivosPendentes?.proxima).toBeTruthy();
    expect(t.rpc).toHaveBeenCalledWith('registrar_audit_log', expect.objectContaining({ p_acao: 'anexoRecebido' }));
  });

  it('mensagem que o WhatsApp não devolve conta como busca, com o motivo escrito', async () => {
    const t = cenario(conversa([foto('N')]));
    const r = await buscarArquivosDaConversa(t.db, CONVERSA, { origem: 'monitor', agora: new Date(AGORA), ler: async () => [] });
    expect(r).toMatchObject({ guardados: 0, falhas: 1 });
    expect(t.dados().mensagens[0]).toMatchObject({ buscaArquivo: { tentativas: 1 } });
    expect(t.dados().mensagens[0]?.erroArquivo).toMatch(/não devolveu mais esta mensagem/);
    expect(t.upload).not.toHaveBeenCalled();
  });

  it('leitura do chat que falha não gasta tentativa: só adia a busca', async () => {
    const t = cenario(conversa([foto('O')]));
    const r = await buscarArquivosDaConversa(t.db, CONVERSA, { origem: 'monitor', agora: new Date(AGORA), ler: async () => { throw new Error('HTTP 502'); } });
    expect(r.situacao).toBe('leitura');
    expect(t.dados().mensagens[0]?.buscaArquivo?.tentativas).toBe(0);
    expect(t.dados().mensagens[0]?.erroArquivo).toBeUndefined();
    expect(t.dados().arquivosPendentes?.proxima).toBe(new Date(AGORA + ESPERA_NOVA_BUSCA_MS).toISOString());
  });

  it('marca vencida sem nada a buscar sai da fila do monitor', async () => {
    const t = cenario(conversa([foto('P', { path: 'p/x.jpg' })], { arquivosPendentes: { proxima: new Date(AGORA - 60000).toISOString() } }));
    const r = await buscarArquivosDaConversa(t.db, CONVERSA, { origem: 'monitor', agora: new Date(AGORA), ler: async () => [] });
    expect(r.situacao).toBe('nada');
    expect(t.dados().arquivosPendentes).toBeUndefined();
  });

  it('etapa do monitor: só as conversas com a marca vencida, filtradas no banco', async () => {
    const t = cenario(conversa([foto('Q')]), { buscaMonitor: [CONVERSA] });
    const ler = vi.fn(async () => [{ id: 'Q', fromMe: false, type: 'image', media: 'https://media.test/q.jpg' }]);
    const r = await buscarArquivosPendentes(t.db, new Date(AGORA), { limiteMs: 15000, ler });
    expect(r).toMatchObject({ conversas: 1, guardados: 1 });
    expect(t.dados().mensagens[0]?.path).toBeTruthy();
  });
});
