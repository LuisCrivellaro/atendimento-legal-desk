import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';

/**
 * Botão geral da Anne (07/12/2026). Qualquer pessoa da equipe vê o estado (ativa, pausada desde quando e por quem);
 * pausar e retomar ficam com advogada sênior e administrador, a mesma permissão que liga e desliga o agente em Canal e
 * Agente. Retomar exige `confirmado: true` (a tela pergunta antes). Regras em `pausa-geral.ts` e `.server.ts`.
 */

type Db = SupabaseClient<Database>;

async function podeControlar(supabase: Db, userId: string) {
  const [senior, admin] = await Promise.all([
    supabase.rpc('has_role', { _user_id: userId, _role: 'advogada_senior' }),
    supabase.rpc('has_role', { _user_id: userId, _role: 'admin' }),
  ]);
  return !!senior.data || !!admin.data;
}

async function exigirPermissao(supabase: Db, userId: string, acao: 'pausar' | 'retomar') {
  if (!(await podeControlar(supabase, userId))) throw new Error(`Seu perfil não permite ${acao} a Anne. Peça a uma advogada sênior ou ao administrador.`);
  const [perfil, papeis] = await Promise.all([
    supabase.from('profiles').select('nome').eq('id', userId).maybeSingle(),
    supabase.from('user_roles').select('role').eq('user_id', userId),
  ]);
  return { id: userId, nome: String(perfil.data?.nome ?? 'equipe').slice(0, 80), perfil: (papeis.data ?? []).map(r => r.role).join(', ') || 'equipe' };
}

export const lerEstadoAnne = createServerFn({ method: 'GET' })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const { lerEstadoPausa } = await import('./pausa-geral.server');
    const [estado, pode] = await Promise.all([lerEstadoPausa(supabaseAdmin), podeControlar(context.supabase, context.userId)]);
    return { estado, podeControlar: pode };
  });

export const pausarAnneGeral = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const por = await exigirPermissao(context.supabase, context.userId, 'pausar');
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const { pausarAnne } = await import('./pausa-geral.server');
    return pausarAnne({ dbUsuario: context.supabase, dbServidor: supabaseAdmin }, por);
  });

export const retomarAnneGeral = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ confirmado: z.literal(true) }))
  .handler(async ({ context }) => {
    const por = await exigirPermissao(context.supabase, context.userId, 'retomar');
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const { retomarAnne } = await import('./pausa-geral.server');
    return retomarAnne({ dbUsuario: context.supabase, dbServidor: supabaseAdmin }, por);
  });
