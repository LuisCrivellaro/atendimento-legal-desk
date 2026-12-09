/* eslint-disable @typescript-eslint/no-explicit-any -- dublês do servidor, como nos demais testes de função de servidor. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type Conversa } from '@/lib/mock-data';
import { conversas } from '@/test/dados-ficticios';
import {
  duracaoPausa, envioDaAnne, estadoPausaGeral, idAvisoPausa, lerRegistroPausaGeral, registrarMensagemNaPausa, TEXTO_AVISO_PAUSA,
} from '@/lib/atendimento/pausa-geral';
import { lerEstadoPausa, pausarAnne, registrarMudancaPeloCanal, retomarAnne } from '@/lib/atendimento/pausa-geral.server';
import { precisaRecuperar } from '@/lib/atendimento/ana-recovery.server';
import { mensagemParaRetomar } from '@/lib/atendimento/pausa-ia';
import { pedidoSemResposta } from '@/lib/atendimento/consulta-processual/recuperacao';
import { bancoPausa } from './helpers/banco-pausa-anne';

const mocks = vi.hoisted(() => ({ admin: { atual: undefined as any } }));
vi.mock('@tanstack/react-start', () => ({ createServerFn: () => { const b: any = { middleware: () => b, inputValidator: () => b, handler: (fn: unknown) => fn }; return b; } }));
vi.mock('@/integrations/supabase/auth-middleware', () => ({ requireSupabaseAuth: {} }));
vi.mock('@/integrations/supabase/client.server', () => ({ supabaseAdmin: { from: (t: string) => mocks.admin.atual.from(t), rpc: (n: string, a: unknown) => mocks.admin.atual.rpc(n, a) } }));
// A recuperação da Anne importa o processamento completo; aqui só a regra pura dela importa.
vi.mock('@/lib/atendimento/ana.server', () => ({ processarAna: vi.fn(), atualizarConversa: vi.fn() }));

import { lerEstadoAnne, pausarAnneGeral, retomarAnneGeral } from '@/lib/atendimento/pausa-geral.functions';

/**
 * Botão geral da Anne (07/12/2026): a pausa é a chave do servidor (`agente_ativo`), com quem/quando registrado e
 * auditado; o que chega durante a pausa fica com a equipe, com aviso. Dados fictícios; nada sai do computador.
 * 07/12/2026, 17:00 UTC = 14:00 em São Paulo.
 */
const AGORA = new Date('2026-12-07T17:00:00.000Z');
const antes = (min: number) => new Date(AGORA.getTime() - min * 60000).toISOString();
const DRA = { id: '11111111-1111-4111-8111-111111111111', nome: 'Dra. Teste Sênior', perfil: 'advogada_senior' };
const ATENDENTE = '22222222-2222-4222-8222-222222222222';
const telefone = '5511900000001';
const fixture = conversas[0];
if (!fixture) throw new Error('fixture');
const base: Conversa = fixture;

function conversa(ultima: Partial<Conversa['mensagens'][number]> = {}, agente: Partial<NonNullable<Conversa['agenteAna']>> = {}): Conversa {
  return {
    ...base, id: 'caso-1', modoIA: 'Automática', timeline: [], avisosEquipe: [],
    agenteAna: { apresentado: true, telefone, dados: { nome: 'Maria Teste', cpf: '', assunto: '', email: '' }, ...agente },
    mensagens: [
      { id: 'of-1', de: 'escritorio', canal: 'ultramsg', texto: 'Olá, Maria.', hora: '13:00', dataHora: antes(60), status: 'enviada' },
      { id: `ultramsg:${telefone}:m1`, de: 'cliente', canal: 'ultramsg', texto: 'Como está o andamento do meu processo?', hora: '13:50', dataHora: antes(10), ...ultima },
    ],
  };
}
const MSG = `ultramsg:${telefone}:m1`;

