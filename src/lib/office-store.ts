import { supabase } from '@/integrations/supabase/client';
import { defaultState, manterArquivosDoServidor, type OfficeState } from '@/lib/office';
import { mesclarAreaDeTrabalho } from '@/lib/mesclar-area-trabalho';
import type { Json } from '@/integrations/supabase/types';
import { caminhoArquivoCaso } from '@/lib/nome-arquivo';
export async function loadOffice(owner: string): Promise<OfficeState> { const {data,error} = await supabase.from('office_workspace').select('dados').eq('owner_id',owner).maybeSingle(); if(error) throw error; const saved = data?.dados as unknown as Partial<OfficeState> | undefined; return { ...defaultState, ...saved, casos: saved?.casos ?? {}, training: {...defaultState.training, ...saved?.training} }; }
/** `lido`: a área de trabalho de que a tela partiu; com ela, arquivo que o servidor acrescentou nesse meio-tempo fica (A15). */
/** Chaves gravadas só pelo servidor: a tela nunca as sobrescreve (o salvamento repõe a cópia do banco). */
const SO_DO_SERVIDOR = ['entradaWhatsApp', 'secretaria', 'bibliotecaMensagens', 'anaPausa', 'instrucoesOperacionais', 'codigosProcessoReservados', 'migracaoAgenda', 'agendaWhatsApp', 'training', 'baseJuridica'] as const;
/** Devolve a área gravada (com o que outra pessoa salvou nesse meio-tempo), para a tela ficar igual ao banco. */
export async function saveOffice(owner: string, state: OfficeState, lido?: OfficeState): Promise<OfficeState> {
 for(let attempt=0;attempt<5;attempt++){
  const row=await supabase.from('office_workspace').select('dados,updated_at').eq('owner_id',owner).maybeSingle();
  if(row.error)throw row.error;
  const salvo=row.data?.dados as unknown as OfficeState|undefined;
  const pause=salvo?.anaPausa;
  // A entrada do WhatsApp é salva só pelo servidor (Canal e Agente); a tela nunca a sobrescreve.
  // A pausa da IA também: a tela aberta desde antes da retomada nunca a religa nem a desliga.
  // Instruções operacionais da Anne também: só as funções autorizadas do servidor gravam (com histórico).
  const {entradaWhatsApp:_ignorada,secretaria:_servidor,bibliotecaMensagens:_biblioteca,anaPausa:_pausa,instrucoesOperacionais:_instrucoes,training:_treino,baseJuridica:_base,...estado}=state as OfficeState&{secretaria?:unknown;bibliotecaMensagens?:unknown;instrucoesOperacionais?:unknown};
  const instrucoes=(row.data?.dados as Record<string,Json>|null)?.['instrucoesOperacionais'];
  // Configuração da secretaria digital e biblioteca oficial de mensagens são gravadas só pelo servidor (sênior/admin).
  const secretaria=(row.data?.dados as Record<string,Json>|null)?.['secretaria'];
  const biblioteca=(row.data?.dados as Record<string,Json>|null)?.['bibliotecaMensagens'];
  const codigos=(row.data?.dados as Record<string,Json>|null)?.['codigosProcessoReservados'];
  const migracao=(row.data?.dados as Record<string,Json>|null)?.['migracaoAgenda'];
  const agenda=(row.data?.dados as Record<string,Json>|null)?.['agendaWhatsApp'];
  // A28: o Treinamento de IA é gravado só pelo servidor (versões com autor e aprovação); a tela nunca o sobrescreve.
  const treino=(row.data?.dados as Record<string,Json>|null)?.['training'];
  // A27: a base de teses por área também é só do servidor (base-juridica.functions.ts).
  const baseJuridica=(row.data?.dados as Record<string,Json>|null)?.['baseJuridica'];
  // A11: com a equipe na mesma área de trabalho, entra só o que esta tela mudou, campo a campo; o resto fica como está
  // gravado. Sem a leitura de origem, grava o que a tela mandou (como antes), mantendo os arquivos novos (A15).
  const base=lido&&salvo?mesclarAreaDeTrabalho(estado as OfficeState,lido,salvo,SO_DO_SERVIDOR):{...estado,casos:manterArquivosDoServidor(estado.casos,lido?.casos,salvo?.casos)};
  const next={...base,...(treino?{training:treino}:{}),...(baseJuridica?{baseJuridica}:{}),...(secretaria?{secretaria}:{}),...(biblioteca?{bibliotecaMensagens:biblioteca}:{}),...(agenda?{agendaWhatsApp:agenda}:{}),...(pause?.ativa?{anaPausa:pause}:{}),...(salvo?.entradaWhatsApp?{entradaWhatsApp:salvo.entradaWhatsApp}:{}),...(codigos?{codigosProcessoReservados:codigos}:{}),...(migracao?{migracaoAgenda:migracao}:{}),...(instrucoes?{instrucoesOperacionais:instrucoes}:{})};
  const r=row.data?await supabase.from('office_workspace').update({dados:next as unknown as Json,updated_at:new Date().toISOString()}).eq('owner_id',owner).eq('updated_at',row.data.updated_at).select('owner_id'):await supabase.from('office_workspace').insert({owner_id:owner,dados:next as unknown as Json}).select('owner_id');
  if(r.error)throw r.error;
  if(r.data?.length)return next as unknown as OfficeState;
 }
 throw new Error('Área de trabalho alterada simultaneamente. Atualize e tente novamente.');
}
/** A11: dona do caso (a conta do escritório). O arquivo vai para a pasta dela, que o servidor e a equipe conferem. */
export async function donoDoCaso(caseId:string, padrao:string) { const r=await supabase.from('casos').select('owner_id').eq('id',caseId).maybeSingle(); if(r.error) throw r.error; return (r.data as {owner_id?:string}|null)?.owner_id ?? padrao; }
export async function saveFile(owner:string, caseId:string, file:File) { const bytes = await file.arrayBuffer(); const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join(''); /* Caminho só com caracteres aceitos pelo armazenamento (nome com acento era recusado); o nome original fica no registro. */const path=caminhoArquivoCaso(await donoDoCaso(caseId,owner),caseId,file.name); const {error}=await supabase.storage.from('case-documents').upload(path,file,{upsert:false,contentType:file.type}); if(error) throw error; return {hash,path}; }
export async function readFile(path:string) { const {data,error}=await supabase.storage.from('case-documents').download(path); if(error) throw error; return data; }
export async function fileBase64(blob:Blob):Promise<string> { return new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result).split(',')[1]??'');r.onerror=reject;r.readAsDataURL(blob);}); }
export function downloadBlob(blob:Blob,name:string) { const url=URL.createObjectURL(blob); const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000); }
