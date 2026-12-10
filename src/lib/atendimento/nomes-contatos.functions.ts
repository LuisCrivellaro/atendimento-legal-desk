import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { contaDoEscritorio } from '@/lib/escritorio';

export const lerNomesWhatsApp = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  const { lerAgendaWhatsApp } = await import('./nomes-contatos.server');
  return await lerAgendaWhatsApp(context.supabase, await contaDoEscritorio(context.supabase, context.userId)) ?? null;
});
/**
 * "Sincronizar contatos do WhatsApp" (Canal e Agente): lê a agenda agora e devolve o resumo (data/hora, conferidos,
 * atualizados, não salvos, erros, situação). `confirmarRemocoes` aplica as remoções em massa retidas, depois da
 * confirmação na tela. Advogada sênior ou administração; só leitura no UltraMsg.
 */
export const atualizarNomesWhatsApp = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator(z.object({ confirmarRemocoes: z.boolean().optional() }).optional())
  .handler(async ({ context, data }) => {
    const r = await context.supabase.from('user_roles').select('role').eq('user_id', context.userId);
    if (r.error || !r.data?.some(x => x.role === 'admin' || x.role === 'advogada_senior')) throw new Error('Somente a advogada sênior ou administração pode sincronizar os contatos.');
    const { sincronizarNomesWhatsApp } = await import('./nomes-contatos.server');
    const { resumo, agenda } = await sincronizarNomesWhatsApp(context.supabase, await contaDoEscritorio(context.supabase, context.userId), { origem: 'manual', confirmarRemocoes: !!data?.confirmarRemocoes });
    if (!resumo) throw new Error('A sincronização não devolveu resultado.');
    return { resumo, sincronizadoEm: agenda?.sincronizadoEm ?? '', retidas: agenda?.remocoesRetidas?.chaves.length ?? 0 };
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
