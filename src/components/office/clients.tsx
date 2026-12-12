// Clientes (redesenho de 03/12/2026), no formato de CRM do Studio Admin
// (https://github.com/arhamkhnz/next-shadcn-admin-dashboard, MIT), adaptado: a lista fica num cartão com a barra de busca e
// filtros dentro dele, os filtros ativos viram chips removíveis ("Filter Toolbar" de kuratlielia,
// https://21st.dev/@kuratlielia/components/filter-toolbar, MIT, via `ChipsFiltro`) e a ficha do cliente abre num painel
// lateral (Sheet do Radix), com a lista ainda à vista. O link direto `/clientes?clientId=<id>` (busca global, cadastro
// novo) continua abrindo a ficha; fechar o painel volta para `/clientes`, como o antigo "Todos os clientes".
import { useEffect, useState } from 'react';
import { PipelineSync } from './pipeline-sync';
import { listarCasos, salvarCaso } from '@/lib/casos';
import { useSuspenseQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { Link, useRouterState, useNavigate } from '@tanstack/react-router';
import { Plus, Search, RefreshCw, Download, Plug, PanelRightOpen } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Badge } from '@/components/ui/badge';
import { CabecalhoOrdenavel } from '@/components/ui/cabecalho-ordenavel';
import { clientsQuery } from '@/lib/clients-query';
import { matchesClient, type ClientRecord } from '@/lib/clients';
import { createClientCase, addClientHistory, openClientDocument } from '@/lib/clients.functions';
import { downloadBlob } from '@/lib/office-store';
import { exportarDadosCliente } from '@/lib/lgpd.functions';
import { nomeArquivoExportacao } from '@/lib/lgpd';
import { usePodeAprovar } from '@/hooks/use-pode-aprovar';
import { confirmar } from '@/components/confirmar';
import { ChipsFiltro, PageHeader, Empty, action, paginaClasse, type ChipFiltro } from './shared';
import { TextoCopiavel } from '@/components/ui/copiar';
import { dataHoraCurta } from '@/lib/atendimento';
import { ProjurisClientes } from './projuris-clientes';
import { ProjurisSync } from './projuris-sync';
import { gavetaClasse, useFocoDeRetorno } from './projuris-cadastro';
import { cn } from '@/lib/utils';

const SITUACOES: Record<string, string> = { todos: 'Todas as situações', ativo: 'Clientes ativos', atendimento: 'Em atendimento' };
const ORIGENS: Record<string, string> = { todos: 'Todas as origens', real: 'Cadastro manual', outros: 'Outras origens' };

