import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { z } from 'zod';
import { canViewOffice } from '@/lib/approval-rules';
import { contaDoEscritorio, exigirEquipeDosCasos, soAtendimento } from '@/lib/escritorio';
import { mensagensRecentes } from '@/lib/atendimento/sincronizacao';
import { reviewReady, revisionHash, revisionHashLegado, REVIEW_CATEGORIES, type OfficeState } from '@/lib/office';
import { situacaoRevisao } from '@/lib/revisao-caso';
import { conteudoEmVigor, lerBase } from '@/lib/base-juridica';
import type { Conversa } from './mock-data';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';

/** Chaves de `casos.dados` que o painel lê (veja o map de officeDashboard). */
const CAMPOS_PAINEL = ['tarefasRetorno', 'avisosEquipe', 'mensagens', 'consultaAgendada', 'retornoAgendado', 'etapaPipeline', 'etapaDesde', 'atendimento'] as const;
/** Monta o pedaço do `dados` lido por caminho JSON; chave ausente vem como null do banco e volta a ser ausente. */
function dadosDoPainel(linha: Record<string, unknown>) {
  const dados: Record<string, unknown> = {};
  for (const k of CAMPOS_PAINEL) if (linha[k] != null) dados[k] = linha[k];
  return dados as Partial<Pick<Conversa, typeof CAMPOS_PAINEL[number]>>;
}

