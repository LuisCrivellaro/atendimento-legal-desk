import { createFileRoute } from '@tanstack/react-router';
import { authenticateCronRequest } from '@/integrations/supabase/cron-auth';

// Rota antiga (sem agendamento próprio desde 26/11/2026). Se ainda estiver cadastrada em algum agendador, executa a
// camada operacional crítica (mesma trava e mesmas tarefas idempotentes do job de 1 min): nunca duplica envio.
export const Route=createFileRoute('/api/public/atendimento/confirmacao-consulta')({server:{handlers:{POST:async({request})=>{
  const failure=await authenticateCronRequest(request);
  if(failure)return failure;
  const trabalho=async()=>{
    const {supabaseAdmin}=await import('@/integrations/supabase/client.server');
    const {executarCamadaOperacional}=await import('@/lib/atendimento/operacional/camada.server');
    return executarCamadaOperacional(supabaseAdmin,new Date(),{origem:'manual'});
  };
  const {executarDepoisDeResponder}=await import('@/lib/atendimento/operacional/segundo-plano');
  if(executarDepoisDeResponder(request,trabalho,'Confirmações (rota antiga)'))return Response.json({aceito:true,segundoPlano:true},{status:202});
  try{const r=await trabalho();return Response.json('ignorado' in r?{ignorado:r.ignorado}:{ok:r.ok});}
  catch{return Response.json({error:'Confirmações pendentes'},{status:503});}
}}}});