const configAtiva = (extra: Record<string, unknown> = {}) => ({ id: true, canal_ativo: 'ultramsg', agente_ativo: true, modo_teste: false, atualizado_em: antes(600), ...extra });

describe('regras puras da pausa geral', () => {
  it('quem manda é a chave do servidor; o registro só diz quem e quando', () => {
    const pausado = lerRegistroPausaGeral({ versao: 1, pausada: true, desde: antes(25), porNome: 'Dra. Teste Sênior', origem: 'botao' });
    expect(estadoPausaGeral({ canal_ativo: 'ultramsg', agente_ativo: false }, pausado)).toEqual({ estado: 'pausada', desde: antes(25), porNome: 'Dra. Teste Sênior', origem: 'botao' });
    // Ligada por outro caminho depois do registro: vale a chave.
    expect(estadoPausaGeral({ canal_ativo: 'ultramsg', agente_ativo: true }, pausado)).toEqual({ estado: 'ativa', retomadaEm: null, retomadaPorNome: null });
    // Desligada sem registro (antes do botão): pausada, desde a última gravação da chave, sem inventar quem.
    expect(estadoPausaGeral({ canal_ativo: 'ultramsg', agente_ativo: false, atualizado_em: antes(90) }, undefined)).toEqual({ estado: 'pausada', desde: antes(90), porNome: null, origem: null });
    expect(estadoPausaGeral({ canal_ativo: 'desligado', agente_ativo: true }, undefined)).toEqual({ estado: 'sem_whatsapp' });
    expect(estadoPausaGeral(null, undefined)).toEqual({ estado: 'sem_whatsapp' });
    expect(lerRegistroPausaGeral({ pausada: 'sim' })).toBeUndefined();
  });

  it('envios da Anne param, inclusive a confirmação 40 min antes; os pedidos da equipe continuam', () => {
    for (const motivo of ['ana', 'lembrete', 'consulta_processo', 'coleta', 'reengajamento']) expect(envioDaAnne(`sistema:${motivo}`)).toBe(true);
    for (const motivo of ['reservaEquipe', 'alteracaoConsultaEquipe', 'checklist_trabalhista', 'funil-pagamento-confirmado', 'consulta_processo_revisora']) expect(envioDaAnne(`sistema:${motivo}`)).toBe(false);
    // Decisão da Dra. de 07/12/2026: a camada operacional crítica também para com a Anne pausada.
    expect(envioDaAnne('sistema:confirmacao')).toBe(true);
    expect(envioDaAnne('enviarMensagemCanal')).toBe(false);
    expect(envioDaAnne('respostaEquipe')).toBe(false);
  });

  it('duração legível, sem "há 0 min"', () => {
    expect(duracaoPausa(AGORA.toISOString(), AGORA)).toBe('menos de 1 min');
    expect(duracaoPausa(antes(8), AGORA)).toBe('8 min');
    expect(duracaoPausa(antes(135), AGORA)).toBe('2 h 15 min');
    expect(duracaoPausa(antes(27 * 60), AGORA)).toBe('1 d 3 h');
    expect(duracaoPausa('x', AGORA)).toBeUndefined();
  });

  it('mensagem recebida na pausa: marcada, processada e com um aviso prioritário por pausa', () => {
    const desde = antes(25);
    const c1 = registrarMensagemNaPausa(conversa(), MSG, { desde, modoPadrao: 'Automática' }, AGORA);
    const m = c1.mensagens.at(-1)!;
    expect(m).toMatchObject({ iaProcessada: true, recebidaNaPausaAnne: desde });
    expect(c1.avisosEquipe).toEqual([expect.objectContaining({ id: idAvisoPausa(desde), tipo: 'pausa', prioridade: true, texto: TEXTO_AVISO_PAUSA })]);
    // Segunda mensagem na mesma pausa: o aviso não se repete.
    const c2 = { ...c1, mensagens: [...c1.mensagens, { id: `ultramsg:${telefone}:m2`, de: 'cliente' as const, canal: 'ultramsg' as const, texto: 'Alguém?', hora: '13:58', dataHora: antes(2) }] };
    expect(registrarMensagemNaPausa(c2, `ultramsg:${telefone}:m2`, { desde, modoPadrao: 'Automática' }, AGORA).avisosEquipe).toHaveLength(1);
    // Em execução aguardando nova tentativa: encerra (nada volta à fila).
    const aguardando = registrarMensagemNaPausa(conversa({ iaExecucao: { estado: 'aguardando', tentativas: 1, desde: antes(9), retryEm: antes(8) } }), MSG, { desde, modoPadrao: 'Automática' }, AGORA);
    expect(aguardando.mensagens.at(-1)?.iaExecucao?.estado).toBe('concluida');
  });

  it('sem aviso quando a equipe já tem a conversa ou já respondeu; áudio não muda', () => {
    const desde = antes(25);
    const p = { desde, modoPadrao: 'Automática' as const };
    expect(registrarMensagemNaPausa(conversa({}, { humano: true }), MSG, p, AGORA).avisosEquipe).toEqual([]);
    // Modo Humano (Sugerir) e Bloqueado (Desligada) da conversa: já são da equipe.
    for (const modoIA of ['Sugerir', 'Desligada'] as const) expect(registrarMensagemNaPausa({ ...conversa(), modoIA }, MSG, p, AGORA).avisosEquipe).toEqual([]);
    const respondida = conversa();
    respondida.mensagens.push({ id: 'of-2', de: 'escritorio', canal: 'ultramsg', texto: 'Já vejo.', hora: '13:55', dataHora: antes(5), status: 'enviada' });
    const r = registrarMensagemNaPausa(respondida, MSG, p, AGORA);
    expect(r.avisosEquipe).toEqual([]);
    expect(r.mensagens.find(x => x.id === MSG)?.recebidaNaPausaAnne).toBe(desde);
    const audio = conversa({ tipo: 'audio', texto: '' });
    expect(registrarMensagemNaPausa(audio, MSG, p, AGORA)).toBe(audio);
  });

  it('o que chegou na pausa nunca é respondido depois: recuperação, volta da IA e consulta processual pulam a mensagem', () => {
    const livre = conversa({ dataHora: antes(10) });
    const marcada = registrarMensagemNaPausa(livre, MSG, { desde: antes(25), modoPadrao: 'Automática' }, AGORA);
    // Mesma mensagem sem a marca: as três rotinas a pegariam.
    expect(precisaRecuperar(livre, AGORA.getTime())).toBe(true);
    expect(mensagemParaRetomar(livre, { desde: antes(30) }, AGORA.getTime())).toBe(MSG);
    expect(pedidoSemResposta(livre, AGORA)?.mensagemId).toBe(MSG);
    // Com a marca (e mesmo sem `iaProcessada`), nenhuma.
    const soMarca: Conversa = { ...livre, mensagens: livre.mensagens.map(m => (m.id === MSG ? { ...m, recebidaNaPausaAnne: antes(25) } : m)) };
    for (const c of [marcada, soMarca]) {
      expect(precisaRecuperar(c, AGORA.getTime())).toBe(false);
      expect(mensagemParaRetomar(c, { desde: antes(30) }, AGORA.getTime())).toBeUndefined();
      expect(pedidoSemResposta(c, AGORA)).toBeUndefined();
    }
  });
});

