import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { conversaDoEscritorio } from '@/lib/escritorio';
import { z } from 'zod';

/** Reprocessa dado já recebido na conversa do proprietário; não cria mensagem ou anexo. */
export const atualizarEmailRecebido = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ casoId: z.string().uuid(), mensagemId: z.string().min(1).max(500) }))
  .handler(async ({ data, context }) => {
    const { registrarEmailConversa } = await import('./email.server');
    const { ownerId } = await conversaDoEscritorio(context.supabase, context.userId, data.casoId);
    return registrarEmailConversa(context.supabase, data.casoId, ownerId, data.mensagemId);
  });