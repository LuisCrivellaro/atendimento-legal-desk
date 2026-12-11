// Conferência das mensagens apagadas para todos no WhatsApp a partir da conversa aberta na tela (11/12/2026,
// `exclusao-whatsapp.ts`). O UltraMsg não avisa a exclusão; com a conversa aberta, a tela pede esta leitura ao abrir e
// a cada 30 s, e a marcação chega pelo tempo real como qualquer outra mudança. Só leitura no WhatsApp.
import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { conversaDoEscritorio } from '@/lib/escritorio';

export const conferirMensagensApagadas = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ conversaId: z.string().uuid() }))
  .handler(async ({ data, context }) => {
    // Conversa da conta do escritório (A11): nunca de outro dono.
    await conversaDoEscritorio(context.supabase, context.userId, data.conversaId);
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const cfg = await supabaseAdmin.from('atendimento_canal_config').select('canal_ativo').eq('id', true).maybeSingle();
    if (cfg.error || cfg.data?.canal_ativo !== 'ultramsg') return { situacao: 'desligada' as const, marcadas: 0 };
    const { conferirExclusoesConversa } = await import('./exclusao-whatsapp.server');
    const r = await conferirExclusoesConversa(supabaseAdmin, data.conversaId, { limite: 100, timeoutMs: 8000, origem: 'conversa aberta' });
    // Falha da leitura não vira erro na tela: a próxima conferência (ou o monitor de 5 min) tenta de novo.
    return { situacao: r.situacao, marcadas: r.marcadas };
  });
