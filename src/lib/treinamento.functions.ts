import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import type { SupabaseClient } from '@supabase/supabase-js';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { contaDoEscritorio, exigirEquipeDosCasos, type Papel } from '@/lib/escritorio';
import type { Database, Json } from '@/integrations/supabase/types';
import { defaultState } from '@/lib/office';
import { decidirVersao, ErroTreinamento, LIMITES_TREINAMENTO, registrarVersao, type Treinamento } from '@/lib/treinamento';

/**
 * Treinamento de IA pelo servidor (A28, 09/12/2026). Regras em `lib/treinamento.ts`.
 * - Propor: equipe dos casos (júnior, sênior, operações, admin). Aprovar ou recusar: só sênior ou admin.
 * - Grava `office_workspace.dados.training` da conta do escritório com CAS pelo `updated_at` (5 tentativas); o
 *   `saveOffice` do navegador nunca grava essa chave.
 * - "Testar com a Anne" chama o mesmo modelo, com as mesmas regras fixas e o mesmo formato de resposta da Anne, usando o
 *   rascunho da tela: nada é salvo e nada é enviado a cliente.
 */
type Db = SupabaseClient<Database>;

export const ehGestor = (papeis: readonly Papel[]) => papeis.includes('advogada_senior') || papeis.includes('admin');

export async function nomeDe(db: Db, userId: string) {
  const r = await db.from('profiles').select('nome').eq('id', userId).maybeSingle();
  return String(r.data?.nome ?? '').trim().slice(0, 80) || 'Equipe';
}

export async function auditar(db: Db, ator: string, acao: string, resumo: string) {
  const r = await db.rpc('registrar_audit_log', { p_ator: ator, p_perfil: 'equipe', p_acao: acao, p_resumo: resumo.slice(0, 300), p_status: 'sucesso' });
  if (r.error) console.error('Auditoria do treinamento não registrada', r.error);
}

function lerTreinamento(dados: unknown): Treinamento {
  const t = ((dados as Record<string, unknown> | null)?.['training'] ?? {}) as Partial<Treinamento>;
  return { ...defaultState.training, ...t, versoes: Array.isArray(t.versoes) ? t.versoes : [] };
}

/** Grava uma chave só do servidor na área de trabalho do escritório, com CAS pelo `updated_at` (5 tentativas). */
export async function gravarChave<T>(db: Db, owner: string, chave: string, ler: (dados: unknown) => T, alterar: (atual: T) => T): Promise<T> {
  for (let tentativa = 0; tentativa < 5; tentativa++) {
    const row = await db.from('office_workspace').select('dados,updated_at').eq('owner_id', owner).maybeSingle();
    if (row.error) throw new Error('Área de trabalho indisponível agora.');
    const valor = alterar(ler(row.data?.dados));
    const dados = { ...((row.data?.dados as Record<string, unknown> | null) ?? {}), [chave]: valor };
    const json = JSON.parse(JSON.stringify(dados)) as Json;
    const r = row.data
      ? await db.from('office_workspace').update({ dados: json, updated_at: new Date().toISOString() }).eq('owner_id', owner).eq('updated_at', row.data.updated_at).select('owner_id')
      : await db.from('office_workspace').insert({ owner_id: owner, dados: json }).select('owner_id');
    if (r.error) throw new Error('Não foi possível salvar a alteração.');
    if (r.data?.length) return valor;
  }
  throw new Error('Área de trabalho alterada ao mesmo tempo. Tente de novo.');
}

const gravar = (db: Db, owner: string, alterar: (t: Treinamento) => Treinamento) => gravarChave(db, owner, 'training', lerTreinamento, alterar);

/** Erro de regra vira resposta para a tela (com o código); erro de banco continua sendo erro. */
async function comRegra<T>(fn: () => Promise<T>): Promise<{ ok: true; valor: T } | { ok: false; erro: string; codigo: ErroTreinamento['codigo'] }> {
  try {
    return { ok: true, valor: await fn() };
  } catch (e) {
    if (e instanceof ErroTreinamento) return { ok: false, erro: e.message, codigo: e.codigo };
    throw e;
  }
}

const exemplo = z.object({ pergunta: z.string().max(LIMITES_TREINAMENTO.texto), resposta: z.string().max(LIMITES_TREINAMENTO.texto) });
const rascunho = z.object({
  instrucoes: z.string().max(LIMITES_TREINAMENTO.instrucoes),
  proibidos: z.array(z.string().max(LIMITES_TREINAMENTO.termo)).max(LIMITES_TREINAMENTO.proibidos),
  exemplos: z.array(exemplo).max(LIMITES_TREINAMENTO.exemplos),
});

export const salvarTreinamento = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator(rascunho.extend({ nota: z.string().max(LIMITES_TREINAMENTO.nota).optional(), base: z.string().max(80) }))
  .handler(async ({ data, context }) => {
    const papeis = await exigirEquipeDosCasos(context.supabase, context.userId);
    const [owner, autorNome] = await Promise.all([contaDoEscritorio(context.supabase, context.userId), nomeDe(context.supabase, context.userId)]);
    const aprovar = ehGestor(papeis);
    const id = crypto.randomUUID();
    const r = await comRegra(() => gravar(context.supabase, owner, (t) => registrarVersao(t, { ...data, id, em: new Date().toISOString(), autorId: context.userId, autorNome, aprovar })));
    if (r.ok) await auditar(context.supabase, autorNome, aprovar ? 'treinamento.versao_aprovada' : 'treinamento.versao_proposta', `${aprovar ? 'Versão salva e aprovada' : 'Versão proposta'} do Treinamento de IA${data.nota?.trim() ? `: ${data.nota.trim()}` : ''}`);
    return r.ok ? { ok: true as const, aprovada: aprovar, versaoId: id, training: r.valor } : r;
  });

