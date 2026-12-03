import { useRouterState } from '@tanstack/react-router';
import { useEffect, useId, useState, type ReactNode } from 'react';
import { Loader2, RefreshCw, FolderOpen, ChevronsUpDown, Check, X, type LucideIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { TextoCopiavel } from '@/components/ui/copiar';
import { useAprovacaoMaterial, useOffice } from '@/hooks/use-office';
import { PIPELINE, type Conversa } from '@/lib/mock-data';
import { cn } from '@/lib/utils';
import { SkeletonPagina } from '@/components/skeletons';
import { FioEtapas } from './fio-etapas';
export type Office = ReturnType<typeof useOffice>;
// Cabeçalho de página: título de 24px (EB Garamond), descrição opcional em uma linha e ações à direita.
export function PageHeader({title,descricao,children}:{title:string;descricao?:ReactNode;children?:ReactNode}) {return <header className="mb-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-2"><div className="min-w-0"><h1 className="text-balance text-2xl font-semibold leading-tight">{title}</h1>{descricao&&<p className="mt-0.5 text-xs text-muted-foreground">{descricao}</p>}</div>{children&&<div className="flex flex-wrap items-center gap-2">{children}</div>}</header>;}
// Contêiner padrão das páginas: largura máxima de 1560px e margens de 16/24/32px conforme a largura da tela.
export const paginaClasse = "mx-auto w-full max-w-[var(--page-max)] px-4 py-5 md:px-6 lg:px-8 lg:py-6";

/**
 * Seletor do caso (refinamento de 01/12/2026): um só controle para buscar e escolher o caso, no lugar do campo de busca
 * + lista que faziam a mesma coisa em dois passos. A busca considera nome, código do atendimento e título do caso.
 */
export function SeletorCaso({casos,atual,onChange}:{casos:Conversa[];atual:Conversa;onChange:(id:string)=>void}) {
  const [aberto,setAberto]=useState(false);
  return (
    <Popover open={aberto} onOpenChange={setAberto}>
      <PopoverTrigger asChild>
        <Button variant="outline" role="combobox" aria-expanded={aberto} aria-label={`Selecionar caso: ${atual.nome}`} className="h-9 w-full min-w-0 justify-between gap-2 px-3 font-normal sm:w-80">
          <span className="min-w-0 truncate text-left"><span className="font-medium">{atual.nome}</span></span>
          <ChevronsUpDown aria-hidden className="size-4 shrink-0 text-muted-foreground"/>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[min(26rem,calc(100vw-2rem))] p-0">
        <Command>
          <CommandInput aria-label="Buscar caso" placeholder="Buscar por cliente ou código…"/>
          <CommandList className="max-h-[min(22rem,60vh)]">
            <CommandEmpty>Nenhum caso encontrado.</CommandEmpty>
            {casos.map(k=>(
              <CommandItem key={k.id} value={`${k.nome} ${k.atendimento} ${k.tituloCaso??''} ${k.id}`} onSelect={()=>{onChange(k.id);setAberto(false);}} className="items-start gap-2 py-2">
                <Check aria-hidden className={cn('mt-0.5 text-primary',k.id===atual.id?'opacity-100':'opacity-0')}/>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{k.nome}</span>
                  <span className="block truncate text-2xs text-muted-foreground">{k.atendimento} · {PIPELINE[k.etapaPipeline]??'Sem etapa'}</span>
                </span>
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

// semCaso (TR-05/CF-06): telas que não usam o caso selecionado ficam sem seletor e não travam quando não há casos.
// fio (NV-02): mostra o fio das 10 etapas do caso selecionado na barra fixa do seletor; 'texto' mostra só a etapa atual
// em texto (a Produção tem a trilha completa das etapas logo abaixo, e o fio seria a mesma informação repetida).
// acoes: controles da página que ficam no cabeçalho, à direita do título (ex.: Caso/Quadro na Produção).
type OfficePageProps={title:string;descricao?:ReactNode;acoes?:ReactNode;semCaso?:false;fio?:boolean|'texto';children:(office:Office,c:Conversa)=>ReactNode}|{title:string;descricao?:ReactNode;acoes?:ReactNode;semCaso:true;fio?:undefined;children:(office:Office)=>ReactNode};
export function OfficePage(props:OfficePageProps) {
  const {title}=props;
  const dados=useOffice();
  const requested=useRouterState({select:s=>new URLSearchParams(s.location.searchStr).get('caseId')});
  const [id,setId]=useState(requested??'');
  useEffect(()=>{if(requested)setId(requested);},[requested]);
  const c=dados.cases.find(c=>c.id===(id||requested))??dados.cases[0];
  // Aprovação jurídica só do caso aberto (antes: uma consulta por caso do escritório a cada minuto).
  const approvals=useAprovacaoMaterial(props.semCaso===true?undefined:c?.id);
  const office={...dados,approvals};
  const etapa=c?Math.min(Math.max(Math.trunc(c.etapaPipeline)||0,0),PIPELINE.length-1):0;
  return (
    <div className={paginaClasse}>
      <PageHeader title={title} descricao={props.descricao}>{props.acoes}</PageHeader>
      {office.loading?<SkeletonPagina rotulo={props.semCaso===true?'Carregando…':'Carregando casos…'}/>
      :office.error?<div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg border border-destructive-border bg-destructive-soft px-3 py-2.5 text-sm text-destructive-soft-foreground">Não foi possível carregar os dados.<Button variant="outline" size="sm" onClick={()=>office.retry()}><RefreshCw/>Tentar novamente</Button></div>
      :props.semCaso===true?props.children(office)
      :!c?<Empty text="Nenhum caso disponível." dica="Os casos aparecem aqui depois do primeiro atendimento ou do cadastro em Clientes."/>
      :<>
        {/* Barra do caso, fixa sob o cabeçalho: qual caso está aberto e em que etapa ele está. Uma linha em telas largas. */}
        <div data-barra-caso className="sticky top-[var(--header-h)] z-20 -mx-4 mb-5 border-b bg-background/95 px-4 py-2 backdrop-blur-sm md:-mx-6 md:px-6 lg:-mx-8 lg:px-8">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <div className="flex min-w-0 flex-1 basis-72 items-center gap-3">
              <SeletorCaso casos={office.cases} atual={c} onChange={setId}/>
              <TextoCopiavel valor={c.atendimento} rotulo="código do atendimento" className="hidden shrink-0 text-xs tabular-nums text-muted-foreground sm:inline-flex"><span title="Código do atendimento">{c.atendimento}</span></TextoCopiavel>
              {office.busy&&<Loader2 aria-label="Salvando" className="size-4 shrink-0 animate-spin text-primary"/>}
            </div>
            {props.fio===true&&<FioEtapas key={c.id} etapa={c.etapaPipeline} className="w-full min-w-0 xl:w-[30rem] 2xl:w-[36rem]"/>}
            {props.fio==='texto'&&<p className="text-xs text-muted-foreground"><span className="font-semibold text-foreground">{PIPELINE[etapa]}</span> · etapa {etapa+1} de {PIPELINE.length}</p>}
          </div>
        </div>
        <div key={c.id}>{props.children(office,c)}</div>
      </>}
    </div>
  );
}
// Estado vazio: diz o que falta e, quando houver, o próximo passo (dica) ou a ação. `compacto` para dentro de listas e
// superfícies (uma linha, sem moldura tracejada).
export function Empty({text,dica,acao,compacto=false}:{text:string;dica?:ReactNode;acao?:ReactNode;compacto?:boolean}) {if(compacto)return <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-1 py-2 text-sm text-muted-foreground"><span>{text}</span>{dica&&<span className="text-xs">{dica}</span>}{acao}</div>;return <div className="flex min-h-28 flex-col items-center justify-center gap-2 rounded-lg border border-dashed py-6 text-center text-muted-foreground"><FolderOpen aria-hidden className="size-6 text-graphite-400"/><p className="text-sm">{text}</p>{dica&&<p className="max-w-md text-xs">{dica}</p>}{acao&&<div className="mt-1">{acao}</div>}</div>;}
export function Section({title,children,acoes}:{title:string;children:ReactNode;acoes?:ReactNode}) {return <section className="mb-6 min-w-0">{acoes?<div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h2 className="section-title">{title}</h2><div className="flex flex-wrap items-center gap-2">{acoes}</div></div>:<h2 className="section-title mb-3">{title}</h2>}{children}</section>;}

/**
 * Cabeçalho de bloco (redesenho de 03/12/2026, cartão do Studio Admin, MIT): faixa de 48px com borda embaixo, título de
 * seção (15px) com ícone opcional, uma linha de descrição opcional e as ações à direita. `nivel` 3 para blocos dentro de
 * uma seção que já tem título h2.
 */
export function CabecalhoBloco({id,icone:Icone,titulo,descricao,nivel=2,children}:{id?:string|undefined;icone?:LucideIcon|undefined;titulo:ReactNode;descricao?:ReactNode;nivel?:2|3|undefined;children?:ReactNode}) {
  const Titulo=nivel===3?'h3':'h2';
  return (
    <div className="flex min-h-12 flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b px-4 py-2">
      <div className="min-w-0">
        <Titulo id={id} className="section-title flex items-center gap-2">{Icone&&<Icone aria-hidden className="size-4 shrink-0 text-primary"/>}{titulo}</Titulo>
        {descricao&&<p className="mt-0.5 text-2xs text-muted-foreground">{descricao}</p>}
      </div>
      {children&&<div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">{children}</div>}
    </div>
  );
}

/**
 * Bloco de conteúdo: superfície branca com `CabecalhoBloco` e o conteúdo abaixo, sem margem interna (cada conteúdo põe a
 * sua: lista com linhas de px-4, tabela de ponta a ponta, formulário com p-4). Um nível só: nada de bloco dentro de bloco.
 */
export function Bloco({titulo,icone,descricao,acoes,nivel,className,children}:{titulo:ReactNode;icone?:LucideIcon;descricao?:ReactNode;acoes?:ReactNode;nivel?:2|3;className?:string;children:ReactNode}) {
  const id=useId();
  return <section aria-labelledby={id} className={cn('superficie min-w-0 overflow-hidden',className)}><CabecalhoBloco id={id} icone={icone} titulo={titulo} descricao={descricao} nivel={nivel}>{acoes}</CabecalhoBloco>{children}</section>;
}

export type ChipFiltro={id:string;rotulo:string;limpar:()=>void};
/**
 * Filtros ativos de uma tabela como chips removíveis, com "Limpar filtros" no fim. Referência: "Filter Toolbar" de
 * kuratlielia no 21st.dev (https://21st.dev/@kuratlielia/components/filter-toolbar, MIT), reescrito sem `motion`; cada
 * chip tem o botão "Remover filtro …" de 24px. Não aparece quando não há filtro (`ativo` cobre a busca, que já se vê no
 * próprio campo e não vira chip).
 */
export function ChipsFiltro({chips,ativo=chips.length>0,limparTudo}:{chips:ChipFiltro[];ativo?:boolean;limparTudo:()=>void}) {
  if(!ativo)return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5 border-b bg-surface-subtle px-3 py-2">
      {chips.map(ch=>(
        <span key={ch.id} className="inline-flex h-7 items-center gap-0.5 rounded-md border bg-card pl-2 pr-0.5 text-2xs font-medium">
          <span>{ch.rotulo}</span>
          <button type="button" onClick={ch.limpar} aria-label={`Remover filtro ${ch.rotulo}`} className="grid size-6 cursor-pointer place-items-center rounded-sm text-muted-foreground outline-none transition-colors duration-[var(--motion-quick)] hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"><X aria-hidden className="size-3.5"/></button>
        </span>
      ))}
      <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-2xs text-primary" onClick={limparTudo}>Limpar filtros</Button>
    </div>
  );
}
// Indicador de alterações não salvas (o aviso de saída fica em hooks/use-aviso-sem-salvar.ts).
export function AvisoNaoSalvo(){return <span role="status" className="inline-flex items-center gap-1.5 text-xs font-medium text-pending-foreground"><span aria-hidden className="size-1.5 rounded-full bg-pending-strong"/>Alterações não salvas</span>;}
export { executar as action } from '@/lib/executar';
