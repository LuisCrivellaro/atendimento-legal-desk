import { createFileRoute } from '@tanstack/react-router';
import { authenticateCronRequest } from '@/integrations/supabase/cron-auth';

/**
 * Monitor central da Anne (agendamento único, a cada 5 minutos, com `Authorization: Bearer <LOVABLE_CRON_SECRET>`):
 * 1. automações críticas primeiro (confirmação 40 min antes e relatório do Fernando, `executarCamadaOperacional`);
 * 2. demais automações operacionais (agenda do ProJuris, lembrete, registro de consultas, notícias processuais,
 *    recuperação, coleta, vendedor, reservas, relatório diário, fila do advogado) em `executarMonitorOperacional`;
 * 3. nomes da agenda do WhatsApp e saúde da Anne (como antes).
 * Entre 1 e 2, confere se o job de 1 min continua rodando e avisa a equipe pelo WhatsApp se ele parou (A04,
 * `monitoramento/aviso-rotinas.server.ts`; curto, e nunca para o monitor).
 * Desde 29/11/2026 responde 202 na hora e trabalha em segundo plano: o job do Lovable encerra a chamada em poucos
 * segundos e cancelava o monitor no meio (as últimas etapas, como o relatório do Fernando, nunca rodavam). Orçamento
 * total abaixo do limite de ~30 s do `waitUntil`. As rotas antigas continuam respondendo sem agendamento próprio.
 */
async function trabalhoMonitor(request: Request, segundoPlano: boolean) {
  const comeco = Date.now();
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
  const { ORCAMENTO_SEGUNDO_PLANO_MS } = await import('@/lib/atendimento/operacional/segundo-plano');
  let critica: { ok: boolean; falhas: string[] } | { ignorado: string } | { erro: string };
  try {
    const { executarCamadaOperacional } = await import('@/lib/atendimento/operacional/camada.server');
    const r = await executarCamadaOperacional(supabaseAdmin, new Date(), { origem: 'monitor', segundoPlano });
    critica = 'ignorado' in r ? { ignorado: r.ignorado } : { ok: r.ok, falhas: r.historico[0]?.falhas ?? [] };
  } catch (e) {
    console.error('Automações críticas falharam', e);
    critica = { erro: 'Automações críticas indisponíveis' };
  }
  const { conferirRotinas } = await import('@/lib/monitoramento/aviso-rotinas.server');
  await conferirRotinas(supabaseAdmin, 'monitor');
  let operacional: { ok: boolean; falhas: string[]; adiadas: string[] } | { ignorado: string } | { erro: string };
  try {
    const { executarMonitorOperacional } = await import('@/lib/atendimento/monitor-operacional.server');
    // Em segundo plano: o que sobrar do orçamento, com folga para nomes e saúde. Dentro da chamada (pode ser cortada
    // em poucos segundos): orçamento curto, rodízio pela etapa há mais tempo sem rodar e progresso gravado por etapa.
    const orcamentoMs = segundoPlano ? Math.max(5000, ORCAMENTO_SEGUNDO_PLANO_MS - (Date.now() - comeco) - 3000) : 8000;
    const estado = await executarMonitorOperacional(supabaseAdmin, request, new Date(), { orcamentoMs, dentroDaChamada: !segundoPlano });
    operacional = 'ignorado' in estado ? { ignorado: estado.ignorado } : { ok: estado.ok, falhas: estado.historico[0]?.falhas ?? [], adiadas: estado.adiadas ?? [] };
  } catch (e) {
    console.error('Monitor operacional falhou', e);
    operacional = { erro: 'Monitor operacional indisponível' };
  }
  const { verificarESalvar } = await import('@/lib/monitoramento/saude.server');
  const { donaEntradaWhatsApp } = await import('@/lib/atendimento/entrada-whatsapp.server');
  const dona = await donaEntradaWhatsApp(supabaseAdmin);
  if (dona.ownerId) {
    const { sincronizarNomesWhatsApp } = await import('@/lib/atendimento/nomes-contatos.server');
    try { await sincronizarNomesWhatsApp(supabaseAdmin, dona.ownerId, true); }
    catch { console.error('Atualização automática dos nomes da agenda indisponível; nomes anteriores preservados.'); }
  }
  const s = await verificarESalvar(supabaseAdmin);
  return { geral: s.geral, alertas: s.alertas.length, critica, operacional };
}

export const Route = createFileRoute('/api/public/atendimento/monitorar-ana')({ server: { handlers: { POST: async ({ request }) => {
  const failure = await authenticateCronRequest(request);
  if (failure) return failure;
  const { waitUntilDaRequisicao } = await import('@/lib/atendimento/operacional/segundo-plano');
  const waitUntil = waitUntilDaRequisicao(request);
  if (waitUntil) {
    waitUntil(trabalhoMonitor(request, true).catch((e: unknown) => { console.error('Monitor da Anne falhou em segundo plano', e); }));
    return Response.json({ aceito: true, segundoPlano: true }, { status: 202 });
  }
  try { return Response.json(await trabalhoMonitor(request, false)); }
  catch (e) { console.error('Monitor da Ana falhou', e); return Response.json({ error: 'Monitor indisponível' }, { status: 503 }); }
} } } });
