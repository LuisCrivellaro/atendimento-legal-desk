import { lazy, Suspense, useEffect, useRef, useState, type CSSProperties } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useServerFn } from '@tanstack/react-start';
import { AlarmClock, ArrowUpRight, BadgeCheck, ChevronRight, Columns3, List, MessageCircle, RefreshCw, ScanSearch, Search } from 'lucide-react';
import { SkeletonPagina } from '@/components/skeletons';
import { officeDashboard } from '@/lib/office.functions';
import { buildAssessor } from '@/lib/assessor';
import { AgendaProjuris } from '@/components/office/agenda-projuris';
import { GargalosEProdutividade } from '@/components/office/produtividade-painel';
import { needsReply } from '@/lib/atendimento';
import { deadlineState, localDay } from '@/lib/dashboard';
import { PIPELINE } from '@/lib/mock-data';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { CabecalhoOrdenavel } from '@/components/ui/cabecalho-ordenavel';
import { Route as AuthRoute } from '@/routes/_authenticated/route';
import { cn } from '@/lib/utils';
import { ChipsFiltro, paginaClasse, type ChipFiltro } from './shared';
import { CartaoAnne } from './anne-controle';
import {
  AgendaLateral, AtividadeRecente, CasosPorEtapa, FiltroEtapas, GRUPOS_ETAPA, HojeNoEscritorio, Indicadores, ListaPrazos, QuadroDoDia,
  ResumoDoDia, type GrupoEtapa, type Indicador, type PrazoAgenda,
} from './assessor';

// Caso dentro do grupo de etapas escolhido no filtro do Painel ("Todos" não filtra).
function naEtapa(grupo: GrupoEtapa, pipeline: number) {
  const g = GRUPOS_ETAPA.find((x) => x.id === grupo);
  return !g?.etapas || (g.etapas as readonly number[]).includes(Math.trunc(pipeline));
}

// Os gráficos (recharts) vêm num arquivo à parte, pedido assim que o Painel abre: chegam em paralelo com os dados e o
// resto da tela não espera por eles. Enquanto carregam, cada bloco mostra o título e um espaço do mesmo tamanho.
const carregarGraficos = () => import('./dashboard-graficos');
const GraficosPainel = lazy(carregarGraficos);
const TITULOS_GRAFICOS = ['Checklist concluída', 'Prazos em aberto', 'Pendências por categoria'];
function GraficosCarregando(){return <>{TITULOS_GRAFICOS.map(t=><div key={t} className="min-w-0 rounded-2xl bg-[var(--sx-canvas)] p-4"><h3 className="sx-h3 mb-2">{t}</h3><div aria-hidden className="skeleton-brilho h-40"/></div>)}</>;}

const PRIORIDADES: Record<string, string> = { pending: 'Com pendências', due: 'Vencidos / hoje' };

/**
 * Painel de casos no formato do Assessor do Váltrio ADV (rodada de 06/12/2026): resumo do dia, filtro por etapa,
 * quatro indicadores, a fila de trabalho (quadro do dia, lista da carteira e prazos) e, ao lado, hoje no escritório,
 * agenda, atividade e casos por etapa. Mesmos dados, filtros, ordenação e destinos de antes; a barra da tabela segue o
 * "Data Table Toolbar" de Victor Mesquita (https://21st.dev/@skovhm/components/data-table-toolbar, MIT) e os chips do
 * "Filter Toolbar" de kuratlielia (https://21st.dev/@kuratlielia/components/filter-toolbar, MIT).
 */
