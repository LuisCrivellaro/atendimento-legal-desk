import {describe,it,expect,vi} from 'vitest';
const mocks=vi.hoisted(()=>({apagar:vi.fn(),atualizar:vi.fn()}));
vi.mock('@tanstack/react-start',()=>({createServerFn:()=>{const b={middleware:()=>b,inputValidator:()=>b,handler:(fn:unknown)=>fn};return b;}}));
vi.mock('@/integrations/supabase/auth-middleware',()=>({requireSupabaseAuth:{}}));
vi.mock('@/lib/atendimento/apagar-mensagem.server',()=>({apagarNoWhatsApp:mocks.apagar}));
vi.mock('@/lib/atendimento/ana.server',()=>({atualizarConversa:mocks.atualizar}));
import {apagarMensagemAgente} from '@/lib/atendimento/apagar-mensagem.functions';
const handler=apagarMensagemAgente as unknown as (arg:unknown)=>Promise<unknown>;
describe('permissões de exclusão',()=>{
 it('outro proprietário é recusado antes de qualquer exclusão',async()=>{
  // A11: a conversa precisa ser da própria conta ou da conta do escritório (aqui, antes do SQL da A11).
  const q={select:()=>q,eq:()=>q,maybeSingle:async()=>({error:null,data:{owner_id:'outra'}}),single:async()=>({error:{message:'denied'},data:null})};
  await expect(handler({data:{conversaId:'case',mensagemId:'m',paraTodos:true},context:{userId:'owner',supabase:{from:()=>q,rpc:async()=>({data:null,error:{code:'PGRST202',message:'Could not find the function public.conta_escritorio'}})}}})).rejects.toThrow('indisponível');
  expect(mocks.apagar).not.toHaveBeenCalled();
 });
 it('atendente não apaga para todos',async()=>{
  const db={from:(table:string)=>{const result=table==='casos'?{data:{dados:{mensagens:[{id:'m',de:'escritorio',autor:'Ana',texto:'x',canal:'ultramsg',idExterno:'77',status:'enviada'}]}},error:null}:{data:[{role:'atendente'}],error:null};const q={select:()=>q,eq:()=>q,single:async()=>result,maybeSingle:async()=>table==='casos'?{data:{owner_id:'owner'},error:null}:result,then:(resolve:(x:unknown)=>unknown)=>Promise.resolve(result).then(resolve)};return q;},rpc:async()=>({data:null,error:{code:'PGRST202',message:'Could not find the function public.conta_escritorio'}})};
  await expect(handler({data:{conversaId:'case',mensagemId:'m',paraTodos:true},context:{userId:'owner',supabase:db}})).rejects.toThrow('sênior');expect(mocks.apagar).not.toHaveBeenCalled();
 });
});