export function ClientsPage() {
  const {data,refetch,isFetching} = useSuspenseQuery(clientsQuery());
  const qc=useQueryClient(); const [search,setSearch]=useState(''); const [status,setStatus]=useState('todos'); const [source,setSource]=useState('todos'); const [form,setForm]=useState(false);
  const selected=useRouterState({select:s=>new URLSearchParams(s.location.searchStr).get('clientId')});
  // "Novo caso" da barra superior chega como `?novo=1`: abre o mesmo cadastro do botão "Cadastrar cliente" e tira o
  // parâmetro da URL, para o voltar do navegador e o recarregar não reabrirem o formulário.
  const novo=useRouterState({select:s=>{const v=(s.location.search as {novo?:unknown}).novo;return v==='1'||v===1;}});
  const navigate=useNavigate();
  useEffect(()=>{if(!novo)return;setForm(true);void navigate({to:'/clientes',search:selected?{clientId:selected}:{},replace:true,viewTransition:false});},[novo,selected,navigate]);
  const client=data.clients.find(c=>c.id===selected||c.cases.some(k=>k.id===selected));
  const filtered=data.clients.filter(c=>matchesClient(c,search)&&(status==='todos'||c.active===(status==='ativo'))&&(source==='todos'||(source==='real'?c.cases.some(k=>k.real):c.cases.every(k=>!k.real))));
  const refresh=async()=>{await qc.invalidateQueries({queryKey:['clients-directory']});await qc.invalidateQueries({queryKey:['casos']});await qc.invalidateQueries({queryKey:['dashboard']});};
  return (
    <div className={paginaClasse}>
      <PageHeader title="Clientes" descricao={data.entireOffice?'Carteira ProJuris':'Meus clientes'}>
        <Button asChild variant="ghost"><Link to="/integracoes"><Plug/>Integração ProJuris</Link></Button>
        <Button variant="outline" onClick={()=>void refetch()} disabled={isFetching}><RefreshCw className={isFetching?'animate-spin':''}/>Atualizar</Button>
        <Button onClick={()=>setForm(true)}><Plus/>Cadastrar cliente</Button>
      </PageHeader>
      {data.entireOffice&&<ProjurisSync/>}
      {/* A lista fica sempre na tela; a ficha do cliente do Manager abre no painel lateral por cima dela. */}
      {data.entireOffice
        ?<ProjurisClientes ignorarSelecionado={!!client}/>
        :<MeusClientes clients={filtered} total={data.clients.length} selecionado={client?.id} search={search} setSearch={setSearch} status={status} setStatus={setStatus} source={source} setSource={setSource}/>}
      <ClienteGaveta client={client} refresh={refresh}/>
      <ClientForm open={form} setOpen={setForm} refresh={refresh}/>
    </div>
  );
}

