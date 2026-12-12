// Contencioso (redesenho de 03/12/2026). Referências, adaptadas e reescritas sem dependência nova:
// - Estrutura de tabela do Studio Admin (https://github.com/arhamkhnz/next-shadcn-admin-dashboard, MIT): a barra de
//   busca e filtros, os chips, a contagem e a paginação ficam dentro do cartão da tabela.
// - "Data Table Toolbar" de Victor Mesquita (https://21st.dev/@skovhm/components/data-table-toolbar, MIT) e "Filter
//   Toolbar" de kuratlielia (https://21st.dev/@kuratlielia/components/filter-toolbar, MIT, via `ChipsFiltro`): cada
//   filtro ativo vira um chip removível. Nenhuma coluna é escondida.
// - "Activity Timeline" de Oliver (https://21st.dev/@olewandowski1/components/timeline-3, MIT-0): andamentos agrupados
//   por dia em `<ol>`, `<time datetime>`, data absoluta sempre ao lado da relativa ("hoje", "ontem") e ícones lucide.
// Filtros continuam na URL (`filtrosContencioso`), com os mesmos dados, a mesma sincronização e o mesmo acesso de antes.
import { Fragment, useDeferredValue, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, defaultParseSearch, useNavigate, useRouter, useRouterState } from '@tanstack/react-router';
import type { ErrorComponentProps } from '@tanstack/react-router';
import { useSuspenseQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { RefreshCw, ArrowLeft, ArrowRight, ChevronDown, ChevronLeft, ChevronRight, Search, Loader2, Scale, FileText, X, SlidersHorizontal, Bell, CalendarClock, Timer, Lock, History } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { TextoCopiavel } from '@/components/ui/copiar';
import { CabecalhoOrdenavel } from '@/components/ui/cabecalho-ordenavel';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Label } from '@/components/ui/label';
import { Badge, badgeVariants } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { Bloco, ChipsFiltro, PageHeader, Empty, paginaClasse, type ChipFiltro } from './shared';
import { SecaoRecolhivel, TextoExpansivel, EstadoServico } from './blocos';
import { contenciosoQuery } from '@/lib/contencioso-query';
import { sincronizarProjurisManual } from '@/lib/projuris-sync.functions';
import { dataLegivel } from '@/lib/projuris/processos';
import { dataHoraCurta } from '@/lib/atendimento';
import { localDay } from '@/lib/dashboard';
import type { FiltrosContencioso, MovimentoContencioso } from '@/lib/contencioso';
import { filtrosContencioso } from '@/lib/contencioso';
// Lê os filtros com o mesmo formato do roteador: uma busca só com números (CPF, CNJ) vem entre aspas na URL e,
// lida como texto cru, chegava à tela e ao servidor com as aspas. Textos ficam texto; só a página é número.
const paramsDaUrl = (str: string) => Object.fromEntries(Object.entries(defaultParseSearch(str) as Record<string, unknown>).map(([k, v]) => [k, k === 'pagina' || typeof v === 'string' ? v : v == null ? '' : String(v)]));
import { toast } from 'sonner';

const ORDENS: Record<FiltrosContencioso['ordem'], string> = { recente: 'Mais recentes', antigo: 'Mais antigos', cliente: 'Cliente A–Z', numero: 'Número CNJ' };
const dataBr = (iso: string) => iso.split('-').reverse().join('/');
const dobrar = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
// Intimações, audiências, perícias e prazos continuam à vista mesmo com o texto recolhido. A etiqueta só diz que a
// palavra está no tipo ou no texto original da movimentação; não interpreta, não resume e não troca o texto.
const DESTAQUES = [
  { rotulo: 'Intimação', re: /\bintimac(?:ao|oes)\b|\bintimad[oa]s?\b/, Icone: Bell },
  { rotulo: 'Audiência', re: /\baudiencias?\b/, Icone: CalendarClock },
  { rotulo: 'Perícia', re: /\bpericias?\b/, Icone: CalendarClock },
  { rotulo: 'Prazo', re: /\bprazos?\b/, Icone: Timer },
] as const;
function destaquesDe(a: { tipo?: string | undefined; descricao: string }) {
  const tipo = dobrar(a.tipo ?? ''); const texto = dobrar(a.descricao);
  return { doTipo: DESTAQUES.find(x => x.re.test(tipo)), noTexto: DESTAQUES.filter(x => !x.re.test(tipo) && x.re.test(texto)) };
}
// Rótulo relativo do dia ("hoje", "ontem", "há 3 dias"), só até uma semana e sempre ao lado da data absoluta.
function relativoDoDia(iso: string, hoje: string) {
  const dias = Math.round((Date.parse(`${hoje}T12:00:00Z`) - Date.parse(`${iso}T12:00:00Z`)) / 864e5);
  if (!Number.isFinite(dias) || dias < 0 || dias > 6) return null;
  return dias === 0 ? 'hoje' : dias === 1 ? 'ontem' : `há ${dias} dias`;
}
const diaDaSemana = (iso: string) => { const d = new Date(`${iso}T12:00:00`); return Number.isFinite(d.getTime()) ? d.toLocaleDateString('pt-BR', { weekday: 'long' }) : null; };
type Referencia = { codigo: number; numero: string | null; clientes: { codigo: number; nome: string }[] };

