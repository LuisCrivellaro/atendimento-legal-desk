import { lazy, Suspense, useEffect, useState } from 'react';
import { Assessor } from './assessor';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useServerFn } from '@tanstack/react-start';
import { RefreshCw, Search, ArrowUpRight, ChevronRight, X } from 'lucide-react';
import { SkeletonPagina } from '@/components/skeletons';
import { officeDashboard } from '@/lib/office.functions';
import { deadlineState, localDay } from '@/lib/dashboard';
import { PIPELINE } from '@/lib/mock-data';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { PageHeader, paginaClasse } from './shared';
import { CabecalhoOrdenavel } from '@/components/ui/cabecalho-ordenavel';
import { Route as AuthRoute } from '@/routes/_authenticated/route';
import { cn } from '@/lib/utils';

// Os gráficos (recharts) vêm num arquivo à parte, pedido assim que o Painel abre: chegam em paralelo com os dados e o
// resto da tela não espera por eles. Enquanto carregam, cada bloco mostra o título e um espaço do mesmo tamanho.
const carregarGraficos = () => import('./dashboard-graficos');
const GraficosPainel = lazy(carregarGraficos);
const TITULOS_GRAFICOS = ['Casos em andamento por etapa', 'Checklist concluída', 'Prazos em aberto', 'Pendências por categoria'];
function GraficosCarregando(){return <>{TITULOS_GRAFICOS.map(t=><div key={t} className="superficie min-w-0 p-4"><h3 className="section-title mb-2">{t}</h3><div aria-hidden className="skeleton-brilho h-40"/></div>)}</>;}

const PRIORIDADES: Record<string, string> = { pending: 'Com pendências', due: 'Vencidos / hoje' };

/**
 * Painel de casos (redesenho de 03/12/2026, estrutura do Studio Admin, MIT): topo de trabalho do dia (`Assessor`) e,
 * abaixo, a carteira de casos com os números, os gráficos e a tabela. A barra da tabela segue o "Data Table Toolbar" de
 * Victor Mesquita (https://21st.dev/@skovhm/components/data-table-toolbar, MIT) e os chips do "Filter Toolbar" de
 * kuratlielia (https://21st.dev/@kuratlielia/components/filter-toolbar, MIT), reescritos sem dependência: cada filtro
 * ativo aparece como chip removível e "Limpar filtros" volta tudo ao padrão. Mesmos dados e mesmos filtros de antes.
 */