describe('pausar e retomar no servidor', () => {
  const novo = (config = configAtiva(), opcoes: { semPermissao?: string[] } = {}) => bancoPausa({ atendimento_canal_config: [config], ana_monitoramento: [] }, opcoes);

  it('pausar grava a chave, quem pausou e a auditoria; repetir não muda nada', async () => {
    const b = novo();
    const r = await pausarAnne({ dbUsuario: b.db, dbServidor: b.db }, DRA, AGORA);
    expect(r).toEqual({ ok: true, jaEstava: false, auditoria: true, estado: { estado: 'pausada', desde: AGORA.toISOString(), porNome: DRA.nome, origem: 'botao' } });
    expect(b.config()).toMatchObject({ agente_ativo: false, atualizado_por: DRA.id, atualizado_em: AGORA.toISOString() });
    expect(b.registro()).toMatchObject({ versao: 1, pausada: true, desde: AGORA.toISOString(), porId: DRA.id, porNome: DRA.nome, origem: 'botao' });
    expect(b.audit).toEqual([expect.objectContaining({ p_ator: DRA.nome, p_perfil: 'advogada_senior', p_acao: 'pausarAnneGeral', p_status: 'sucesso' })]);
    expect(String(b.audit[0]?.['p_resumo'])).toContain('Confirmação 40 min antes e relatório do Fernando também param');
    expect(await lerEstadoPausa(b.db)).toEqual(r.ok ? r.estado : null);

    const de_novo = await pausarAnne({ dbUsuario: b.db, dbServidor: b.db }, { ...DRA, nome: 'Outra Pessoa' }, new Date(AGORA.getTime() + 60000));
    expect(de_novo).toMatchObject({ ok: true, jaEstava: true });
    expect(b.registro()).toMatchObject({ porNome: DRA.nome, desde: AGORA.toISOString() });
    expect(b.audit).toHaveLength(1);
  });

  it('retomar liga a chave, registra quem retomou e audita quem pausou e por quanto tempo', async () => {
    const b = novo();
    await pausarAnne({ dbUsuario: b.db, dbServidor: b.db }, DRA, new Date(AGORA.getTime() - 25 * 60000));
    const r = await retomarAnne({ dbUsuario: b.db, dbServidor: b.db }, { id: 'admin-1', nome: 'Admin Teste', perfil: 'admin' }, AGORA);
    expect(r).toMatchObject({ ok: true, jaEstava: false, estado: { estado: 'ativa', retomadaEm: AGORA.toISOString(), retomadaPorNome: 'Admin Teste' } });
    expect(b.config()).toMatchObject({ agente_ativo: true });
    expect(b.registro()).toMatchObject({ pausada: false, porNome: DRA.nome, retomadaPorNome: 'Admin Teste', retomadaEm: AGORA.toISOString() });
    const resumo = String(b.audit.at(-1)?.['p_resumo']);
    expect(b.audit.at(-1)).toMatchObject({ p_acao: 'retomarAnneGeral', p_ator: 'Admin Teste' });
    expect(resumo).toContain(`pausada por ${DRA.nome}`);
    expect(resumo).toContain('durante 25 min');
    expect(resumo).toContain('Mensagens recebidas na pausa ficam com a equipe');
    expect(await retomarAnne({ dbUsuario: b.db, dbServidor: b.db }, DRA, AGORA)).toMatchObject({ ok: true, jaEstava: true });
  });

  it('WhatsApp desligado: não há o que pausar nem retomar, e nada é gravado', async () => {
    const b = novo(configAtiva({ canal_ativo: 'desligado' }));
    expect(await pausarAnne({ dbUsuario: b.db, dbServidor: b.db }, DRA, AGORA)).toMatchObject({ ok: false, estado: { estado: 'sem_whatsapp' } });
    expect(await retomarAnne({ dbUsuario: b.db, dbServidor: b.db }, DRA, AGORA)).toMatchObject({ ok: false, estado: { estado: 'sem_whatsapp' } });
    expect(b.config()).toMatchObject({ agente_ativo: true });
    expect(b.registro()).toBeUndefined();
    expect(b.audit).toEqual([]);
  });

  it('a chave não gravou (permissão do banco): erro claro, sem registro de pausa que não aconteceu', async () => {
    const b = novo(configAtiva(), { semPermissao: ['atendimento_canal_config'] });
    await expect(pausarAnne({ dbUsuario: b.db, dbServidor: b.db }, DRA, AGORA)).rejects.toThrow('Não foi possível pausar a Anne');
    expect(b.config()).toMatchObject({ agente_ativo: true });
    expect(b.registro()).toBeUndefined();
    expect(b.audit).toEqual([]);
  });

  it('chave mudada em Canal e Agente também registra quem e quando', async () => {
    const b = novo(configAtiva({ agente_ativo: false }));
    await registrarMudancaPeloCanal(b.db, { canal_ativo: 'ultramsg', agente_ativo: true }, { canal_ativo: 'ultramsg', agente_ativo: false }, DRA, AGORA);
    expect(b.registro()).toMatchObject({ pausada: true, origem: 'canal', porNome: DRA.nome });
    expect(await lerEstadoPausa(b.db)).toEqual({ estado: 'pausada', desde: AGORA.toISOString(), porNome: DRA.nome, origem: 'canal' });
  });
});

