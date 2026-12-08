import { createFileRoute } from '@tanstack/react-router';
import { authenticateCronRequest } from '@/integrations/supabase/cron-auth';

/**
 * Automações críticas da Anne (job do Lovable a cada 1 minuto, `Authorization: Bearer <LOVABLE_CRON_SECRET>`):
 * confirmação de consulta 40 min antes e relatório do Fernando às 09h/16h, em `executarCamadaOperacional`.
 * Responde 202 na hora quando há `waitUntil` (o job do Lovable encerra a chamada em poucos segundos) e termina em
 * segundo plano; sem ele, roda dentro da requisição com limites curtos. Idempotente: pode ser chamada junto com o
 * monitor de 5 min, repetida ou interrompida sem duplicar mensagens.
 * Depois das automações, confere se o monitor de 5 min continua rodando e avisa a equipe pelo WhatsApp se ele parou
 * (A04, `monitoramento/aviso-rotinas.server.ts`).
 */
export const Route = createFileRoute('/api/public/atendimento/automacoes-operacionais')({ server: { handlers: { POST: async ({ request }) => {
  const failure = await authenticateCronRequest(request);
  if (failure) return failure;
  const { waitUntilDaRequisicao } = await import('@/lib/atendimento/operacional/segundo-plano');
  const waitUntil = waitUntilDaRequisicao(request);
  const trabalho = async () => {
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const { executarCamadaOperacional } = await import('@/lib/atendimento/operacional/camada.server');
    const r = await executarCamadaOperacional(supabaseAdmin, new Date(), { origem: 'minuto', segundoPlano: !!waitUntil });
    const { conferirRotinas } = await import('@/lib/monitoramento/aviso-rotinas.server');
    await conferirRotinas(supabaseAdmin, 'minuto');
    return r;
  };
  if (waitUntil) {
    waitUntil(trabalho().catch((e: unknown) => { console.error('Automações críticas falharam em segundo plano', e); }));
    return Response.json({ aceito: true, segundoPlano: true }, { status: 202 });
  }
  try {
    const r = await trabalho();
    return Response.json('ignorado' in r ? { ignorado: r.ignorado } : { ok: r.ok, falhas: r.historico[0]?.falhas ?? [] });
  } catch (e) {
    console.error('Automações críticas falharam', e);
    return Response.json({ error: 'Automações críticas indisponíveis' }, { status: 503 });
  }
} } } });
