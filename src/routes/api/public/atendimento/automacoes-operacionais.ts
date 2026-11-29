import { createFileRoute } from '@tanstack/react-router';
import { authenticateCronRequest } from '@/integrations/supabase/cron-auth';

/**
 * Automações críticas da Anne (job do Lovable a cada 1 minuto, `Authorization: Bearer <LOVABLE_CRON_SECRET>`):
 * confirmação de consulta 40 min antes e relatório do Fernando às 09h/16h, em `executarCamadaOperacional`.
 * Responde 202 na hora (o job do Lovable encerra a chamada em poucos segundos) e termina em segundo plano com o
 * `waitUntil` do Workers; sem ele (local/testes), roda dentro da requisição. Idempotente: pode ser chamada junto com o
 * monitor de 5 min, repetida ou interrompida sem duplicar mensagens.
 */
export const Route = createFileRoute('/api/public/atendimento/automacoes-operacionais')({ server: { handlers: { POST: async ({ request }) => {
  const failure = await authenticateCronRequest(request);
  if (failure) return failure;
  const trabalho = async () => {
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const { executarCamadaOperacional } = await import('@/lib/atendimento/operacional/camada.server');
    return executarCamadaOperacional(supabaseAdmin, new Date(), { origem: 'minuto' });
  };
  const { executarDepoisDeResponder } = await import('@/lib/atendimento/operacional/segundo-plano');
  if (executarDepoisDeResponder(request, trabalho, 'Automações críticas')) return Response.json({ aceito: true, segundoPlano: true }, { status: 202 });
  try {
    const r = await trabalho();
    return Response.json('ignorado' in r ? { ignorado: r.ignorado } : { ok: r.ok, falhas: r.historico[0]?.falhas ?? [] });
  } catch (e) {
    console.error('Automações críticas falharam', e);
    return Response.json({ error: 'Automações críticas indisponíveis' }, { status: 503 });
  }
} } } });
