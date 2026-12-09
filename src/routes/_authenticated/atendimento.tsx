// Atendimento: lista de conversas | conversa | painel do cliente.
//
// Redesenho de 03/12/2026, a partir do layout de chat do Studio Admin (github.com/arhamkhnz/next-shadcn-admin-dashboard,
// MIT), adaptado e não copiado: lista com avatar, nome, prévia, hora e etiquetas, item aberto em `bg-muted` com contorno;
// cabeçalhos das três colunas na mesma faixa de 56px; compositor fixo embaixo. Mesma lógica, dados e ações de antes.
// Referências aplicadas (só padrão, sem código copiado):
// - Filtros ativos como etiquetas removíveis, com teclado: "Support Inbox" de terra vidhal no 21st.dev
//   (https://21st.dev/@infiniterraetincelle/components/support-inbox, MIT), sobre os filtros que já existiam no botão.
// - Esqueleto da lista (avatar + duas linhas): "hot-bullfrog-96" de Deri-Kurniawan no Uiverse
//   (https://uiverse.io/Deri-Kurniawan/hot-bullfrog-96, MIT), reescrito com `.skeleton-brilho` e os tokens do projeto.
import { ultimaMensagem, ordenarConversas, previaMensagem, ultimaRecebida } from '@/lib/atendimento/conversation-order';
import { aplicarNoCache, alterarNoCache, recarregarConversa, mudouMaterial, relerAprovacao } from '@/lib/atendimento/cache-casos';
import { registrarMedida } from '@/lib/atendimento/medicoes';
import { nomesConversasProjuris } from '@/lib/projuris-clientes.functions';
import { conferirCadastroProjuris } from '@/lib/projuris-conversa.functions';
import { textoConferenciaCadastro } from '@/lib/projuris/conferencia';
import { lerNomesWhatsApp } from '@/lib/atendimento/nomes-contatos.functions';
import { chaveNomeContato, nomeContatoExibido } from '@/lib/atendimento/nomes-contatos';
import { Handshake, Pencil, Trash2 } from 'lucide-react';
import { Kbd } from '@/components/ui/kbd';
import { consultarDadosMensagem } from '@/lib/atendimento/quick-reply-calendar.functions';
import { useCalendarQuickReply } from '@/hooks/use-calendar-quick-reply';
import { pastaCliente, tratoFeitoOficial, comDocumentosBase, avisoProducao, DOCUMENTOS_CONTRATO } from '@/lib/atendimento/trato-feito';
import { pastaDrivePendente } from '@/lib/atendimento/arquivos-drive';
import { lerBiblioteca } from '@/lib/atendimento/biblioteca/renderizar';
import { nomeVerificado } from '@/lib/atendimento/biblioteca/selecao';
import { createFileRoute, Link, useRouter } from '@tanstack/react-router';
import { memo, useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { enfileirarEnvio, reenviarMensagem, resolverPendentes, usePendentes, type ResultadoEnvioEquipe } from '@/lib/atendimento/fila-envio';
import { buscarNaConversa, comPendentes, pendentesResolvidos, type MensagemPendente } from '@/lib/atendimento/sincronizacao';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { consultaCasos, salvarCaso } from '@/lib/casos';
import { createClientCase } from '@/lib/clients.functions';
import { toast } from 'sonner';
import { ArrowLeft, Search, Paperclip, Send, Video, Sparkles, Loader2, Zap, ListChecks, ArrowRight, X, MoreHorizontal, ChevronDown, ShieldAlert, Settings2, ListFilter, MessageSquare, PanelRight, PanelRightClose, AlertTriangle, PauseCircle, Banknote, CheckCircle2, Check, Signpost, CalendarCheck } from 'lucide-react';
import { AlcaLargura } from '@/components/ui/resizable';
import { modoEfetivo } from '@/lib/atendimento/secretaria/modos';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { confirmar } from '@/components/confirmar';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select';
import { ScrollArea } from '@/components/ui/scroll-area';
import { cn } from '@/lib/utils';
import { PIPELINE, etapaLabel, type Conversa, type Etapa, type Mensagem } from '@/lib/mock-data';
import { n8n } from '@/services/integracoes';
import { AnaliseDocumento } from '@/components/analise-documento';
import { executar } from '@/lib/executar';
import { replyQueue, horaMensagem, needsReply, matchesConversation, nextStep, newMessage, unread, waitingMinutes, waitTone, programmed, defaultAutomations, formatarHorarioCliente, mensagemPermitida, statusDoEnvio, type AIMode } from '@/lib/atendimento';
import { atendimentoAI } from '@/lib/atendimento.functions';
import { lerConfigCanal, enviarAnexoCanal, enviarAudioEquipe, enviarMensagemEquipe } from '@/lib/atendimento/envio.functions';
import { urlAudioConversa } from '@/lib/atendimento/audio.functions';
import { guardarArquivoDeNovo } from '@/lib/atendimento/arquivo-recebido.functions';
import { BUCKET_AUDIO, caminhoAudioEquipe } from '@/lib/atendimento/audio';
import { GravadorAudio, type AudioGravado } from '@/components/office/gravador-audio';
import { SeletorEmoji } from '@/components/office/seletor-emoji';
import { controlarAnaConversa } from '@/lib/atendimento/ana-control.functions';
import { confirmarPagamentoFunil } from '@/lib/atendimento/funil-internacional.functions';
import { CanalAgente } from '@/components/office/canal-agente';
import { consultaAprovacao, useOffice } from '@/hooks/use-office';
import { Route as AuthRoute } from './route';
import { supabase } from '@/integrations/supabase/client';
import { AgendaRapida } from '@/components/office/agenda-rapida';
import { AttendanceActions, actionLabels, type AttendanceAction } from '@/components/office/attendance-actions';
import { Automations } from '@/components/office/automations';
import { AnneModoSelector, AnneSecretariaPainel } from '@/components/office/anne-secretaria';
import { AlertaMonitorParado, AlertaPausaIA } from '@/components/office/monitor-automacoes';
import { lerConfigSecretaria } from '@/lib/atendimento/secretaria/config';
import { ChecklistCorrection } from '@/components/office/checklist-correction';
import { PipelineSync } from '@/components/office/pipeline-sync';
import { saveFile, fileBase64, donoDoCaso } from '@/lib/office-store';
import { analisarAnexoSalvo } from '@/lib/documentos.functions';
import { criarPastaDrive, sincronizarDriveCaso } from '@/lib/drive.functions';
import { AttendanceAvisos } from '@/components/office/attendance-avisos';
import { EncaminhamentoAdvogado } from '@/components/office/encaminhamento-advogado';
import { encaminhamentoPendente } from '@/lib/atendimento/encaminhamento-advogado';
import { pendenteParaAdvogado } from '@/lib/atendimento/relatorio-fernando';
import { registrarAviso, resolverAviso } from '@/lib/atendimento/avisos-equipe';
import { mergeReplies, suggestedReplies, fillReply, pendingFields, searchReplies, upsertReply, removeReply, restoreDefault, emptySaved, type QuickReply, type SavedReplies } from '@/lib/respostas-prontas';
import { QuickReplyBar, QuickReplyPanel, QuickReplyEditor, SlashList, type SlashItem } from '@/components/office/quick-replies';
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover';
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator } from '@/components/ui/dropdown-menu';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Progress } from '@/components/ui/progress';
import { Hint, AttendanceMenu, AttendanceDetails, ProvedorDicas } from '@/components/office/attendance-presentation';
import { etiquetaConversa, etiquetasAcao, type EtiquetaAcao } from '@/lib/atendimento/intake-rules';
import { ROTULO_ATENDIMENTO_INICIAL, temAtendimentoInicial } from '@/lib/atendimento/contato-anne';
import { ChatMessages, ClienteAvatar } from '@/components/office/chat-messages';
import { ProcessReviews, VinculoPendente } from '@/components/office/process-reviews';
import { CentroAvisos } from '@/components/office/centro-avisos';
import type { ChipFiltro } from '@/components/office/shared';
import {apagarMensagemAgente,corrigirMensagemEquipe} from '@/lib/atendimento/apagar-mensagem.functions';
import {problemaTextoEdicao} from '@/lib/atendimento/apagar-mensagem';
export const Route=createFileRoute('/_authenticated/atendimento')({head:()=>({meta:[{title:'Atendimento — Manager ADV'},{name:'description',content:'Fila de respostas, consultas, documentos e atendimento CS Lawyers.'},{property:'og:title',content:'Atendimento — Manager ADV'},{property:'og:description',content:'Fila de respostas, consultas, documentos e atendimento CS Lawyers.'},{property:'og:type',content:'website'},{name:'twitter:card',content:'summary_large_image'}]}),
 // Links: /atendimento?conversa=<id> abre a conversa direto; /atendimento?fila=advogado abre a lista já filtrada na fila
 // do advogado (link único do relatório das 09h/16h, desde 30/11/2026).
 validateSearch:(s:Record<string,unknown>):{conversa?:string;fila?:'advogado'}=>({...(typeof s['conversa']==='string'&&s['conversa']?{conversa:s['conversa']}:{}),...(s['fila']==='advogado'?{fila:'advogado' as const}:{})}),component:Atendimento});
