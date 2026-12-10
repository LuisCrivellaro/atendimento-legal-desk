import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { contaDoEscritorio } from '@/lib/escritorio';
import type { Conversa } from '../mock-data';

/** Resumo do Atendimento da conta (audiências, perícias, aprovações, documentos, modelos aguardando a Dra.). */
export const lerResumoPainelAnne = createServerFn({ method: 'GET' })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const conta = await contaDoEscritorio(context.supabase, context.userId);
    const [ws, casos] = await Promise.all([
      context.supabase.from('office_workspace').select('dados').eq('owner_id', conta).maybeSingle(),
      context.supabase.from('casos').select('id,nome,dados').eq('owner_id', conta),
    ]);
    if (ws.error || casos.error) throw new Error('Resumo indisponível.');
    const { lerBiblioteca } = await import('./biblioteca/renderizar');
    const { resumoPainel } = await import('./painel-atendimento');
    // Nome do contato como no Atendimento (10/12/2026): salvo na agenda do WhatsApp do escritório ou o número.
    const { exibidorDaAgenda } = await import('./nomes-contatos');
    const exibir = exibidorDaAgenda((ws.data?.dados as { agendaWhatsApp?: import('./nomes-contatos').AgendaWhatsApp } | null)?.agendaWhatsApp);
    const linhas = ((casos.data ?? []) as unknown as { id: string; nome: string; dados: Conversa }[]).map(r => ({ ...r, nome: exibir({ ...r.dados, nome: r.nome }) }));
    return resumoPainel(linhas, lerBiblioteca((ws.data?.dados as { bibliotecaMensagens?: unknown } | null)?.bibliotecaMensagens), new Date());
  });
