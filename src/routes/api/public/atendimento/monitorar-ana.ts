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
  // Nomes da agenda do WhatsApp (10/12/2026): conferido antes se a leitura é devida (15 min sem leitura boa ou conversa
  // nova), para reservar o tempo dela no fim; antes ela ficava com a sobra de ~3 s e podia ser cortada.
  const { donaEntradaWhatsApp } = await import('@/lib/atendimento/entrada-whatsapp.server');
  const dona = await donaEntradaWhatsApp(supabaseAdmin);
  let nomesDevidos: Record<string, string> | null = null;
  if (dona.ownerId) {
    try {
      const { lerAgendaWhatsApp, lerChavesConversas, sincronizacaoDevida } = await import('@/lib/atendimento/nomes-contatos.server');
      const [agenda, chaves] = await Promise.all([lerAgendaWhatsApp(supabaseAdmin, dona.ownerId), lerChavesConversas(supabaseAdmin, dona.ownerId)]);
      if (sincronizacaoDevida(agenda, chaves)) nomesDevidos = chaves;
    } catch { console.error('Conferência dos nomes da agenda indisponível; nomes anteriores preservados.'); }
  }
  let operacional: { ok: boolean; falhas: string[]; adiadas: string[] } | { ignorado: string } | { erro: string };
  try {
    const { executarMonitorOperacional } = await import('@/lib/atendimento/monitor-operacional.server');
    // Em segundo plano: o que sobrar do orçamento, com folga para nomes e saúde. Dentro da chamada (pode ser cortada
    // em poucos segundos): orçamento curto, rodízio pela etapa há mais tempo sem rodar e progresso gravado por etapa.
    const orcamentoMs = segundoPlano ? Math.max(5000, ORCAMENTO_SEGUNDO_PLANO_MS - (Date.now() - comeco) - 3000 - (nomesDevidos ? RESERVA_NOMES_MS : 0)) : 8000;
    const estado = await executarMonitorOperacional(supabaseAdmin, request, new Date(), { orcamentoMs, dentroDaChamada: !segundoPlano });
    operacional = 'ignorado' in estado ? { ignorado: estado.ignorado } : { ok: estado.ok, falhas: estado.historico[0]?.falhas ?? [], adiadas: estado.adiadas ?? [] };
  } catch (e) {
    console.error('Monitor operacional falhou', e);
    operacional = { erro: 'Monitor operacional indisponível' };
  }
  const { verificarESalvar } = await import('@/lib/monitoramento/saude.server');
  const s = await verificarESalvar(supabaseAdmin);
  if (dona.ownerId && nomesDevidos) {
    const { sincronizarNomesWhatsApp } = await import('@/lib/atendimento/nomes-contatos.server');
    // Prazo: a leitura é cortada antes do limite do `waitUntil`; corte ou falha não mudam nenhum nome.
    try { await sincronizarNomesWhatsApp(supabaseAdmin, dona.ownerId, { origem: 'automatica', chaves: nomesDevidos, prazo: comeco + ORCAMENTO_SEGUNDO_PLANO_MS + 2000 }); }
    catch { console.error('Atualização automática dos nomes da agenda indisponível; nomes anteriores preservados.'); }
  }
  return { geral: s.geral, alertas: s.alertas.length, critica, operacional };
}

/** Tempo reservado no fim da rodada para a leitura da agenda do WhatsApp, quando ela é devida. */
const RESERVA_NOMES_MS = 8000;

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
