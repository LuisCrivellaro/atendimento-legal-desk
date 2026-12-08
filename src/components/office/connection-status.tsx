import { useState, type MouseEvent } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { useQueryClient } from '@tanstack/react-query';
import { Activity, KeyRound, Plug, RefreshCw, ExternalLink, Loader2, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { action, CabecalhoBloco } from './shared';
import { connectionCatalog, type ConnectionId } from '@/lib/integration-status';
import { checkConnection, testProjurisRead } from '@/lib/integration-status.functions';
import { dataHoraCurta } from '@/lib/atendimento';
import { importarConversasWhatsApp } from '@/lib/atendimento/importar-whatsapp.functions';
import { cn } from '@/lib/utils';
import { EstadoServico, type EstadoServicoTipo } from './blocos';
import { CHAVE_VERIFICACOES, estadoAcesso, fmt, hora, useConexoes, useLinhasVisaoGeral, useVerificacoes, type Verificacao, type Verificacoes } from './integracoes-estado';

// Integrações como central de monitoramento (refinamento de 01/12/2026): visão geral no topo, com uma linha por serviço,
// o estado lido agora do servidor e a última verificação; depois os blocos detalhados. As leituras e as regras de cada
// linha estão em integracoes-estado.ts.
//
// Redesenho de 03/12/2026: blocos com o cabeçalho de 48px do sistema (`CabecalhoBloco`), resumo da visão geral em
// pílulas de estado e "Acesso aos serviços" em cartões, um por serviço, com o estado real no topo e as ações no rodapé.
// Referência dos cartões: "Connect Integration Cards" de Oliver no 21st.dev
// (https://21st.dev/@olewandowski1/components/integrations-1, MIT-0), adaptada: sem logotipos nem botão "Conectar"
// (nada é conectado por aqui); só as verificações que já existiam. Estado sempre o lido do servidor (`estadoAcesso`).

const ORDEM_CONTAGEM: [EstadoServicoTipo, string, string][] = [
  ['falha', 'com falha', 'com falha'], ['atencao', 'requer atenção', 'requerem atenção'], ['desconectado', 'desconectado', 'desconectados'],
  ['desativado', 'desativado', 'desativados'], ['sincronizando', 'em sincronização', 'em sincronização'], ['nao-verificado', 'não verificado', 'não verificados'],
  ['operacional', 'operacional', 'operacionais'], ['simulado', 'simulado', 'simulados'], ['carregando', 'carregando', 'carregando'],
];
// Colunas pela largura do próprio bloco (consulta de contêiner), não da tela: com o menu aberto em 768px o bloco é estreito.
const colunas = '@2xl:grid-cols-[minmax(9rem,13rem)_minmax(9rem,13rem)_minmax(12rem,1fr)_6.5rem]';

/** Visão geral de Integrações: uma linha por serviço com o estado real e a última verificação. */
export function VisaoGeralIntegracoes() {
  const { linhas, atualizar, atualizando, lidoEm } = useLinhasVisaoGeral();
  const grupos = [...new Set(linhas.map(l => l.grupo))];
  const contagem = ORDEM_CONTAGEM.map(([e, um, varios]) => ({ e, n: linhas.filter(l => l.estado === e).length, um, varios })).filter(x => x.n > 0);
  const irPara = (id: string) => (ev: MouseEvent<HTMLAnchorElement>) => {
    const alvo = document.getElementById(id);
    if (!alvo) return;
    ev.preventDefault();
    const reduzir = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    alvo.scrollIntoView({ behavior: reduzir ? 'auto' : 'smooth', block: 'start' });
  };
  return (
    <section aria-labelledby="visao-geral-titulo" className="superficie @container min-w-0 overflow-hidden">
      <CabecalhoBloco id="visao-geral-titulo" icone={Activity} titulo="Visão geral">
        {lidoEm > 0 && <span className="text-2xs tabular-nums text-muted-foreground">Lido às {hora(new Date(lidoEm).toISOString())}</span>}
        <Button size="sm" variant="outline" disabled={atualizando} title="Lê de novo o estado gravado; não executa nenhuma automação" onClick={() => void atualizar()}><RefreshCw className={atualizando ? 'animate-spin' : ''} />Atualizar</Button>
      </CabecalhoBloco>
      {/* Resumo: quantos serviços em cada estado, do mais grave ao normal. */}
      <p className={contagem.length ? 'flex flex-wrap gap-2 border-b px-4 py-2.5' : 'sr-only'} aria-live="polite">
        {contagem.map(x => <EstadoServico key={x.e} variante="pilula" estado={x.e} rotulo={`${x.n} ${x.n === 1 ? x.um : x.varios}`} />)}
      </p>
      <div aria-hidden="true" className={cn('hidden gap-x-4 border-b bg-surface-subtle px-4 py-2 text-2xs font-medium text-muted-foreground @2xl:grid', colunas)}>
        <span>Serviço</span><span>Estado</span><span>Detalhe</span><span className="text-right">Última verificação</span>
      </div>
      {grupos.map((g, i) => (
        <div key={g} role="group" aria-labelledby={`visao-geral-grupo-${i}`}>
          <h3 id={`visao-geral-grupo-${i}`} className="border-b bg-surface-subtle px-4 py-1.5 text-2xs font-semibold text-graphite-700">{g}</h3>
          <ul className="divide-y border-b last:border-b-0">
            {linhas.filter(l => l.grupo === g).map(l => (
              <li key={l.id} className={cn('grid min-h-11 grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-0.5 px-4 py-2 @2xl:items-center @2xl:gap-x-4', colunas, l.estado === 'falha' && 'bg-destructive-soft/60')}>
                <a href={`#${l.alvo}`} onClick={irPara(l.alvo)} className="min-w-0 rounded-sm text-sm font-medium pointer-coarse:-my-3 pointer-coarse:py-3 text-foreground underline-offset-2 hover:text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{l.servico}</a>
                <span className="min-w-0 justify-self-end @2xl:justify-self-start" title={typeof l.rotulo === 'string' ? l.rotulo : undefined}><EstadoServico estado={l.estado} rotulo={l.rotulo} className="max-w-full" /></span>
                <span className="col-span-2 min-w-0 break-words text-xs text-muted-foreground @2xl:col-span-1">{l.detalhe ?? (l.estado === 'carregando' ? 'Lendo o estado…' : '')}</span>
                <span className="col-span-2 text-2xs tabular-nums text-muted-foreground @2xl:col-span-1 @2xl:text-right"><span className="@2xl:sr-only">Última verificação: </span>{l.em ? fmt(l.em) : '—'}</span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}

// ---------- Acesso aos serviços (detalhe) ----------

export function ConnectionStatusPage(){
  const check=useServerFn(checkConnection);const testRead=useServerFn(testProjurisRead);const importar=useServerFn(importarConversasWhatsApp);
  const qc=useQueryClient();const query=useConexoes();const {data:results}=useVerificacoes();
  const [leitura,setLeitura]=useState<Awaited<ReturnType<typeof testProjurisRead>>|null>(null);const [busy,setBusy]=useState('');const [imp,setImp]=useState<Awaited<ReturnType<typeof importarConversasWhatsApp>>|null>(null);
  const guardar=(id:ConnectionId,r:Verificacao)=>qc.setQueryData<Verificacoes>(CHAVE_VERIFICACOES,v=>({...(v??{}),[id]:r}));
  const dados=query.data;
  return (
    <section id="acesso-servicos" aria-labelledby="integracoes-servicos" className="min-w-0 scroll-mt-20">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 id="integracoes-servicos" className="section-title flex items-center gap-2"><KeyRound aria-hidden className="size-4 shrink-0 text-primary"/>Acesso aos serviços</h2>
          <p className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground"><ShieldCheck aria-hidden="true" className="size-4 shrink-0 text-success"/>Assinaturas, cobranças e importações automáticas desativadas · o WhatsApp envia de verdade (estado do canal na Visão geral)</p>
        </div>
        <Button variant="outline" size="sm" onClick={()=>void query.refetch()} disabled={query.isFetching}><RefreshCw className={query.isFetching?'animate-spin':''}/>Atualizar status</Button>
      </div>
      {query.isPending?<p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 aria-hidden="true" className="size-4 animate-spin"/>Consultando integrações…</p>
      :query.isError||!dados?<div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg border border-destructive-border bg-destructive-soft px-3 py-2.5 text-sm text-destructive-soft-foreground">Não foi possível consultar as integrações.<Button size="sm" variant="outline" disabled={query.isFetching} onClick={()=>void query.refetch()}><RefreshCw className={query.isFetching?'animate-spin':''}/>Tentar novamente</Button></div>
      :<ul className="grid items-stretch gap-4 xl:grid-cols-2">{connectionCatalog.map(c=>{
        const status=dados.services.find(s=>s.id===c.id);const result=results[c.id];
        // A verificação do UltraMsg ainda não existe no servidor (responde sempre que aguarda autenticação segura): a mensagem
        // aparece abaixo, mas o estado continua o das credenciais, sem virar "falha".
        const e=estadoAcesso(status,c.id==='ultramsg'&&result&&!result.connected?undefined:result);
        return (
          <li key={c.id} className="superficie flex min-w-0 flex-col overflow-hidden">
            <div className="flex-1 p-4">
              <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
                <div className="min-w-0 flex-1 basis-40">
                  <h3 className="section-title" translate="no">{c.name}</h3>
                  <p className="mt-0.5 text-xs text-muted-foreground">{c.purpose}</p>
                </div>
                <EstadoServico variante="pilula" estado={e.estado} rotulo={e.rotulo} className="max-w-full"/>
              </div>
              {!!status?.missing.length&&<p className="mt-2 text-2xs text-muted-foreground">Pendente: {status.missing.join(' · ')}</p>}
              {/* A12 (08/12/2026): não há verificação do UltraMsg por aqui; o botão só podia dar erro. */}
              {c.id==='ultramsg'&&<p className="mt-2 text-xs text-muted-foreground">Este cartão só confere as credenciais. O estado real do canal está na linha “WhatsApp (UltraMsg)” da Visão geral.</p>}
              <a href={c.documentation} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex min-h-6 items-center gap-1 rounded-sm text-xs pointer-coarse:min-h-10 font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><ExternalLink aria-hidden className="size-3.5"/>Documentação<span className="sr-only"> de {c.name} (abre em nova aba)</span></a>
              {result&&<p role="status" className={`mt-3 rounded-md border px-3 py-2 text-sm ${result.connected?'border-success-border bg-success-soft text-success-soft-foreground':'border-destructive-border bg-destructive-soft text-destructive-soft-foreground'}`}>{result.message}<span className="mt-0.5 block text-2xs tabular-nums">{dataHoraCurta(result.checkedAt)}</span></p>}
              {c.id==='projuris'&&leitura&&<div role="status" className="mt-3 grid gap-x-6 gap-y-0.5 rounded-md border bg-surface-subtle px-3 py-2 text-sm sm:grid-cols-2"><p>Autenticação: {leitura.autenticacao?'funcionou':'falhou'}</p><p>Consulta de pessoas: {leitura.consulta?'funcionou':'falhou'}</p><p>Total de registros: {leitura.total??'não informado'}</p><p>Situação "Ativo": {leitura.ativoEncontrado===null?'não testada':leitura.ativoEncontrado?'encontrada':'não encontrada'}</p>{leitura.erros.map(e=><p key={e.etapa} className="text-destructive sm:col-span-2">{e.etapa}: {e.tipo}{e.status?` (HTTP ${e.status})`:''}</p>)}{leitura.campos.length>0&&<p className="break-words text-xs text-muted-foreground sm:col-span-2">Campos: {leitura.campos.join(', ')}</p>}</div>}
              {c.id==='ultramsg'&&imp&&<p role="status" className="mt-3 rounded-md border bg-surface-subtle px-3 py-2 text-sm">Importadas: {imp.conversas} conversas e {imp.mensagens} mensagens · Falharam: {imp.falhas}{imp.mantidas?` · Mantidas como estão: ${imp.mantidas}`:''} · {Math.min(imp.proximo,imp.total)} de {imp.total} conversas conferidas</p>}
            </div>
            {/* Ações do serviço no rodapé do cartão (a documentação é um link no corpo, logo abaixo das pendências). */}
            {(c.id!=='ultramsg'||dados.canConnect)&&<div className="flex flex-wrap items-center gap-2 border-t px-4 py-3">
              {c.id!=='ultramsg'&&<Button variant="outline" size="sm" disabled={!!busy||!dados.canConnect} title={dados.canConnect?undefined:'Verificação reservada à advogada sênior ou administração'} onClick={()=>action(`Verificar acesso ${c.name}`,async()=>{setBusy(c.id);try{const r=await check({data:{service:c.id}});guardar(c.id,r);if(!r.connected)throw new Error(r.message);}finally{setBusy('');}})}>{busy===c.id?<Loader2 className="animate-spin"/>:<Plug/>}Verificar acesso</Button>}
              {c.id==='projuris'&&dados.canConnect&&<Button variant="outline" size="sm" disabled={!!busy} onClick={()=>action('Testar leitura ProJuris',async()=>{setBusy('projuris-leitura');try{setLeitura(await testRead());}finally{setBusy('');}})}>{busy==='projuris-leitura'?<Loader2 className="animate-spin"/>:<ShieldCheck/>}Testar leitura</Button>}
              {c.id==='ultramsg'&&dados.canConnect&&<Button variant="outline" size="sm" disabled={!!busy} onClick={()=>action('Importar conversas do WhatsApp',async()=>{setBusy('ultramsg-importar');try{setImp(await importar({data:{inicio:imp?.faltam?imp.proximo:0}}));}finally{setBusy('');}})}>{busy==='ultramsg-importar'?<Loader2 className="animate-spin"/>:<RefreshCw/>}{imp?.faltam?'Importar mais':'Importar conversas do WhatsApp'}</Button>}
            </div>}
          </li>
        );
      })}</ul>}
    </section>
  );
}