export function ContenciosoPage({ filtros: filtrosIniciais, modo, codigo }: { filtros: FiltrosContencioso; modo: 'processos' | 'andamentos' | 'ficha'; codigo?: number }) {
  const searchStr = useRouterState({ select: s => s.location.searchStr });
  const filtros = filtrosContencioso.parse({ ...filtrosIniciais, ...paramsDaUrl(searchStr) });
  // CO-04: a lista atual continua na tela (com indicador) enquanto a dos novos filtros carrega; os campos já mostram os filtros novos.
  const searchStrDados = useDeferredValue(searchStr); const atualizando = searchStrDados !== searchStr;
  const filtrosDados = atualizando ? filtrosContencioso.parse({ ...filtrosIniciais, ...paramsDaUrl(searchStrDados) }) : filtros;
  const { data: d } = useSuspenseQuery(contenciosoQuery(filtrosDados, modo, codigo));
  const navigate = useNavigate(); const qc = useQueryClient(); const sincronizar = useServerFn(sincronizarProjurisManual);
  const [busy, setBusy] = useState(false); const [progresso, setProgresso] = useState('');
  const alterar = (mudanca: Partial<FiltrosContencioso>) => {
    const search = { ...filtros, pagina: 0, ...mudanca };
    if (modo === 'ficha' && codigo) void navigate({ to: '/contencioso/processos/$codigo', params: { codigo: String(codigo) }, search });
    else if (modo === 'andamentos') void navigate({ to: '/contencioso/andamentos', search });
    else void navigate({ to: '/contencioso/processos', search });
  };
  // CO-04: a busca fica no campo enquanto se digita e só vai para a URL (recarregando a lista) após 300 ms sem teclar.
  const [busca, setBusca] = useState(filtros.busca); const buscaEnviada = useRef(filtros.busca);
  const alterarRef = useRef(alterar); useEffect(() => { alterarRef.current = alterar; });
  useEffect(() => { if (filtros.busca !== buscaEnviada.current) { buscaEnviada.current = filtros.busca; setBusca(filtros.busca); } }, [filtros.busca]);
  useEffect(() => {
    if (busca === buscaEnviada.current) return;
    const t = window.setTimeout(() => { buscaEnviada.current = busca; alterarRef.current({ busca }); }, 300);
    return () => window.clearTimeout(t);
  }, [busca]);
  const limparFiltros = () => { buscaEnviada.current = ''; setBusca(''); alterar({ busca: '', cliente: '', tribunal: '', situacao: '', processo: '', inicio: '', fim: '' }); };
  // Filtros mais usados ficam à vista; período e ordenação ficam numa área que abre com um clique. Fechada, ela mostra
  // o que está ativo (etiquetas removíveis) e quantos filtros avançados há.
  const [maisFiltros, setMaisFiltros] = useState(false);
  const filtrosAtivos = busca !== '' || !!(filtros.busca || filtros.cliente || filtros.tribunal || filtros.situacao || filtros.processo || filtros.inicio || filtros.fim);
  const periodoTexto = filtros.inicio && filtros.fim ? `${dataBr(filtros.inicio)} a ${dataBr(filtros.fim)}` : filtros.inicio ? `a partir de ${dataBr(filtros.inicio)}` : filtros.fim ? `até ${dataBr(filtros.fim)}` : '';
  const avancados = (periodoTexto ? 1 : 0) + (filtros.ordem !== 'recente' ? 1 : 0);
  const atualizar = async (escopo: 'cadastros' | 'geral' | 'individual') => {
    if (busy) return; setBusy(true);
    let novas = 0, falhas = 0, completos = 0;
    try {
      if (escopo === 'cadastros') {
        setProgresso('Importando processos e cadastros…'); const r = await sincronizar({ data: {} }); if (!r.ok) throw new Error(r.erro);
        toast.success(`${r.total} clientes atualizados; processos vinculados preservados.`);
      } else {
        const fila = escopo === 'individual' && codigo ? [codigo] : d.fila;
        for (const [i, id] of fila.entries()) {
          setProgresso(`Sincronizando processo ${i + 1} de ${fila.length}`);
          try { const r = await sincronizar({ data: { codigo: id } }); if (r.ok) { novas += r.novas; completos++; } else falhas++; }
          catch { falhas++; }
          // Every process has its own durable commit. A closed tab never undoes completed snapshots.
        }
        toast[falhas ? 'warning' : 'success'](`${completos} processos sincronizados · ${novas} versões novas · ${falhas} falhas.`);
      }
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Sincronização não concluída.'); }
    finally {
      setBusy(false); setProgresso('');
      await Promise.all(['contencioso', 'projuris-monitor', 'projuris-clientes', 'projuris-nomes-conversas'].map(k => qc.invalidateQueries({ queryKey: [k] })));
    }
  };
  const pagina = modo === 'processos' ? d.processos : d.movimentos;
  const total = modo === 'processos' ? d.processos.total : d.movimentos.total;

  // Peças comuns às duas formas da barra (tabela e ficha).
  // Período e ordenação: rótulos agrupados (não soltos sobre cada campo).
  const camposAvancados = <>
    <div role="group" aria-labelledby="contencioso-periodo-rotulo" className="min-w-0">
      <p id="contencioso-periodo-rotulo" className="mb-1 text-2xs text-muted-foreground">{modo === 'processos' ? 'Última movimentação' : 'Data da movimentação'}</p>
      <div className="flex flex-wrap items-center gap-2"><Label htmlFor="contencioso-inicio" className="text-xs font-normal text-muted-foreground">De</Label><Input id="contencioso-inicio" type="date" className="w-40" value={filtros.inicio} onChange={e => alterar({ inicio: e.target.value })}/><Label htmlFor="contencioso-fim" className="text-xs font-normal text-muted-foreground">Até</Label><Input id="contencioso-fim" type="date" className="w-40" value={filtros.fim} onChange={e => alterar({ fim: e.target.value })}/></div>
    </div>
    <div className="min-w-0"><p className="mb-1 text-2xs text-muted-foreground" aria-hidden="true">Ordenação</p><Select value={filtros.ordem} onValueChange={v => alterar({ ordem: v as FiltrosContencioso['ordem'] })}><SelectTrigger aria-label="Ordenação" className="w-full sm:w-48"><SelectValue/></SelectTrigger><SelectContent><SelectItem value="recente">Mais recentes</SelectItem><SelectItem value="antigo">Mais antigos</SelectItem>{modo === 'processos' && <><SelectItem value="cliente">Cliente A–Z</SelectItem><SelectItem value="numero">Número CNJ</SelectItem></>}</SelectContent></Select></div>
  </>;
  const contagem = <p aria-live="polite" className="ml-auto text-xs tabular-nums text-muted-foreground">{total} {modo === 'processos' ? (total === 1 ? 'processo' : 'processos') : (total === 1 ? 'andamento' : 'andamentos')}</p>;
  // Barra fina de "atualizando" no alto da lista, enquanto os novos filtros carregam.
  const carregando = <div role="status" aria-live="polite" className="h-0.5 overflow-hidden">{atualizando && <><span className="sr-only">Atualizando resultados…</span><div aria-hidden="true" className="h-full w-full animate-pulse bg-primary"/></>}</div>;
  const rodape = (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t px-3 py-2">
      <p className="text-xs tabular-nums text-muted-foreground">{pagina.total} {modo === 'processos' ? 'processos' : 'andamentos'} · Página {pagina.pagina + 1} de {pagina.paginas}</p>
      <div className="flex gap-2"><Button aria-label="Página anterior" variant="outline" size="icon-sm" disabled={atualizando || !pagina.pagina} onClick={() => alterar({ pagina: pagina.pagina - 1 })}><ChevronLeft/></Button><Button aria-label="Próxima página" variant="outline" size="icon-sm" disabled={atualizando || pagina.pagina + 1 >= pagina.paginas} onClick={() => alterar({ pagina: pagina.pagina + 1 })}><ChevronRight/></Button></div>
    </div>
  );
  const semAndamentos = (
    <div className="flex justify-center px-4 py-8">
      <Empty compacto text="Nenhum andamento disponível para estes filtros." dica={modo === 'andamentos' && !filtrosAtivos && !d.painel.andamentos ? 'Os andamentos aparecem depois de “Sincronizar históricos”.' : undefined} acao={filtrosAtivos ? <Button variant="outline" size="sm" onClick={limparFiltros}><X/>Limpar filtros</Button> : undefined}/>
    </div>
  );
  const linhaDoTempo = (nivel: 2 | 3) => (
    <div aria-busy={atualizando} className={cn('transition-opacity duration-[var(--motion-base)]', atualizando && 'opacity-60')}>
      {d.movimentos.itens.length ? <LinhaDoTempo itens={d.movimentos.itens} referencias={d.referencias} mostrarProcesso={modo === 'andamentos'} nivel={nivel}/> : semAndamentos}
    </div>
  );

  return <div className={paginaClasse}>
    {modo === 'ficha' && <Button asChild variant="ghost" size="sm" className="-ml-2.5 mb-2"><Link to="/contencioso/processos"><ArrowLeft/>Processos</Link></Button>}
    <PageHeader
      title={modo === 'processos' ? 'Processos' : modo === 'andamentos' ? 'Andamentos processuais' : d.ficha?.numero ?? 'Processo — número não informado'}
      descricao={d.ficha ? <>
        {/* Nome do cliente leva à ficha dele em Clientes (mesmo destino da tabela de processos). */}
        {d.ficha.clientes.map((c, i) => <Fragment key={c.codigo}>{i > 0 && ' / '}<Link to="/clientes" search={{ clientId: String(c.codigo) }} className="text-sm font-medium text-primary underline-offset-2 hover:underline">{c.nome}</Link></Fragment>)}
      </> : undefined}
    >
      {modo === 'ficha' ? <Button disabled={busy} onClick={() => void atualizar('individual')}><RefreshCw className={busy ? 'animate-spin' : ''}/>Sincronizar processo</Button> : <>
        <Button variant="outline" disabled={busy} onClick={() => void atualizar('cadastros')}><RefreshCw/>Importar / atualizar processos</Button>
        <Button disabled={busy || !d.fila.length} onClick={() => void atualizar('geral')}>{busy ? <Loader2 className="animate-spin"/> : <RefreshCw/>}Sincronizar históricos</Button>
      </>}
    </PageHeader>
    {/* Abas do Contencioso: controle segmentado (a aba ativa em branco sobre o fundo neutro). */}
    <nav className="mb-4 inline-flex flex-wrap gap-1 rounded-lg bg-muted p-1" aria-label="Contencioso">
      <Button asChild size="sm" variant="ghost" className={modo !== 'andamentos' ? 'bg-card text-foreground shadow-xs hover:bg-card' : 'text-muted-foreground hover:bg-card/60'}><Link to="/contencioso/processos"><Scale/>Processos</Link></Button>
      <Button asChild size="sm" variant="ghost" className={modo === 'andamentos' ? 'bg-card text-foreground shadow-xs hover:bg-card' : 'text-muted-foreground hover:bg-card/60'}><Link to="/contencioso/andamentos"><FileText/>Andamentos processuais</Link></Button>
    </nav>
    {/* Indicadores da carteira. Na ficha de um processo eles são de toda a carteira: ficam recolhidos numa linha com
        resumo. Progresso, erro geral e falhas ficam sempre fora da parte recolhida. */}
    <section aria-label="Sincronização do Contencioso" className="mb-4">
      {(() => {
        const indicadores = <>
          <dl className={modo === 'ficha' ? 'faixa-indicadores -mx-4 -mt-3 rounded-none border-0 border-b bg-transparent' : 'faixa-indicadores'}>{[['Processos importados', d.painel.processos], ['Andamentos sincronizados', d.painel.andamentos], ['Históricos pendentes', d.painel.pendentes], ['Falhas', d.painel.falhas]].map(([label, valor]) => <div key={label} className="indicador"><dt className="indicador-rotulo order-2">{label}</dt><dd className={`indicador-valor ${label === 'Falhas' && Number(valor) > 0 ? 'text-destructive' : ''}`}>{valor}</dd></div>)}</dl>
          <p className={modo === 'ficha' ? 'mt-3 text-2xs text-muted-foreground' : 'mt-2 text-2xs text-muted-foreground'}>Cadastro: {d.painel.ultima ? dataHoraCurta(d.painel.ultima) : 'não sincronizado'} · Último histórico: {d.painel.historicoEm ? dataHoraCurta(d.painel.historicoEm) : 'não sincronizado'}</p>
        </>;
        return modo === 'ficha' ? <SecaoRecolhivel titulo="Carteira do Contencioso" resumo={<span className="tabular-nums">{d.painel.processos} processos · {d.painel.andamentos} andamentos · {d.painel.pendentes} históricos pendentes · <span className={d.painel.falhas ? 'font-medium text-destructive-soft-foreground' : undefined}>{d.painel.falhas} {d.painel.falhas === 1 ? 'falha' : 'falhas'}</span></span>}>{indicadores}</SecaoRecolhivel> : indicadores;
      })()}
      {busy && <p className="mt-2 flex items-center gap-2 text-sm" role="status"><Loader2 className="size-4 animate-spin text-primary"/>{progresso}</p>}
      {d.painel.erro && <p role="alert" className="mt-3 rounded-lg border border-destructive-border bg-destructive-soft px-3 py-2.5 text-sm text-destructive-soft-foreground">{d.painel.erro}</p>}
      {!!d.falhas.length && <details className="group mt-3 text-sm"><summary className="inline-flex cursor-pointer list-none items-center gap-1.5 rounded-md font-medium text-destructive-soft-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden"><ChevronRight aria-hidden="true" className="size-4 transition-transform duration-(--motion-fast) group-open:rotate-90"/>Falhas de sincronização ({d.falhas.length})</summary><ul className="superficie mt-2 divide-y">{d.falhas.map(f => <li key={f.codigo} className="px-4 py-2.5"><Link className="font-medium text-primary underline-offset-2 hover:underline" to="/contencioso/processos/$codigo" params={{ codigo: String(f.codigo) }}>{f.numero ?? 'Número não informado'}</Link><p>{f.erro} · {f.falhas} tentativa(s)</p><p className="text-2xs text-muted-foreground">{f.tentativaEm ? dataHoraCurta(f.tentativaEm) : 'Data não informada'}{f.retryEm ? ` · nova tentativa elegível a partir de ${dataHoraCurta(f.retryEm)}` : ''}</p></li>)}</ul></details>}
    </section>

    {modo === 'ficha' ? d.ficha && <>
      {d.ficha.erro && <p role="alert" className="mb-4 rounded-lg border border-destructive-border bg-destructive-soft px-3 py-2.5 text-sm text-destructive-soft-foreground">Falha na última sincronização deste processo: {d.ficha.erro} · {d.ficha.falhas} tentativa(s){d.ficha.tentativaEm ? ` · ${dataHoraCurta(d.ficha.tentativaEm)}` : ''}{d.ficha.retryEm ? ` · nova tentativa elegível a partir de ${dataHoraCurta(d.ficha.retryEm)}` : ''}</p>}
      {/* Ficha do processo: dados à esquerda (fixos na rolagem em telas largas) e a linha do tempo à direita. */}
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,20rem)_minmax(0,1fr)]">
        <Bloco titulo="Dados do processo" icone={Scale} className="xl:sticky xl:top-[calc(var(--header-h)+1.5rem)]">
          <dl className="grid gap-x-6 gap-y-3 p-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-1">{[
            ['CPF/CNPJ', d.ficha.clientes.map(c => c.cpfCnpj ?? 'Não informado').join(' / ')], ['Tribunal', d.ficha.tribunal], ['Vara', d.ficha.vara], ['Classe', d.ficha.classe], ['Assunto', d.ficha.assunto], ['Polo do cliente', d.ficha.clientes.map(c => c.polo ?? 'Não informado').join(' / ')], ['Situação', d.ficha.situacao], ['Última movimentação', dataLegivel(d.ficha.ultimaMovimentacao ?? undefined)], ['Andamentos disponíveis', String(d.ficha.quantidade)],
          ].map(([label, valor]) => <div key={label} className="min-w-0"><dt className="text-2xs text-muted-foreground">{label}</dt><dd className="mt-0.5 break-words text-sm">{valor || <span className="text-muted-foreground">Não informado pela API</span>}</dd></div>)}</dl>
        </Bloco>
        <Bloco titulo="Linha do tempo" icone={History} descricao={d.ficha.sincronizadoEm ? `Histórico sincronizado em ${dataHoraCurta(d.ficha.sincronizadoEm)}` : undefined}>
          {!d.ficha.sincronizadoEm && <p className="border-b px-4 py-3 text-sm text-muted-foreground">Histórico ainda não importado.</p>}
          {/* Na ficha só há período e ordenação: ficam direto numa linha. */}
          <div className="flex flex-wrap items-end gap-x-4 gap-y-2 border-b p-3">{camposAvancados}<div className="flex h-9 items-center"><Button variant="ghost" size="sm" disabled={!filtrosAtivos} onClick={limparFiltros}><X/>Limpar filtros</Button></div><div className="ml-auto flex h-9 items-center">{contagem}</div></div>
          {carregando}
          {linhaDoTempo(3)}
          {rodape}
        </Bloco>
      </div>
    </> : (() => {
      // Chips dos filtros ativos (a busca aparece no próprio campo). A ordenação não é filtro: fica na etiqueta ao lado
      // de "Período e ordenação" e, na tabela, no cabeçalho da coluna.
      const nomeCliente = d.opcoes.clientes.find(c => String(c.codigo) === filtros.cliente)?.nome ?? filtros.cliente;
      const numeroProcesso = d.referencias.find(p => String(p.codigo) === filtros.processo)?.numero ?? 'Número não informado';
      const chips = [
        filtros.cliente && { id: 'cliente', rotulo: `Cliente: ${nomeCliente}`, limpar: () => alterar({ cliente: '' }) },
        filtros.tribunal && { id: 'tribunal', rotulo: `Tribunal: ${filtros.tribunal}`, limpar: () => alterar({ tribunal: '' }) },
        modo === 'processos' && filtros.situacao && { id: 'situacao', rotulo: `Situação: ${filtros.situacao}`, limpar: () => alterar({ situacao: '' }) },
        modo === 'andamentos' && filtros.processo && { id: 'processo', rotulo: `Processo: ${numeroProcesso}`, limpar: () => alterar({ processo: '' }) },
        periodoTexto && { id: 'periodo', rotulo: `Período: ${periodoTexto}`, limpar: () => alterar({ inicio: '', fim: '' }) },
      ].filter((x): x is ChipFiltro => !!x);
      return <section aria-label={modo === 'processos' ? 'Lista de processos' : 'Lista de andamentos'} className="superficie min-w-0 overflow-hidden">
        {/* Barra da tabela: busca e filtros principais numa linha; período, ordenação e contagem na de baixo. */}
        <div className="space-y-2 border-b p-3">
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.4fr)_repeat(3,minmax(0,1fr))]">
            <div className="relative"><Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"/><Input aria-label="Pesquisar Contencioso" placeholder={modo === 'andamentos' ? 'Cliente, processo ou descrição' : 'Cliente, CPF/CNPJ ou CNJ'} className="pl-9 pr-9" maxLength={120} value={busca} onChange={e => setBusca(e.target.value)}/>{(busca !== filtros.busca || atualizando) && <Loader2 aria-hidden="true" className="absolute right-3 top-1/2 size-4 -translate-y-1/2 animate-spin text-muted-foreground"/>}</div>
            <Filtro label="Cliente" valor={filtros.cliente} alterar={v => alterar({ cliente: v })} opcoes={d.opcoes.clientes.map(c => ({ valor: String(c.codigo), nome: c.nome }))}/>
            <Filtro label="Tribunal" valor={filtros.tribunal} alterar={v => alterar({ tribunal: v })} opcoes={d.opcoes.tribunais.map(t => ({ valor: t, nome: t }))}/>
            {modo === 'processos' ? <Filtro label="Situação" valor={filtros.situacao} alterar={v => alterar({ situacao: v })} opcoes={d.opcoes.situacoes.map(t => ({ valor: t, nome: t }))}/> : <Filtro label="Processo" valor={filtros.processo} alterar={v => alterar({ processo: v })} opcoes={d.referencias.map(p => ({ valor: String(p.codigo), nome: p.numero ?? 'Número não informado' }))}/>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" aria-expanded={maisFiltros} aria-controls="contencioso-filtros-avancados" onClick={() => setMaisFiltros(v => !v)}><SlidersHorizontal/>Período e ordenação{avancados > 0 && <span className={badgeVariants({ variant: 'default' })}><span className="sr-only">(</span>{avancados}<span className="sr-only"> {avancados === 1 ? 'ativo' : 'ativos'})</span></span>}<ChevronDown className={cn('transition-transform duration-(--motion-fast)', maisFiltros && 'rotate-180')}/></Button>
            {!maisFiltros && filtros.ordem !== 'recente' && <Etiqueta texto={<>Ordem: {ORDENS[filtros.ordem]}</>} rotuloRemover="Voltar à ordem padrão (mais recentes)" remover={() => alterar({ ordem: 'recente' })}/>}
            {contagem}
          </div>
        </div>
        <div id="contencioso-filtros-avancados" className={cn('entrada-suave flex-wrap items-end gap-x-6 gap-y-3 border-b px-3 py-3', maisFiltros ? 'flex' : 'hidden')}>{camposAvancados}</div>
        <ChipsFiltro chips={chips} ativo={filtrosAtivos} limparTudo={limparFiltros}/>
        {carregando}
        {/* Tabela: processo (CNJ sem quebra) primeiro; cliente com documento e polo; colunas de ordenação clicáveis. */}
        {modo === 'processos' ? <div aria-busy={atualizando} className={cn('transition-opacity duration-[var(--motion-base)]', atualizando && 'opacity-60')}>
          {d.processos.itens.length ? <div className="overflow-x-auto"><table className="tabela-dados min-w-[920px]"><thead><tr>
            <CabecalhoOrdenavel rotulo="Processo / Tribunal e vara" dica="Ordenar por número CNJ" ativo={filtros.ordem === 'numero'} direcao="ascending" ordenar={() => alterar({ ordem: 'numero' })}/>
            <CabecalhoOrdenavel rotulo="Cliente / CPF ou CNPJ · Polo" dica="Ordenar por cliente (A–Z)" ativo={filtros.ordem === 'cliente'} direcao="ascending" ordenar={() => alterar({ ordem: 'cliente' })}/>
            <th scope="col">Classe / Assunto</th><th scope="col">Situação</th>
            <CabecalhoOrdenavel rotulo="Última movimentação" dica={filtros.ordem === 'recente' ? 'Mostrar mais antigos primeiro' : 'Mostrar mais recentes primeiro'} ativo={filtros.ordem === 'recente' || filtros.ordem === 'antigo'} direcao={filtros.ordem === 'antigo' ? 'ascending' : 'descending'} ordenar={() => alterar({ ordem: filtros.ordem === 'recente' ? 'antigo' : 'recente' })}/>
            <th scope="col" className="w-12"><span className="sr-only">Ações</span></th>
          </tr></thead><tbody>{d.processos.itens.map(p => <tr key={p.codigo}>
            <td className="min-w-56 max-w-80"><TextoCopiavel valor={p.numero ?? ''} rotulo="número do processo"><Link to="/contencioso/processos/$codigo" params={{ codigo: String(p.codigo) }} className="whitespace-nowrap font-medium tabular-nums text-primary underline-offset-2 hover:underline">{p.numero ?? 'CNJ não informado'}</Link></TextoCopiavel><p className="mt-0.5 text-2xs text-muted-foreground">{[p.tribunal, p.vara].filter(Boolean).join(' · ') || 'Tribunal/vara não informados'}</p></td>
            <td className="min-w-56 max-w-80">{p.clientes.map(c => <div key={c.codigo} className="mb-1.5 last:mb-0"><Link to="/clientes" search={{ clientId: String(c.codigo) }} className="font-medium text-primary underline-offset-2 hover:underline">{c.nome}</Link><p className="text-2xs tabular-nums text-muted-foreground">{c.cpfCnpj ?? 'CPF/CNPJ não informado'} · {c.polo ?? 'Polo não informado'}</p></div>)}</td>
            <td className="min-w-48 max-w-72"><p>{p.classe ?? 'Classe não informada'}</p><p className="mt-0.5 text-2xs text-muted-foreground">{p.assunto ?? 'Assunto não informado'}</p></td>
            <td className="min-w-32 max-w-40"><Badge variant="secondary" className="h-auto min-h-5 whitespace-normal py-0.5 leading-tight">{p.situacao ?? 'Não informada'}</Badge></td>
            <td className="whitespace-nowrap"><p className="tabular-nums">{dataLegivel(p.ultimaMovimentacao ?? undefined) ?? 'Não informada'}</p><p className="mt-0.5 text-2xs tabular-nums text-muted-foreground">{p.sincronizadoEm ? `${p.quantidade} ${p.quantidade === 1 ? 'andamento' : 'andamentos'}` : 'Histórico pendente'}</p>{p.erro && <EstadoServico estado="falha" rotulo="Falha na sincronização" className="mt-0.5 flex"/>}</td>
            <td className="text-right"><Button asChild size="icon-sm" variant="ghost"><Link aria-label={`Abrir processo ${p.numero ?? p.identificador ?? ''}`} title="Abrir ficha do processo" to="/contencioso/processos/$codigo" params={{ codigo: String(p.codigo) }}><ArrowRight/></Link></Button></td>
          </tr>)}</tbody></table></div>
          : <div className="flex justify-center px-4 py-8">{filtrosAtivos ? <Empty compacto text="Nenhum processo corresponde aos filtros." acao={<Button variant="outline" size="sm" onClick={limparFiltros}><X/>Limpar filtros</Button>}/> : <Empty compacto text="Nenhum processo encontrado." dica={d.painel.processos ? undefined : 'Use “Importar / atualizar processos” para trazer a carteira do ProJuris.'}/>}</div>}
        </div>
        // Andamentos agrupados por dia (data uma vez por dia, hora em cada item); tipo, etiquetas e processo no alto;
        // texto original com prévia de 3 linhas e "Ver texto completo" (o texto inteiro continua na página).
        : linhaDoTempo(2)}
        {rodape}
      </section>;
    })()}
    {/* Nota técnica sobre a fonte: recolhida no rodapé, com o texto original inteiro a um clique. */}
    <SecaoRecolhivel superficie={false} className="mt-6 border-t pt-2" titulo="Sobre a fonte dos dados" resumo="API oficial de andamentos do ProJuris">
      <p className="max-w-[100ch] text-2xs text-muted-foreground">Histórico acessível pela API oficial de andamentos. A consulta classificada apresentou erro 500; equivalência com “Visualizar todos” não comprovada. Documentos vinculados não estão disponíveis nesta consulta; nenhum arquivo é baixado por este módulo.</p>
    </SecaoRecolhivel>
  </div>;
}

