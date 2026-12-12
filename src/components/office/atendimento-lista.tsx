// Atendimento: linha da conversa na lista, etiqueta "Atendimento inicial" e esqueleto de carregamento.
// Saíram de src/routes/_authenticated/atendimento.tsx na divisão do arquivo (A48, 09/12/2026), sem mudança de código.
import { ultimaMensagem, previaMensagem } from '@/lib/atendimento/conversation-order';
import { memo } from 'react';
import { Search, Sparkles, Zap, ShieldAlert, CalendarCheck } from 'lucide-react';
import { cn } from '@/lib/utils';
import { etapaLabel, type Conversa, type Etapa } from '@/lib/mock-data';
import { horaMensagem, needsReply, unread, waitingMinutes, waitTone } from '@/lib/atendimento';
import { Hint } from '@/components/office/attendance-presentation';
import { etiquetaConversa, etiquetasAcao } from '@/lib/atendimento/intake-rules';
import { ROTULO_ATENDIMENTO_INICIAL, temAtendimentoInicial } from '@/lib/atendimento/contato-anne';
import { ClienteAvatar } from '@/components/office/chat-messages';

const etapaCor:Record<Etapa,string>={inicial:'bg-muted-foreground',documentos:'bg-primary',ativo:'bg-chart-5'};
// Etiqueta "Atendimento inicial" na linha da conversa (contato-anne.ts): mesmo desenho das etiquetas AC/RT.
function SeloAtendimentoInicial(){
 return <span className="inline-flex h-4 min-w-0 shrink items-center gap-1 rounded-sm border border-turquoise-200 bg-turquoise-50 px-1 font-semibold leading-none text-turquoise-700" title="Etiqueta Atendimento inicial"><CalendarCheck aria-hidden className="!size-3"/><span className="truncate">{ROTULO_ATENDIMENTO_INICIAL}</span></span>;
}
// Linha da lista memorizada: só redesenha quando a própria conversa muda (o cache preserva a referência das demais),
// quando é selecionada ou a cada minuto (cor do tempo de espera).
export const ItemConversa=memo(function ItemConversa({c,nome,foto,selecionada,userId,trecho,onOpen}:{c:Conversa;nome:string;foto?:string|undefined;selecionada:boolean;userId:string;trecho?:string|undefined;minuto:number;onOpen:(c:Conversa)=>void}){
 const minutes=waitingMinutes(c);const tone=waitTone(minutes);const last=ultimaMensagem(c.mensagens);const time=horaMensagem(last??{});const naoLidas=unread(c);const aguarda=needsReply(c);const etiqueta=etiquetaConversa(c);const inicial=temAtendimentoInicial(c);
 return (
  <button
   type="button"
   data-conversa={c.id}
   aria-current={selecionada||undefined}
   onClick={()=>onOpen(c)}
   className={cn('flex w-full cursor-pointer items-center gap-3 rounded-xl p-2.5 text-left outline-none transition-[background-color,box-shadow] duration-(--motion-fast) focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring [&_svg]:size-3.5 [&_svg]:shrink-0',selecionada?'bg-[var(--sx-tint)] shadow-[inset_3px_0_0_var(--sx-accent)]':'hover:bg-[var(--sx-canvas)]')}
  >
   <ClienteAvatar nome={nome} foto={foto} className="size-10 text-xs"/>
   <span className="min-w-0 flex-1">
    <span className="flex items-baseline gap-2">
     <span className={cn('min-w-0 flex-1 truncate text-sm leading-5 text-foreground',naoLidas?'font-bold':'font-semibold')} title={nome}>{nome}</span>
     {time&&<span className={cn('shrink-0 text-2xs leading-5 tabular-nums',naoLidas?'font-semibold text-primary':aguarda&&tone==='pending'?'font-medium text-pending-foreground':aguarda&&tone==='destructive'?'font-medium text-destructive':'text-muted-foreground')}>{time}</span>}
    </span>
    <span className="flex h-5 items-center gap-1.5">
     <span className="min-w-0 flex-1 truncate text-xs leading-5 text-muted-foreground">{trecho?<><Search className="mr-1 inline align-[-2px]"/>{trecho}</>:previaMensagem(last,userId)}</span>
     {c.iaRetida&&<Hint label="Revisar sugestão da IA"><ShieldAlert className="text-pending-foreground"/></Hint>}
     {c.modoIA&&c.modoIA!=='Desligada'&&<Hint label={`IA: ${c.modoIA}`}><span className="flex">{c.modoIA==='Automática'?<Zap className="text-muted-foreground"/>:<Sparkles className="text-muted-foreground"/>}</span></Hint>}
     {naoLidas>0&&<span aria-label={`${naoLidas} não lidas`} className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-primary px-1.5 text-2xs font-semibold leading-none tabular-nums text-primary-foreground">{naoLidas}</span>}
    </span>
    <span className="flex h-4 items-center gap-1.5 text-2xs leading-4 text-muted-foreground">
     {/* Etiqueta "Atendimento inicial" (consulta marcada): na etapa inicial ela toma o lugar do texto da etapa, que
         diria a mesma coisa; nas outras etapas aparece ao lado. */}
     {inicial&&c.etapa==='inicial'
      ?<SeloAtendimentoInicial/>
      :<><span aria-hidden className={cn('size-2 shrink-0 rounded-full',etapaCor[c.etapa])}/><span className="truncate">{etapaLabel[c.etapa]}</span>{inicial&&<SeloAtendimentoInicial/>}</>}
     {etiqueta!=='sem'&&<span className={cn('ml-auto inline-flex h-4 shrink-0 items-center rounded-sm border px-1 font-semibold leading-none',etiqueta==='AC'?'border-info-border bg-info-soft text-info-soft-foreground':'border-success-border bg-success-soft text-success-soft-foreground')} title={etiquetasAcao[etiqueta]}>{etiqueta}</span>}
    </span>
   </span>
  </button>
 );
});
// Carregamento da lista: avatar + duas linhas no formato do item, para nada pular quando as conversas chegam.
const LARGURAS_ESQUELETO=['w-3/5','w-4/5','w-1/2','w-2/3','w-3/4','w-2/5','w-3/5','w-1/2'];
export function EsqueletoConversas({itens=8}:{itens?:number}){
 return (
  <div role="status" aria-busy="true" className="min-h-0 flex-1 overflow-hidden p-2">
   <span className="sr-only">Carregando conversas…</span>
   {Array.from({length:itens},(_,i)=>(
    <div key={i} aria-hidden="true" className="flex items-center gap-3 px-2.5 py-2">
     <span className="skeleton-brilho block size-10 shrink-0 rounded-full"/>
     <span className="min-w-0 flex-1 space-y-2">
      <span className="flex items-center gap-3"><span className={cn('skeleton-brilho block h-3.5',LARGURAS_ESQUELETO[i%LARGURAS_ESQUELETO.length])}/><span className="skeleton-brilho ml-auto block h-3 w-8"/></span>
      <span className="skeleton-brilho block h-3 w-11/12"/>
     </span>
    </div>
   ))}
  </div>
 );
}
