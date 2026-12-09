import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { conversaDoEscritorio } from '@/lib/escritorio';

/**
 * Checklist trabalhista oficial (T09): só a equipe dona da conversa, com confirmação explícita de que o caso é
 * trabalhista (a Anne nunca decide isso por palavras da conversa). Execução em `checklist-trabalhista.server.ts`.
 */
export const enviarChecklistTrabalhistaAnne = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ conversaId: z.string().uuid(), confirmarTrabalhista: z.literal(true) }))
  .handler(async ({ data, context }) => {
    const db = context.supabase;
    const { ownerId } = await conversaDoEscritorio(db, context.userId, data.conversaId);
    const perfil = await db.from('profiles').select('nome').eq('id', context.userId).maybeSingle();
    const autor = String(perfil.data?.nome ?? 'equipe').slice(0, 80);
    const { executarChecklistT09 } = await import('./checklist-trabalhista.server');
    return executarChecklistT09(db, { conversaId: data.conversaId, ownerId, autor });
  });