export function DashboardPage(){
 useEffect(()=>{void carregarGraficos();},[]);
 const {user}=AuthRoute.useRouteContext();const read=useServerFn(officeDashboard);
 const query=useQuery({queryKey:['dashboard',user.id],queryFn:()=>read(),refetchInterval:60000,refetchOnWindowFocus:true});
 const [search,setSearch]=useState('');const [status,setStatus]=useState('all');const [owner,setOwner]=useState('all');const [filter,setFilter]=useState('all');
 const today=localDay();const cases=query.data?.cases??[];
 const visible=cases.filter(c=>(`${c.nome} ${c.atendimento}`.toLowerCase().includes(search.toLowerCase()))&&(status==='all'||String(c.pipeline)===status)&&(owner==='all'||c.responsavel===owner)&&(filter==='all'||(filter==='pending'?c.pendencias.length>0:c.prazos.some(p=>p.data<=today))));
  // Ordenação da tabela pelos cabeçalhos (só a ordem de exibição; sem escolha, fica a ordem que veio do servidor).
  const [ordem,setOrdem]=useState<{col:'cliente'|'status'|'prazo'|'pendencias';dir:'ascending'|'descending'}|null>(null);
  const ordenarPor=(col:'cliente'|'status'|'prazo'|'pendencias',natural:'ascending'|'descending')=>setOrdem(o=>o?.col===col?{col,dir:o.dir==='ascending'?'descending':'ascending'}:{col,dir:natural});
  const proximoPrazo=(c:typeof cases[number])=>[...c.prazos].sort((a,b)=>a.data.localeCompare(b.data))[0]?.data;
  const ordenados=!ordem?visible:[...visible].sort((a,b)=>{let r=0;if(ordem.col==='cliente')r=a.nome.localeCompare(b.nome,'pt-BR');else if(ordem.col==='status')r=a.pipeline-b.pipeline;else if(ordem.col==='prazo'){const x=proximoPrazo(a),y=proximoPrazo(b);if(!x||!y)return !x&&!y?0:!x?1:-1;r=x.localeCompare(y);}else r=a.pendencias.length-b.pendencias.length;return ordem.dir==='ascending'?r:-r;});
  const due=cases.flatMap(c=>c.prazos.map(p=>({...p,nome:c.nome}))).sort((a,b)=>a.data.localeCompare(b.data));
  const vencidos=due.filter(p=>p.data<=today).length;
  const checklistApprovedCount=cases.filter(c=>c.checklistApproved).length;
  const nome=cases.find(c=>c.mine)?.responsavel??user.email?.split('@')[0]??'Equipe';const hoje=new Date().toLocaleDateString('pt-BR',{weekday:'long',day:'numeric',month:'long',year:'numeric'});
  const responsaveis=[...new Set(cases.map(c=>c.responsavel))];
  // Filtros ativos como chips removíveis (a busca já aparece no próprio campo).
  const chips=[
    status!=='all'&&{id:'status',rotulo:`Status: ${PIPELINE[Number(status)]??status}`,limpar:()=>setStatus('all')},
    owner!=='all'&&{id:'responsavel',rotulo:`Responsável: ${owner}`,limpar:()=>setOwner('all')},
    filter!=='all'&&{id:'prioridade',rotulo:PRIORIDADES[filter]??filter,limpar:()=>setFilter('all')},
  ].filter((x):x is {id:string;rotulo:string;limpar:()=>void}=>!!x);
  const algumFiltro=chips.length>0||search!=='';
  const limparFiltros=()=>{setSearch('');setStatus('all');setOwner('all');setFilter('all');};
  return <div className={paginaClasse}><PageHeader title="Painel de casos" descricao={<>{query.data&&<span className="font-medium text-foreground">Olá, {nome}. </span>}{hoje}</>}><span className="text-xs text-muted-foreground"><span className="font-medium text-foreground">{query.data?.entireOffice?'Escritório inteiro':'Meus casos'}</span> · {query.data?`atualizado às ${new Date(query.data.updatedAt).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'})}`:'—'}</span><Button size="icon" variant="outline" aria-label="Atualizar painel" title="Atualizar painel" disabled={query.isFetching} onClick={()=>query.refetch()}><RefreshCw className={query.isFetching?'animate-spin':''}/></Button></PageHeader>
 {query.data&&<Assessor cases={cases} due={due}/>}
 {query.isPending?<SkeletonPagina rotulo="Carregando painel…"/>:query.isError?<div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg border border-destructive-border bg-destructive-soft px-3 py-2.5 text-sm text-destructive-soft-foreground">Não foi possível atualizar o painel. Tente novamente.<Button variant="outline" size="sm" disabled={query.isFetching} onClick={()=>void query.refetch()}><RefreshCw/>Tentar novamente</Button></div>:
 <section aria-labelledby="painel-carteira">
  {/* Carteira de casos: tudo abaixo trata dos casos em andamento (números, gráficos, tabela). */}
  <div className="mb-3 flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
   <h2 id="painel-carteira" className="section-title">Carteira de casos</h2>
   <dl className="flex flex-wrap items-baseline gap-x-5 gap-y-1">
    {/* dt antes do dd no HTML (leitor de tela ouve "casos acompanhados: 12"); na tela o número vem primeiro. */}
    <div className="flex items-baseline gap-1.5"><dt className="order-2 text-xs text-muted-foreground">casos acompanhados</dt><dd className="text-md font-semibold tabular-nums">{cases.length}</dd></div>
    <div className="flex items-baseline gap-1.5"><dt className="order-2 text-xs text-muted-foreground">prazos vencidos / hoje</dt><dd className={cn('text-md font-semibold tabular-nums',vencidos>0?'text-destructive':'text-muted-foreground')}>{vencidos}</dd></div>
    <div className="flex items-baseline gap-1.5"><dt className="order-2 text-xs text-muted-foreground">checklists aprovadas</dt><dd className="text-md font-semibold tabular-nums">{checklistApprovedCount}<span className="font-normal text-muted-foreground"> de {cases.length}</span></dd></div>
   </dl>
  </div>
  <div role="group" aria-label="Gráficos do painel" className="mb-4 grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-[minmax(0,1.6fr)_repeat(3,minmax(0,1fr))]">
   <Suspense fallback={<GraficosCarregando/>}><GraficosPainel cases={cases} due={due} today={today} checklistApprovedCount={checklistApprovedCount}/></Suspense>
  </div>
  <div className="superficie overflow-hidden">
   <div className="flex flex-wrap items-center gap-2 border-b p-3">
    <div className="relative w-full sm:w-64"><Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"/><Input aria-label="Buscar no painel" placeholder="Cliente ou atendimento" className="pl-9" value={search} onChange={e=>setSearch(e.target.value)}/></div>
    <Select value={status} onValueChange={setStatus}><SelectTrigger aria-label="Filtrar status" className="w-full sm:w-52"><SelectValue/></SelectTrigger><SelectContent><SelectItem value="all">Todos os status</SelectItem>{PIPELINE.map((p,i)=><SelectItem key={p} value={String(i)}>{p}</SelectItem>)}</SelectContent></Select>
    <Select value={owner} onValueChange={setOwner}><SelectTrigger aria-label="Filtrar responsável" className="w-full sm:w-52"><SelectValue/></SelectTrigger><SelectContent><SelectItem value="all">Todos os responsáveis</SelectItem>{responsaveis.map(r=><SelectItem key={r} value={r}>{r}</SelectItem>)}</SelectContent></Select>
    <Select value={filter} onValueChange={setFilter}><SelectTrigger aria-label="Filtrar prioridade" className="w-full sm:w-48"><SelectValue/></SelectTrigger><SelectContent><SelectItem value="all">Todas as prioridades</SelectItem><SelectItem value="pending">Com pendências</SelectItem><SelectItem value="due">Vencidos / hoje</SelectItem></SelectContent></Select>
    <p role="status" className="ml-auto text-2xs tabular-nums text-muted-foreground">{visible.length===cases.length?`${cases.length} casos`:`${visible.length} de ${cases.length} casos`}</p>
   </div>
   {algumFiltro&&<div className="flex flex-wrap items-center gap-1.5 border-b bg-surface-subtle px-3 py-2">
    {chips.map(ch=><span key={ch.id} className="inline-flex h-7 items-center gap-0.5 rounded-md border bg-card pl-2 pr-0.5 text-2xs font-medium"><span>{ch.rotulo}</span><button type="button" onClick={ch.limpar} aria-label={`Remover filtro ${ch.rotulo}`} className="grid size-6 cursor-pointer place-items-center rounded-sm text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"><X aria-hidden className="size-3.5"/></button></span>)}
    <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-2xs text-primary" onClick={limparFiltros}>Limpar filtros</Button>
   </div>}
   <div className="overflow-x-auto"><table className="tabela-dados min-w-[820px]"><thead><tr><CabecalhoOrdenavel rotulo="Cliente / responsável" dica="Ordenar por cliente (A–Z)" ativo={ordem?.col==='cliente'} direcao={ordem?.dir??'ascending'} ordenar={()=>ordenarPor('cliente','ascending')}/><CabecalhoOrdenavel rotulo="Status" dica="Ordenar pela etapa do caso" ativo={ordem?.col==='status'} direcao={ordem?.dir??'ascending'} ordenar={()=>ordenarPor('status','ascending')}/><CabecalhoOrdenavel rotulo="Próximo prazo" dica="Ordenar pelo prazo mais próximo (sem prazo no fim)" ativo={ordem?.col==='prazo'} direcao={ordem?.dir??'ascending'} ordenar={()=>ordenarPor('prazo','ascending')}/><CabecalhoOrdenavel rotulo="Pendências" dica="Ordenar por quantidade de pendências" ativo={ordem?.col==='pendencias'} direcao={ordem?.dir??'descending'} ordenar={()=>ordenarPor('pendencias','descending')}/><th scope="col" className="w-12"><span className="sr-only">Ações</span></th></tr></thead><tbody>{ordenados.map(c=>{const deadline=[...c.prazos].sort((a,b)=>a.data.localeCompare(b.data))[0];return <tr key={c.id}><td className="max-w-64"><p className="font-medium">{c.nome}</p><p className="mt-0.5 text-2xs text-muted-foreground">{c.atendimento} · {c.responsavel}</p></td><td><p>{PIPELINE[c.pipeline]??c.etapa}</p><p className="mt-0.5 text-2xs text-muted-foreground">{c.fase||c.area||'—'}</p></td><td className="max-w-56">{deadline?<><p className={`tabular-nums ${deadline.data<=today?'font-medium text-destructive':'text-foreground'}`}>{deadline.data.split('-').reverse().join('/')} · {deadlineState(deadline.data,today)}</p><p className="mt-0.5 text-2xs text-muted-foreground">{deadline.texto}</p></>:<span className="text-muted-foreground">Sem prazo registrado</span>}</td><td className="max-w-64">{c.pendencias.length?<details className="group"><summary className="inline-flex h-5 cursor-pointer list-none items-center gap-1 rounded-md border border-pending-border bg-pending px-1.5 text-2xs font-medium text-pending-foreground transition-colors hover:bg-warning-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden"><ChevronRight aria-hidden="true" className="size-3 transition-transform duration-150 group-open:rotate-90"/>{c.pendencias.length} pendência(s)</summary><ul className="mt-2 list-disc space-y-1 pl-4 text-2xs leading-4">{c.pendencias.map((p,i)=><li key={i}>{p}</li>)}</ul></details>:<span className="text-success-soft-foreground">Sem pendências</span>}</td><td className="text-right">{c.mine&&<Button asChild variant="ghost" size="icon-sm" title="Abrir produção" aria-label={`Abrir caso ${c.nome}`}><Link to="/producao" search={{caseId:c.id}}><ArrowUpRight/></Link></Button>}</td></tr>;})}</tbody></table></div>
   {!visible.length&&<div className="border-t px-4 py-8 text-center"><p className="text-sm text-muted-foreground">Nenhum caso encontrado.</p>{algumFiltro&&<Button type="button" variant="link" size="sm" className="mt-1 h-auto p-0 text-xs" onClick={limparFiltros}>Limpar filtros</Button>}</div>}
  </div>
 </section>}
 </div>;
}