export function DashboardPage(){
 useEffect(()=>{void carregarGraficos();},[]);
 const {user}=AuthRoute.useRouteContext();const read=useServerFn(officeDashboard);
 const query=useQuery({queryKey:['dashboard',user.id],queryFn:()=>read(),refetchInterval:60000,refetchOnWindowFocus:true});
 const [search,setSearch]=useState('');const [status,setStatus]=useState('all');const [owner,setOwner]=useState('all');const [filter,setFilter]=useState('all');
 const [grupo,setGrupo]=useState<GrupoEtapa>('todos');const [aba,setAba]=useState('quadro');
 const fila=useRef<HTMLElement|null>(null);
 const today=localDay();const cases=query.data?.cases??[];
 const a=buildAssessor(cases,today);
 const etapaPorCaso=new Map(cases.map(c=>[c.id,c.pipeline]));
 const etapaDoCaso=(id:string|undefined)=>grupo==='todos'||(id!==undefined&&etapaPorCaso.has(id)&&naEtapa(grupo,etapaPorCaso.get(id)??0));
 const visible=cases.filter(c=>naEtapa(grupo,c.pipeline)&&(`${c.nome} ${c.atendimento}`.toLowerCase().includes(search.toLowerCase()))&&(status==='all'||String(c.pipeline)===status)&&(owner==='all'||c.responsavel===owner)&&(filter==='all'||(filter==='pending'?c.pendencias.length>0:c.prazos.some(p=>p.data<=today))));
  // Ordenação da tabela pelos cabeçalhos (só a ordem de exibição; sem escolha, fica a ordem que veio do servidor).
  const [ordem,setOrdem]=useState<{col:'cliente'|'status'|'prazo'|'pendencias';dir:'ascending'|'descending'}|null>(null);
  const ordenarPor=(col:'cliente'|'status'|'prazo'|'pendencias',natural:'ascending'|'descending')=>setOrdem(o=>o?.col===col?{col,dir:o.dir==='ascending'?'descending':'ascending'}:{col,dir:natural});
  const proximoPrazo=(c:typeof cases[number])=>[...c.prazos].sort((a,b)=>a.data.localeCompare(b.data))[0]?.data;
  const ordenados=!ordem?visible:[...visible].sort((a,b)=>{let r=0;if(ordem.col==='cliente')r=a.nome.localeCompare(b.nome,'pt-BR');else if(ordem.col==='status')r=a.pipeline-b.pipeline;else if(ordem.col==='prazo'){const x=proximoPrazo(a),y=proximoPrazo(b);if(!x||!y)return !x&&!y?0:!x?1:-1;r=x.localeCompare(y);}else r=a.pendencias.length-b.pendencias.length;return ordem.dir==='ascending'?r:-r;});
  const due:PrazoAgenda[]=cases.flatMap(c=>c.prazos.map(p=>({...p,nome:c.nome,caseId:c.id}))).sort((a,b)=>a.data.localeCompare(b.data));
  const vencidos=due.filter(p=>p.data<=today).length;
  const checklistApprovedCount=cases.filter(c=>c.checklistApproved).length;
  const aguardando=cases.filter(c=>needsReply({mensagens:c.mensagens??[]})).length;
  // A11: o nome de quem está conectado (os casos do escritório são da conta do escritório, não de cada pessoa).
  const nome=query.data?.meuNome||cases.find(c=>c.mine)?.responsavel||user.email?.split('@')[0]||'Equipe';
  const horaAtualizacao=query.data?new Date(query.data.updatedAt).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'}):'';
  const responsaveis=[...new Set(cases.map(c=>c.responsavel))];
  const contagem=Object.fromEntries(GRUPOS_ETAPA.map(g=>[g.id,cases.filter(c=>naEtapa(g.id,c.pipeline)).length])) as Record<GrupoEtapa,number>;
  // Filtros ativos como chips removíveis (a busca já aparece no próprio campo).
  const chips=[
    grupo!=='todos'&&{id:'etapa',rotulo:`Etapa: ${GRUPOS_ETAPA.find(g=>g.id===grupo)?.rotulo??grupo}`,limpar:()=>setGrupo('todos')},
    status!=='all'&&{id:'status',rotulo:`Status: ${PIPELINE[Number(status)]??status}`,limpar:()=>setStatus('all')},
    owner!=='all'&&{id:'responsavel',rotulo:`Responsável: ${owner}`,limpar:()=>setOwner('all')},
    filter!=='all'&&{id:'prioridade',rotulo:PRIORIDADES[filter]??filter,limpar:()=>setFilter('all')},
  ].filter((x):x is ChipFiltro=>!!x);
  const algumFiltro=chips.length>0||search!=='';
  const limparFiltros=()=>{setSearch('');setStatus('all');setOwner('all');setFilter('all');setGrupo('todos');};
  // "Prazos em aberto" no resumo do dia: abre a aba Prazos e leva a fila para a vista.
  const verPrazos=()=>{setAba('prazos');requestAnimationFrame(()=>fila.current?.scrollIntoView({behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'start'}));};
  // Barras dos indicadores só com dados reais: prazos fatais por dia nos próximos 12 dias e checklists sem aprovação
  // por etapa. Os outros dois indicadores não têm série no painel e ficam sem barras.
  const porDia=Array.from({length:12},(_,i)=>a.deadlines.filter(p=>p.days===i).length);const maxDia=Math.max(1,...porDia);
  const semAprovacao=PIPELINE.map((_,i)=>cases.filter(c=>c.pipeline===i&&!c.checklistApproved).length);const maxSem=Math.max(1,...semAprovacao);
  const prazos7=a.badges['/'];
  const indicadores:Indicador[]=[
    {rotulo:'Prazos fatais em 7 dias',valor:prazos7,nota:`${a.metrics.fatal} em até 2 dias`,icone:AlarmClock,to:'/andamentos',...(a.metrics.fatal>0?{tom:'alerta' as const}:{}),barras:porDia.map((n,i)=>({h:n?4+Math.round(n/maxDia*18):2,hoje:i===0}))},
    {rotulo:'Checklists sem aprovação',valor:cases.length-checklistApprovedCount,nota:`de ${cases.length} casos`,icone:BadgeCheck,to:'/aprovacoes',tom:'destaque',barras:semAprovacao.map(n=>({h:n?4+Math.round(n/maxSem*18):2}))},
    {rotulo:'Conversas aguardando resposta',valor:aguardando,nota:'no Atendimento',icone:MessageCircle,to:'/atendimento'},
    {rotulo:'Casos em auditoria',valor:a.metrics.audits,nota:'IA e revisão humana',icone:ScanSearch,to:'/auditoria'},
  ];
  return <div className={paginaClasse}><div className="sx-painel">
   <div className="sx-main-col">
    <ResumoDoDia nome={nome} carregado={!!query.data} a={a} aguardando={aguardando} aprovadas={checklistApprovedCount} total={cases.length} escopo={query.data?.entireOffice?'Escritório inteiro':'Meus casos'} atualizado={query.data?`atualizado às ${horaAtualizacao}`:'—'} atualizando={query.isFetching} atualizar={()=>void query.refetch()} verPrazos={verPrazos}/>
    {/* Botão geral da Anne (07/12/2026): pausar e retomar em destaque, logo abaixo do resumo do dia. */}
    <CartaoAnne/>
    {query.isPending?<SkeletonPagina rotulo="Carregando painel…"/>:query.isError?<div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl border border-destructive-border bg-destructive-soft px-4 py-3 text-sm text-destructive-soft-foreground">Não foi possível atualizar o painel. Tente novamente.<Button variant="outline" size="sm" disabled={query.isFetching} onClick={()=>void query.refetch()}><RefreshCw/>Tentar novamente</Button></div>:<>
    <FiltroEtapas grupo={grupo} setGrupo={setGrupo} contagem={contagem}/>
    <Indicadores itens={indicadores}/>
    <section ref={fila} aria-labelledby="painel-fila" className="sx-panel scroll-mt-[calc(var(--header-h)+16px)]" data-enter style={{'--d':520} as CSSProperties}>
     <Tabs value={aba} onValueChange={setAba}>
      <div className="flex flex-wrap items-center justify-between gap-3">
       <div className="min-w-0">
        <h2 id="painel-fila" className="text-lg font-medium tracking-[-0.015em]">Fila de trabalho</h2>
        <p className="mt-0.5 text-xs text-[var(--sx-muted)]">O que pede ação hoje, a carteira de casos e os prazos{grupo!=='todos'&&<> · <span className="font-medium text-[var(--sx-ink-2)]">{GRUPOS_ETAPA.find(g=>g.id===grupo)?.rotulo}</span></>}.</p>
       </div>
       <TabsList aria-label="Modo de visualização"><TabsTrigger value="quadro"><Columns3 aria-hidden/>Quadro</TabsTrigger><TabsTrigger value="lista"><List aria-hidden/>Lista</TabsTrigger><TabsTrigger value="prazos"><AlarmClock aria-hidden/>Prazos</TabsTrigger></TabsList>
      </div>
      <TabsContent value="quadro" className="sx-tabpanel mt-[18px]"><QuadroDoDia a={a} today={today} etapaDoCaso={etapaDoCaso}/></TabsContent>
      <TabsContent value="lista" className="sx-tabpanel mt-[18px]">
       <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-64"><Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"/><Input aria-label="Buscar no painel" placeholder="Cliente ou atendimento" className="pl-9" value={search} onChange={e=>setSearch(e.target.value)}/></div>
        <Select value={status} onValueChange={setStatus}><SelectTrigger aria-label="Filtrar status" className="w-full sm:w-52"><SelectValue/></SelectTrigger><SelectContent><SelectItem value="all">Todos os status</SelectItem>{PIPELINE.map((p,i)=><SelectItem key={p} value={String(i)}>{p}</SelectItem>)}</SelectContent></Select>
        <Select value={owner} onValueChange={setOwner}><SelectTrigger aria-label="Filtrar responsável" className="w-full sm:w-52"><SelectValue/></SelectTrigger><SelectContent><SelectItem value="all">Todos os responsáveis</SelectItem>{responsaveis.map(r=><SelectItem key={r} value={r}>{r}</SelectItem>)}</SelectContent></Select>
        <Select value={filter} onValueChange={setFilter}><SelectTrigger aria-label="Filtrar prioridade" className="w-full sm:w-48"><SelectValue/></SelectTrigger><SelectContent><SelectItem value="all">Todas as prioridades</SelectItem><SelectItem value="pending">Com pendências</SelectItem><SelectItem value="due">Vencidos / hoje</SelectItem></SelectContent></Select>
        <p role="status" className="ml-auto text-2xs tabular-nums text-muted-foreground">{visible.length===cases.length?`${cases.length} casos`:`${visible.length} de ${cases.length} casos`}</p>
       </div>
       <ChipsFiltro chips={chips} ativo={algumFiltro} limparTudo={limparFiltros} className="mt-3 px-0 pb-0"/>
       <div className="mt-3 overflow-hidden rounded-xl border border-[var(--sx-line)]">
        <div className="overflow-x-auto"><table className="tabela-dados min-w-[820px]"><thead><tr><CabecalhoOrdenavel rotulo="Cliente / responsável" dica="Ordenar por cliente (A–Z)" ativo={ordem?.col==='cliente'} direcao={ordem?.dir??'ascending'} ordenar={()=>ordenarPor('cliente','ascending')}/><CabecalhoOrdenavel rotulo="Status" dica="Ordenar pela etapa do caso" ativo={ordem?.col==='status'} direcao={ordem?.dir??'ascending'} ordenar={()=>ordenarPor('status','ascending')}/><CabecalhoOrdenavel rotulo="Próximo prazo" dica="Ordenar pelo prazo mais próximo (sem prazo no fim)" ativo={ordem?.col==='prazo'} direcao={ordem?.dir??'ascending'} ordenar={()=>ordenarPor('prazo','ascending')}/><CabecalhoOrdenavel rotulo="Pendências" dica="Ordenar por quantidade de pendências" ativo={ordem?.col==='pendencias'} direcao={ordem?.dir??'descending'} ordenar={()=>ordenarPor('pendencias','descending')}/><th scope="col" className="w-12"><span className="sr-only">Ações</span></th></tr></thead><tbody>{ordenados.map(c=>{const deadline=[...c.prazos].sort((a,b)=>a.data.localeCompare(b.data))[0];return <tr key={c.id}><td className="max-w-64"><p className="font-medium">{c.nome}</p><p className="mt-0.5 text-2xs text-muted-foreground">{c.atendimento} · {c.responsavel}</p></td><td><p>{PIPELINE[c.pipeline]??c.etapa}</p><p className="mt-0.5 text-2xs text-muted-foreground">{c.fase||c.area||'—'}</p></td><td className="max-w-56">{deadline?<><p className={`tabular-nums ${deadline.data<=today?'font-medium text-destructive':'text-foreground'}`}>{deadline.data.split('-').reverse().join('/')} · {deadlineState(deadline.data,today)}</p><p className="mt-0.5 text-2xs text-muted-foreground">{deadline.texto}</p></>:<span className="text-muted-foreground">Sem prazo registrado</span>}</td><td className="max-w-64">{c.pendencias.length?<details className="group"><summary className="inline-flex h-[22px] cursor-pointer list-none items-center gap-1 rounded-[6px] bg-pending px-2 text-2xs font-medium text-pending-foreground transition-colors hover:bg-warning-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden"><ChevronRight aria-hidden="true" className="size-3 transition-transform duration-(--motion-fast) group-open:rotate-90"/>{c.pendencias.length} pendência(s)</summary><ul className="mt-2 list-disc space-y-1 pl-4 text-2xs leading-4">{c.pendencias.map((p,i)=><li key={i}>{p}</li>)}</ul></details>:<span className="text-success-soft-foreground">Sem pendências</span>}</td><td className="text-right">{c.mine&&<Button asChild variant="ghost" size="icon-sm" title="Abrir produção" aria-label={`Abrir caso ${c.nome}`}><Link to="/producao" search={{caseId:c.id}}><ArrowUpRight/></Link></Button>}</td></tr>;})}</tbody></table></div>
        {!visible.length&&<div className="border-t border-[var(--sx-line)] px-4 py-8 text-center"><p className="text-sm text-muted-foreground">Nenhum caso encontrado.</p>{algumFiltro&&<Button type="button" variant="link" size="sm" className="mt-1 h-auto p-0 text-xs" onClick={limparFiltros}>Limpar filtros</Button>}</div>}
       </div>
      </TabsContent>
      <TabsContent value="prazos" className="sx-tabpanel mt-[18px]"><ListaPrazos prazos={due.filter(p=>etapaDoCaso(p.caseId))} today={today}/></TabsContent>
     </Tabs>
    </section>
    {/* A22: prazos, audiências, perícias e compromissos lidos do ProJuris (cópia do monitor, com a hora da leitura). */}
    {query.data?.agendaProjuris&&<AgendaProjuris agenda={query.data.agendaProjuris} hoje={today}/>}
    {/* Carteira de casos: os três números e os gráficos de checklist, prazos e pendências. */}
    <section aria-labelledby="painel-carteira" className="sx-panel" data-enter style={{'--d':600} as CSSProperties}>
     <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
      <h2 id="painel-carteira" className="sx-h2">Carteira de casos</h2>
      <dl className="flex flex-wrap items-baseline gap-x-5 gap-y-1">
       {/* dt antes do dd no HTML (leitor de tela ouve "casos acompanhados: 12"); na tela o número vem primeiro. */}
       <div className="flex items-baseline gap-1.5"><dt className="order-2 text-xs text-muted-foreground">casos acompanhados</dt><dd className="text-md font-medium tabular-nums">{cases.length}</dd></div>
       <div className="flex items-baseline gap-1.5"><dt className="order-2 text-xs text-muted-foreground">prazos vencidos / hoje</dt><dd className={cn('text-md font-medium tabular-nums',vencidos>0?'text-destructive':'text-muted-foreground')}>{vencidos}</dd></div>
       <div className="flex items-baseline gap-1.5"><dt className="order-2 text-xs text-muted-foreground">checklists aprovadas</dt><dd className="text-md font-medium tabular-nums">{checklistApprovedCount}<span className="font-normal text-muted-foreground"> de {cases.length}</span></dd></div>
      </dl>
     </div>
     <div role="group" aria-label="Gráficos do painel" className="mt-4 grid grid-cols-1 gap-3 @2xl:grid-cols-3">
      <Suspense fallback={<GraficosCarregando/>}><GraficosPainel cases={cases} due={due} today={today} checklistApprovedCount={checklistApprovedCount}/></Suspense>
     </div>
    </section>
    {/* A45: gargalos por etapa (todos que veem o Painel) e contagens por pessoa (só sênior/admin, que veem o escritório). */}
    <GargalosEProdutividade cases={cases} produtividade={query.data?.produtividade}/>
    </>}
   </div>
   {query.data&&<aside className="sx-aside sx-aside--livre" aria-label="Resumo lateral">
    <HojeNoEscritorio a={a}/>
    <AgendaLateral a={a}/>
    <AtividadeRecente cases={cases} atualizado={`Atualizado às ${horaAtualizacao}`}/>
    <CasosPorEtapa cases={cases}/>
   </aside>}
  </div></div>;
}