type Leitor=Pick<SupabaseClient<Database>,'from'>;
/** A45: contagens por pessoa dos últimos 30 dias (definições em lib/produtividade.ts, proposta para a Dra.). */
async function montarProdutividade(db:Leitor,casos:Record<string,unknown>[],workspaces:{casos?:unknown}[],perfis:{id:string;nome:string|null}[]){
 const {produtividade,JANELA_PRODUTIVIDADE_DIAS}=await import('@/lib/produtividade');
 const agora=new Date();const desde=new Date(agora.getTime()-JANELA_PRODUTIVIDADE_DIAS*86_400_000).toISOString();
 const falha={linhas:[],erro:true,janelaDias:JANELA_PRODUTIVIDADE_DIAS};
 // Qualquer falha da leitura (erro ou exceção) vira aviso no bloco; o resto do Painel continua.
 const ap=await Promise.resolve().then(()=>db.from('legal_approvals').select('approved_by,kind,created_at').gte('created_at',desde)).catch(()=>null);
 if(!ap||ap.error)return falha;
 const nome=(id:string|null)=>id?(perfis.find(p=>p.id===id)?.nome?.trim()||'Pessoa sem nome no perfil'):'';
 const aprovacoes=(ap.data??[]).map(a=>({pessoa:nome(a.approved_by),kind:a.kind,em:a.created_at}));
 const mensagens=casos.flatMap(c=>Array.isArray(c['mensagens'])?(c['mensagens'] as {de:string;autor?:string;dataHora?:string}[]):[]);
 const revisoes=workspaces.flatMap(w=>Object.values((w.casos??{}) as Record<string,{revisoes?:{porNome:string;acao:string;em:string}[]}>).flatMap(c=>c?.revisoes??[]));
 return {linhas:produtividade({aprovacoes,mensagens,revisoes},agora),erro:false,janelaDias:JANELA_PRODUTIVIDADE_DIAS,semAutor:aprovacoes.filter(a=>!a.pessoa).length};
}
/** Casos com alguma aprovação de checklist registrada (vigente ou não; quem decide se vale é material_status). */
async function casosComChecklistAprovada(){
 const {supabaseAdmin}=await import('@/integrations/supabase/client.server');
 const {emPaginas}=await import('@/lib/atendimento/conversas-lote.server');
 const linhas=await emPaginas((de,ate)=>supabaseAdmin.from('legal_approvals').select('caso_id').eq('kind','checklist').order('id').range(de,ate),'Não foi possível atualizar o painel.',1000);
 return new Set(linhas.map(l=>l.caso_id));
}
export const officeDashboard = createServerFn({method:'GET'}).middleware([requireSupabaseAuth]).handler(async({context})=>{
 const roles=await context.supabase.from('user_roles').select('role').eq('user_id',context.userId);
 if(roles.error)throw new Error('Não foi possível conferir o acesso ao painel.');
 const papeis=(roles.data??[]).map(r=>r.role);
 const entireOffice=canViewOffice(papeis);
 // A11: casos da conta do escritório contam como "meus" para a equipe jurídica e de operações; a atendente vê só o que
 // é da conversa (sem andamento, fase, prazos nem aprovação jurídica).
 const soConversas=soAtendimento(papeis);
 const conta=await contaDoEscritorio(context.supabase,context.userId);
 const client=entireOffice?(await import('@/integrations/supabase/client.server')).supabaseAdmin:context.supabase;
 // Só as chaves do JSON que o painel usa (antes vinha o `dados` inteiro de cada caso e de cada área de trabalho:
 // treinamento, agenda de contatos, histórico da Anne etc.), para o painel que todas as telas atualizam a cada minuto.
 // A22: agenda do ProJuris para o Assessor (cópia gravada pelo monitor; nunca uma leitura do ProJuris por tela).
 const agendaProjuris=soConversas?Promise.resolve(undefined):import('@/lib/projuris/prazos.server').then(async m=>m.lerCopiaAssessorGravada((await import('@/integrations/supabase/client.server')).supabaseAdmin)).catch(()=>({copia:null,erro:true}));
 const [cases,workspaces,profiles,checklist]=await Promise.all([
  client.from('casos').select('id,owner_id,nome,etapa,updated_at,tarefasRetorno:dados->tarefasRetorno,avisosEquipe:dados->avisosEquipe,mensagens:dados->mensagens,consultaAgendada:dados->consultaAgendada,retornoAgendado:dados->retornoAgendado,etapaPipeline:dados->etapaPipeline,etapaDesde:dados->etapaDesde,atendimento:dados->atendimento,telefone:dados->>telefone,origem:dados->>origem').order('updated_at',{ascending:false}),
  client.from('office_workspace').select('owner_id,casos:dados->casos,updated_at'),
  client.from('profiles').select('id,nome'),
  client.from('checklist_itens').select('caso_id,nome,recebido')
 ]);
  if(cases.error||workspaces.error||profiles.error||checklist.error)throw new Error('Não foi possível atualizar o painel.');
  // Aprovação lida com o login de quem pede (A15): material_status confere o papel de quem está logado, e com o acesso
  // do servidor (sem pessoa) ele recusava todos os casos, e o Painel da sênior mostrava "checklists aprovadas" = 0.
  // 15/12/2026: só os casos com checklist aprovada registrada são perguntados. Sem registro em legal_approvals a regra
  // do banco (material_approved) sempre devolve false, e uma chamada por caso (415 por minuto em cada tela aberta)
  // sobrecarregava o banco a ponto de o monitor da Anne perder ciclos.
  const comAprovacao=soConversas?new Set<string>():await casosComChecklistAprovada();
  const statuses=await Promise.all((cases.data??[]).map(c=>comAprovacao.has(c.id)?context.supabase.rpc('material_status',{p_case:c.id}):null));
  // A16: quem revisa cada caso (designação da fila de minutas), para o aviso ir só a quem foi designado. Sem leitura,
  // o aviso vai a todos que revisam.
  const designados=soConversas?null:await client.from('draft_review_assignments').select('caso_id,lawyer_id').then(r=>r.error?null:r.data,()=>null);
  const podeRevisar=papeis.some(p=>p==='advogado_junior'||p==='advogada_senior');
  // A45: produtividade dos últimos 30 dias, só para quem vê o escritório inteiro (sênior/admin). Aprovação antiga sem
  // quem aprovou fica de fora; leitura que falha deixa o bloco com aviso, sem derrubar o painel.
  const produtividade=entireOffice?await montarProdutividade(client,cases.data??[],workspaces.data??[],profiles.data??[]):undefined;
  return {entireOffice,podeRevisar,produtividade,agendaProjuris:await agendaProjuris,meuNome:profiles.data?.find(p=>p.id===context.userId)?.nome??'',updatedAt:new Date().toISOString(),cases:(cases.data??[]).map((c,i)=>{
   const ws=workspaces.data?.find(w=>w.owner_id===c.owner_id);const work=soConversas?{}:(ws?.casos as unknown as OfficeState['casos']|null)?.[c.id]??{};
   const data=dadosDoPainel(c as unknown as Record<string,unknown>);
   const status=statuses[i]?.data as {checklist?:boolean}|null;
   const ultima=work.revisoes?.at(-1);
   const revisao=soConversas?undefined:{situacao:situacaoRevisao(work),em:ultima?.em,porId:ultima?.porId,porNome:ultima?.porNome,instrucoes:ultima?.instrucoes,revisorId:designados?.find(d=>d.caso_id===c.id)?.lawyer_id??null};
   return {revisao,etapaDesde:data.etapaDesde,tarefasRetorno:data.tarefasRetorno??[],avisosEquipe:data.avisosEquipe??[],mensagens:mensagensRecentes(data.mensagens??[]),movements:work.movements??[],consultaAgendada:data.consultaAgendada,retornoAgendado:data.retornoAgendado,id:c.id,nome:c.nome,telefone:c.telefone??undefined,origem:c.origem??undefined,responsavel:profiles.data?.find(p=>p.id===c.owner_id)?.nome||'Equipe',mine:c.owner_id===context.userId||(!soConversas&&c.owner_id===conta),etapa:c.etapa,pipeline:data.etapaPipeline??0,fase:work.fase??'',area:work.area??'',atendimento:data.atendimento??'',checklistApproved:Boolean(status?.checklist),pendencias:[...(work.pendencias??[]),...(soConversas?[]:checklist.data??[]).filter(i=>i.caso_id===c.id&&!i.recebido).map(i=>`Documento: ${i.nome}`)],prazos:(work.movements??[]).filter(m=>!m.concluido&&m.prazo).map(m=>({data:m.prazo??'',texto:m.texto,fatal:m.fatal??false})),updatedAt:ws&&ws.updated_at>c.updated_at?ws.updated_at:c.updated_at};
  })};
});
export const runLegalAI=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).inputValidator(z.object({casoId:z.string().uuid(),kind:z.enum(['petition','audit','training']),question:z.string().max(8000).optional()})).handler(async({data,context})=>{
 await exigirEquipeDosCasos(context.supabase,context.userId);
 // A11: o trabalho do caso fica na área de trabalho da dona do caso (a conta do escritório), não na de quem pede.
 const caso=await context.supabase.from('casos').select('owner_id,nome,dados').eq('id',data.casoId).single();
 if(caso.error)throw new Error('Caso indisponível.');
 const workspace=await context.supabase.from('office_workspace').select('dados').eq('owner_id',caso.data.owner_id).maybeSingle();
 if(workspace.error)throw new Error('Caso indisponível.');
 const state=workspace.data?.dados as unknown as OfficeState;const c=state?.casos?.[data.casoId]??{};
 if(data.kind==='petition'||data.kind==='audit'){const gate=await context.supabase.rpc('material_status',{p_case:data.casoId});const status=gate.data as {checklist?:boolean;draft?:boolean}|null;if(gate.error||!status?.checklist||(data.kind==='audit'&&!status.draft))throw new Error('Avanço bloqueado: aprovação jurídica pendente.');}
 // A25: cota diária da IA jurídica, antes de ler qualquer arquivo.
 const [{supabaseAdmin},{reservarChamadaIAJuridica},{prepararAnexosIA}]=await Promise.all([import('@/integrations/supabase/client.server'),import('@/lib/legal/cota-ia.server'),import('@/lib/legal/anexos-ia')]);
 const cota=await reservarChamadaIAJuridica(supabaseAdmin);
 if(!cota.ok)throw new Error(`Limite diário da IA jurídica atingido (${cota.limite} chamadas hoje). Nada foi alterado; o limite volta amanhã.`);
 // A25: só PDF e imagem vão como arquivo; Word, OpenDocument e texto vão como texto; o resto fica na lista do que não
 // foi lido. A transcrição e o resumo da consulta (PDF, Word ou texto) também entram, como fonte da minuta.
 const consulta=((caso.data.dados as {consulta?:{arquivos?:{tipo:string;nome:string;mime:string;path:string}[]}}|null)?.consulta?.arquivos??[]).filter(a=>!/^text\//.test(a.mime));
 const anexos=data.kind==='training'?{arquivos:[],textos:[],limitacoes:[]}:await prepararAnexosIA([
  ...(c.arquivos??[]).map(f=>({nome:f.nome,mime:f.mime,path:f.path,bytes:f.bytes})),
  ...consulta.map(a=>({nome:`${a.tipo==='transcricao'?'Transcrição':'Resumo'} da consulta - ${a.nome}`,mime:a.mime,path:a.path,bytes:0})),
 ],`${caso.data.owner_id}/${data.casoId}/`,async path=>{const {data:blob,error}=await context.supabase.storage.from('case-documents').download(path);return error||!blob?null:new Uint8Array(await blob.arrayBuffer());});
 const {legalAI}=await import('@/lib/legal/ai.server');
 // A27: versão aprovada da base da área do caso: teses e provas para a minuta, itens de conferência para a auditoria.
 const area=c.area??'Previdenciário';const daArea=conteudoEmVigor(lerBase(state?.baseJuridica),area);const conferenciaArea=data.kind==='audit'?daArea.conferencia:[];
 const resultado=await legalAI(data.kind,JSON.stringify({cliente:caso.data.nome,dados:caso.data.dados,trabalho:c,categorias:REVIEW_CATEGORIES,...(data.kind==='petition'?{baseDaArea:{teses:daArea.teses,provas:daArea.provas}}:{}),...(conferenciaArea.length?{conferenciaDaArea:conferenciaArea}:{}),pergunta:data.question,exemplos:state?.training.exemplos,arquivosFornecidos:anexos.arquivos.map(f=>f.nome),documentosEmTexto:anexos.textos,limitacoes:anexos.limitacoes}),area,state?.training.instrucoes??'',anexos.arquivos);
 return {...resultado,naoLidos:anexos.limitacoes,conferenciaArea};
});
export const approveLegal=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).inputValidator(z.object({casoId:z.string().uuid(),kind:z.enum(['audit','protocol','checklist','draft'])})).handler(async({data,context})=>{if(data.kind==='checklist'||data.kind==='draft'){const r=await context.supabase.rpc('approve_material',{p_case:data.casoId,p_kind:data.kind});if(r.error)throw new Error(r.error.message);return {ok:true};}const gate=await context.supabase.rpc('material_status',{p_case:data.casoId});const approved=gate.data as {checklist?:boolean;draft?:boolean}|null;if(gate.error||!approved?.checklist||!approved?.draft)throw new Error('Checklist e minuta exigem aprovação jurídica da versão atual.');const {data:roles,error}=await context.supabase.from('user_roles').select('role').eq('user_id',context.userId);if(error)throw new Error('Não foi possível conferir o perfil.');const permitted=roles?.some(r=>data.kind==='protocol'?r.role==='advogada_senior':r.role==='advogado_junior'||r.role==='advogada_senior');if(!permitted)throw new Error(data.kind==='protocol'?'Confirmação reservada à Advogada Sênior.':'Validação reservada ao Advogado Júnior ou à Advogada Sênior.');const caso=await context.supabase.from('casos').select('id,owner_id').eq('id',data.casoId).single();if(caso.error)throw new Error('Caso indisponível.');const dono=caso.data.owner_id;const w=await context.supabase.from('office_workspace').select('dados').eq('owner_id',dono).single();if(w.error)throw new Error('Caso indisponível.');const state=w.data.dados as unknown as OfficeState;const c=state.casos[data.casoId];if(!c||!reviewReady(c))throw new Error('Há documentos, verificações ou pendências que impedem a liberação.');const revision=await revisionHash(c);if(data.kind==='protocol'){const {data:previous}=await context.supabase.from('legal_approvals').select('id').eq('caso_id',data.casoId).eq('owner_id',dono).eq('kind','audit').in('revision',[revision,await revisionHashLegado(c)]);if(!previous?.length)throw new Error('A versão atual precisa de auditoria humana aprovada.');if(!c.cnj||!c.recibo||!c.protocoloData)throw new Error('Informe CNJ, data e recibo do protocolo externo.');}const {supabaseAdmin}=await import('@/integrations/supabase/client.server');const result=await supabaseAdmin.from('legal_approvals').insert({owner_id:dono,caso_id:data.casoId,kind:data.kind,revision,approved_by:context.userId});if(result.error)throw new Error('Não foi possível salvar a validação.');
 // A16: a validação humana entra no histórico da revisão do caso (com quem validou e a versão). A aprovação já está
 // gravada; se o histórico falhar, a tela avisa em vez de dizer que a validação falhou.
 if(data.kind==='audit'){try{const {gravarPassoRevisao,nomeDaPessoa}=await import('@/lib/revisao.server');await gravarPassoRevisao(context.supabase,dono,data.casoId,{acao:'validada',porId:context.userId,porNome:await nomeDaPessoa(context.supabase,context.userId)});}catch{return {ok:true,historico:false};}return {ok:true,historico:true};}
 return {ok:true};});
