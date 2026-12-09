import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { contaDoEscritorio } from '@/lib/escritorio';

export const lerNomesWhatsApp = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  const { lerAgendaWhatsApp } = await import('./nomes-contatos.server');
  return await lerAgendaWhatsApp(context.supabase, await contaDoEscritorio(context.supabase, context.userId)) ?? null;
});
export const atualizarNomesWhatsApp = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  const r = await context.supabase.from('user_roles').select('role').eq('user_id', context.userId);
  if (r.error || !r.data?.some(x => x.role === 'admin' || x.role === 'advogada_senior')) throw new Error('Somente a advogada sênior ou administração pode atualizar a agenda.');
  const { sincronizarNomesWhatsApp } = await import('./nomes-contatos.server');
  const { agenda, atualizados } = await sincronizarNomesWhatsApp(context.supabase, await contaDoEscritorio(context.supabase, context.userId));
  return { atualizados, sincronizadoEm: agenda.sincronizadoEm, ambiguos: agenda.ambiguos };
});
/**
 * Conferência dos nomes gravados nas conversas (07/12/2026): lista os que não são nome de pessoa e, com `corrigir`,
 * remove só os comprovadamente errados (frase de conversa), com registro na linha do tempo. Advogada sênior ou
 * administração.
 */
export const conferirNomesClientes = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator(z.object({ corrigir: z.boolean() }))
  .handler(async ({ context, data }) => {
    const r = await context.supabase.from('user_roles').select('role').eq('user_id', context.userId);
    if (r.error || !r.data?.some(x => x.role === 'admin' || x.role === 'advogada_senior')) throw new Error('Somente a advogada sênior ou administração pode conferir os nomes.');
    const { conferirNomesClientes: conferir } = await import('./nomes-clientes.server');
    return await conferir(context.supabase, await contaDoEscritorio(context.supabase, context.userId), data.corrigir);
  });