/** Etiqueta removível no mesmo desenho dos chips de filtro (usada para a ordenação, que não é filtro). */
function Etiqueta({ texto, rotuloRemover, remover }: { texto: ReactNode; rotuloRemover: string; remover: () => void }) {
  return <span className="inline-flex h-7 items-center gap-0.5 rounded-md border bg-card pl-2 pr-0.5 text-2xs font-medium">{texto}<button type="button" aria-label={rotuloRemover} title={rotuloRemover} onClick={remover} className="grid size-6 cursor-pointer place-items-center rounded-sm text-muted-foreground outline-none transition-colors duration-(--motion-fast) hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"><X aria-hidden="true" className="size-3.5"/></button></span>;
}

/**
 * Linha do tempo dos andamentos, agrupada por dia na ordem em que vieram (mais recentes ou mais antigos primeiro). Cada
 * dia tem um título com a data absoluta (`<time datetime>`), o dia da semana e, até uma semana, o relativo ("hoje",
 * "ontem"). Cada andamento tem um ícone (o do destaque do tipo, cadeado se privado, documento nos demais), a hora, o tipo
 * e as etiquetas, e o texto original com prévia.
 */
function LinhaDoTempo({ itens, referencias, mostrarProcesso, nivel }: { itens: MovimentoContencioso[]; referencias: Referencia[]; mostrarProcesso: boolean; nivel: 2 | 3 }) {
  const hoje = localDay();
  const grupos: { dia: string; iso: string | null; itens: MovimentoContencioso[] }[] = [];
  for (const a of itens) {
    const dia = dataLegivel(a.data) ?? 'Data não informada';
    const ultimo = grupos.at(-1);
    if (ultimo && ultimo.dia === dia) ultimo.itens.push(a);
    else grupos.push({ dia, iso: a.dia ?? null, itens: [a] });
  }
  const TituloDia = nivel === 2 ? 'h2' : 'h3';
  return (
    <ol>
      {grupos.map((g, gi) => {
        const semana = g.iso ? diaDaSemana(g.iso) : null;
        const relativo = g.iso ? relativoDoDia(g.iso, hoje) : null;
        return (
          <li key={`${g.dia}-${gi}`} className={cn(gi > 0 && 'border-t')}>
            <TituloDia className="flex flex-wrap items-baseline gap-x-2 border-b bg-surface-subtle px-4 py-2 text-xs font-semibold tabular-nums text-foreground">
              {g.iso ? <time dateTime={g.iso}>{g.dia}</time> : g.dia}
              {(semana || relativo) && <span className="font-normal text-muted-foreground">{[semana, relativo].filter(Boolean).join(' · ')}</span>}
              <span className="sr-only">, {g.itens.length} {g.itens.length === 1 ? 'andamento' : 'andamentos'} nesta página</span>
            </TituloDia>
            <ol>
              {g.itens.map((a, i) => <ItemAndamento key={`${a.codigoProcesso}:${a.codigo}`} a={a} referencia={referencias.find(p => p.codigo === a.codigoProcesso)} mostrarProcesso={mostrarProcesso} ultimo={i === g.itens.length - 1}/>)}
            </ol>
          </li>
        );
      })}
    </ol>
  );
}