/** CL-05: lista dos próprios clientes (perfis que não veem a carteira ProJuris), com os filtros já calculados na página. */
function MeusClientes({clients,total,selecionado,search,setSearch,status,setStatus,source,setSource}:{clients:ClientRecord[];total:number;selecionado:string|undefined;search:string;setSearch:(v:string)=>void;status:string;setStatus:(v:string)=>void;source:string;setSource:(v:string)=>void}) {
  // Ordenação pelos cabeçalhos: só a ordem de exibição (sem escolha, fica a ordem alfabética que já vem dos dados).
  const [ordem,setOrdem]=useState<{col:'nome'|'casos';dir:'ascending'|'descending'}|null>(null);
  const ordenarPor=(col:'nome'|'casos',natural:'ascending'|'descending')=>setOrdem(o=>o?.col===col?{col,dir:o.dir==='ascending'?'descending':'ascending'}:{col,dir:natural});
  const ordenados=!ordem?clients:[...clients].sort((a,b)=>{const r=ordem.col==='nome'?a.name.localeCompare(b.name,'pt-BR'):a.cases.length-b.cases.length;return ordem.dir==='ascending'?r:-r;});
  const chips=[
    status!=='todos'&&{id:'situacao',rotulo:`Situação: ${SITUACOES[status]??status}`,limpar:()=>setStatus('todos')},
    source!=='todos'&&{id:'origem',rotulo:`Origem: ${ORIGENS[source]??source}`,limpar:()=>setSource('todos')},
  ].filter((x):x is ChipFiltro=>!!x);
  const limparFiltros=()=>{setSearch('');setStatus('todos');setSource('todos');};
  return (
    <section aria-labelledby="meus-clientes-titulo" className="superficie entrada-suave min-w-0 overflow-hidden">
      <h2 id="meus-clientes-titulo" className="sr-only">Meus clientes</h2>
      <div className="flex flex-wrap items-center gap-2 border-b p-3">
        <div className="relative w-full sm:w-72"><Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"/><Input aria-label="Buscar nos meus clientes" placeholder="Nome, CPF, celular, petição ou processo" className="pl-9" value={search} onChange={e=>setSearch(e.target.value)}/></div>
        <Select value={status} onValueChange={setStatus}><SelectTrigger aria-label="Filtrar situação do cliente" className="w-full sm:w-48"><SelectValue/></SelectTrigger><SelectContent><SelectItem value="todos">Todas as situações</SelectItem><SelectItem value="ativo">Clientes ativos</SelectItem><SelectItem value="atendimento">Em atendimento</SelectItem></SelectContent></Select>
        <Select value={source} onValueChange={setSource}><SelectTrigger aria-label="Filtrar origem do cadastro" className="w-full sm:w-48"><SelectValue/></SelectTrigger><SelectContent><SelectItem value="todos">Todas as origens</SelectItem><SelectItem value="real">Cadastro manual</SelectItem><SelectItem value="outros">Outras origens</SelectItem></SelectContent></Select>
      </div>
      <ChipsFiltro chips={chips} ativo={chips.length>0||search!==''} limparTudo={limparFiltros}/>
      {clients.length?(
        <div className="overflow-x-auto">
          <table className="tabela-dados min-w-[720px]">
            <thead>
              <tr>
                <CabecalhoOrdenavel rotulo="Cliente" dica="Ordenar por cliente (A–Z)" ativo={ordem?.col==='nome'} direcao={ordem?.dir??'ascending'} ordenar={()=>ordenarPor('nome','ascending')}/>
                <th scope="col">CPF</th>
                <th scope="col">Celular</th>
                <CabecalhoOrdenavel rotulo="Casos" dica="Ordenar por quantidade de casos" ativo={ordem?.col==='casos'} direcao={ordem?.dir??'descending'} ordenar={()=>ordenarPor('casos','descending')} className="num"/>
                <th scope="col">Situação</th>
                <th scope="col" className="w-12"><span className="sr-only">Ações</span></th>
              </tr>
            </thead>
            <tbody>
              {ordenados.map(c=>(
                <tr key={c.id} className={cn(selecionado===c.id&&'bg-accent hover:bg-accent')}>
                  <td className="max-w-72"><Link to="/clientes" search={{clientId:c.id}} className="font-medium text-primary underline-offset-2 hover:underline">{c.name}</Link></td>
                  <td className="whitespace-nowrap tabular-nums">{c.cpf||<span className="text-muted-foreground">Não informado</span>}</td>
                  <td className="whitespace-nowrap tabular-nums">{c.phone||<span className="text-muted-foreground">Não informado</span>}</td>
                  <td className="num tabular-nums">{c.cases.length}</td>
                  <td><Badge variant={c.active?'success':'secondary'}>{c.active?'Cliente ativo':'Em atendimento'}</Badge></td>
                  <td className="text-right"><Button asChild variant="ghost" size="icon-sm" title="Abrir ficha do cliente"><Link to="/clientes" search={{clientId:c.id}} aria-label={`Abrir ficha de ${c.name}`}><PanelRightOpen/></Link></Button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ):(
        <div className="flex justify-center px-4 py-8"><Empty compacto text={total?'Nenhum cliente corresponde à busca e aos filtros.':'Nenhum cliente cadastrado ainda. Use "Cadastrar cliente" para começar.'}/></div>
      )}
      <p className="border-t px-3 py-2 text-2xs text-muted-foreground">{clients.length} de {total} {total===1?'cliente':'clientes'} · A carteira ProJuris completa é exibida para a advogada sênior e a administração.</p>
    </section>
  );
}

/** Painel lateral com a ficha do cliente do Manager; aberto pela URL (`clientId`) e fechado voltando para `/clientes`. */
function ClienteGaveta({client,refresh}:{client:ClientRecord|undefined;refresh:()=>Promise<void>}) {
  const navigate=useNavigate(); const foco=useFocoDeRetorno();
  return (
    <Sheet open={!!client} onOpenChange={v=>{if(!v)void navigate({to:'/clientes',search:{}});}}>
      {client&&(
        <SheetContent side="right" aria-describedby={undefined} onOpenAutoFocus={foco.onOpenAutoFocus} onCloseAutoFocus={foco.onCloseAutoFocus} className={gavetaClasse('sm:max-w-4xl')}>
          <ClientDetails key={client.id} client={client} refresh={refresh}/>
        </SheetContent>
      )}
    </Sheet>
  );
}

/** Número depois do rótulo da aba (12px, neutro), com o texto equivalente para leitor de tela. */
function ContadorAba({n,singular,plural}:{n:number;singular:string;plural:string}) {
  return <><span aria-hidden className="ml-1.5 text-2xs font-normal tabular-nums text-muted-foreground">{n}</span><span className="sr-only">, {n} {n===1?singular:plural}</span></>;
}

function ClientDetails({client,refresh}:{client:ClientRecord;refresh:()=>Promise<void>}) {
  const [caseId,setCaseId]=useState(client.cases[0]?.id??''); const [note,setNote]=useState(''); const [busy,setBusy]=useState(false); const add=useServerFn(addClientHistory);const open=useServerFn(openClientDocument);const c=client.cases.find(k=>k.id===caseId);
  const facts:[string,string|undefined][]=c?[['CPF',client.cpf],['RG',client.rg],['Celular',client.phone],['E-mail',c.email],['Endereço',c.address],['Responsável',c.responsible]]:[];
  const processos=c?(c.work.cnj?1:0)+c.processes.length:0;
  // A07: exportação dos dados do cliente (todos os casos), só sênior/admin; o servidor confere o papel e registra.
  const gestor=usePodeAprovar(); const exportarFn=useServerFn(exportarDadosCliente); const [exportando,setExportando]=useState(false);
  const exportar=async()=>{
    if(!(await confirmar({titulo:'Exportar os dados do cliente?',descricao:`Gera um arquivo JSON com o que o MANAGER ADV guarda sobre ${client.name}: conversas, checklist, trabalho jurídico e a lista de arquivos. A exportação fica registrada.`,confirmar:'Exportar'})))return;
    setExportando(true);
    await action('Exportar dados do cliente',async()=>{const r=await exportarFn({data:{casoIds:client.cases.map(k=>k.id)}});downloadBlob(new Blob([JSON.stringify(r,null,2)],{type:'application/json'}),nomeArquivoExportacao(client.name,new Date()));});
    setExportando(false);
  };
  return (
    <>
      <SheetHeader className="space-y-0 border-b px-4 py-4 pr-14 text-left sm:px-6">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <SheetTitle>{client.name}</SheetTitle>
          <Badge variant={client.active?'success':'secondary'}>{client.active?'Cliente ativo':'Em atendimento'}</Badge>
        </div>
        <div className="mt-0.5 flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-muted-foreground">{client.cases.length} {client.cases.length===1?'caso':'casos'}</p>
          {gestor&&<Button size="sm" variant="outline" disabled={exportando} onClick={()=>void exportar()}><Download/>Exportar dados (LGPD)</Button>}
        </div>
      </SheetHeader>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-6">
        {c&&<>
          <section aria-labelledby="cliente-dados" className="mb-5 border-b pb-5">
            <h3 id="cliente-dados" className="section-title mb-3">Dados do cliente</h3>
            <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
              {facts.map(([label,value])=>(
                <div key={label} className="min-w-0">
                  <dt className="text-2xs text-muted-foreground">{label}</dt>
                  <dd className="mt-0.5 break-words text-sm">{value?(label==='CPF'||label==='Celular'?<TextoCopiavel valor={value} rotulo={label==='CPF'?'CPF':'celular'} className="tabular-nums"/>:value):<span className="text-muted-foreground">Não informado</span>}</dd>
                </div>
              ))}
            </dl>
          </section>
          <section aria-labelledby="cliente-etapas" className="mb-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h3 id="cliente-etapas" className="section-title">Etapas do caso</h3>
              <Select value={c.id} onValueChange={setCaseId}><SelectTrigger aria-label="Caso do cliente" className="w-full sm:w-80"><SelectValue/></SelectTrigger><SelectContent>{client.cases.map(k=><SelectItem key={k.id} value={k.id}>{k.caseTitle||k.attendance||k.id}</SelectItem>)}</SelectContent></Select>
            </div>
            <PipelineSync caseId={c.id} stage={c.pipeline??0} syncs={c.syncs??[]} disabled={!c.mine} onSync={c.mine?async(i,s)=>{const original=(await listarCasos()).find(k=>k.id===c.id);if(!original)throw new Error("Caso indisponível.");const syncs=[...original.syncs];syncs[i]=s;await salvarCaso(original,{...original,syncs});await refresh();}:undefined}/>
          </section>
          <Tabs defaultValue="processos">
            <TabsList className="mb-4 h-auto max-w-full flex-wrap justify-start">
              <TabsTrigger value="processos">Casos e processos<ContadorAba n={processos} singular="processo" plural="processos"/></TabsTrigger>
              <TabsTrigger value="documentos">Documentos<ContadorAba n={c.work.arquivos?.length??0} singular="arquivo" plural="arquivos"/></TabsTrigger>
              <TabsTrigger value="historico">Histórico<ContadorAba n={c.history?.length??0} singular="registro" plural="registros"/></TabsTrigger>
            </TabsList>
            <TabsContent value="processos">
              <h3 className="section-title mb-3">{c.caseTitle||c.attendance||'Caso'}</h3>
              <div className="mb-3 flex flex-wrap items-end justify-between gap-x-6 gap-y-3 rounded-lg border p-4">
                <div className="min-w-0 space-y-2 text-sm">
                  <p>{c.work.area||'Área não definida'} · {c.work.fase||'Atendimento inicial'}</p>
                  <div className="flex flex-wrap gap-x-6 gap-y-1"><div><span className="text-muted-foreground">Petição:</span> {c.petitionNumber||'Não informada'}</div><div><span className="text-muted-foreground">Protocolo:</span> {c.work.recibo||'Não informado'}</div></div>
                </div>
                {c.mine&&<Button asChild variant="outline" size="sm"><Link to="/producao" search={{caseId:c.id}}>Abrir produção</Link></Button>}
              </div>
              {c.work.cnj||c.processes.length?(
                <ul className="divide-y rounded-lg border">
                  {c.work.cnj&&<li className="px-4 py-2.5 text-sm tabular-nums">{c.work.cnj} · {c.work.vara||c.work.tribunal}</li>}
                  {c.processes.map((p,i)=><li key={i} className="px-4 py-2.5 text-sm"><p className="font-medium tabular-nums"><TextoCopiavel valor={p.cnj} rotulo="número do processo"/></p><p>{p.vara}</p><p className="text-xs text-muted-foreground">{p.status}</p></li>)}
                </ul>
              ):<Empty text="Nenhum processo vinculado."/>}
            </TabsContent>
            <TabsContent value="documentos">
              {c.work.arquivos?.length?(
                <ul className="mb-6 divide-y rounded-lg border">
                  {c.work.arquivos.map(f=><li key={f.id} className="flex items-center justify-between gap-3 px-4 py-2"><span className="min-w-0 break-all text-sm">{f.nome}</span><Button variant="outline" size="sm" disabled={busy} onClick={()=>action('Baixar documento',async()=>{setBusy(true);try{const r=await open({data:{caseId:c.id,fileId:f.id}});downloadBlob(new Blob([Uint8Array.from(atob(r.base64),v=>v.charCodeAt(0))],{type:r.mime}),r.name);}finally{setBusy(false);}})}><Download/>Baixar</Button></li>)}
                </ul>
              ):<div className="mb-6"><Empty text="Nenhum arquivo guardado neste caso."/></div>}
              <section aria-labelledby="cliente-checklist">
                <h3 id="cliente-checklist" className="section-title mb-3">Checklist</h3>
                {c.checklist.length?<ul className="divide-y rounded-lg border">{c.checklist.map((d,i)=><li key={i} className="flex items-center gap-2 px-4 py-2 text-sm"><Badge variant={d.recebido?'success':'warning'}>{d.recebido?'Recebido':'Pendente'}</Badge><span className="min-w-0">{d.nome}</span></li>)}</ul>:null}
              </section>
            </TabsContent>
            <TabsContent value="historico">
              {c.history?.length?(
                <ol className="rounded-lg border px-4 py-1">
                  {[...c.history].reverse().map((h,i)=><li key={i} className="relative ml-1 border-l py-2.5 pl-5"><span aria-hidden="true" className="absolute -left-[4.5px] top-4 size-2 rounded-full bg-primary"/><p className="text-2xs tabular-nums text-muted-foreground">{h.data.includes('T')?<time dateTime={h.data}>{dataHoraCurta(h.data)}</time>:h.data}</p><p className="mt-0.5 whitespace-pre-wrap text-sm">{h.evento}</p></li>)}
                </ol>
              ):<Empty text="Nenhum registro de histórico."/>}
              {c.mine&&<form className="mt-4 space-y-2" onSubmit={e=>{e.preventDefault();void action('Registrar histórico',async()=>{setBusy(true);try{await add({data:{caseId:c.id,note}});setNote('');await refresh();}finally{setBusy(false);}});}}><Label htmlFor="history-note">Novo registro</Label><Textarea id="history-note" value={note} onChange={e=>setNote(e.target.value)} required minLength={3}/><Button disabled={busy||note.trim().length<3}><Plus/>Registrar histórico</Button></form>}
            </TabsContent>
          </Tabs>
        </>}
      </div>
    </>
  );
}

function ClientForm({open,setOpen,refresh}:{open:boolean;setOpen:(v:boolean)=>void;refresh:()=>Promise<void>}) {
 const create=useServerFn(createClientCase);const navigate=useNavigate();const [busy,setBusy]=useState(false);
 return <Dialog open={open} onOpenChange={v=>{if(!busy)setOpen(v);}}><DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto"><DialogHeader><DialogTitle>Cadastrar cliente e caso</DialogTitle></DialogHeader><form className="grid gap-x-4 gap-y-3 sm:grid-cols-2" onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);void action('Salvar cliente e caso',async()=>{setBusy(true);try{const r=await create({data:{name:String(f.get('name')??''),cpf:String(f.get('cpf')??''),rg:String(f.get('rg')??''),phone:String(f.get('phone')??''),email:String(f.get('email')??''),address:String(f.get('address')??''),caseTitle:String(f.get('caseTitle')??''),petitionNumber:String(f.get('petitionNumber')??''),stage:f.get('stage')==='ativo'?'ativo':'inicial'}});await refresh();setOpen(false);await navigate({to:'/clientes',search:{clientId:r.id}});}finally{setBusy(false);}});}}>{[['name','Nome completo',true],['cpf','CPF',false],['rg','RG',false],['phone','Celular',true],['email','E-mail',false],['address','Endereço',false],['caseTitle','Título do caso',true],['petitionNumber','Número da petição',false]].map(([name,label,required])=><div key={String(name)} className="space-y-1.5"><Label htmlFor={`client-${name}`}>{label}{required?' *':''}</Label><Input id={`client-${name}`} name={String(name)} type={name==='email'?'email':'text'} required={required===true} minLength={name==='phone'?8:required?3:undefined}/></div>)}<div className="space-y-1.5"><Label htmlFor="client-stage">Status</Label><select id="client-stage" name="stage" className="h-9 w-full cursor-pointer rounded-md border border-input bg-card px-3 text-sm shadow-xs transition-[border-color,box-shadow] duration-(--motion-fast) focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/25"><option value="inicial">Em atendimento</option><option value="ativo">Ativo</option></select></div><div className="flex items-end justify-end"><Button disabled={busy}><Plus/>{busy?'Salvando…':'Salvar cliente e caso'}</Button></div></form></DialogContent></Dialog>;
}