export const decidirTreinamento = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ versaoId: z.string().max(80), decisao: z.enum(['aprovar', 'recusar']), motivo: z.string().max(LIMITES_TREINAMENTO.nota).optional() }))
  .handler(async ({ data, context }) => {
    const papeis = await exigirEquipeDosCasos(context.supabase, context.userId);
    if (!ehGestor(papeis)) throw new Error('Somente a advogada sênior ou a administração aprova ou recusa versões do treinamento.');
    const [owner, porNome] = await Promise.all([contaDoEscritorio(context.supabase, context.userId), nomeDe(context.supabase, context.userId)]);
    const r = await comRegra(() => gravar(context.supabase, owner, (t) => decidirVersao(t, { ...data, porId: context.userId, porNome, em: new Date().toISOString() })));
    if (r.ok) await auditar(context.supabase, porNome, data.decisao === 'aprovar' ? 'treinamento.versao_aprovada' : 'treinamento.versao_recusada', `${data.decisao === 'aprovar' ? 'Aprovou' : 'Recusou'} uma versão proposta do Treinamento de IA${data.motivo?.trim() ? `: ${data.motivo.trim()}` : ''}`);
    return r.ok ? { ok: true as const, training: r.valor } : r;
  });

export const testarAnne = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator(rascunho.extend({ mensagem: z.string().trim().min(1).max(2_000) }))
  .handler(async ({ data, context }) => {
    await exigirEquipeDosCasos(context.supabase, context.userId);
    const owner = await contaDoEscritorio(context.supabase, context.userId);
    const area = await context.supabase.from('office_workspace').select('dados').eq('owner_id', owner).maybeSingle();
    if (area.error) throw new Error('Treinamento indisponível agora.');
    const [{ gerarRespostaAna }, { expedienteAna }, { instrucoesParaContexto, lerInstrucoes }, { forbiddenTopics }, { getRequest }, { REGRAS_AGENDA_CONTEXTO }] = await Promise.all([
      import('@/lib/atendimento/ana.functions'),
      import('@/lib/atendimento/ana-rules'),
      import('@/lib/atendimento/instrucoes-operacionais'),
      import('@/lib/atendimento'),
      import('@tanstack/react-start/server'),
      import('@/lib/atendimento/schedule-rules'),
    ]);
    const instrucoes = instrucoesParaContexto(lerInstrucoes(area.data?.dados));
    // Conversa de teste com um cliente já atendido: é a parte em que as orientações pesam. Sem agenda, sem cadastro e
    // sem histórico real; as conferências finais do servidor (horários, promessas, nomes) não rodam aqui.
    const contexto = {
      data_hora_atual: new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }),
      dentro_expediente: expedienteAna(),
      tipo_cliente_agenda: 'em conferência pela equipe; não perguntar ao cliente',
      regras_agenda: REGRAS_AGENDA_CONTEXTO,
      modo_ia: 'Automática',
      cliente: {},
      apresentado: true,
      consulta_info: { online: true, gratuita: true, duracao_minutos: 30 },
      horarios_oferecidos: [],
      temas_proibidos_extra: data.proibidos,
      historico: [],
      ultima_mensagem: { texto: data.mensagem, arquivo: '' },
      exemplos: data.exemplos,
      ...(instrucoes.length ? { instrucoes_operacionais: instrucoes } : {}),
    };
    const r = await gerarRespostaAna(getRequest(), contexto, data.instrucoes);
    return {
      mensagem: r.mensagem,
      acao: r.acao,
      encaminharEquipe: r.encaminhar_humano,
      proibidos: forbiddenTopics(r.mensagem, data.proibidos),
      modelo: process.env['ANA_MODELO']?.trim() || (await import('@/lib/ana-claude/claude.server')).MODELO_PADRAO_ANA,
    };
  });

/** Prompts fixos do sistema, só para leitura na tela (mudam só com nova versão do código). */
export const lerPromptsDoSistema = createServerFn({ method: 'GET' })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await exigirEquipeDosCasos(context.supabase, context.userId);
    const [anne, restricoes, organizacao, civil, revisao, drive] = await Promise.all([
      import('@/lib/atendimento/ana-prompt.txt?raw'),
      import('@/lib/atendimento/ana-restrictions.txt?raw'),
      import('@/lib/legal/prompts/organizacao.txt?raw'),
      import('@/lib/legal/prompts/civil.txt?raw'),
      import('@/lib/legal/prompts/revisao.txt?raw'),
      import('@/lib/legal/prompts/organizacao-drive.txt?raw'),
    ]);
    return [
      { id: 'anne', titulo: 'Anne: identidade e atendimento', uso: 'Toda resposta da Anne no WhatsApp', texto: anne.default },
      { id: 'anne-restricoes', titulo: 'Anne: restrições', uso: 'Toda resposta da Anne no WhatsApp', texto: restricoes.default },
      { id: 'organizacao', titulo: 'IA jurídica: organização do escritório', uso: 'Produção e Auditoria', texto: organizacao.default },
      { id: 'civil', titulo: 'IA jurídica: Civil / alimentos', uso: 'Produção e Auditoria de casos de Civil / alimentos', texto: civil.default },
      { id: 'revisao', titulo: 'IA jurídica: revisão', uso: 'Auditoria', texto: revisao.default },
      { id: 'drive', titulo: 'Organização dos arquivos no Drive', uso: 'Pastas e nomes de arquivos do caso', texto: drive.default },
    ];
  });
