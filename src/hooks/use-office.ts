import { queryOptions, useQuery, useQueryClient } from '@tanstack/react-query';
import { Route as AuthRoute } from '@/routes/_authenticated/route';
import { consultaCasos, salvarCaso } from '@/lib/casos';
import { loadOffice, saveOffice } from '@/lib/office-store';
import { useContaEscritorio } from '@/hooks/use-conta-escritorio';
import type { OfficeState, OfficeCase } from '@/lib/office';
import { useState, useRef } from 'react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { etapaDepois, etapaValida, type EventoEtapa } from '@/lib/etapas-caso';

export type AprovacaoMaterial = { checklist: boolean; draft: boolean; canApprove: boolean };

/**
 * Aprovação jurídica de um caso (material_status), no formato `{ [casoId]: situação }` que as telas já liam.
 * Antes o useOffice consultava todos os casos, uma requisição por caso a cada minuto, em toda tela que o usava
 * (Atendimento, Produção, Protocolo, Auditoria, Andamentos, Treinamento, Configurações); cada tela só lê o caso
 * aberto. As invalidações por `['material-approvals']` (salvar, aprovar, relerAprovacao) continuam valendo.
 */
export const consultaAprovacao = (userId: string, casoId: string) => queryOptions({
  queryKey: ['material-approvals', userId, casoId],
  queryFn: async () => {
    const r = await supabase.rpc('material_status', { p_case: casoId });
    if (r.error) throw r.error;
    return { [casoId]: r.data as unknown as AprovacaoMaterial } as Record<string, AprovacaoMaterial>;
  },
});

/** Situação da aprovação do caso aberto, atualizada a cada minuto enquanto a tela estiver aberta. */
export function useAprovacaoMaterial(casoId: string | undefined) {
  const { user } = AuthRoute.useRouteContext();
  const q = useQuery({ ...consultaAprovacao(user.id, casoId ?? ''), enabled: !!casoId, refetchInterval: 60000, refetchOnWindowFocus: false });
  return q.data ?? {};
}

/** `approvals` vem vazio do useOffice: quem mostra um caso junta a aprovação dele (OfficePage e o Chat do Atendimento). */
const SEM_APROVACOES: Record<string, AprovacaoMaterial> = {};

export function useOffice() { const {user}=AuthRoute.useRouteContext(); const qc=useQueryClient();const [busy,setBusy]=useState(false);const lock=useRef(false);const cases=useQuery(consultaCasos);
 // A11: a área de trabalho é a da conta do escritório (a própria conta antes do SQL da A11).
 const contaQ=useContaEscritorio(user.id);const conta=contaQ.data;
 const workspace=useQuery({queryKey:['office',conta??''],queryFn:()=>loadOffice(conta!),enabled:!!conta});
 const save=async(fn:(state:OfficeState)=>OfficeState)=>{ if(lock.current) throw new Error('Aguarde o salvamento atual.'); if(!conta) throw new Error('Dados ainda não carregados.');const old=qc.getQueryData<OfficeState>(['office',conta]);if(!old) throw new Error('Dados ainda não carregados.'); lock.current=true;setBusy(true); try {const next=fn(old);const gravado=await saveOffice(conta,next,old);qc.setQueryData(['office',conta],gravado);await qc.invalidateQueries({queryKey:['dashboard']});return next;} catch(e){toast.error('Não foi possível salvar.',{description:(e as Error).message});throw e;}finally{lock.current=false;setBusy(false);} };
 const patch=async(id:string,update:Partial<OfficeCase>)=>save(s=>{const old=s.casos[id]??{};const changed=Boolean(old.peticao && ((update.peticao!==undefined&&update.peticao!==old.peticao)||(update.memorial!==undefined&&update.memorial!==old.memorial)));const versoes=changed?[...(old.versoes??[]),{data:new Date().toISOString(),peticao:old.peticao??'',memorial:old.memorial??''}]:old.versoes??[];return {...s,casos:{...s.casos,[id]:{...old,...update,versoes}}};});
 const refreshApprovals=()=>qc.invalidateQueries({queryKey:['material-approvals']});
 /**
  * Avança a etapa do caso no evento que a comprova (A14): parte da etapa gravada no banco, nunca volta e não grava nada
  * além da etapa. A ação principal (aprovação, envio) já foi gravada, então a falha aqui só avisa.
  */
 const avancarEtapa=async(id:string,evento:EventoEtapa)=>{const c=cases.data?.find(c=>c.id===id);if(!c)return false;try{const lida=await supabase.from('casos').select('etapa:dados->etapaPipeline').eq('id',id).single();if(lida.error)throw lida.error;const noBanco=etapaValida((lida.data as {etapa?:unknown}).etapa);const alvo=etapaDepois(Math.max(noBanco,etapaValida(c.etapaPipeline)),evento);if(alvo<=noBanco)return true;await salvarCaso({...c,etapaPipeline:noBanco},{...c,etapaPipeline:alvo,etapaDesde:new Date().toISOString()});await qc.invalidateQueries({queryKey:['casos']});return true;}catch(e){toast.warning('A etapa do caso não foi atualizada.',{description:(e as Error).message});return false;}};
 return {user,approvals:SEM_APROVACOES,refreshApprovals,cases:cases.data??[],state:workspace.data,loading:cases.isLoading||contaQ.isLoading||workspace.isLoading,error:cases.error||contaQ.error||workspace.error,conta,busy,save,patch,avancarEtapa,retry:()=>Promise.all([cases.refetch(),workspace.refetch()])}; }