function ItemAndamento({ a, referencia, mostrarProcesso, ultimo }: { a: MovimentoContencioso; referencia: Referencia | undefined; mostrarProcesso: boolean; ultimo: boolean }) {
  const { doTipo, noTexto } = destaquesDe(a);
  const Icone = doTipo?.Icone ?? (a.privado ? Lock : FileText);
  const destaque = !!doTipo || noTexto.length > 0;
  const hora = a.hora ? a.hora.slice(0, 5) : null;
  return (
    <li className="relative flex gap-3 px-4 py-3">
      {/* Fio entre os ícones do mesmo dia (vai do ícone deste andamento até o do próximo). */}
      {!ultimo && <span aria-hidden="true" className="absolute -bottom-3 left-8 top-11 w-px bg-border"/>}
      <span aria-hidden="true" className={cn('relative grid size-8 shrink-0 place-items-center rounded-md border', destaque ? 'border-pending-border bg-pending text-pending-foreground' : 'bg-card text-graphite-600')}><Icone className="size-4"/></span>
      <div className="min-w-0 flex-1">
        <div className="flex min-h-8 flex-wrap items-center gap-x-2 gap-y-1">
          <p className="w-10 shrink-0 text-xs tabular-nums text-muted-foreground">{hora ? <time dateTime={a.dia ? `${a.dia}T${hora}` : hora}>{hora}</time> : <><span aria-hidden="true">—</span><span className="sr-only">Hora não informada</span></>}</p>
          <Badge variant={doTipo ? 'warning' : 'secondary'}>{a.tipo ?? 'Tipo não informado'}</Badge>
          {noTexto.map(x => <Badge key={x.rotulo} variant="warning" title={`O texto desta movimentação menciona ${x.rotulo.toLowerCase()}`}><x.Icone aria-hidden="true"/>{x.rotulo}</Badge>)}
          {a.privado && <Badge variant="warning"><Lock aria-hidden="true"/>Privado · uso interno</Badge>}
          <span className="ml-auto text-2xs text-muted-foreground">ProJuris API oficial</span>
        </div>
        {mostrarProcesso && <Link to="/contencioso/processos/$codigo" params={{ codigo: String(a.codigoProcesso) }} className="mt-0.5 block text-xs font-medium text-primary underline-offset-2 hover:underline">{referencia?.clientes.map(c => c.nome).join(' / ')} · <span className="tabular-nums">{referencia?.numero ?? 'Número não informado'}</span></Link>}
        <TextoExpansivel texto={a.descricao} linhas={3} previaCompacta className="mt-1 max-w-[80ch] text-sm leading-relaxed"/>
      </div>
    </li>
  );
}

function Filtro({ label, valor, alterar, opcoes }: { label: string; valor: string; alterar: (v: string) => void; opcoes: { valor: string; nome: string }[] }) {
  return <Select value={valor || '__todos'} onValueChange={v => alterar(v === '__todos' ? '' : v)}><SelectTrigger aria-label={label} className="w-full"><SelectValue placeholder={label}/></SelectTrigger><SelectContent><SelectItem value="__todos">{label}: todos</SelectItem>{opcoes.map(o => <SelectItem key={o.valor} value={o.valor}>{o.nome}</SelectItem>)}</SelectContent></Select>;
}
export function ContenciosoError({ error }: ErrorComponentProps) {
  const router = useRouter();
  return <div className={paginaClasse}><PageHeader title="Contencioso"/><div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg border border-destructive-border bg-destructive-soft px-3 py-2.5 text-sm text-destructive-soft-foreground"><span className="min-w-0">{error instanceof Error ? error.message : 'Não foi possível consultar o Contencioso.'}</span><Button variant="outline" size="sm" onClick={() => void router.invalidate()}><RefreshCw/>Tentar novamente</Button></div></div>;
}
