import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { conversaDoEscritorio } from '@/lib/escritorio';

/** Leitura owner-scoped: não salva oferta, não aciona Ana e não envia mensagens. */
export const consultarDadosMensagem = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ casoId: z.string().uuid(), atalho: z.enum(['consulta', 'reagendar', 'confirmar', 'lembreteconsulta']) }))
  .handler(async ({ data, context }) => {
    const { ownerId } = await conversaDoEscritorio(context.supabase, context.userId, data.casoId).catch(() => { throw new Error('Atendimento indisponível para seu usuário.'); });
    const row = await context.supabase.from('casos').select('dados').eq('id', data.casoId).single();
    if (row.error || !row.data) throw new Error('Atendimento indisponível para seu usuário.');
    const c = { ...(row.data.dados as unknown as import('../mock-data').Conversa), id: data.casoId };
    const { resolveReplyCalendar } = await import('./quick-reply-calendar.server');
    const { ocupadosAgenda, lerReservaAgenda } = await import('./projuris-agenda.server');
    return resolveReplyCalendar(c, data.atalho, {
      busy: (now, dias) => ocupadosAgenda(context.supabase, ownerId, now, dias),
      read: (_id, reserva) => lerReservaAgenda(context.supabase, ownerId, data.casoId, reserva),
    });
  });