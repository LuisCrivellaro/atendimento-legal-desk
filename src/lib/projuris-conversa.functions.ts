import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { z } from 'zod';
import type { Conversa } from '@/lib/mock-data';
import type { PainelProjuris } from '@/lib/projuris/painel-conversa';

// Coluna "ProJuris" do Atendimento (A18, 08/12/2026). A leitura usa o login de quem pede: as regras do banco deixam a
// cópia do ProJuris só para a advogada sênior e a administração, e esta função não muda isso. Só o vínculo é gravado
// com o acesso do servidor, depois de conferir o caso, o papel e a sugestão de novo.

type Contexto = { supabase: any; userId: string };

async function papelRevisor(context: Contexto) {
  const r = await context.supabase.from('user_roles').select('role').eq('user_id', context.userId);
  return !r.error && (r.data ?? []).some((x: { role: string }) => x.role === 'admin' || x.role === 'advogada_senior');
}

/** O caso precisa ser visível para quem pede (regras de acesso do banco). */
async function casoVisivel(context: Contexto, casoId: string) {
  const row = await context.supabase.from('casos').select('id,owner_id,dados').eq('id', casoId).maybeSingle();
  if (row.error || !row.data) throw new Error('Caso indisponível para esta conta.');
  return { owner: row.data.owner_id as string, conversa: row.data.dados as Conversa };
}

/** A11: o advogado júnior também lê o cartão (sem vincular); atendente e operações não. */
async function papelLeitor(context: Contexto) {
  const r = await context.supabase.from('user_roles').select('role').eq('user_id', context.userId);
  return !r.error && (r.data ?? []).some((x: { role: string }) => x.role === 'admin' || x.role === 'advogada_senior' || x.role === 'advogado_junior');
}

async function lerPainel(context: Contexto, casoId: string, limite = 3, exigeRevisor = false): Promise<{ painel: PainelProjuris; conversa?: Conversa }> {
  const caso = await casoVisivel(context, casoId);
  if (!(await (exigeRevisor ? papelRevisor(context) : papelLeitor(context)))) return { painel: { situacao: 'sem_permissao' } };
  const { lerBase } = await import('@/lib/projuris/base.server');
  const { montarPainelProjuris } = await import('@/lib/projuris/painel-conversa');
  const { base } = await lerBase(context.supabase, caso.owner);
  if (!base) return { painel: { situacao: 'sem_copia' }, conversa: caso.conversa };
  const vinculo = caso.conversa.agenteAna?.vinculoProjuris;
  let linhas: { codigo_processo: number; ultimo_sucesso: string | null; erro: string | null; atuais: unknown }[] = [];
  if (vinculo?.status === 'confirmado') {
    const { processosDaPessoa } = await import('@/lib/projuris/painel-conversa');
    const codigos = processosDaPessoa(base, vinculo.codigoPessoa, []).map(p => p.codigo);
    if (codigos.length) {
      const r = await context.supabase.from('projuris_sync_processos').select('codigo_processo,ultimo_sucesso,erro,atuais').eq('owner_id', caso.owner).in('codigo_processo', codigos);
      if (r.error) throw new Error('Andamentos da cópia do ProJuris indisponíveis.');
      linhas = r.data ?? [];
    }
  }
  return { painel: montarPainelProjuris(base, { cpf: caso.conversa.cpf, telefone: caso.conversa.telefone, vinculo }, linhas, limite), conversa: caso.conversa };
}

export const lerProjurisDaConversa = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ casoId: z.string().uuid(), andamentos: z.number().int().min(1).max(20).optional() }))
  .handler(async ({ data, context }) => (await lerPainel(context, data.casoId, data.andamentos)).painel);

/**
 * Sênior/admin confirma o cadastro sugerido. O servidor refaz a sugestão com a cópia atual e só grava se o código for
 * o mesmo e a conversa continuar sem vínculo: nunca aceita um código qualquer vindo da tela.
 */
export const vincularProjurisConversa = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ casoId: z.string().uuid(), codigoPessoa: z.number().int().positive() }))
  .handler(async ({ data, context }) => {
    const { painel } = await lerPainel(context, data.casoId, 3, true);
    if (painel.situacao === 'sem_permissao') throw new Error('Vínculo reservado à advogada sênior ou administração.');
    if (painel.situacao === 'sem_copia') throw new Error('Cópia do ProJuris indisponível para esta conta.');
    if (painel.vinculo) throw new Error('Esta conversa já tem vínculo com o ProJuris.');
    if (!painel.sugestao || painel.sugestao.codigo !== data.codigoPessoa) throw new Error('O cadastro sugerido mudou. Atualize a aba e confira de novo.');
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const { atualizarConversa } = await import('@/lib/atendimento/ana.server');
    const { vinculoConfirmadoDaSugestao } = await import('@/lib/projuris/painel-conversa');
    const sugestao = painel.sugestao;
    let gravado = false;
    await atualizarConversa(supabaseAdmin, data.casoId, c => {
      if (c.agenteAna?.vinculoProjuris) return c;
      gravado = true;
      const vinculo = vinculoConfirmadoDaSugestao(sugestao, context.userId, new Date());
      return { ...c, agenteAna: { ...c.agenteAna, vinculoProjuris: vinculo }, timeline: [...(c.timeline ?? []), { data: new Date().toISOString(), evento: `Vínculo com o ProJuris confirmado pela equipe: ${sugestao.nome} (código ${sugestao.codigo}).` }] } as Conversa;
    });
    if (!gravado) throw new Error('Esta conversa já tem vínculo com o ProJuris.');
    const { auditarProcesso } = await import('@/lib/atendimento/consulta-processo.server');
    await auditarProcesso(supabaseAdmin, sugestao.origem === 'cpf' ? 'vinculo_cpf_confirmado_painel' : 'vinculo_telefone_confirmado_painel').catch(() => undefined);
    return { codigoPessoa: sugestao.codigo, nome: sugestao.nome };
  });
