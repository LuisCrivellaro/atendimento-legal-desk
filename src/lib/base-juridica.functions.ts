import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { contaDoEscritorio, exigirEquipeDosCasos } from '@/lib/escritorio';
import { AREAS_BASE, decidirVersaoBase, ErroBase, LIMITES_BASE, lerBase, registrarVersaoBase, type BaseJuridica } from '@/lib/base-juridica';
import { auditar, gravarChave, nomeDe } from '@/lib/treinamento.functions';
import { podeDecidirBaseJuridica } from '@/lib/approval-rules';
import type { Area } from '@/lib/office';

/**
 * Base de teses, provas e conferência por área pelo servidor (A27, 09/12/2026). Regras em `lib/base-juridica.ts`.
 * Propor: equipe dos casos. Aprovar ou recusar: só a advogada sênior (o que ela salva já entra aprovado). Conteúdo
 * jurídico: desde 11/12/2026 (A11b) a administração propõe, como a equipe, e não aprova.
 * Grava `office_workspace.dados.baseJuridica` da conta do escritório; o `saveOffice` do navegador nunca grava essa chave.
 */
const area = z.enum(AREAS_BASE as [Area, ...Area[]]);
const conteudo = z.object({
  teses: z
    .array(
      z.object({
        id: z.string().max(80),
        titulo: z.string().max(LIMITES_BASE.titulo),
        quando: z.string().max(LIMITES_BASE.quando),
        fundamento: z.string().max(LIMITES_BASE.fundamento),
      }),
    )
    .max(LIMITES_BASE.teses),
  provas: z.array(z.string().max(LIMITES_BASE.item)).max(LIMITES_BASE.itens),
  conferencia: z.array(z.string().max(LIMITES_BASE.item)).max(LIMITES_BASE.itens),
});

const ler = (dados: unknown) => lerBase((dados as Record<string, unknown> | null)?.['baseJuridica']);

async function comRegra<T>(fn: () => Promise<T>): Promise<{ ok: true; valor: T } | { ok: false; erro: string; codigo: ErroBase['codigo'] }> {
  try {
    return { ok: true, valor: await fn() };
  } catch (e) {
    if (e instanceof ErroBase) return { ok: false, erro: e.message, codigo: e.codigo };
    throw e;
  }
}

export const salvarBaseJuridica = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ area, conteudo, nota: z.string().max(LIMITES_BASE.nota).optional(), base: z.string().max(80) }))
  .handler(async ({ data, context }) => {
    const papeis = await exigirEquipeDosCasos(context.supabase, context.userId);
    const [owner, autorNome] = await Promise.all([contaDoEscritorio(context.supabase, context.userId), nomeDe(context.supabase, context.userId)]);
    const aprovar = podeDecidirBaseJuridica(papeis);
    const id = crypto.randomUUID();
    const r = await comRegra(() =>
      gravarChave<BaseJuridica>(context.supabase, owner, 'baseJuridica', ler, (b) =>
        registrarVersaoBase(b, { id, area: data.area, conteudo: data.conteudo, nota: data.nota, base: data.base, em: new Date().toISOString(), autorId: context.userId, autorNome, aprovar }),
      ),
    );
    if (r.ok) await auditar(context.supabase, autorNome, aprovar ? 'base_juridica.versao_aprovada' : 'base_juridica.versao_proposta', `${aprovar ? 'Versão salva e aprovada' : 'Versão proposta'} da base de ${data.area}${data.nota?.trim() ? `: ${data.nota.trim()}` : ''}`);
    return r.ok ? { ok: true as const, aprovada: aprovar, versaoId: id, base: r.valor } : r;
  });

export const decidirBaseJuridica = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ versaoId: z.string().max(80), decisao: z.enum(['aprovar', 'recusar']), motivo: z.string().max(LIMITES_BASE.nota).optional() }))
  .handler(async ({ data, context }) => {
    const papeis = await exigirEquipeDosCasos(context.supabase, context.userId);
    if (!podeDecidirBaseJuridica(papeis)) throw new Error('Somente a advogada sênior aprova ou recusa a base jurídica (conteúdo jurídico). Nada foi alterado.');
    const [owner, porNome] = await Promise.all([contaDoEscritorio(context.supabase, context.userId), nomeDe(context.supabase, context.userId)]);
    let areaDecidida = '';
    const r = await comRegra(() =>
      gravarChave<BaseJuridica>(context.supabase, owner, 'baseJuridica', ler, (b) => {
        areaDecidida = b.versoes.find((v) => v.id === data.versaoId)?.area ?? '';
        return decidirVersaoBase(b, { ...data, porId: context.userId, porNome, em: new Date().toISOString() });
      }),
    );
    if (r.ok) await auditar(context.supabase, porNome, data.decisao === 'aprovar' ? 'base_juridica.versao_aprovada' : 'base_juridica.versao_recusada', `${data.decisao === 'aprovar' ? 'Aprovou' : 'Recusou'} versão da base de ${areaDecidida}${data.motivo?.trim() ? `: ${data.motivo.trim()}` : ''}`);
    return r.ok ? { ok: true as const, base: r.valor } : r;
  });

/**
 * Ponto de partida de uma área tirado dos prompts que já existem. Só Civil / alimentos tem material (civil.txt); as
 * outras áreas começam vazias. A tela mostra como rascunho; nada é gravado aqui.
 */
export const pontoDePartidaArea = createServerFn({ method: 'GET' })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ area }))
  .handler(async ({ data, context }) => {
    await exigirEquipeDosCasos(context.supabase, context.userId);
    if (data.area !== 'Civil / alimentos') return null;
    const [{ default: civil }, { pontoDePartidaCivil }] = await Promise.all([import('@/lib/legal/prompts/civil.txt?raw'), import('@/lib/base-juridica')]);
    return { fonte: 'IA jurídica: Civil / alimentos (seções 17 e 29)', conteudo: pontoDePartidaCivil(civil) };
  });
