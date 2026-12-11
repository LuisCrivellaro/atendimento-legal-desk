import {createServerFn} from '@tanstack/react-start';
import {z} from 'zod';
import {requireSupabaseAuth} from '@/integrations/supabase/auth-middleware';
import {conversaDoEscritorio} from '@/lib/escritorio';
import type {SupabaseClient} from '@supabase/supabase-js';
import type {Database} from '@/integrations/supabase/types';
import type {Conversa} from '../mock-data';
import {mensagemDoAgente,motivoNaoApagaParaTodos,motivoNaoEdita,problemaTextoEdicao,registrarApagadaParaTodos} from './apagar-mensagem';

type Db=SupabaseClient<Database>;
const credenciais=()=>({instancia:process.env['ULTRAMSG_INSTANCE_ID']??'',token:process.env['ULTRAMSG_TOKEN']??''});

/** Conversa da própria conta (nunca de outro dono). */
async function conversaDoDono(db:Db,conversaId:string,userId:string):Promise<Conversa>{
 // A11: a conversa da conta do escritório também (equipe com login próprio).
 await conversaDoEscritorio(db,userId,conversaId);
 const row=await db.from('casos').select('owner_id,dados').eq('id',conversaId).single();
 if(row.error||!row.data)throw new Error('Conversa indisponível para esta conta.');
 return row.data.dados as unknown as Conversa;
}

async function exigirSeniorOuAdmin(db:Db,userId:string,erro:string){
 const roles=await db.from('user_roles').select('role').eq('user_id',userId);
 if(roles.error||!roles.data?.some(r=>r.role==='advogada_senior'||r.role==='admin'))throw new Error(erro);
}

/** Número do contato liberado e vinculado a esta conversa (o destino nunca vem da tela). */
async function contatoDaConversa(db:Db,conversaId:string):Promise<string>{
 const contact=await db.from('atendimento_contatos_teste').select('contato_externo').eq('conversa_id',conversaId).eq('canal','ultramsg').eq('status','liberado').single();
 if(contact.error||!contact.data)throw new Error('Contato da conversa indisponível. Nada foi alterado.');
 return contact.data.contato_externo;
}

/**
 * Apagar mensagem do escritório (Anne ou equipe). "Para mim" só esconde da conta atual; "para todos" é da advogada
 * sênior ou do administrador, dentro do prazo do WhatsApp, e só é registrado com a confirmação do UltraMsg. O texto
 * original continua guardado na conversa (auditoria).
 */
export const apagarMensagemAgente=createServerFn({method:'POST'})
 .middleware([requireSupabaseAuth])
 .inputValidator(z.object({conversaId:z.string().uuid(),mensagemId:z.string().min(1).max(300),paraTodos:z.boolean()}))
 .handler(async({data,context})=>{
  const db=context.supabase;
  const c=await conversaDoDono(db,data.conversaId,context.userId);
  const m=c.mensagens.find(m=>m.id===data.mensagemId);
  if(!m||m.de!=='escritorio')throw new Error('Esta opção só apaga mensagens enviadas pelo escritório.');
  const agente=mensagemDoAgente(m);
  if(data.paraTodos){
   await exigirSeniorOuAdmin(db,context.userId,'Somente a advogada sênior ou administrador pode apagar para todos.');
   if(m.apagadaParaTodos)return {ok:true};
   const motivo=motivoNaoApagaParaTodos(m);
   if(motivo)throw new Error(`${motivo} Nada foi apagado.`);
   const contato=await contatoDaConversa(db,data.conversaId);
   const {apagarNoWhatsApp}=await import('./apagar-mensagem.server');
   // Ids do WhatsApp já ligados a outras mensagens desta conversa nunca servem para localizar esta.
   const outrosIds=new Set(c.mensagens.filter(x=>x.id!==m.id).flatMap(x=>[x.idWhatsApp,x.idExterno]).filter((x):x is string=>!!x));
   await apagarNoWhatsApp(m,contato,credenciais(),outrosIds);
  }
  const {atualizarConversa}=await import('./ana.server');
  const em=new Date().toISOString();
  await atualizarConversa(db,data.conversaId,current=>data.paraTodos
   ?registrarApagadaParaTodos(current,m.id,context.userId,em)
   :{...current,mensagens:current.mensagens.map(x=>x.id!==m.id?x:{...x,ocultaPara:[...new Set([...(x.ocultaPara??[]),context.userId])]}),timeline:[...current.timeline,{data:em,evento:`${agente?'Mensagem da Ana':'Mensagem da equipe'} ocultada para a conta atual.`}]});
  await db.rpc('registrar_audit_log',{p_ator:context.userId,p_perfil:'equipe',p_acao:agente?'apagarMensagemAna':'apagarMensagemEquipe',p_resumo:`${data.paraTodos?'WhatsApp':'Apenas esta conta'} · ${data.mensagemId}`,p_status:'sucesso'});
  return {ok:true};
 });