describe('quem pode pausar e retomar (funções de servidor)', () => {
  const lerFn = lerEstadoAnne as unknown as (a: unknown) => Promise<any>;
  const pausarFn = pausarAnneGeral as unknown as (a: unknown) => Promise<any>;
  const retomarFn = retomarAnneGeral as unknown as (a: unknown) => Promise<any>;
  let b: ReturnType<typeof bancoPausa>;
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(AGORA);
    b = bancoPausa({
      atendimento_canal_config: [configAtiva()],
      ana_monitoramento: [],
      profiles: [{ id: DRA.id, nome: DRA.nome }, { id: ATENDENTE, nome: 'Atendente Teste' }, { id: 'admin-1', nome: 'Admin Teste' }],
      user_roles: [{ user_id: DRA.id, role: 'advogada_senior' }, { user_id: ATENDENTE, role: 'atendente' }, { user_id: 'admin-1', role: 'admin' }],
    });
    mocks.admin.atual = b.db;
  });
  afterEach(() => { vi.useRealTimers(); });
  const ctx = (userId: string) => ({ context: { userId, supabase: b.db, claims: {} } });

  it('atendente vê o estado, mas não pausa nem retoma', async () => {
    expect(await lerFn(ctx(ATENDENTE))).toEqual({ podeControlar: false, estado: { estado: 'ativa', retomadaEm: null, retomadaPorNome: null } });
    await expect(pausarFn(ctx(ATENDENTE))).rejects.toThrow('Seu perfil não permite pausar a Anne');
    expect(b.config()).toMatchObject({ agente_ativo: true });
    b.config()!['agente_ativo'] = false;
    await expect(retomarFn({ ...ctx(ATENDENTE), data: { confirmado: true } })).rejects.toThrow('Seu perfil não permite retomar a Anne');
    expect(b.config()).toMatchObject({ agente_ativo: false });
    expect(b.audit).toEqual([]);
  });

  it('advogada sênior pausa e administrador retoma, com nome e perfil na auditoria', async () => {
    expect((await lerFn(ctx(DRA.id))).podeControlar).toBe(true);
    expect(await pausarFn(ctx(DRA.id))).toMatchObject({ ok: true, estado: { estado: 'pausada', porNome: DRA.nome, origem: 'botao' } });
    expect(b.config()).toMatchObject({ agente_ativo: false });
    expect(await retomarFn({ ...ctx('admin-1'), data: { confirmado: true } })).toMatchObject({ ok: true, estado: { estado: 'ativa', retomadaPorNome: 'Admin Teste' } });
    expect(b.config()).toMatchObject({ agente_ativo: true });
    expect(b.audit.map(a => [a['p_acao'], a['p_ator'], a['p_perfil']])).toEqual([['pausarAnneGeral', DRA.nome, 'advogada_senior'], ['retomarAnneGeral', 'Admin Teste', 'admin']]);
  });
});