const etapaCor:Record<Etapa,string>={inicial:'bg-muted-foreground',documentos:'bg-primary',ativo:'bg-chart-5'};
// Rótulos das etiquetas de filtro ativo (os mesmos textos das opções do botão de filtros).
const ROTULO_ETAPA:Record<string,string>={inicial:'Inicial',documentos:'Documentos',ativo:'Ativos'};
// Valor do filtro de etiqueta para "Atendimento inicial" (não é etiqueta da ação AC/RT; pode coexistir com ela).
const FILTRO_INICIAL='atendimento_inicial';
// Centro de avisos: "Notícias processuais" aparece para sênior/admin mesmo sem pedido; só conta com pedido a revisar ou erro.
const contaComoAviso=(faixa:Element)=>faixa.getAttribute('aria-label')!=='Revisão de notícias processuais'||!!faixa.querySelector('button,[role="alert"]');
// Escolha do painel de detalhes (só preferência de tela; navegação privada ou armazenamento bloqueado não quebram nada).
const lerPreferencia=(chave:string)=>{try{return window.localStorage.getItem(chave);}catch{return null;}};
const guardarPreferencia=(chave:string,valor:string)=>{try{window.localStorage.setItem(chave,valor);}catch{/* sem armazenamento: vale só nesta sessão */}};
// Largura escolhida para a lista e o painel do cliente (alça de redimensionar); vazio = padrão do styles.css.
const LARGURAS={lista:{chave:'atendimento-largura-lista',variavel:'--lista-w'},painel:{chave:'atendimento-largura-painel',variavel:'--painel-w'}} as const;
const larguraGuardada=(chave:string)=>{const n=Number(lerPreferencia(chave));return Number.isFinite(n)&&n>0?n:null;};
// Celular: lista e conversa em telas separadas (mesma quebra do styles.css e do useIsMobile).
const noCelular=()=>typeof window!=='undefined'&&window.matchMedia('(max-width: 767px)').matches;
// Popover, menu, seleção ou janela abertos: o Esc é deles antes de fechar a conversa.
const SOBREPOSICAO_ABERTA='[role="dialog"],[role="alertdialog"],[role="menu"][data-state="open"],[role="listbox"][data-state="open"],[data-radix-popper-content-wrapper]';
// Etiqueta "Atendimento inicial" na linha da conversa (contato-anne.ts): mesmo desenho das etiquetas AC/RT.
function SeloAtendimentoInicial(){
 return <span className="inline-flex h-4 min-w-0 shrink items-center gap-1 rounded-sm border border-turquoise-200 bg-turquoise-50 px-1 font-semibold leading-none text-turquoise-700" title="Etiqueta Atendimento inicial"><CalendarCheck aria-hidden className="!size-3"/><span className="truncate">{ROTULO_ATENDIMENTO_INICIAL}</span></span>;
}
// Linha da lista memorizada: só redesenha quando a própria conversa muda (o cache preserva a referência das demais),
// quando é selecionada ou a cada minuto (cor do tempo de espera).
const ItemConversa=memo(function ItemConversa({c,nome,foto,selecionada,userId,trecho,onOpen}:{c:Conversa;nome:string;foto?:string|undefined;selecionada:boolean;userId:string;trecho?:string|undefined;minuto:number;onOpen:(c:Conversa)=>void}){
 const minutes=waitingMinutes(c);const tone=waitTone(minutes);const last=ultimaMensagem(c.mensagens);const time=horaMensagem(last??{});const naoLidas=unread(c);const aguarda=needsReply(c);const etiqueta=etiquetaConversa(c);const inicial=temAtendimentoInicial(c);
 return (
  <button
   type="button"
   data-conversa={c.id}
   aria-current={selecionada||undefined}
   onClick={()=>onOpen(c)}
   className={cn('flex w-full cursor-pointer items-center gap-3 rounded-xl p-2.5 text-left outline-none transition-[background-color,box-shadow] duration-300 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring [&_svg]:size-3.5 [&_svg]:shrink-0',selecionada?'bg-[var(--sx-tint)] shadow-[inset_3px_0_0_var(--sx-accent)]':'hover:bg-[var(--sx-canvas)]')}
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
function EsqueletoConversas({itens=8}:{itens?:number}){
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
// Lista carregada uma vez; o tempo real (useCasosRealtime, no layout) aplica só as conversas que mudam.
function Atendimento(){const {data,isLoading,error}=useQuery(consultaCasos);
 if(isLoading)return (
  <div className="attendance-workspace attendance-sem-conversa">
   <div className="attendance-list flex min-h-0 flex-col border-r bg-card">
    <div className="attendance-list-topo flex shrink-0 flex-col border-b">
     <div className="attendance-list-titulo flex h-14 shrink-0 items-center border-b px-4"><h1 className="text-lg font-medium leading-none tracking-[-0.015em]">Atendimento</h1></div>
     <div className="attendance-list-busca px-3 py-2.5"><div aria-hidden="true" className="skeleton-brilho h-9"/></div>
    </div>
    <EsqueletoConversas/>
   </div>
   <div aria-hidden="true" className="attendance-vazio bg-surface-subtle"/>
  </div>
 );
 if(error&&!data)return <div role="alert" className="m-6 rounded-lg border border-destructive-border bg-destructive-soft px-3 py-2.5 text-sm text-destructive-soft-foreground">Não foi possível carregar os casos.</div>;
 return <AtendimentoTela inicial={data??[]}/>;}
function AtendimentoTela({inicial}:{inicial:Conversa[]}){
 const {user}=AuthRoute.useRouteContext();const [canalOpen,setCanalOpen]=useState(false);const {data:roles=[]}=useQuery({queryKey:['attendance-roles',user.id],queryFn:async()=>{const r=await supabase.from('user_roles').select('role').eq('user_id',user.id);if(r.error)throw r.error;return r.data.map(r=>r.role);}});const canManage=roles.some(r=>r==='admin'||r==='advogada_senior');
 const lerNomes=useServerFn(nomesConversasProjuris);const {data:nomes={}}=useQuery({queryKey:['projuris-nomes-conversas',user.id],queryFn:()=>lerNomes(),staleTime:60000,refetchInterval:60000,retry:false});
 const lerAgenda=useServerFn(lerNomesWhatsApp);const {data:agenda}=useQuery({queryKey:['whatsapp-nomes',user.id],queryFn:()=>lerAgenda(),staleTime:60000,refetchInterval:60000});
 const nomeVisivel=(c:Conversa)=>nomeContatoExibido(c,agenda?.contatos[chaveNomeContato(c.telefone)],nomes[c.id]);
 const {conversa:conversaLink,fila:filaLink}=Route.useSearch();
 const [list,setList]=useState(inicial);const listRef=useRef(inicial);const [selId,setSelId]=useState(conversaLink??'');const [respFilter,setRespFilter]=useState(filaLink==='advogado'?'advogado':'todos');const [stageFilter,setStageFilter]=useState('todas');const [labelFilter,setLabelFilter]=useState('todas');const [search,setSearch]=useState('');const [limite,setLimite]=useState(50);const qc=useQueryClient();
 useEffect(()=>{setLimite(50);},[respFilter,stageFilter,labelFilter,search]);
 // Celular (abaixo de 768px): lista e conversa são telas separadas. Abrir uma conversa cria uma entrada no histórico
 // (?conversa=), então o voltar do aparelho e o botão Voltar do cabeçalho da conversa levam de volta à lista, na mesma
 // posição de rolagem. No computador e no tablet nada disso roda: lista e conversa continuam lado a lado.
 const navegar=Route.useNavigate();const roteador=useRouter();const empilhou=useRef(false);const selRef=useRef(selId);selRef.current=selId;
 const listaRolagem=useRef<HTMLDivElement>(null);const rolagemLista=useRef(0);
 const fecharConversa=useCallback(()=>{if(noCelular()&&empilhou.current){empilhou.current=false;roteador.history.back();return;}setSelId('');if(noCelular())void navegar({search:s=>(s.fila?{fila:s.fila}:{}),replace:true});},[navegar,roteador]);
 const fecharRef=useRef(fecharConversa);fecharRef.current=fecharConversa;
 // Links internos (?conversa=, ?fila=advogado) com a tela já aberta, como os da auditoria da fila do Fernando: antes só
 // mudavam a URL. Trocar de conversa remonta o painel e fecha o diálogo de onde o link veio.
 useEffect(()=>{if(conversaLink)setSelId(conversaLink);},[conversaLink]);
 // Voltar do aparelho no celular: a URL perde ?conversa= e a tela volta para a lista.
 const linkAntes=useRef(conversaLink);
 useEffect(()=>{if(linkAntes.current&&!conversaLink&&noCelular()){empilhou.current=false;setSelId('');}linkAntes.current=conversaLink;},[conversaLink]);
 useLayoutEffect(()=>{if(!selId&&noCelular()&&listaRolagem.current)listaRolagem.current.scrollTop=rolagemLista.current;},[selId]);
 useEffect(()=>{if(filaLink==='advogado')setRespFilter('advogado');},[filaLink]);
 useEffect(()=>{setList(inicial);listRef.current=inicial;},[inicial]);const selected=list.find(c=>c.id===selId);const queue=useMemo(()=>replyQueue(list),[list]);
 // Fila do advogado responsável: pendências aguardando ou em atendimento, da mais antiga para a mais recente.
 const filaAdvogado=useMemo(()=>list.map(c=>({c,e:pendenteParaAdvogado(c)})).filter(x=>!!x.e).sort((a,b)=>Date.parse(a.e?.criadoEm??'')-Date.parse(b.e?.criadoEm??'')).map(x=>x.c),[list]);
 const nomeAdvogado=useMemo(()=>{const c=filaAdvogado[0];return (c&&encaminhamentoPendente(c)?.responsavel)||'Advogado';},[filaAdvogado]);
 // Salvar aplica no cache só a conversa salva (antes: recarregava todas as conversas, o painel e as aprovações de todos os casos).
 const save=async(next:Conversa,baseline?:Conversa)=>{const previous=baseline??listRef.current.find(c=>c.id===next.id);if(!previous)return;const t0=performance.now();const salvo=await salvarCaso(previous,next);aplicarNoCache(qc,salvo);registrarMedida('salvar.conversa',performance.now()-t0);const cadastro=(['nome','cpf','telefone','email','etapa','etapaPipeline','contrato','consultaAgendada','retornoAgendado'] as const).some(k=>previous[k]!==next[k])||JSON.stringify(previous.documentos)!==JSON.stringify(next.documentos);await Promise.all([...(mudouMaterial(previous,next)?[relerAprovacao(qc,next.id)]:[]),...(cadastro?[qc.invalidateQueries({queryKey:['clients-directory']}),qc.invalidateQueries({queryKey:['dashboard']})]:[])]);};
 // Lida: aparece na hora (cache) e grava em segundo plano; abrir a conversa nunca espera o banco.
 const open=(c:Conversa)=>{if(noCelular()){const novo=!selRef.current;if(novo&&listaRolagem.current)rolagemLista.current=listaRolagem.current.scrollTop;void navegar({search:s=>({...s,conversa:c.id}),replace:!novo});if(novo)empilhou.current=true;}setSelId(c.id);if(unread(c)){const lido={...c,lidoAte:ultimaRecebida(c)};alterarNoCache(qc,c.id,x=>({...x,lidoAte:lido.lidoAte}));void save(lido,c).catch(()=>{void recarregarConversa(qc,c.id).catch(()=>{});toast.error('Não foi possível marcar a conversa como lida.');});}};
 // Busca adiada (digitar não trava a lista) e filtros calculados só quando algo muda; a lista já vem ordenada do cache.
 const busca=useDeferredValue(search);const [minuto,setMinuto]=useState(0);useEffect(()=>{const t=setInterval(()=>setMinuto(m=>m+1),60000);return()=>clearInterval(t);},[]);
 // Lista única, como no WhatsApp Business Web: todas as conversas pela última mensagem (a mais recente no topo; a
 // ordem vem do cache e é refeita a cada mensagem recebida/enviada). Etapa, etiqueta e responsável ficam no botão de
 // filtros; a fila do advogado continua existindo (relatórios 09h/16h) e aparece como filtro de responsável.
 const o=useOffice();const modoPadrao=o.state?.automations?.modoIA??defaultAutomations.modoIA;
 const filtrosAtivos=[stageFilter!=='todas',labelFilter!=='todas',respFilter!=='todos'].filter(Boolean).length;
 const limparFiltros=()=>{setStageFilter('todas');setLabelFilter('todas');setRespFilter('todos');};
 const {visible,trechos}=useMemo(()=>{const trechos=new Map<string,string>();const naFila=new Set(filaAdvogado.map(c=>c.id));const visible=list.filter(c=>{if(stageFilter!=='todas'&&c.etapa!==stageFilter)return false;if(labelFilter!=='todas'&&(labelFilter===FILTRO_INICIAL?!temAtendimentoInicial(c):etiquetaConversa(c)!==labelFilter))return false;if(respFilter==='advogado'&&!naFila.has(c.id))return false;if(respFilter==='anne'||respFilter==='equipe'){const anne=modoEfetivo(c,modoPadrao).modo==='automatico';if(anne!==(respFilter==='anne'))return false;}const r=buscarNaConversa(c,busca,nomeVisivel(c));if(r.trecho)trechos.set(c.id,r.trecho);return r.combina;});return {visible,trechos};},[list,filaAdvogado,respFilter,stageFilter,labelFilter,busca,agenda,nomes,modoPadrao]);
 const openRef=useRef(open);openRef.current=open;const abrir=useCallback((c:Conversa)=>openRef.current(c),[]);
 // Atalhos: Ctrl+K busca; Alt+↓/Alt+↑ próxima/anterior conversa da lista; Esc fecha a conversa só depois do resto:
 // popover, menu ou janela aberta fecham primeiro, a busca com texto é limpa primeiro e campo com texto não fecha nada.
 const buscaRef=useRef<HTMLInputElement>(null);const atalhos=useRef({visible,selId});atalhos.current={visible,selId};
 useEffect(()=>{const tecla=(e:KeyboardEvent)=>{const alvo=e.target as HTMLElement|null;const campo=!!alvo&&(alvo.tagName==='INPUT'||alvo.tagName==='TEXTAREA'||alvo.isContentEditable);if((e.ctrlKey||e.metaKey)&&!e.altKey&&e.key.toLowerCase()==='k'){e.preventDefault();buscaRef.current?.focus();buscaRef.current?.select();return;}if(e.altKey&&(e.key==='ArrowDown'||e.key==='ArrowUp')){const {visible:v,selId:s}=atalhos.current;if(!v.length)return;e.preventDefault();const i=v.findIndex(c=>c.id===s);const prox=v[e.key==='ArrowDown'?Math.min(v.length-1,i+1):Math.max(0,i<0?0:i-1)];if(prox){openRef.current(prox);requestAnimationFrame(()=>document.querySelector(`[data-conversa="${prox.id}"]`)?.scrollIntoView({block:'nearest'}));}return;}if(e.key==='Escape'&&!e.defaultPrevented&&atalhos.current.selId){const comTexto=campo&&!!(alvo?.isContentEditable?alvo.textContent?.trim():(alvo as HTMLInputElement|null)?.value);if(!comTexto&&!document.querySelector(SOBREPOSICAO_ABERTA))fecharRef.current();}};window.addEventListener('keydown',tecla);return()=>window.removeEventListener('keydown',tecla);},[]);
 const createCase=useServerFn(createClientCase);const [creating,setCreating]=useState(false);const phoneDigits=search.replace(/\D/g,'');const isPhone=phoneDigits.length>=10&&phoneDigits.length<=13&&!/[a-zA-Z]/.test(search);const phoneExists=list.some(c=>(c.telefone??'').replace(/\D/g,'').endsWith(phoneDigits.slice(-10)));
 const startChat=()=>{setCreating(true);void executar('Iniciar nova conversa',async()=>{try{const r=await createCase({data:{name:'Novo contato',cpf:'',rg:'',phone:search.trim(),email:'',address:'',caseTitle:'Atendimento iniciado pelo telefone',petitionNumber:'',stage:'inicial'}});await recarregarConversa(qc,r.id);setRespFilter('todos');setStageFilter('todas');setLabelFilter('todas');setSearch('');setSelId(r.id);}finally{setCreating(false);}});};
 // Larguras da lista e do painel do cliente: a alça aplica direto na grade (sem redesenhar a conversa a cada pixel) e
 // guarda a escolha ao soltar; sem escolha guardada valem os padrões do styles.css.
 const workspaceRef=useRef<HTMLDivElement>(null);const listaRef=useRef<HTMLElement>(null);
 // Teclado no celular: no iPhone o teclado cobre a página sem mudar 100svh. Na tela de toque a altura do Atendimento
 // segue a área visível (visualViewport) para o campo de resposta ficar logo acima do teclado; com zoom de pinça, não.
 useEffect(()=>{const vv=window.visualViewport;const el=workspaceRef.current;if(!vv||!el)return;const toque=window.matchMedia('(pointer: coarse)');const aplicar=()=>{if(toque.matches&&Math.abs(vv.scale-1)<0.01)el.style.setProperty('--altura-visivel',`${Math.round(vv.height)}px`);else el.style.removeProperty('--altura-visivel');};aplicar();vv.addEventListener('resize',aplicar);return()=>vv.removeEventListener('resize',aplicar);},[]);
 useLayoutEffect(()=>{const el=workspaceRef.current;if(!el)return;for(const l of Object.values(LARGURAS)){const n=larguraGuardada(l.chave);if(n)el.style.setProperty(l.variavel,`${n}px`);}},[]);
 const ajustarLargura=useCallback((qual:keyof typeof LARGURAS,px:number|null,final:boolean)=>{const el=workspaceRef.current;const l=LARGURAS[qual];if(el){if(px===null)el.style.removeProperty(l.variavel);else el.style.setProperty(l.variavel,`${px}px`);}if(final)guardarPreferencia(l.chave,px===null?'':String(px));},[]);
 const larguraLista=useCallback((px:number|null,final:boolean)=>ajustarLargura('lista',px,final),[ajustarLargura]);const larguraPainel=useCallback((px:number|null,final:boolean)=>ajustarLargura('painel',px,final),[ajustarLargura]);
 // Filtros ativos como etiquetas removíveis embaixo da busca: cada uma limpa só o próprio filtro (os filtros continuam
 // sendo os do botão de filtros; nada de abas nem de listas separadas).
 const rotuloResponsavel:Record<string,string>={anne:'Anne (automático)',equipe:'Equipe (híbrido ou humano)',advogado:`${nomeAdvogado} · aguardando retorno`};
 const chipsFiltro:ChipFiltro[]=[...(stageFilter!=='todas'?[{id:'etapa',rotulo:`Etapa: ${ROTULO_ETAPA[stageFilter]??stageFilter}`,limpar:()=>setStageFilter('todas')}]:[]),...(labelFilter!=='todas'?[{id:'etiqueta',rotulo:`Etiqueta: ${labelFilter===FILTRO_INICIAL?ROTULO_ATENDIMENTO_INICIAL:etiquetasAcao[labelFilter as EtiquetaAcao]??labelFilter}`,limpar:()=>setLabelFilter('todas')}]:[]),...(respFilter!=='todos'?[{id:'responsavel',rotulo:`Responsável: ${rotuloResponsavel[respFilter]??respFilter}`,limpar:()=>setRespFilter('todos')}]:[])];
 return (
  <ProvedorDicas>
   <div ref={workspaceRef} className={cn('attendance-workspace',!selected&&'attendance-sem-conversa')}>
    <aside ref={listaRef} id="atendimento-lista" aria-label="Lista de conversas" className="attendance-list relative flex min-h-0 flex-col border-r bg-card">
     <div className="attendance-list-topo flex shrink-0 flex-col border-b">
      {/* Faixa de 56px, na mesma altura do cabeçalho da conversa e das abas do painel do cliente. */}
      <div className="attendance-list-titulo flex h-14 shrink-0 items-center gap-1 border-b px-4">
       <h1 className="mr-auto text-lg font-medium leading-none tracking-[-0.015em]">Atendimento</h1>
       <Popover>
        <Hint label={filtrosAtivos?`Filtros: ${filtrosAtivos===1?'1 ativo':`${filtrosAtivos} ativos`}`:'Filtrar por etapa, etiqueta ou responsável'}>
         <PopoverTrigger asChild>
          <Button size="icon-sm" variant={filtrosAtivos?'secondary':'ghost'} className={cn('relative shrink-0',filtrosAtivos?'text-primary':'text-muted-foreground hover:text-foreground')} aria-label={filtrosAtivos?`Filtros (${filtrosAtivos} ativos)`:'Filtros'}>
           <ListFilter/>
           {filtrosAtivos>0&&<span aria-hidden className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-0.5 text-2xs font-semibold leading-none text-primary-foreground ring-2 ring-card">{filtrosAtivos}</span>}
          </Button>
         </PopoverTrigger>
        </Hint>
        <PopoverContent align="end" collisionPadding={12} className="w-72 space-y-3 p-3">
         <label className="block space-y-1 text-xs font-medium text-muted-foreground">Etapa
          <Select value={stageFilter} onValueChange={setStageFilter}>
           <SelectTrigger aria-label="Filtrar etapa" className="h-9 w-full text-sm font-normal text-foreground"><SelectValue/></SelectTrigger>
           <SelectContent><SelectItem value="todas">Todas as etapas</SelectItem><SelectItem value="inicial">Inicial</SelectItem><SelectItem value="documentos">Documentos</SelectItem><SelectItem value="ativo">Ativos</SelectItem></SelectContent>
          </Select>
         </label>
         <label className="block space-y-1 text-xs font-medium text-muted-foreground">Etiqueta
          <Select value={labelFilter} onValueChange={setLabelFilter}>
           <SelectTrigger aria-label="Filtrar etiqueta" className="h-9 w-full text-sm font-normal text-foreground"><SelectValue/></SelectTrigger>
           <SelectContent><SelectItem value="todas">Todas as etiquetas</SelectItem>{Object.entries(etiquetasAcao).map(([key,label])=><SelectItem key={key} value={key}>{label}</SelectItem>)}<SelectItem value={FILTRO_INICIAL}>{ROTULO_ATENDIMENTO_INICIAL}</SelectItem></SelectContent>
          </Select>
         </label>
         <label className="block space-y-1 text-xs font-medium text-muted-foreground">Responsável
          <Select value={respFilter} onValueChange={setRespFilter}>
           <SelectTrigger aria-label="Filtrar responsável" className="h-9 w-full text-sm font-normal text-foreground"><SelectValue/></SelectTrigger>
           <SelectContent><SelectItem value="todos">Todos os responsáveis</SelectItem><SelectItem value="anne">Anne (automático)</SelectItem><SelectItem value="equipe">Equipe (híbrido ou humano)</SelectItem><SelectItem value="advogado">{nomeAdvogado} · aguardando retorno ({filaAdvogado.length})</SelectItem></SelectContent>
          </Select>
         </label>
         {filtrosAtivos>0&&<Button size="sm" variant="outline" className="w-full" onClick={limparFiltros}>Limpar filtros</Button>}
        </PopoverContent>
       </Popover>
       {canManage&&<Hint label="Canal e Agente"><Button size="icon-sm" variant="ghost" className="shrink-0 text-muted-foreground hover:text-foreground" aria-label="Canal e Agente" onClick={()=>setCanalOpen(true)}><Settings2/></Button></Hint>}
      </div>
      <div className="attendance-list-busca min-w-0 px-3 py-2.5">
       <div className="relative">
        <Search aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"/>
        <Input ref={buscaRef} type="search" name="busca-conversas" autoComplete="off" aria-label="Buscar conversa ou mensagem" aria-keyshortcuts="Control+K" title="Buscar por nome, telefone, CPF ou trecho de mensagem (Ctrl+K)" className={cn('h-9 pl-8 text-sm md:text-sm [&::-webkit-search-cancel-button]:hidden',search?'pr-9':'pr-2 min-[1200px]:pr-16')} placeholder="Nome, telefone, CPF…" value={search} onChange={e=>setSearch(e.target.value)} onKeyDown={e=>{if(e.key==='Escape'&&search){e.preventDefault();setSearch('');}}}/>
        {search
         ?<Button size="icon" variant="ghost" className="absolute right-1 top-1/2 size-7 -translate-y-1/2 text-muted-foreground hover:text-foreground pointer-coarse:size-9" aria-label="Limpar busca" onClick={()=>{setSearch('');buscaRef.current?.focus();}}><X/></Button>
         :<span aria-hidden="true" className="pointer-events-none absolute right-2 top-1/2 hidden -translate-y-1/2 items-center gap-0.5 min-[1200px]:flex"><Kbd>Ctrl</Kbd><Kbd>K</Kbd></span>}
       </div>
      </div>
      {filtrosAtivos>0&&(
       <div role="group" aria-label="Filtros ativos" className="attendance-list-filtros flex flex-wrap items-center gap-1.5 px-3 pb-2.5">
        <span className="mr-0.5 text-2xs tabular-nums text-muted-foreground">{visible.length} {visible.length===1?'conversa':'conversas'}</span>
        {chipsFiltro.map(ch=>(
         <span key={ch.id} className="inline-flex h-7 min-w-0 max-w-full items-center gap-0.5 rounded-md border bg-card pl-2 pr-0.5 text-2xs font-medium">
          <span className="min-w-0 truncate">{ch.rotulo}</span>
          <button type="button" onClick={ch.limpar} aria-label={`Remover filtro ${ch.rotulo}`} className="grid size-6 shrink-0 cursor-pointer place-items-center rounded-sm text-muted-foreground outline-none transition-colors duration-[var(--motion-quick)] hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"><X aria-hidden className="size-3.5"/></button>
         </span>
        ))}
       </div>
      )}
     </div>
     {/* Alertas globais: sempre à vista, na largura da lista, acima das conversas. */}
     <div className="attendance-alertas shrink-0"><AlertaMonitorParado/><AlertaPausaIA/></div>
     <div ref={listaRolagem} className="min-h-0 flex-1 overflow-y-auto" onScroll={e=>{const el=e.currentTarget;if(el.scrollHeight-el.scrollTop-el.clientHeight<200)setLimite(n=>Math.min(n+50,visible.length));}}>
      {visible.length>0&&<div className="flex flex-col gap-0.5 p-2">{visible.slice(0,limite).map(c=><ItemConversa key={c.id} c={c} nome={nomeVisivel(c)} foto={agenda?.contatos[chaveNomeContato(c.telefone)]?.foto||undefined} selecionada={c.id===selId} userId={user.id} trecho={trechos.get(c.id)} minuto={minuto} onOpen={abrir}/>)}</div>}
      {!visible.length&&<p className="px-4 py-8 text-center text-sm text-muted-foreground">{busca.trim()?'Nenhuma conversa encontrada.':filtrosAtivos?'Nenhuma conversa com esses filtros.':'Nenhuma conversa ainda.'}</p>}
     </div>
     <AlcaLargura alvo={listaRef} lado="direita" min={232} max={440} onMudar={larguraLista} aria-label="Ajustar largura da lista de conversas" aria-controls="atendimento-lista" className="max-md:hidden"/>
    </aside>
    {selected
     ?<Chat key={selected.id} c={selected} nomeExibicao={nomeVisivel(selected)} conversas={list} save={save} onLarguraPainel={larguraPainel} onVoltar={fecharConversa} next={()=>{const next=queue.find(c=>c.id!==selected.id);if(next)open(next);else setSelId('');}}/>
     :<section aria-label="Nenhuma conversa selecionada" className="attendance-vazio flex min-h-0 flex-col items-center justify-center gap-3 bg-surface-subtle p-8 text-center">
       <span aria-hidden="true" className="flex size-12 items-center justify-center rounded-full border bg-card text-muted-foreground"><MessageSquare className="size-5"/></span>
       <p className="text-md font-medium text-foreground">Selecione uma conversa para começar</p>
       <p className="attendance-atalhos flex max-w-xl flex-wrap items-center justify-center gap-x-4 gap-y-2 text-2xs text-muted-foreground"><span><Kbd>Ctrl</Kbd> <Kbd>K</Kbd> buscar</span><span><Kbd>Alt</Kbd> <Kbd>↑</Kbd> <Kbd>↓</Kbd> conversa anterior ou próxima</span><span><Kbd>Esc</Kbd> fechar a conversa</span><span><Kbd>/</Kbd> mensagens prontas</span><span><Kbd>?</Kbd> todos os atalhos</span></p>
      </section>}
    <CanalAgente open={canalOpen} onOpenChange={setCanalOpen} conversas={list} podeGerenciar={canManage}/>
   </div>
  </ProvedorDicas>
 );
}
function Chat({c,nomeExibicao,conversas,save,next,onLarguraPainel,onVoltar}:{c:Conversa;nomeExibicao:string;conversas:Conversa[];save:(c:Conversa,baseline?:Conversa)=>Promise<void>;next:()=>void;onLarguraPainel:(px:number|null,final:boolean)=>void;/** Celular: volta para a lista de conversas. */onVoltar:()=>void}){
 const confirmarPagamento=useServerFn(confirmarPagamentoFunil);const controleAna=useServerFn(controlarAnaConversa);const controlar=async(estado:'ativa'|'humana'|'pausada')=>{await executar('Controle da Anne',async()=>{await controleAna({data:{conversaId:c.id,estado}});await recarregarConversa(qc,c.id);});};
 const apagar=useServerFn(apagarMensagemAgente);const [excluir,setExcluir]=useState<{m:Mensagem;paraTodos:boolean}|null>(null);const [apagando,setApagando]=useState(false);
 const o=useOffice();const {user}=AuthRoute.useRouteContext();const [text,setText]=useState('');const [action,setAction]=useState<AttendanceAction|null>(null);const [suggestion,setSuggestion]=useState(c.iaRetida??'');const [alerts,setAlerts]=useState<string[]>(c.iaRetida?['Tema proibido']:[]);const [busy,setBusy]=useState(false);const [summary,setSummary]=useState('');const [showQuick,setShowQuick]=useState(false);const [panelOpen,setPanelOpen]=useState(false);const [painelLargo,setPainelLargo]=useState(()=>lerPreferencia('atendimento-painel-detalhes')!=='oculto');const [narrow,setNarrow]=useState(false);const [panelTab,setPanelTab]=useState('cliente');const [automationsOpen,setAutomationsOpen]=useState(false);const [expandedSuggestion,setExpandedSuggestion]=useState(false);
 // Painel de detalhes: a partir de 1024px é a terceira coluna (mostrar/ocultar pelo cabeçalho, escolha guardada); abaixo
 // disso é uma gaveta que só abre sozinha se o usuário não a fechou da última vez. No celular ela nunca abre sozinha:
 // a conversa ocupa a tela e a gaveta abre pelo botão de detalhes do cabeçalho.
 useEffect(()=>{const media=window.matchMedia('(max-width: 1023px)');setPanelOpen(media.matches&&!noCelular()&&lerPreferencia('manager-adv-attendance-panel')!=='closed');const update=()=>setNarrow(media.matches);update();media.addEventListener('change',update);return()=>media.removeEventListener('change',update);},[]);
 const [quickIndex,setQuickIndex]=useState(0);const [showMore,setShowMore]=useState(false);const [checklistWarning,setChecklistWarning]=useState(false);const [statusConfirm,setStatusConfirm]=useState(false);const file=useRef<HTMLInputElement>(null);const ai=useServerFn(atendimentoAI);const analyze=useServerFn(analisarAnexoSalvo);const qc=useQueryClient();const lastAI=useRef('');const jobsBusy=useRef(false);const a=o.state?.automations??defaultAutomations;const mode=c.modoIA??a.modoIA;const secretariaOn=lerConfigSecretaria((o.state as {secretaria?:unknown}|undefined)?.secretaria).ativa;
 const {data:roles=[]}=useQuery({queryKey:['attendance-roles',user.id],queryFn:async()=>{const r=await supabase.from('user_roles').select('role').eq('user_id',user.id);if(r.error)throw r.error;return r.data.map(r=>r.role);}});const canEdit=roles.some(r=>r==='admin'||r==='advogada_senior');
 const readCanal=useServerFn(lerConfigCanal);const {data:canalData}=useQuery({queryKey:['canal-config'],queryFn:()=>readCanal()});const fonteAgente=canalData?.config.fonte_sugestoes==='agente';
 useEffect(()=>{setSuggestion(c.iaRetida??'');setAlerts(c.iaRetida?[c.agenteAna?.motivo||'Revisão humana']:[]);/* Só a resposta retida muda a sugestão: o motivo da Anne mudava a cada mensagem processada e apagava a sugestão pedida à mão. */},[c.iaRetida]);
 const latest=useRef(c);useEffect(()=>{latest.current=c;},[c]);
 const messagesViewport=useRef<HTMLDivElement>(null);const follow=useRef(true);const firstScroll=useRef(true);const readBusy=useRef(false);
 // Conversa exibida = servidor + mensagens da equipe ainda a caminho (sem duplicar quando o servidor grava).
 const pendentes=usePendentes(c.id);const exibida=useMemo(()=>comPendentes(c,pendentes),[c,pendentes]);
 useEffect(()=>{resolverPendentes(pendentesResolvidos(c,pendentes));},[c,pendentes]);
 const messageKey=`${exibida.mensagens.length}|${exibida.mensagens.at(-1)?.id??''}`;
 // Botão "ir para a última mensagem": longe = a pessoa subiu mais de 240px; novas = mensagens do cliente que chegaram
 // depois da última que estava na tela (só conta o que entra no fim; carregar mensagens antigas no topo não conta).
 const [longe,setLonge]=useState(false);const [novas,setNovas]=useState(0);const ultimaVista=useRef(exibida.mensagens.at(-1)?.id);
 // Só a chegada de mensagem (messageKey) dispara a contagem; reler a lista a cada render recontaria as mesmas.
 // eslint-disable-next-line react-hooks/exhaustive-deps
 useEffect(()=>{const lista=exibida.mensagens;const ultima=lista.at(-1)?.id;const anterior=ultimaVista.current;ultimaVista.current=ultima;if(!anterior||ultima===anterior)return;if(follow.current){setNovas(0);return;}const i=lista.findIndex(m=>m.id===anterior);if(i<0)return;const chegaram=lista.slice(i+1).filter(m=>m.de==='cliente').length;if(chegaram)setNovas(n=>n+chegaram);},[messageKey]);
 const markVisibleRead=async()=>{if(readBusy.current||document.visibilityState!=='visible'||!follow.current)return;const cur=latest.current;const seen=ultimaRecebida(cur);if(!seen||Date.parse(seen)<=Date.parse(cur.lidoAte??'1970-01-01'))return;readBusy.current=true;try{await save({...cur,lidoAte:seen},cur);}catch{/* Marcar como lida falhou: nada a avisar; tenta de novo na próxima mensagem. */}finally{readBusy.current=false;}};
 useEffect(()=>{const el=messagesViewport.current;if(!el)return;if(firstScroll.current||follow.current){el.scrollTop=el.scrollHeight;firstScroll.current=false;void markVisibleRead();}},[messageKey]);
 // Quem está no fim da conversa continua no fim quando a área muda de tamanho (aviso que aparece logo depois de abrir,
 // sugestão da IA, campo de texto que cresce, imagem que termina de carregar). Quem subiu para ler não é movido.
 useEffect(()=>{const el=messagesViewport.current;if(!el||typeof ResizeObserver==='undefined')return;const ro=new ResizeObserver(()=>{if(follow.current&&el.scrollHeight-el.scrollTop-el.clientHeight>1)el.scrollTop=el.scrollHeight;});ro.observe(el);if(el.firstElementChild)ro.observe(el.firstElementChild);return()=>ro.disconnect();},[]);

 const {data:meuNome}=useQuery({queryKey:['perfil-nome',user.id],queryFn:async()=>{const r=await supabase.from('profiles').select('nome').eq('id',user.id).maybeSingle();return r.data?.nome||user.email||'Atendente';}});
 // Envio otimista: a mensagem aparece na hora, o campo fica livre e a fila manda em ordem (uma chamada ao servidor,
 // que reserva, envia e grava o recibo). Nada de recarregar a conversa ou a lista depois.
 const enviarEquipe=useServerFn(enviarMensagemEquipe);
 const executarEnvio=async(p:MensagemPendente,conferido:boolean):Promise<ResultadoEnvioEquipe>=>{const t0=performance.now();const r=await enviarEquipe({data:{conversaId:p.conversaId,mensagemId:p.id,texto:p.texto,...(p.autor==='IA (automático)'?{automatico:true}:{}),...(conferido?{reenvioConferido:true}:{})}});registrarMedida(r.ok?'envio.ateRecibo':'envio.falha',performance.now()-t0);if(r.ok&&r.mensagem){const m=r.mensagem as Mensagem;alterarNoCache(qc,p.conversaId,x=>({...x,iaRetida:undefined,mensagens:x.mensagens.some(y=>y.id===m.id)?x.mensagens.map(y=>y.id===m.id?m:y):[...x.mensagens,m]}));}if(!r.ok)toast.error(r.erro);return r;};
 const execRef=useRef(executarEnvio);execRef.current=executarEnvio;
 // Mensagens de voz (07/12/2026): a tela toca por URL assinada curta pedida ao servidor (que confere o acesso) e envia
 // gravando primeiro no armazenamento privado do caso; o servidor confere o arquivo, reserva, envia pelas mesmas regras
 // do texto e grava o recibo. Falha depois da reserva fica na conversa ("Não enviada" com nova tentativa).
 const urlAudioFn=useServerFn(urlAudioConversa);const urlAudioRef=useRef(urlAudioFn);urlAudioRef.current=urlAudioFn;
 const obterUrlAudio=useCallback(async(m:Mensagem)=>(await urlAudioRef.current({data:{conversaId:c.id,mensagemId:m.id}})).url,[c.id]);
 /* Arquivo do cliente que não foi guardado: o servidor busca de novo no WhatsApp pelo id da mensagem (08/12/2026). */
 const guardarDeNovoFn=useServerFn(guardarArquivoDeNovo);const guardarDeNovoRef=useRef(guardarDeNovoFn);guardarDeNovoRef.current=guardarDeNovoFn;
 const guardarDeNovo=useCallback(async(m:Mensagem)=>{try{const r=await guardarDeNovoRef.current({data:{conversaId:c.id,mensagemId:m.id}});toast.success('Arquivo guardado: '+r.nome);}catch(e){toast.error(e instanceof Error?e.message:'Não foi possível guardar o arquivo. Tente de novo.');}await recarregarConversa(qc,c.id).catch(()=>undefined);},[c.id,qc]);
 const enviarAudioFn=useServerFn(enviarAudioEquipe);const [gravandoAudio,setGravandoAudio]=useState(false);
 const executarAudio=async(p:{id:string;path:string},conferido:boolean):Promise<boolean>=>{follow.current=true;const r=await enviarAudioFn({data:{conversaId:c.id,mensagemId:p.id,path:p.path,...(conferido?{reenvioConferido:true}:{})}}).catch((e:unknown)=>({ok:false as const,erro:e instanceof Error?e.message:'Sem resposta do servidor. O áudio pode ter saído; confira a conversa antes de reenviar.',ambiguo:true}));if(r.ok&&r.mensagem){const m=r.mensagem as Mensagem;alterarNoCache(qc,c.id,x=>({...x,iaRetida:undefined,mensagens:x.mensagens.some(y=>y.id===m.id)?x.mensagens.map(y=>y.id===m.id?m:y):[...x.mensagens,m]}));if(m.status==='simulada')toast.info('WhatsApp desligado: áudio registrado como simulado; nada saiu do sistema.');return true;}if(!r.ok)toast.error(r.erro);const atual=await recarregarConversa(qc,c.id).catch(()=>undefined);/* Reservado (enviado, com falha registrada ou incerto): já está na conversa e o gravador fecha. */return !!atual?.mensagens.some(m=>m.id===p.id);};
 const enviarAudioRef=useRef(executarAudio);enviarAudioRef.current=executarAudio;
 const enviarAudio=async(a:AudioGravado):Promise<boolean>=>{const path=caminhoAudioEquipe(await donoDoCaso(c.id,user.id),c.id);const up=await supabase.storage.from(BUCKET_AUDIO).upload(path,new Blob([a.bytes as BlobPart],{type:'audio/ogg'}),{upsert:false,contentType:'audio/ogg'}).catch(()=>({error:true}));if(up.error){toast.error('Não foi possível guardar o áudio no caso. Nada foi enviado; tente de novo.');return false;}return executarAudio({id:crypto.randomUUID(),path},false);};
 const send=(t:string,automatic=false)=>{if(!t.trim())return;if(!mensagemPermitida(t)){toast.error('Registre o link do contrato antes de enviar.');return;}const t0=performance.now();follow.current=true;enfileirarEnvio({conversaId:c.id,texto:t,autor:automatic?'IA (automático)':(meuNome||user.email||'Atendente')},(p,conf)=>execRef.current(p,conf));setText('');setSuggestion('');setAlerts([]);registrarMedida('envio.exibicaoLocal',performance.now()-t0);};
 const reenviar=useCallback(async(m:Mensagem)=>{const conferido=!!m.envio?.ambiguo;if(conferido&&!(await confirmar({titulo:'Reenviar a mensagem?',descricao:'O envio anterior pode ter chegado ao cliente. Confirme só se você conferiu a conversa no WhatsApp e a mensagem não chegou.',confirmar:'Conferi, reenviar'})))return;if(m.tipo==='audio'&&m.path){void enviarAudioRef.current({id:m.id,path:m.path},conferido);return;}reenviarMensagem({id:m.id,conversaId:c.id,texto:m.texto,autor:m.autor??'Atendente'},(p,conf)=>execRef.current(p,conf),conferido);},[c.id]);
 const aoApagar=useCallback((m:Mensagem,paraTodos:boolean)=>setExcluir({m,paraTodos}),[]);const aoEnviarAnexo=useCallback((m:Mensagem)=>setAnexoEnviar({m}),[]);
 // Editar mensagem da equipe (07/12/2026): o texto vai para o campo de resposta, a pessoa corrige e confirma numa
 // janela que diz o que acontece de fato (o UltraMsg não edita: a correção sai como mensagem nova e a original é
 // apagada para todos, só com a confirmação do WhatsApp). O rascunho que estava no campo volta ao sair da edição.
 const corrigir=useServerFn(corrigirMensagemEquipe);const [editando,setEditando]=useState<Mensagem|null>(null);const [confirmandoEdicao,setConfirmandoEdicao]=useState(false);const [corrigindo,setCorrigindo]=useState(false);const rascunhoAntes=useRef('');
 // O que a janela de confirmação mostra é exatamente o que vai ao servidor (e não muda enquanto ela fecha).
 const [pedidoEdicao,setPedidoEdicao]=useState<{original:Mensagem;corrigida:string}|null>(null);
 // Janela de apagar: mantém a última mensagem enquanto fecha (antes o título e o texto trocavam na animação).
 const ultimoExcluir=useRef(excluir);if(excluir)ultimoExcluir.current=excluir;const excluirVisivel=excluir??ultimoExcluir.current;
 const aoEditar=useCallback((m:Mensagem)=>{setEditando(atual=>{if(!atual)rascunhoAntes.current=textRef.current?.value??'';return m;});setText(m.texto);requestAnimationFrame(()=>{const el=textRef.current;if(!el)return;el.focus();el.setSelectionRange(el.value.length,el.value.length);});},[]);
 const sairDaEdicao=()=>{setEditando(null);setConfirmandoEdicao(false);setText(rascunhoAntes.current);rascunhoAntes.current='';requestAnimationFrame(()=>textRef.current?.focus());};
 const pedirEdicao=()=>{if(!editando)return;const problema=problemaTextoEdicao(editando.texto,text);if(problema){toast.warning(problema);textRef.current?.focus();return;}setPedidoEdicao({original:editando,corrigida:text.trim()});setConfirmandoEdicao(true);};
 const enviarCorrecao=async()=>{if(!pedidoEdicao||corrigindo)return;setCorrigindo(true);try{const r=await corrigir({data:{conversaId:c.id,mensagemId:pedidoEdicao.original.id,novaId:crypto.randomUUID(),texto:pedidoEdicao.corrigida}});follow.current=true;await recarregarConversa(qc,c.id).catch(()=>undefined);sairDaEdicao();if(!r.ok)toast.error(r.erro);else if(r.originalApagada)toast.success('Mensagem corrigida. O WhatsApp confirmou a exclusão da original.');else toast.warning(r.erro??'A correção foi enviada, mas a original não foi apagada.');}catch(e){/* Recusa antes de qualquer envio: nada mudou; a edição continua aberta. */setConfirmandoEdicao(false);toast.error(e instanceof Error?e.message:'Não foi possível editar a mensagem.');}finally{setCorrigindo(false);}};
 const suggest=async(auto=false)=>{setBusy(true);await executar('Sugerir resposta com IA',async()=>{const current=latest.current;const last=current.mensagens.at(-1);if(auto&&last)await save({...current,mensagens:current.mensagens.map(m=>m.id===last.id?{...m,iaProcessada:true}:m)});const r=await ai({data:{casoId:c.id,kind:'resposta'}});setSuggestion(r.texto);setAlerts(r.alertas);if(auto&&r.alertas.length){await save({...latest.current,iaRetida:r.texto});}else if(auto){await send(r.texto,true);}});setBusy(false);};
 useEffect(()=>{const m=c.mensagens.at(-1);if(!canalData||canalData.config.canal_ativo!=='desligado'||!o.state||mode==='Desligada'||!m?.dataHora||m.de!=='cliente'||m.iaProcessada||!needsReply(c)||lastAI.current===m.id)return;lastAI.current=m.id;void suggest(mode==='Automática');},[c.mensagens.at(-1)?.id,mode,!!o.state,canalData?.config.canal_ativo]);
 // Lembretes de contrato, faltantes e confirmação da consulta rodam no servidor (rotinas com segredo); o navegador não envia mais nada sozinho.
 const movement=(o.state?.casos[c.id]?.movements??[]).slice().sort((a,b)=>b.data.localeCompare(a.data))[0];const step=nextStep(c,movement?.texto);const alternarPainel=(abrir:boolean)=>{if(narrow){setPanelOpen(abrir);guardarPreferencia('manager-adv-attendance-panel',abrir?'open':'closed');}else{setPainelLargo(abrir);guardarPreferencia('atendimento-painel-detalhes',abrir?'visivel':'oculto');}};const detalhesVisiveis=narrow?panelOpen:painelLargo;const openProjuris=()=>{setPanelTab('projuris');alternarPainel(true);};
 // Mensagens prontas: biblioteca do usuário, sugestões da etapa e atalho "/".
 const textRef=useRef<HTMLTextAreaElement>(null);const [replyPanel,setReplyPanel]=useState(false);const [editing,setEditing]=useState<QuickReply|null>(null);const [editorOpen,setEditorOpen]=useState(false);const [slashClosed,setSlashClosed]=useState(false);
 const savedReplies:SavedReplies={...emptySaved,...o.state?.respostasProntas};const replies=mergeReplies(savedReplies);const suggested=suggestedReplies(c,replies);
 const saveReplies=(label:string,fn:(s:SavedReplies)=>SavedReplies)=>executar(label,()=>o.save(s=>({...s,respostasProntas:fn({...emptySaved,...s.respostasProntas})})),()=>setEditorOpen(false));
 const insertReply=(r:QuickReply)=>{const filled=fillReply(r.texto,c);const base=text.startsWith('/')?'':text.trimEnd();const next=base?`${base}\n${filled}`:filled;setText(next);setReplyPanel(false);setSlashClosed(false);requestAnimationFrame(()=>{const el=textRef.current;if(!el)return;el.focus();const field=/\{[^{}\n]{1,40}\}/.exec(next.slice(base.length));const start=field?base.length+field.index:next.length;el.setSelectionRange(start,field?start+field[0].length:next.length);});};
 const loadReplyCalendar=useServerFn(consultarDadosMensagem);
 const calendarReply=useCalendarQuickReply(atalho=>loadReplyCalendar({data:{casoId:c.id,atalho:atalho as 'consulta'|'reagendar'|'confirmar'|'lembreteconsulta'}}),insertReply,aviso=>toast.warning(aviso));
 const pickReply=(r:QuickReply)=>{setReplyPanel(false);setSlashClosed(true);void calendarReply.pick(r);};
 const actionReason=(k:AttendanceAction)=>busy?'Aguarde a ação atual':k==='retorno'&&c.etapa!=='ativo'?'Disponível para cliente ativo':undefined;
 const slashQuery=/^\/(\S*)$/.exec(text)?.[1];const slashOpen=slashQuery!==undefined&&!slashClosed&&!calendarReply.loading;
 const slashItems:SlashItem[]=slashOpen?[...searchReplies(replies,slashQuery).slice(0,6).map(r=>({kind:'reply' as const,key:r.atalho,title:r.titulo,detail:fillReply(r.texto,c)})),...(Object.keys(actionLabels) as AttendanceAction[]).filter(k=>slashQuery&&(k.startsWith(slashQuery.toLowerCase())||actionLabels[k].toLowerCase().includes(slashQuery.toLowerCase()))).slice(0,3).map(k=>({kind:'action' as const,key:k,title:actionLabels[k],detail:'Abre a ação com prévia antes de enviar',disabled:actionReason(k)}))]:[];
 const pickSlash=(it:SlashItem)=>{if(it.disabled)return;if(it.kind==='action'){setText('');setAction(it.key as AttendanceAction);return;}const r=replies.find(x=>x.atalho===it.key);if(r)pickReply(r);};
 const pending=pendingFields(text);
 const trySend=()=>{if(calendarReply.loading)return;if(pending.length){toast.warning(`Preencha ${pending.map(f=>`{${f}}`).join(', ')} antes de enviar.`);textRef.current?.focus();return;}/* Limite do envio (4.096): antes o servidor recusava e a tela dizia "sem resposta do servidor", sem fim. */if(text.trim().length>4096){toast.warning(`Mensagem longa demais para um envio (${text.trim().length.toLocaleString('pt-BR')} de 4.096 caracteres). Divida em duas.`);textRef.current?.focus();return;}void send(text);};
 const chooseQuick=(key:string,content:string)=>{if(key in actionLabels)setAction(key as AttendanceAction);else setText(content.replaceAll('{nome}',c.nome.split(' ')[0]??c.nome));setShowQuick(false);};
 const signed=async()=>{const now=new Date().toISOString();/* Base de cada salvamento = o objeto de que ele foi derivado: o envio do pedido de documentos marca no servidor que a equipe assumiu, e salvar com outra base devolvia o estado antigo da Anne. */const base=latest.current;let current={...base,contrato:'assinado' as const,etapa:'documentos' as const,etapaPipeline:Math.max(c.etapaPipeline,2)};await save(current,base);const salvo1=current;const done:string[]=[];const pendentes:string[]=[];if(a.criarPasta){try{const existia=!!current.pastaDrive;/* Sempre pelo servidor: confere se a pasta gravada não foi para a lixeira e copia os arquivos recebidos antes. */const drive=await criarPastaDriveFn({data:{casoId:c.id}});current={...current,pastaDrive:{id:drive.id,url:drive.url}};done.push(drive.recriada?'Pasta no Drive recriada (a anterior estava na lixeira)':existia?'Pasta no Drive (já existia)':'Pasta no Drive criada');if(drive.copiados)done.push(`${drive.copiados} arquivo${drive.copiados>1?'s':''} copiado${drive.copiados>1?'s':''} ao Drive`);if(drive.restantes)done.push(`${drive.restantes} arquivo${drive.restantes>1?'s':''} ainda a copiar (automático)`);}catch{if(current.pastaDrive)done.push('Pasta no Drive (já existia; cópia dos arquivos pendente, automática)');else{/* A19: a pasta fica pendente e o monitor de 5 min cria quando o Drive responder. */current={...current,driveSincronia:pastaDrivePendente(current.driveSincronia,now)};pendentes.push('pasta no Google Drive pendente: o sistema cria sozinho quando o Drive responder');}}}if(a.pedirDocumentos){const missing=current.documentos.filter(d=>!d.recebido).map(d=>d.nome);if(missing.length){const msg=`Olá, ${c.nome.split(' ')[0]}! Recebemos a assinatura. Envie os documentos pendentes:\n${missing.join('\n')}`;const enviado=await n8n.enviarMensagem({conversaId:c.id,texto:msg});current={...current,ultimoPedidoDocumentos:now,mensagens:[...current.mensagens,newMessage(msg,{status:statusDoEnvio(enviado),canal:enviado.canal,idExterno:'idExterno' in enviado?enviado.idExterno:undefined})]};done.push(enviado.simulado?'Pedido de documentos (simulado: canal desligado)':'Pedido de documentos enviado');}}await save({...current,timeline:[...current.timeline,{data:now,evento:`Contrato assinado · ${[...done,...pendentes].join(' · ')||'Sem automações ligadas'}`}]},salvo1);if(pendentes.length)toast.warning(`Contrato assinado. Pendente: ${pendentes.join('; ')}.`);else toast.success(`Contrato assinado${done.length?`: ${done.join(', ')}`:''}.`);setStatusConfirm(false);};
 const criarPastaDriveFn=useServerFn(criarPastaDrive);const conferirCadastroFn=useServerFn(conferirCadastroProjuris);const sincronizarDriveFn=useServerFn(sincronizarDriveCaso);const tratoFeito=()=>{setBusy(true);void executar('Trato feito',async()=>{const now=new Date().toISOString();const x=latest.current;/* Mensagem oficial 05 (biblioteca): sem nome do cadastro nada é criado nem enviado. */const oficial=tratoFeitoOficial(nomeVerificado(x),lerBiblioteca((o.state as {bibliotecaMensagens?:unknown}|undefined)?.bibliotecaMensagens));if(!oficial.ok)throw new Error(oficial.motivo==='variavel_ausente'?'Nome do cliente não está no cadastro: complete o nome antes do Trato feito (mensagem oficial 05).':'Mensagem oficial 05 indisponível; nada foi enviado.');const msg=oficial.texto;const pasta=pastaCliente(x);/* Pasta conferida no servidor (lixeira) e arquivos recebidos antes dela copiados para 1- Start. Drive fora do ar: com pasta já gravada, segue com ela; sem pasta, o Trato feito conclui e a pasta fica pendente para o monitor de 5 min criar (A19). */const pastaCriada=await criarPastaDriveFn({data:{casoId:x.id}}).catch(()=>x.pastaDrive?{...x.pastaDrive,copiados:0,restantes:0,recriada:false}:null);const drive=pastaCriada?{id:pastaCriada.id,url:pastaCriada.url}:undefined;/* A20: o servidor confere que é a mensagem oficial 05 e não marca "equipe assumiu": a Anne segue acusando os documentos. */const enviado=await n8n.enviarMensagem({conversaId:x.id,texto:msg,oficial:'T05'});const cur=latest.current;/* Contrato fica pendente: sem ZapSign configurado, a equipe gera no ProJuris, envia e registra o link (nada de link de demonstração). */await save({...cur,...(drive?{pastaDrive:drive}:{driveSincronia:pastaDrivePendente(cur.driveSincronia,now)}),etapa:'documentos',etapaPipeline:Math.max(cur.etapaPipeline,1),ultimoPedidoDocumentos:now,documentos:comDocumentosBase(cur.documentos),mensagens:[...cur.mensagens,newMessage(msg,{autor:'ANA',modeloOficial:{id:oficial.id,versao:oficial.versao},status:statusDoEnvio(enviado),canal:enviado.canal,idExterno:'idExterno' in enviado?enviado.idExterno:undefined})],timeline:[...cur.timeline,{data:now,evento:`Trato feito · pasta ${pasta} no Google Drive${drive?'':' pendente (o Drive não respondeu; o sistema cria sozinho)'} · documentos base pedidos${enviado.simulado?' (simulado: canal desligado)':''} · contrato pendente: gerar no ProJuris, enviar e registrar o link`}]});(drive?toast.success:toast.warning)(`Trato feito registrado e documentos base pedidos.${pastaCriada?.copiados?` ${pastaCriada.copiados} arquivo${pastaCriada.copiados>1?'s':''} copiado${pastaCriada.copiados>1?'s':''} ao Drive.`:''}${drive?'':' A pasta no Google Drive ficou pendente porque o Drive não respondeu: o sistema cria sozinho quando ele voltar.'} Contrato pendente: gere no ProJuris e use "Enviar contrato" com o link.`);/* A23 (D02 = só leitura): confere em segundo plano se o cliente já está no ProJuris pelo CPF; nada é gravado lá. Sem CPF ou sem papel, fica para o botão da aba ProJuris. */void conferirCadastroFn({data:{casoId:x.id}}).then(r=>{if(r.situacao==='ok')toast.info(textoConferenciaCadastro(r.conferencia));else if(r.situacao==='falha')toast.warning(`Conferência no ProJuris pelo CPF não concluída: ${r.motivo}`);}).catch(()=>undefined);}).finally(()=>setBusy(false));};
 const upload=async(f:File)=>{setBusy(true);await executar('Guardar anexo',async()=>{if(f.size>10*1024*1024)throw new Error('Envie um arquivo com até 10 MB.');if(!['application/pdf','image/jpeg','image/png','image/webp'].includes(f.type))throw new Error('Envie PDF, JPG, PNG ou WEBP.');const saved=await saveFile(user.id,c.id,f);/* Guardado, sem status: só vira "enviada" com o recibo do WhatsApp (prévia e confirmação abaixo). */const message=newMessage('',{arquivo:f.name,tipo:f.type.startsWith('image/')?'imagem':'documento',path:saved.path,salvoStart:true});await o.patch(c.id,{arquivos:[...(o.state?.casos[c.id]?.arquivos??[]),{id:message.id,nome:f.name,path:saved.path,hash:saved.hash,mime:f.type,bytes:f.size,revisado:false,contrato:false}]});let current={...latest.current,mensagens:[...latest.current.mensagens,message]};await save(current);/* Cópia ao Drive pelo servidor (pasta conferida, sem duplicar); falha fica escrita no anexo e o monitor tenta de novo. */if(latest.current.pastaDrive?.id){try{const r=await sincronizarDriveFn({data:{casoId:c.id}});if(r.falharam)toast.warning('Arquivo guardado; a cópia ao Google Drive falhou e será tentada de novo automaticamente.');await recarregarConversa(qc,c.id);}catch(e){toast.warning(e instanceof Error?e.message:'Arquivo guardado, mas a cópia ao Google Drive ficou pendente.');}}setAnexoEnviar({m:message,bytes:f.size});if(a.identificarDocumentos){/* Aprovação só deste caso, no momento do anexo (no máximo 1 min de idade, como a consulta antiga de todos os casos). */const aprovacao=await qc.fetchQuery({...consultaAprovacao(user.id,c.id),staleTime:60000}).catch(()=>undefined);if(aprovacao?.[c.id]?.checklist){setChecklistWarning(true);return;}const r=await analyze({data:{casoId:c.id,mensagemId:message.id}});await Promise.all([recarregarConversa(qc,c.id),...['office','material-approvals','clients-directory','dashboard'].map(key=>qc.invalidateQueries({queryKey:[key]}))]);if(!r.ok)throw new Error(r.erro);if(r.pendencia)toast.warning(r.pendencia);}});setBusy(false);};
 // Arrastar ou colar arquivo: mesmo fluxo do clipe (guarda o original, prévia e confirmação antes de enviar ao cliente).
 const [arrastando,setArrastando]=useState(false);const receberArquivos=(lista:FileList|File[]|null|undefined)=>{const arquivos=[...(lista??[])];const f=arquivos[0];if(!f)return false;if(arquivos.length>1)toast.info('Um arquivo por vez: guardando o primeiro.');if(busy){toast.warning('Aguarde a ação atual terminar.');return true;}void upload(f);return true;};
 const temArquivo=(e:React.DragEvent)=>[...e.dataTransfer.types].includes('Files');
 const [anexoEnviar,setAnexoEnviar]=useState<{m:Mensagem;bytes?:number}|null>(null);const [legendaAnexo,setLegendaAnexo]=useState('');const [reenvioConferido,setReenvioConferido]=useState(false);const enviarAnexoFn=useServerFn(enviarAnexoCanal);const canalReal=canalData?.config.canal_ativo==='ultramsg';
 // Anexo como está agora na conversa (não a cópia de quando o diálogo abriu): depois de uma falha, o "envio não
 // confirmado" e a caixa "Conferi" aparecem; antes a nova tentativa era recusada pelo servidor sem fim.
 const anexoAtual=anexoEnviar?(c.mensagens.find(x=>x.id===anexoEnviar.m.id)??anexoEnviar.m):undefined;
 const enviarAnexoAoCliente=()=>{const alvo=anexoEnviar;const reenvio=!!anexoAtual?.envioAnexo?.falhouEm;if(!alvo||!canalReal||(reenvio&&!reenvioConferido))return;setBusy(true);void executar('Enviar anexo ao cliente',async()=>{await enviarAnexoFn({data:{conversaId:c.id,mensagemId:alvo.m.id,...(legendaAnexo.trim()?{legenda:legendaAnexo.trim()}:{}),...(reenvio?{reenvioConferido:true}:{})}});await recarregarConversa(qc,c.id);setAnexoEnviar(null);setLegendaAnexo('');setReenvioConferido(false);toast.success('Anexo enviado ao cliente; recibo do WhatsApp registrado.');}).finally(()=>{setBusy(false);void recarregarConversa(qc,c.id).catch(()=>{});});};
 const primary:AttendanceAction[]=c.etapa==='inicial'?['horarios','contrato','cobranca']:c.etapa==='documentos'?['docs','faltantes','provas']:['retorno','provas','cobranca'];
 const updateCase=async(fn:(c:Conversa)=>Conversa)=>{await save(fn(latest.current));};
 const refreshSummary=()=>void executar('Resumir conversa',async()=>{const r=await ai({data:{casoId:c.id,kind:'resumo'}});setSummary(r.texto);});
 const details=<AttendanceDetails key={c.id+panelTab} c={c} nomeExibicao={nomeExibicao} update={updateCase} summary={summary} refreshSummary={refreshSummary} busy={busy} jobs={programmed(c,a)} updateContract={()=>setStatusConfirm(true)} initialTab={panelTab} work={o.state?.casos[c.id]??{}} loadingRecords={o.loading} recordsError={!!o.error} refreshRecords={async()=>{const results=await o.retry();if(results.some(r=>r.error))throw new Error('Não foi possível atualizar os registros.');}}/>;
 const painelRef=useRef<HTMLDivElement>(null);
 // Faixa "Status da Anne" (mesmo texto de antes): só aparece com erro, prioridade ou Anne pausada nesta conversa, por isso
 // é sempre um aviso crítico e fica à vista mesmo com o centro de avisos recolhido.
 const anne=c.agenteAna;const textoAnne=anne?`${anne.urgente?'Prioridade · ':''}${secretariaOn?(anne.erro||anne.proximoPasso||anne.motivo||'Anne'):anne.humano?'Atendimento humano ativo — Anne pausada':anne.pausa?'Anne pausada':anne.erro?anne.erro:anne.proximoPasso||anne.motivo||'Anne'}`:'';const anneErro=!!anne?.erro;const anneParada=!secretariaOn&&!!(anne?.humano||anne?.pausa);
 const etiqueta=etiquetaConversa(c);
 // Trato feito já registrado (ou contrato assinado): o botão, que ficaria só desabilitado, vira um indicador compacto.
 const tratoRegistrado=c.contrato==='assinado'||c.timeline.some(t=>t.evento.startsWith('Trato feito'));
 const fecharAnexo=()=>{setAnexoEnviar(null);setLegendaAnexo('');setReenvioConferido(false);};
 return (
  <div className={cn('attendance-conversation min-h-0 min-w-0',painelLargo&&!narrow&&'attendance-with-panel')}>
   <section
    aria-label="Conversa"
    className="attendance-chat relative flex min-h-0 min-w-0 flex-col bg-chat-bg"
    onDragOver={e=>{if(!temArquivo(e))return;e.preventDefault();if(!arrastando)setArrastando(true);}}
    onDragLeave={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node|null))setArrastando(false);}}
    onDrop={e=>{if(!temArquivo(e))return;e.preventDefault();setArrastando(false);receberArquivos(e.dataTransfer.files);}}
   >
    {arrastando&&<div aria-hidden="true" className="pointer-events-none absolute inset-2 z-20 flex items-center justify-center rounded-lg border-2 border-dashed border-primary bg-background/90 p-6 text-center text-sm font-medium">Solte para guardar o arquivo no caso (PDF, JPG, PNG ou WEBP, até 10 MB). Ele só vai ao cliente depois da prévia e da sua confirmação.</div>}
    {/* Cabeçalho da conversa (56px): contato e etapa do caso à esquerda; modo da Anne e ações à direita. */}
    <header className="attendance-chat-header flex h-14 shrink-0 items-center gap-2 border-b bg-card px-3">
     <Button size="icon-sm" variant="ghost" className="-ml-1 shrink-0 text-graphite-700 hover:text-foreground md:hidden" aria-label="Voltar para a lista de conversas" title="Voltar para a lista de conversas" onClick={onVoltar}><ArrowLeft/></Button>
     <ClienteAvatar nome={nomeExibicao} className="size-9 text-xs"/>
     <Popover>
      <PopoverTrigger asChild>
       <Button variant="ghost" className="h-auto min-w-0 flex-1 justify-start rounded-md px-1.5 py-1 text-left font-normal hover:bg-muted hover:text-foreground active:scale-100 [&_svg]:size-3.5">
        <span className="block min-w-0 flex-1">
         <span className="flex min-w-0 items-center gap-2">
          <span className="truncate text-md font-semibold leading-5 text-foreground" title={nomeExibicao}>{nomeExibicao}</span>
          {etiqueta!=='sem'&&<span title={etiquetasAcao[etiqueta]} className={cn('inline-flex h-4 shrink-0 items-center rounded-sm border px-1 text-2xs font-semibold leading-none',etiqueta==='AC'?'border-info-border bg-info-soft text-info-soft-foreground':'border-success-border bg-success-soft text-success-soft-foreground')}>{etiqueta}</span>}
         </span>
         <span className="flex items-center gap-1 text-2xs leading-4 text-muted-foreground"><span className="truncate">Etapa {c.etapaPipeline+1} de 10 · {PIPELINE[c.etapaPipeline]}</span><ChevronDown className="shrink-0"/></span>
         <Progress className="mt-0.5 h-0.5" value={(c.etapaPipeline+1)*10}/>
        </span>
       </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 max-w-[90vw] p-0">
       <p className="border-b px-3 py-2 text-xs font-semibold">Etapas do atendimento</p>
       <PipelineSync caseId={c.id} stage={c.etapaPipeline} syncs={c.syncs} compact onSync={async(i,s)=>{const syncs=[...c.syncs];syncs[i]=s;await save({...c,syncs});}} onLancar={async(i,etapa)=>{const cur=latest.current;const agora=new Date();const syncs=[...cur.syncs];syncs[i]='pendente';await save(registrarAviso({...cur,syncs,timeline:[...cur.timeline,{data:agora.toISOString(),evento:`Etapa concluída registrada no Manager ADV: ${etapa}`}]},{id:`projuris-etapa:${i}`,tipo:'projuris',criadoEm:agora.toISOString(),texto:`Lançar no ProJuris: etapa "${etapa}" concluída em ${agora.toLocaleDateString('pt-BR',{timeZone:'America/Sao_Paulo'})}. A escrita automática no ProJuris depende de operação autorizada pela Dra.`},false));toast.success('Etapa registrada. Item "Lançar no ProJuris" criado para a equipe.');}}/>
      </PopoverContent>
     </Popover>
     <div className="attendance-chat-tools flex shrink-0 items-center gap-1">
      {secretariaOn
       ?<AnneModoSelector c={c} modoPadrao={a.modoIA} disabled={busy} onAlterado={()=>void recarregarConversa(qc,c.id)}/>
       :<DropdownMenu>
         <Hint label={`Modo da IA: ${mode}`}>
          <DropdownMenuTrigger asChild><Button size="icon-sm" variant="ghost" className="text-graphite-700 hover:text-foreground" aria-label="Modo da IA">{mode==='Automática'?<Zap/>:<Sparkles className={mode==='Desligada'?'text-muted-foreground':'text-primary'}/>}</Button></DropdownMenuTrigger>
         </Hint>
         <DropdownMenuContent align="end">{['Desligada','Sugerir','Automática'].map(m=><DropdownMenuItem key={m} onSelect={()=>void executar('Salvar modo da IA',()=>save({...c,modoIA:m as AIMode}))}>{m}{mode===m&&<Check aria-label="Selecionado" className="ml-auto text-primary"/>}</DropdownMenuItem>)}</DropdownMenuContent>
        </DropdownMenu>}
      <Hint label="Iniciar videochamada"><Button size="icon-sm" variant="ghost" className="text-graphite-700 hover:text-foreground" aria-label="Iniciar videochamada" disabled={busy} onClick={()=>setAction('video')}><Video/></Button></Hint>
      <DropdownMenu>
       <Hint label="Mais opções">
        <DropdownMenuTrigger asChild><Button size="icon-sm" variant="ghost" className="text-graphite-700 hover:text-foreground" aria-label="Mais opções do atendimento"><MoreHorizontal/></Button></DropdownMenuTrigger>
       </Hint>
       <DropdownMenuContent align="end">
        {!secretariaOn&&<><DropdownMenuItem onSelect={()=>void controlar('humana')}>Assumir atendimento</DropdownMenuItem><DropdownMenuItem onSelect={()=>void controlar('pausada')}>Pausar Anne</DropdownMenuItem><DropdownMenuItem onSelect={()=>void controlar('ativa')}>Reativar Anne</DropdownMenuItem><DropdownMenuSeparator/></>}
        <DropdownMenuItem onSelect={()=>setAutomationsOpen(true)}>Automações do Atendimento</DropdownMenuItem>
        <DropdownMenuItem onSelect={openProjuris}>Ver dados no ProJuris</DropdownMenuItem>
       </DropdownMenuContent>
      </DropdownMenu>
      <span aria-hidden="true" className="mx-1 h-5 w-px shrink-0 bg-border"/>
      {tratoRegistrado
       ?<Hint label={c.contrato==='assinado'?'Trato feito: contrato já assinado':'Trato feito já registrado'}><span role="img" aria-label={c.contrato==='assinado'?'Trato feito: contrato já assinado':'Trato feito já registrado'} className="inline-flex size-8 shrink-0 items-center justify-center rounded-md text-success"><Handshake aria-hidden="true" className="size-4"/></span></Hint>
       :<Hint label="Trato feito: cliente aprovou iniciar o processo"><Button size="sm" className="attendance-acao-rotulada" disabled={busy} onClick={tratoFeito}><Handshake/><span className="attendance-rotulo">Trato feito</span></Button></Hint>}
      <Hint label="Próxima: abrir a próxima conversa que aguarda resposta"><Button size="sm" variant="outline" className="attendance-acao-rotulada" onClick={next}><span className="attendance-rotulo">Próxima</span><ArrowRight/></Button></Hint>
      <Hint label={detalhesVisiveis?'Ocultar detalhes do cliente':'Mostrar detalhes do cliente'}><Button size="icon-sm" variant="ghost" className={cn('text-graphite-700 hover:text-foreground',detalhesVisiveis&&'bg-muted text-foreground')} aria-label={detalhesVisiveis?'Ocultar detalhes do cliente':'Mostrar detalhes do cliente'} aria-expanded={detalhesVisiveis} aria-controls={detalhesVisiveis&&!narrow?'atendimento-painel-cliente':undefined} onClick={()=>alternarPainel(!detalhesVisiveis)}>{detalhesVisiveis?<PanelRightClose/>:<PanelRight/>}</Button></Hint>
     </div>
    </header>
    {!(step.action==='ia'&&suggestion)&&(
     <section aria-label="Próximo passo" className="flex min-h-11 shrink-0 items-center justify-between gap-3 border-b bg-card px-3 py-1.5">
      <Hint label={step.reason}>
       <p className={cn('flex min-w-0 items-center gap-2 text-xs',step.action?'text-foreground':'text-muted-foreground')}>
        <span className="inline-flex shrink-0 items-center gap-1.5 text-2xs font-semibold text-info-soft-foreground"><Signpost aria-hidden="true" className="size-4 text-primary"/>Próximo passo</span>
        <span className="min-w-0 truncate"><span className="font-medium">{step.title}</span>{step.reason&&<span className="text-muted-foreground"> · {step.reason}</span>}</span>
       </p>
      </Hint>
      {step.action==='producao'
       ?<Button asChild size="sm" className="shrink-0"><Link to="/producao" search={{caseId:c.id}}>Abrir Produção<ArrowRight/></Link></Button>
       :step.action&&<Button size="sm" className="shrink-0" disabled={busy} onClick={()=>{if(step.action==='projuris')openProjuris();else if(step.action==='ia')void suggest();else if(step.action==='revisar'){setText(c.iaRetida??'');setSuggestion(c.iaRetida??'');}else setAction(step.action as AttendanceAction);}}>{step.action==='faltantes'?`Pedir ${c.documentos.filter(d=>!d.recebido).length} documentos`:step.action==='revisar'?'Revisar sugestão':step.title}</Button>}
     </section>
    )}
    <CentroAvisos conta={contaComoAviso}>
     {c.agenteAna&&(secretariaOn?(c.agenteAna.urgente||c.agenteAna.erro):(c.agenteAna.humano||c.agenteAna.pausa||c.agenteAna.urgente||c.agenteAna.erro))&&(
      <section aria-label="Status da Anne" data-critico="" data-tom={anneErro?'erro':'alerta'} data-resumo={textoAnne} className={cn('flex min-h-10 shrink-0 items-center gap-2 border-t px-3 py-1 text-xs',anneErro?'border-destructive-border bg-destructive-soft text-destructive-soft-foreground':'border-pending-border bg-pending text-pending-foreground')}>
       {anneParada?<PauseCircle aria-hidden="true" className="size-4 shrink-0"/>:<AlertTriangle aria-hidden="true" className={cn('size-4 shrink-0',anneErro?'text-destructive':'text-warning-700')}/>}
       <p className="min-w-0 flex-1 truncate font-medium" title={textoAnne}>{textoAnne}</p>
       {!secretariaOn&&c.agenteAna.humano&&!c.agenteAna.pausa&&<Button size="sm" variant="outline" className="shrink-0" onClick={()=>void controlar('ativa')}>Retomar Anne</Button>}
      </section>
     )}
     <EncaminhamentoAdvogado c={c}/>
     <AttendanceAvisos c={c} busy={busy} onUseText={t=>{setText(t);requestAnimationFrame(()=>textRef.current?.focus());}} onResolve={id=>void executar('Resolver aviso',()=>save(resolverAviso(latest.current,id,meuNome||user.email||'Equipe')))}/>
     {secretariaOn&&<AnneSecretariaPainel c={c} modoPadrao={a.modoIA} disabled={busy} onAlterado={()=>void recarregarConversa(qc,c.id)}/>}
     {c.funilInternacional&&c.funilInternacional.etapa!=='pago'&&(
      <section aria-label="Consulta internacional paga" data-tom={c.funilInternacional.etapa==='conferencia'?'alerta':'info'} data-resumo={`Consulta internacional paga · ${c.funilInternacional.etapa==='conferencia'?'comprovante recebido, conferir pagamento':'aguardando pagamento'}`} className="flex min-h-10 shrink-0 items-center gap-2 border-t bg-card px-3 py-1 text-xs">
       <Banknote aria-hidden="true" className={cn('size-4 shrink-0',c.funilInternacional.etapa==='conferencia'?'text-warning-600':'text-primary')}/>
       <p className="aviso-texto min-w-0 flex-1">Consulta internacional paga · {c.funilInternacional.etapa==='conferencia'?'comprovante recebido, conferir pagamento':'aguardando pagamento'}</p>
       <Button size="sm" disabled={busy} onClick={async()=>{if(!(await confirmar({titulo:'Confirmar que o pagamento foi recebido?',descricao:'A Anne enviará a confirmação junto com os horários disponíveis.',confirmar:'Pagamento recebido'})))return;setBusy(true);void executar('PIX Confirmado',async()=>{await confirmarPagamento({data:{conversaId:c.id}});toast.success('Pagamento confirmado; horários enviados ao cliente.');}).finally(()=>setBusy(false));}}>PIX Confirmado</Button>
      </section>
     )}
     {avisoProducao(c)&&(
      <section aria-label="Pronto para Produção" data-tom="info" data-resumo={avisoProducao(c)||'Pronto para Produção'} className="flex min-h-10 shrink-0 items-center gap-2 border-t bg-card px-3 py-1 text-xs">
       <CheckCircle2 aria-hidden="true" className="size-4 shrink-0 text-primary"/>
       <p className="min-w-0 flex-1">{avisoProducao(c)} <span className="text-muted-foreground">(aviso registrado aqui; WhatsApp da Dra. ainda não conectado)</span></p>
       <Button asChild size="sm" variant="outline" className="shrink-0"><Link to="/producao" search={{caseId:c.id}}>Produção</Link></Button>
      </section>
     )}
     <VinculoPendente conversaId={c.id} vinculo={c.agenteAna?.vinculoProjuris}/>
     <ProcessReviews conversaId={c.id}/>
    </CentroAvisos>
    <Dialog open={!!anexoEnviar} onOpenChange={v=>{if(!v&&!busy)fecharAnexo();}}>
     <DialogContent>
      <DialogHeader><DialogTitle>Enviar anexo ao cliente?</DialogTitle></DialogHeader>
      <p className="text-sm text-muted-foreground">O arquivo já está guardado no caso{c.pastaDrive?' e na pasta do Google Drive':''}. Ele só chega ao cliente se você confirmar o envio.</p>
      <section className="rounded-lg border bg-surface-subtle p-3 text-sm">
       <h3 className="mb-1 text-2xs font-semibold text-muted-foreground">Prévia</h3>
       <p className="break-all font-medium">{anexoEnviar?.m.arquivo}</p>
       {anexoEnviar?.bytes?<p className="text-xs text-muted-foreground">{(anexoEnviar.bytes/1024/1024).toFixed(1).replace('.',',')} MB</p>:null}
       {legendaAnexo.trim()&&<p className="mt-1 whitespace-pre-wrap">{legendaAnexo.trim()}</p>}
      </section>
      <label className="block text-sm font-medium">Legenda (opcional)<Textarea aria-label="Legenda do anexo" maxLength={1024} value={legendaAnexo} onChange={e=>setLegendaAnexo(e.target.value)} className="mt-1.5 min-h-16 font-normal"/></label>
      {anexoAtual?.envioAnexo?.falhouEm&&(
       <div className="space-y-1.5 rounded-lg border border-pending-border bg-pending px-3 py-2 text-xs text-pending-foreground">
        <p>O envio anterior não foi confirmado pelo WhatsApp e o arquivo pode ter chegado ao cliente.</p>
        <label className="flex items-start gap-2"><input type="checkbox" className="mt-0.5 size-4 accent-primary" checked={reenvioConferido} onChange={e=>setReenvioConferido(e.target.checked)}/>Conferi a conversa no WhatsApp do cliente e o arquivo não chegou.</label>
       </div>
      )}
      {!canalReal&&<p className="rounded-lg border border-pending-border bg-pending px-3 py-2 text-xs text-pending-foreground">WhatsApp não está ativo: o anexo fica só guardado (não enviado ao cliente).</p>}
      <DialogFooter>
       <Button variant="outline" disabled={busy} onClick={fecharAnexo}>Só guardar</Button>
       <Button disabled={busy||!canalReal||(!!anexoAtual?.envioAnexo?.falhouEm&&!reenvioConferido)} title={!canalReal?'WhatsApp não está ativo':anexoAtual?.envioAnexo?.falhouEm&&!reenvioConferido?'Confirme que conferiu a conversa do cliente':undefined} onClick={enviarAnexoAoCliente}>{busy?<Loader2 className="animate-spin"/>:<Send/>}Enviar ao cliente</Button>
      </DialogFooter>
     </DialogContent>
    </Dialog>
    <div className="relative flex min-h-0 flex-1 flex-col">
     <div ref={messagesViewport} onScroll={()=>{const el=messagesViewport.current;if(!el)return;const dist=el.scrollHeight-el.scrollTop-el.clientHeight;follow.current=dist<48;setLonge(dist>240);if(follow.current){setNovas(0);void markVisibleRead();}}} aria-label="Mensagens da conversa" className="attendance-messages min-h-0 flex-1 overflow-y-auto px-3 py-3 sm:px-[4%]">
      <ChatMessages c={exibida} arquivos={o.state?.casos[c.id]?.arquivos} userId={user.id} canDeleteForEveryone={canEdit} onDelete={aoApagar} onEdit={aoEditar} onEnviarAnexo={aoEnviarAnexo} onReenviar={reenviar} obterUrlAudio={obterUrlAudio} onGuardarDeNovo={guardarDeNovo} mostrarOrigem={secretariaOn}/>
     </div>
     {/* Ir para a última mensagem (como no WhatsApp Web): aparece ao subir na conversa e conta as mensagens do cliente que chegaram nesse meio-tempo. */}
     {(longe||novas>0)&&<button type="button" onClick={()=>{const el=messagesViewport.current;if(!el)return;el.scrollTo({top:el.scrollHeight,behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});}} aria-label={novas>0?`Ir para ${novas===1?'a mensagem nova':`as ${novas} mensagens novas`}`:'Ir para a última mensagem'} title="Ir para a última mensagem" className="entrada-suave absolute bottom-3 right-4 z-10 grid size-10 cursor-pointer place-items-center rounded-full border bg-card text-graphite-700 shadow-md transition-colors duration-[var(--motion-quick)] hover:bg-surface-subtle hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><ChevronDown aria-hidden className="size-5"/>{novas>0&&<span aria-hidden className="absolute -right-1 -top-1.5 grid h-5 min-w-5 place-items-center rounded-full bg-primary px-1 text-2xs font-semibold tabular-nums text-primary-foreground">{novas>99?'99+':novas}</span>}</button>}
    </div>
    <Dialog open={!!excluir} onOpenChange={v=>{if(!v&&!apagando)setExcluir(null);}}>
     <DialogContent>
      <DialogHeader><DialogTitle>{excluirVisivel?.paraTodos?'Apagar para todos?':'Apagar para mim?'}</DialogTitle></DialogHeader>
      <p className="text-sm text-muted-foreground">{excluirVisivel?.paraTodos?'A exclusão será solicitada ao WhatsApp e pode ser recusada. Não cancela agendamentos nem impede que o cliente já tenha lido a mensagem.':'A mensagem desaparecerá apenas desta conta no Atendimento. Ela continuará no WhatsApp do cliente.'}</p>
      <p className="max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-lg border bg-surface-subtle p-3 text-sm">{excluirVisivel?.m.texto||excluirVisivel?.m.arquivo||'Mensagem sem texto'}</p>
      <DialogFooter>
       <Button variant="outline" disabled={apagando} onClick={()=>setExcluir(null)}>Cancelar</Button>
       <Button variant="destructive" disabled={apagando} onClick={async()=>{if(!excluir)return;setApagando(true);try{await apagar({data:{conversaId:c.id,mensagemId:excluir.m.id,paraTodos:excluir.paraTodos}});await recarregarConversa(qc,c.id);setExcluir(null);toast.success(excluir.paraTodos?'Exclusão confirmada pelo WhatsApp.':'Mensagem apagada para esta conta.');}catch(e){toast.error(e instanceof Error?e.message:'Não foi possível apagar a mensagem.');}finally{setApagando(false);}}}>{apagando?<Loader2 className="animate-spin"/>:<Trash2/>}Apagar</Button>
      </DialogFooter>
     </DialogContent>
    </Dialog>
    <Dialog open={confirmandoEdicao} onOpenChange={v=>{if(!v&&!corrigindo)setConfirmandoEdicao(false);}}>
     <DialogContent>
      <DialogHeader><DialogTitle>Editar mensagem?</DialogTitle></DialogHeader>
      <p className="text-sm text-muted-foreground">O UltraMsg não permite editar uma mensagem já enviada. Ao confirmar, o texto corrigido é enviado como mensagem nova e a original é apagada para todos. O cliente vê "Mensagem apagada" no lugar da original e pode já ter lido a primeira versão.</p>
      <div className="grid gap-2 text-sm">
       <div><p className="mb-1 text-xs font-medium text-muted-foreground">Original</p><p className="max-h-28 overflow-auto whitespace-pre-wrap break-words rounded-lg border bg-surface-subtle p-3 text-muted-foreground">{pedidoEdicao?.original.texto}</p></div>
       <div><p className="mb-1 text-xs font-medium text-muted-foreground">Corrigida</p><p className="max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-lg border p-3">{pedidoEdicao?.corrigida}</p></div>
      </div>
      <DialogFooter>
       <Button variant="outline" disabled={corrigindo} onClick={()=>setConfirmandoEdicao(false)}>Voltar</Button>
       <Button disabled={corrigindo} onClick={()=>void enviarCorrecao()}>{corrigindo?<Loader2 className="animate-spin"/>:<Check/>}Enviar correção e apagar a original</Button>
      </DialogFooter>
     </DialogContent>
    </Dialog>
    {/* Compositor fixo embaixo: rascunho da IA, sugestões, campos a preencher e a linha de ferramentas + campo + enviar. */}
    <footer className="shrink-0 border-t bg-card">
     {editando&&<section aria-label="Editando mensagem" className="entrada-suave flex items-start gap-2 border-b border-l-4 border-l-primary bg-surface-subtle px-3 py-2">
      <Pencil aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-primary"/>
      <div className="min-w-0 flex-1"><p className="text-xs font-semibold text-foreground">Editando mensagem</p><p className="truncate text-xs text-muted-foreground" title={editando.texto}>{editando.texto}</p></div>
      <Button size="icon" variant="ghost" className="size-7 text-muted-foreground hover:text-foreground" aria-label="Cancelar edição" disabled={corrigindo} onClick={sairDaEdicao}><X/></Button>
     </section>}
     {calendarReply.loading&&<p role="status" className="flex items-center gap-2 px-3 pt-2 text-xs text-muted-foreground"><Loader2 className="size-4 animate-spin"/>Consultando Google Calendar…</p>}
     {suggestion&&(
      <section aria-label="Rascunho da IA" className="entrada-suave border-b border-info-border bg-info-soft px-3 py-2">
       <div className="flex items-center gap-2">
        <Sparkles aria-hidden="true" className="size-4 shrink-0 text-primary"/>
        <h3 className="min-w-0 flex-1 text-2xs font-semibold text-info-soft-foreground">Sugestão da IA · revise antes de enviar</h3>
        <Button size="icon" variant="ghost" className="size-7 text-muted-foreground hover:text-foreground" aria-label="Descartar sugestão" onClick={()=>setSuggestion('')}><X/></Button>
       </div>
       <p className={cn('mt-0.5 whitespace-pre-wrap text-sm leading-relaxed text-foreground',!expandedSuggestion&&'line-clamp-3')}>{suggestion}</p>
       <div className="mt-1 flex flex-wrap items-center gap-2">
        <Button variant="link" className="h-auto p-0 text-xs" aria-expanded={expandedSuggestion} onClick={()=>setExpandedSuggestion(v=>!v)}>{expandedSuggestion?'Ver menos':'Ver tudo'}</Button>
        <div className="ml-auto flex items-center gap-1.5">
         {alerts.length===0&&<Button size="sm" disabled={busy} onClick={()=>send(suggestion)}>Enviar</Button>}
         <Button size="sm" variant={alerts.length?'default':'outline'} onClick={()=>{setText(suggestion);setSuggestion('');}}>Editar</Button>
         {alerts.length>0&&<Button size="sm" variant="ghost" className="text-destructive hover:bg-destructive-soft hover:text-destructive" disabled={busy} onClick={()=>send(suggestion)}>Enviar mesmo assim</Button>}
        </div>
       </div>
       {alerts.length>0&&<p className="mt-2 flex items-start gap-1.5 rounded-md border border-pending-border bg-pending px-2 py-1 text-xs text-pending-foreground"><AlertTriangle aria-hidden="true" className="mt-0.5 size-3.5 shrink-0"/><span><b>Atenção:</b> toca em {alerts.join(', ')}</span></p>}
      </section>
     )}
     {!text.trim()&&<QuickReplyBar replies={suggested} c={c} onPick={pickReply} onOpenAll={()=>setReplyPanel(true)}/>}
     {pending.length>0&&<p className="px-3 pt-1.5 text-xs text-foreground"><span className="rounded-sm border border-pending-border bg-pending px-1 font-medium text-pending-foreground">Preencha antes de enviar:</span> {pending.map(f=>`{${f}}`).join(', ')}</p>}
     <div className="attendance-composer relative flex items-end gap-1 px-3 pb-2.5 pt-2">
      <div className={cn('compositor-campos',gravandoAudio?'hidden':'contents')}>
      {slashOpen&&<SlashList items={slashItems} index={quickIndex} onPick={pickSlash} onHover={setQuickIndex}/>}
      <input ref={file} type="file" aria-label="Anexo do atendimento" className="hidden" accept="application/pdf,image/jpeg,image/png,image/webp" onChange={e=>{const f=e.target.files?.[0];if(f)void upload(f);e.target.value='';}}/>
      <Hint label="Anexar arquivo ou imagem"><Button size="icon" variant="ghost" className="mb-0.5 size-9 shrink-0 text-muted-foreground hover:text-foreground pointer-coarse:size-10" aria-label="Anexar arquivo ou imagem" disabled={busy||!!editando} onClick={()=>file.current?.click()}><Paperclip/></Button></Hint>
      <AgendaRapida c={c} disabled={busy} onOffer={()=>setAction('horarios')} onInsert={t=>{const base=text.trimEnd();setText(base?`${base}\n${t}`:t);requestAnimationFrame(()=>textRef.current?.focus());}}/>
      <Hint label="Ações da etapa: horários, documentos, contrato, cobrança…"><Button size="icon" variant="ghost" className="mb-0.5 size-9 shrink-0 text-muted-foreground hover:text-foreground pointer-coarse:size-10" aria-label="Ações da etapa" onClick={()=>setShowQuick(true)}><ListChecks/></Button></Hint>
      <QuickReplyPanel open={replyPanel} onOpenChange={setReplyPanel} replies={replies} c={c} onPick={pickReply} onEdit={r=>{setReplyPanel(false);setEditing(r);setEditorOpen(true);}} onCreate={()=>{setReplyPanel(false);setEditing(null);setEditorOpen(true);}}/>
      {!fonteAgente&&<Hint label="Sugerir com IA"><Button size="icon" variant="ghost" className="mb-0.5 size-9 shrink-0 text-muted-foreground hover:text-foreground pointer-coarse:size-10" aria-label="Sugerir com IA" disabled={busy} onClick={()=>suggest()}><Sparkles/></Button></Hint>}
      <Textarea ref={textRef} aria-label="Mensagem" disabled={calendarReply.loading} value={text} onPaste={e=>{if(e.clipboardData.files.length&&receberArquivos(e.clipboardData.files))e.preventDefault();}} onChange={e=>{setText(e.target.value);setSlashClosed(false);setQuickIndex(0);}} onKeyDown={e=>{if(slashOpen){if(e.key==='ArrowDown'){e.preventDefault();setQuickIndex(i=>Math.min(i+1,slashItems.length-1));return;}if(e.key==='ArrowUp'){e.preventDefault();setQuickIndex(i=>Math.max(i-1,0));return;}if(e.key==='Escape'){e.preventDefault();setSlashClosed(true);return;}if((e.key==='Enter'||e.key==='Tab')&&slashItems[quickIndex]){e.preventDefault();pickSlash(slashItems[quickIndex]);return;}/* Atalho sem resultado: Enter não envia "/texto" ao cliente. */if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();return;}}if(editando&&e.key==='Escape'){e.preventDefault();sairDaEdicao();return;}if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();if(editando)pedirEdicao();else trySend();}}} placeholder="Mensagem ou / para atalhos" className="min-h-10 max-h-40 flex-1 resize-none rounded-lg bg-card px-3 py-2.5 text-sm leading-5 shadow-none [field-sizing:content] md:text-sm" rows={1}/>
      <SeletorEmoji campo={textRef} valor={text} aoMudar={setText} desabilitado={calendarReply.loading}/>
      </div>
      <GravadorAudio nomeCliente={nomeExibicao} canalReal={canalReal} desabilitado={busy||calendarReply.loading||!!editando} aoEnviar={enviarAudio} onAtivo={setGravandoAudio}/>
      {!gravandoAudio&&(editando
       ?<Button size="icon" className="size-10 shrink-0" aria-label="Confirmar edição" title="Confirmar edição" disabled={corrigindo||!text.trim()||text.trim()===editando.texto.trim()} onClick={pedirEdicao}>{corrigindo?<Loader2 className="animate-spin"/>:<Check/>}</Button>
       :<Button size="icon" className="size-10 shrink-0" aria-label="Enviar mensagem" disabled={calendarReply.loading||!text.trim()} onClick={trySend}><Send/></Button>)}
     </div>
    </footer>
    <AttendanceMenu open={showQuick} onOpenChange={setShowQuick} c={c} busy={busy} primary={primary} choose={chooseQuick} initialSearch=''/>
    <QuickReplyEditor open={editorOpen} onOpenChange={setEditorOpen} reply={editing} all={replies} c={c} busy={o.busy} onSave={r=>saveReplies('Salvar mensagem pronta',s=>upsertReply(s,r))} onRemove={id=>saveReplies('Excluir mensagem pronta',s=>removeReply(s,id))} onRestore={id=>saveReplies('Restaurar mensagem pronta',s=>restoreDefault(s,id))}/>
    <Automations o={o} canEdit={canEdit} open={automationsOpen} onOpenChange={setAutomationsOpen} hideTrigger/>
    <AttendanceActions c={c} action={action} setAction={setAction} save={save}/>
    <Dialog open={statusConfirm} onOpenChange={setStatusConfirm}>
     <DialogContent>
      <DialogHeader><DialogTitle>Atualizar status do contrato</DialogTitle></DialogHeader>
      <p className="text-sm">Confirme o status conferido. Alterações nos dados do caso podem exigir nova aprovação jurídica.</p>
      <DialogFooter><Button onClick={()=>executar('Atualizar contrato',async()=>{if(c.contrato==='enviado'){await save({...c,contrato:'visualizado'});setStatusConfirm(false);}else await signed();})}>{c.contrato==='enviado'?'Marcar visualizado':'Confirmar assinado'}</Button></DialogFooter>
     </DialogContent>
    </Dialog>
    <Dialog open={checklistWarning} onOpenChange={setChecklistWarning}>
     <DialogContent>
      <DialogHeader><DialogTitle>Checklist já aprovado</DialogTitle></DialogHeader>
      <p className="text-sm">A alteração dos documentos invalida a aprovação jurídica. O original foi guardado; confira o arquivo na Produção antes de alterar o checklist.</p>
      <DialogFooter><Button onClick={()=>setChecklistWarning(false)}>Entendi</Button></DialogFooter>
     </DialogContent>
    </Dialog>
   </section>
   {painelLargo&&!narrow&&<div ref={painelRef} id="atendimento-painel-cliente" className="relative min-h-0 min-w-0"><AlcaLargura alvo={painelRef} lado="esquerda" min={284} max={560} onMudar={onLarguraPainel} aria-label="Ajustar largura do painel do cliente" aria-controls="atendimento-painel-cliente"/>{details}</div>}
   {narrow&&<Sheet open={panelOpen} onOpenChange={v=>{setPanelOpen(v);guardarPreferencia('manager-adv-attendance-panel',v?'open':'closed');}}><SheetContent className="w-[360px] max-w-[95vw] gap-0 p-0 pt-10"><SheetHeader className="sr-only"><SheetTitle>Dados do atendimento</SheetTitle></SheetHeader>{details}</SheetContent></Sheet>}
  </div>
 );
}
