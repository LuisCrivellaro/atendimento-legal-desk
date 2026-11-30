import { createFileRoute } from '@tanstack/react-router';
import { authenticateCronRequest } from '@/integrations/supabase/cron-auth';

export const Route=createFileRoute('/api/public/atendimento/lembrete-consulta')({server:{handlers:{POST:async({request})=>{
  const failure=await authenticateCronRequest(request);
  if(failure)return failure;
  const {supabaseAdmin}=await import('@/integrations/supabase/client.server');
  const {enviarLembretesConsulta}=await import('@/lib/atendimento/lembrete-consulta.server');
  // Rota antiga (o lembrete roda na camada operacional): mesma janela das 8h às 12h de São Paulo, para um agendamento
  // esquecido nunca mandar "Bom dia, sua consulta é hoje" à tarde.
  const h=Number(new Intl.DateTimeFormat('en-GB',{timeZone:'America/Sao_Paulo',hour:'2-digit',hourCycle:'h23'}).format(new Date()));
  if(h<8||h>=12)return Response.json({enviados:0,motivo:'lembrete do dia só entre 8h e 12h'});
  try{return Response.json(await enviarLembretesConsulta(supabaseAdmin));}
  catch{return Response.json({error:'Lembretes pendentes'},{status:503});}
}}}});