/**
 * Editar mensagem enviada pela equipe (07/12/2026). O UltraMsg não edita mensagem já enviada, então a correção é feita
 * às claras, nesta ordem: confere a original no chat do contato (sem isso nada acontece), envia o texto corrigido pelo
 * mesmo caminho do envio da equipe (só segue com o recibo do canal) e então pede ao WhatsApp para apagar a original
 * para todos. A original só é marcada como apagada com a confirmação do UltraMsg; sem ela, a correção continua enviada
 * e a tela avisa que o cliente pode ver as duas. Mesmas permissões e prazos de `apagar-mensagem.ts`.
 */
export const corrigirMensagemEquipe=createServerFn({method:'POST'})
 .middleware([requireSupabaseAuth])
 .inputValidator(z.object({conversaId:z.string().uuid(),mensagemId:z.string().min(1).max(300),novaId:z.string().uuid(),texto:z.string().min(1).max(4096)}))
 .handler(async({data,context})=>{
  const db=context.supabase;
  const c=await conversaDoDono(db,data.conversaId,context.userId);
  const m=c.mensagens.find(m=>m.id===data.mensagemId);
  if(!m)throw new Error('Mensagem não encontrada nesta conversa.');
  await exigirSeniorOuAdmin(db,context.userId,'Somente a advogada sênior ou administrador pode editar mensagens enviadas.');
  const motivo=motivoNaoEdita(m);
  if(motivo)throw new Error(`${motivo} Nada foi enviado nem apagado.`);
  const problema=problemaTextoEdicao(m.texto,data.texto);
  if(problema)throw new Error(problema);
  if(c.mensagens.some(x=>x.id===data.novaId))throw new Error('Esta correção já foi enviada. Confira a conversa.');
  const cfg=await db.from('atendimento_canal_config').select('canal_ativo').eq('id',true).maybeSingle();
  if(cfg.error||(cfg.data as {canal_ativo?:string}|null)?.canal_ativo!=='ultramsg')throw new Error('WhatsApp desligado: nada foi enviado nem apagado.');
  const contato=await contatoDaConversa(db,data.conversaId);
  const cred=credenciais();
  const {localizarNoWhatsApp,revogarNoWhatsApp}=await import('./apagar-mensagem.server');
  const idOriginal=await localizarNoWhatsApp(m,contato,cred);
  const {enviarTextoEquipe}=await import('./envio.functions');
  const envio=await enviarTextoEquipe(context,{conversaId:data.conversaId,mensagemId:data.novaId,texto:data.texto.trim()});
  const {atualizarConversa}=await import('./ana.server');
  const auditar=(status:'sucesso'|'erro',resumo:string,erro?:string)=>db.rpc('registrar_audit_log',{p_ator:context.userId,p_perfil:'equipe',p_acao:'corrigirMensagemEquipe',p_resumo:`${resumo} · ${data.mensagemId}`,p_status:status,...(erro?{p_erro:erro.slice(0,300)}:{})});
  if(!envio.ok){
   await auditar('erro','Correção não enviada; original mantida',envio.erro);
   return {ok:false as const,erro:`A correção não foi enviada e a mensagem original continua no WhatsApp. ${envio.erro}`,ambiguo:envio.ambiguo};
  }
  // Canal desligado no meio do caminho: a correção ficou simulada e a original não é tocada.
  const real=!!envio.mensagem?.status&&envio.mensagem.status!=='simulada';
  let apagou=false;let erroApagar='';
  if(real){try{await revogarNoWhatsApp(idOriginal,cred);apagou=true;}catch(e){erroApagar=e instanceof Error?e.message:'Sem confirmação do WhatsApp.';}}
  const em=new Date().toISOString();
  const final=await atualizarConversa(db,data.conversaId,current=>{
   const marcada={...current,mensagens:current.mensagens.map(x=>x.id===data.novaId?{...x,correcaoDe:m.id}:x)};
   return apagou
    ?registrarApagadaParaTodos(marcada,m.id,context.userId,em,{corrigidaPor:data.novaId},'Mensagem da equipe corrigida: texto novo enviado e original apagada no WhatsApp por confirmação do provedor.')
    :{...marcada,timeline:[...marcada.timeline,{data:em,evento:'Correção enviada, mas a mensagem original não foi apagada no WhatsApp; o cliente pode ver as duas.'}]};
  });
  await auditar(apagou?'sucesso':'erro',apagou?'Correção enviada e original apagada no WhatsApp':'Correção enviada; original não apagada',erroApagar||undefined);
  const erro=apagou?undefined:real
   ?'A correção foi enviada, mas o WhatsApp não confirmou a exclusão da original. O cliente pode ver as duas mensagens; tente "Apagar para todos" na original.'
   :'WhatsApp desligado: a correção ficou só simulada e a original não foi apagada.';
  return {ok:true as const,originalApagada:apagou,...(erro?{erro}:{}),mensagem:final.mensagens.find(x=>x.id===data.novaId)};
 });
