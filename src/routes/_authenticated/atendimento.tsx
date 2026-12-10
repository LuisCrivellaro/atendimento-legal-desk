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
import { ultimaRecebida } from '@/lib/atendimento/conversation-order';
import { aplicarNoCache, alterarNoCache, recarregarConversa, mudouMaterial, relerAprovacao } from '@/lib/atendimento/cache-casos';
import { registrarMedida } from '@/lib/atendimento/medicoes';
import { nomesConversasProjuris } from '@/lib/projuris-clientes.functions';
import { lerNomesWhatsApp } from '@/lib/atendimento/nomes-contatos.functions';
import { chaveContatoConversa, nomeExibicaoContato } from '@/lib/atendimento/nomes-contatos';
import { nomeConfiavel, nomeRegistrado } from '@/lib/atendimento/nome-cliente';
import { Kbd } from '@/components/ui/kbd';
import { createFileRoute, useRouter } from '@tanstack/react-router';
import { useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { buscarNaConversa } from '@/lib/atendimento/sincronizacao';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { consultaCasos, salvarCaso } from '@/lib/casos';
import { createClientCase } from '@/lib/clients.functions';
import { toast } from 'sonner';
import { Search, X, Settings2, ListFilter, MessageSquare } from 'lucide-react';
import { AlcaLargura } from '@/components/ui/resizable';
import { modoEfetivo } from '@/lib/atendimento/secretaria/modos';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { type Conversa } from '@/lib/mock-data';
import { executar } from '@/lib/executar';
import { replyQueue, unread, defaultAutomations } from '@/lib/atendimento';
import { CanalAgente } from '@/components/office/canal-agente';
import { useOffice } from '@/hooks/use-office';
import { Route as AuthRoute } from './route';
import { supabase } from '@/integrations/supabase/client';
import { AlertaMonitorParado, AlertaPausaIA } from '@/components/office/monitor-automacoes';
import { encaminhamentoPendente } from '@/lib/atendimento/encaminhamento-advogado';
import { pendenteParaAdvogado } from '@/lib/atendimento/relatorio-fernando';
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover';
import { Hint, ProvedorDicas } from '@/components/office/attendance-presentation';
import { etiquetaConversa, etiquetasAcao, type EtiquetaAcao } from '@/lib/atendimento/intake-rules';
import { ROTULO_ATENDIMENTO_INICIAL, temAtendimentoInicial } from '@/lib/atendimento/contato-anne';
import type { ChipFiltro } from '@/components/office/shared';
import { lerPreferencia, guardarPreferencia, noCelular } from '@/components/office/atendimento-preferencias';
import { Chat } from '@/components/office/atendimento-conversa';
import { ItemConversa, EsqueletoConversas } from '@/components/office/atendimento-lista';
export const Route=createFileRoute('/_authenticated/atendimento')({head:()=>({meta:[{title:'Atendimento — Manager ADV'},{name:'description',content:'Fila de respostas, consultas, documentos e atendimento CS Lawyers.'},{property:'og:title',content:'Atendimento — Manager ADV'},{property:'og:description',content:'Fila de respostas, consultas, documentos e atendimento CS Lawyers.'},{property:'og:type',content:'website'},{name:'twitter:card',content:'summary_large_image'}]}),
 // Links: /atendimento?conversa=<id> abre a conversa direto; /atendimento?fila=advogado abre a lista já filtrada na fila
 // do advogado (link único do relatório das 09h/16h, desde 30/11/2026).
 validateSearch:(s:Record<string,unknown>):{conversa?:string;fila?:'advogado'}=>({...(typeof s['conversa']==='string'&&s['conversa']?{conversa:s['conversa']}:{}),...(s['fila']==='advogado'?{fila:'advogado' as const}:{})}),component:Atendimento});
// Rótulos das etiquetas de filtro ativo (os mesmos textos das opções do botão de filtros).
const ROTULO_ETAPA:Record<string,string>={inicial:'Inicial',documentos:'Documentos',ativo:'Ativos'};
// Valor do filtro de etiqueta para "Atendimento inicial" (não é etiqueta da ação AC/RT; pode coexistir com ela).
const FILTRO_INICIAL='atendimento_inicial';
// Largura escolhida para a lista e o painel do cliente (alça de redimensionar); vazio = padrão do styles.css.
const LARGURAS={lista:{chave:'atendimento-largura-lista',variavel:'--lista-w'},painel:{chave:'atendimento-largura-painel',variavel:'--painel-w'}} as const;
const larguraGuardada=(chave:string)=>{const n=Number(lerPreferencia(chave));return Number.isFinite(n)&&n>0?n:null;};
// Popover, menu, seleção ou janela abertos: o Esc é deles antes de fechar a conversa.
const SOBREPOSICAO_ABERTA='[role="dialog"],[role="alertdialog"],[role="menu"][data-state="open"],[role="listbox"][data-state="open"],[data-radix-popper-content-wrapper]';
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
 // Nome de exibição (10/12/2026, nomes-contatos.ts): salvo na agenda do WhatsApp do escritório ou o número; nunca o perfil.
 // O rótulo do ProJuris, o nome informado pelo cliente e o nome registrado continuam pesquisáveis, sem mudar o nome mostrado.
 const contatoDe=(c:Conversa)=>agenda?.contatos[chaveContatoConversa(c)];
 const nomeVisivel=(c:Conversa)=>nomeExibicaoContato(c,contatoDe(c));
 const nomesBusca=(c:Conversa)=>[nomeVisivel(c),nomes[c.id],nomeConfiavel(c.nomeInformado?.nome),nomeRegistrado(c)].filter(Boolean).join(' ');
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
 const {visible,trechos}=useMemo(()=>{const trechos=new Map<string,string>();const naFila=new Set(filaAdvogado.map(c=>c.id));const visible=list.filter(c=>{if(stageFilter!=='todas'&&c.etapa!==stageFilter)return false;if(labelFilter!=='todas'&&(labelFilter===FILTRO_INICIAL?!temAtendimentoInicial(c):etiquetaConversa(c)!==labelFilter))return false;if(respFilter==='advogado'&&!naFila.has(c.id))return false;if(respFilter==='anne'||respFilter==='equipe'){const anne=modoEfetivo(c,modoPadrao).modo==='automatico';if(anne!==(respFilter==='anne'))return false;}const r=buscarNaConversa(c,busca,nomesBusca(c));if(r.trecho)trechos.set(c.id,r.trecho);return r.combina;});return {visible,trechos};},[list,filaAdvogado,respFilter,stageFilter,labelFilter,busca,agenda,nomes,modoPadrao]);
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
      {visible.length>0&&<div className="flex flex-col gap-0.5 p-2">{visible.slice(0,limite).map(c=><ItemConversa key={c.id} c={c} nome={nomeVisivel(c)} foto={contatoDe(c)?.foto||undefined} selecionada={c.id===selId} userId={user.id} trecho={trechos.get(c.id)} minuto={minuto} onOpen={abrir}/>)}</div>}
      {!visible.length&&<p className="px-4 py-8 text-center text-sm text-muted-foreground">{busca.trim()?'Nenhuma conversa encontrada.':filtrosAtivos?'Nenhuma conversa com esses filtros.':'Nenhuma conversa ainda.'}</p>}
     </div>
     <AlcaLargura alvo={listaRef} lado="direita" min={232} max={440} onMudar={larguraLista} aria-label="Ajustar largura da lista de conversas" aria-controls="atendimento-lista" className="max-md:hidden"/>
    </aside>
    {selected
     ?<Chat key={selected.id} c={selected} nomeExibicao={nomeVisivel(selected)} contato={contatoDe(selected)} conversas={list} save={save} onLarguraPainel={larguraPainel} onVoltar={fecharConversa} next={()=>{const next=queue.find(c=>c.id!==selected.id);if(next)open(next);else setSelId('');}}/>
     :<section aria-label="Nenhuma conversa selecionada" className="attendance-vazio flex min-h-0 flex-col items-center justify-center gap-3 bg-surface-subtle p-8 text-center">
       <span aria-hidden="true" className="flex size-12 items-center justify-center rounded-full border bg-card text-muted-foreground"><MessageSquare className="size-5"/></span>
       <p className="text-md font-medium text-foreground">Selecione uma conversa para começar</p>
       <p className="attendance-atalhos flex max-w-xl flex-wrap items-center justify-center gap-x-4 gap-y-2 text-2xs text-muted-foreground"><span><Kbd>Ctrl</Kbd> <Kbd>K</Kbd> buscar</span><span><Kbd>Alt</Kbd> <Kbd>↑</Kbd> <Kbd>↓</Kbd> conversa anterior ou próxima</span><span><Kbd>Esc</Kbd> fechar a conversa</span><span><Kbd>/</Kbd> mensagens prontas</span><span><Kbd>?</Kbd> todos os atalhos</span></p>
      </section>}
    <CanalAgente open={canalOpen} onOpenChange={setCanalOpen} conversas={list} nomeConversa={nomeVisivel} podeGerenciar={canManage}/>
   </div>
  </ProvedorDicas>
 );
}
