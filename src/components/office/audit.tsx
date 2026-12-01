import { useState } from 'react';
import { toast } from 'sonner';
import { useServerFn } from '@tanstack/react-start';
import { Sparkles, Save, Download, ShieldCheck, Loader2, Plus, X, CheckCircle2, AlertTriangle, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { Switch } from '@/components/ui/switch';
import { OfficePage, Section, action, AvisoNaoSalvo, type Office } from './shared';
import { useAvisoSemSalvar } from '@/hooks/use-aviso-sem-salvar';
import { SecaoRecolhivel, ListaRequisitos, TempoDecorrido, type Requisito } from './blocos';
import { newReview, readiness, reviewReady, MAX_FINAL_BYTES, type ReviewStatus } from '@/lib/office';
import { runLegalAI, approveLegal } from '@/lib/office.functions';
import type { Conversa } from '@/lib/mock-data';
// Cor do status de cada item (só visual): SIM verde, NÃO vermelho, PENDENTE âmbar, N/A neutro.
const corStatus:Record<string,string>={SIM:'border-success-border bg-success-soft text-success-soft-foreground','NÃO':'border-destructive-border bg-destructive-soft text-destructive-soft-foreground',PENDENTE:'border-pending-border bg-pending text-pending-foreground','N/A':''};
// Campos do checklist: começam com uma linha e crescem com o texto (até ~7 linhas, depois rolam), para os 16 itens
// caberem na tela sem perder nenhum campo nem rótulo.
const campoCheck='mt-1 min-h-9 max-h-44 resize-y py-1.5 font-normal text-foreground field-sizing-content';
export function AuditPage(){return <OfficePage title="Auditoria" fio>{(o,c)=><Audit o={o} c={c}/>}</OfficePage>;}
function Audit({o,c}:{o:Office;c:Conversa}){const work=o.state?.casos[c.id]??{};const [items,setItems]=useState(work.revisao??newReview());const [notes,setNotes]=useState(work.relatorio??'');const [pending,setPending]=useState(work.pendencias??[]);const [newPending,setNewPending]=useState('');const [busy,setBusy]=useState(false);
// AU-02: progresso dos itens e filtro "Só pendentes". O filtro guarda os itens pendentes no momento em que foi ligado,
// para o cartão não sumir enquanto a pessoa ainda preenche constatação e localização.
const [soPendentes,setSoPendentes]=useState<string[]|null>(null);const conferidos=items.filter(i=>i.status!=='PENDENTE').length;
const ai=useServerFn(runLegalAI);const approve=useServerFn(approveLegal);const state={...work,revisao:items,pendencias:pending};const save=()=>o.patch(c.id,{revisao:items,relatorio:notes,pendencias:pending});const run=async()=>{setBusy(true);await action('Revisar com IA',async()=>{await save();const r=await ai({data:{casoId:c.id,kind:'audit'}});const complete=newReview().map(base=>r.revisao.find(i=>i.item===base.item)??base);setItems(complete);setNotes(r.texto);setPending(r.pendencias);await o.patch(c.id,{revisao:complete,relatorio:r.texto,pendencias:r.pendencias,novosFatos:r.novosFatos});});setBusy(false);};
const aprov=o.approvals[c.id];
const pronta=reviewReady(state);
// Revisão preenchida e ainda não salva (itens, relatório ou pendências diferentes do que está gravado).
const sujo=JSON.stringify(items)!==JSON.stringify(work.revisao??newReview())||notes!==(work.relatorio??'')||JSON.stringify(pending)!==JSON.stringify(work.pendencias??[]);
useAvisoSemSalvar(sujo);
// Contagem por resposta, para o status geral ficar legível sem rolar os 16 itens.
const contagem=(['SIM','NÃO','N/A','PENDENTE'] as const).map(s=>[s,items.filter(i=>i.status===s).length] as const);
// O que falta para a validação humana: espelha exatamente reviewReady (lib/office.ts) e as aprovações exigidas pelo botão.
const completos=items.filter(i=>(i.status==='SIM'||i.status==='N/A')&&i.constatacao.trim()&&i.localizacao.trim()).length;
const finais=work.arquivos?.filter(f=>f.destino)??[];
const requisitos:Requisito[]=[
  {rotulo:'Checklist e minuta aprovados',ok:Boolean(aprov?.checklist&&aprov?.draft),detalhe:!aprov?.checklist?'checklist aguardando':!aprov?.draft?'minuta aguardando':undefined},
  {rotulo:'Minuta escrita',ok:Boolean(work.peticao?.trim())},
  {rotulo:'Itens com SIM ou N/A, constatação e localização',ok:completos===items.length&&items.length>0,detalhe:`${completos} de ${items.length}`},
  {rotulo:'Nenhuma pendência aberta',ok:!pending.length,detalhe:pending.length?`${pending.length} aberta${pending.length>1?'s':''}`:undefined},
  {rotulo:'Pacote final (3 Upload) conferido, em PDF, até 10.000 KB e sem contrato',ok:finais.length>0&&finais.every(f=>f.revisado&&!f.contrato&&f.bytes<=MAX_FINAL_BYTES&&f.mime==='application/pdf'),detalhe:finais.length?`${finais.length} documento${finais.length>1?'s':''}`:'nenhum documento'},
  {rotulo:'Perfil com permissão para validar',ok:Boolean(aprov?.canApprove)},
];
const faltam=requisitos.filter(r=>!r.ok).length;
return <>
  {/* Status geral da auditoria: selo, progresso e ações na mesma linha; o que falta para validar logo abaixo. */}
  <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
    <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2">
      <span className={`inline-flex max-w-full items-center gap-2 rounded-lg border px-3 py-1.5 text-sm font-medium ${pronta?'border-success-border bg-success-soft text-success-soft-foreground':'border-pending-border bg-pending text-pending-foreground'}`}>{pronta?<CheckCircle2 className="size-4 shrink-0"/>:readiness(state).startsWith('NÃO')?<XCircle className="size-4 shrink-0"/>:<AlertTriangle className="size-4 shrink-0 text-warning-700"/>}{readiness(state)}</span>
      <div className="flex items-center gap-2.5"><p className="text-xs tabular-nums text-muted-foreground"><span className="font-semibold text-foreground">{conferidos}</span> de {items.length} itens conferidos</p><div role="progressbar" aria-label="Itens conferidos" aria-valuemin={0} aria-valuemax={items.length} aria-valuenow={conferidos} aria-valuetext={`${conferidos} de ${items.length}`} className="h-1.5 w-20 overflow-hidden rounded-full bg-border 2xl:w-32"><div className="h-full origin-left bg-brand-strong transition-transform duration-[var(--motion-base)] ease-[var(--ease-out)]" style={{transform:`scaleX(${items.length?conferidos/items.length:0})`}}/></div></div>
    </div>
    <div className="flex flex-wrap items-center gap-2">{sujo&&<AvisoNaoSalvo/>}<Button variant="outline" disabled={o.busy||busy} onClick={()=>action('Salvar revisão',save)}><Save/>Salvar revisão</Button><Button disabled={!work.peticao||busy||o.busy||!aprov?.draft||!aprov?.checklist} onClick={run}>{busy?<><Loader2 className="animate-spin"/>Auditando · <TempoDecorrido/></>:<><Sparkles/>Auditoria IA</>}</Button><Button variant="outline" disabled={o.busy||busy||!pronta||!aprov?.canApprove||!aprov?.draft||!aprov?.checklist} onClick={()=>action('Validar auditoria humana',async()=>{await save();await approve({data:{casoId:c.id,kind:'audit'}});await o.patch(c.id,{fase:'Revisão concluída'});})}><ShieldCheck/>Validação humana</Button></div>
  </div>
  {faltam>0
    ?<SecaoRecolhivel className="mb-4" titulo="O que falta para a validação humana" resumo={`${faltam} de ${requisitos.length} requisitos pendentes`}><ListaRequisitos itens={requisitos}/>{(!work.peticao||!aprov?.draft||!aprov?.checklist)&&<p className="mt-2 text-xs text-muted-foreground">A Auditoria IA também depende da minuta escrita e do checklist e da minuta aprovados.</p>}</SecaoRecolhivel>
    :<p className="mb-4 flex items-center gap-1.5 text-xs font-medium text-success-soft-foreground"><CheckCircle2 aria-hidden className="size-4 shrink-0"/>Todos os requisitos da validação humana estão cumpridos.</p>}
  <Tabs defaultValue="checklist"><TabsList className="mb-4 flex h-auto flex-wrap justify-start"><TabsTrigger value="checklist">Checklist individual</TabsTrigger><TabsTrigger value="relatorio">Relatório e fatos novos</TabsTrigger><TabsTrigger value="pendencias">Pendências ({pending.length})</TabsTrigger></TabsList>
    <TabsContent value="checklist">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><p className="flex flex-wrap gap-x-3 text-xs tabular-nums text-muted-foreground"><span className="sr-only">Respostas:</span>{contagem.map(([s,n])=><span key={s}>{s} <span className="font-semibold text-foreground">{n}</span></span>)}</p><label className="flex cursor-pointer items-center gap-2 text-sm"><Switch checked={!!soPendentes} onCheckedChange={v=>setSoPendentes(v?items.filter(i=>i.status==='PENDENTE').map(i=>i.item):null)}/>Só pendentes</label></div>
      {soPendentes&&!soPendentes.length?<p className="superficie px-3 py-6 text-center text-sm text-muted-foreground">Nenhum item pendente.</p>
      :<div className="superficie divide-y">{items.map((item,index)=>soPendentes&&!soPendentes.includes(item.item)?null:<article key={item.item} className="grid gap-3 px-3 py-2.5 xl:grid-cols-[minmax(0,15rem)_minmax(0,1fr)] xl:gap-4">
        <div className="flex flex-wrap items-start justify-between gap-2 xl:flex-col xl:justify-start"><h3 className="flex min-w-0 gap-1.5 text-sm font-medium leading-snug"><span className="shrink-0 tabular-nums text-muted-foreground">{index+1}.</span> <span>{item.item}</span></h3><Select value={item.status} onValueChange={v=>setItems(items.map((r,i)=>i===index?{...r,status:v as ReviewStatus}:r))}><SelectTrigger className={`h-8 w-36 font-medium ${corStatus[item.status]??''}`} aria-label={`Status ${index+1}`}><SelectValue/></SelectTrigger><SelectContent>{['SIM','NÃO','N/A','PENDENTE'].map(v=><SelectItem key={v} value={v}>{v}</SelectItem>)}</SelectContent></Select></div>
        <div className="grid gap-3 lg:grid-cols-3"><label className="text-xs font-medium text-muted-foreground">Constatação<Textarea rows={1} aria-label={`Constatação ${index+1}`} value={item.constatacao} onChange={e=>setItems(items.map((r,i)=>i===index?{...r,constatacao:e.target.value}:r))} className={campoCheck}/></label><label className="text-xs font-medium text-muted-foreground">Providência<Textarea rows={1} aria-label={`Providência ${index+1}`} value={item.providencia} onChange={e=>setItems(items.map((r,i)=>i===index?{...r,providencia:e.target.value}:r))} className={campoCheck}/></label><label className="text-xs font-medium text-muted-foreground">Localização / fonte<Input aria-label={`Localização ${index+1}`} value={item.localizacao} onChange={e=>setItems(items.map((r,i)=>i===index?{...r,localizacao:e.target.value}:r))} className="mt-1 font-normal text-foreground" placeholder="Ex.: 3 Upload, doc. 04, p. 2"/></label></div>
      </article>)}</div>}
    </TabsContent>
    <TabsContent value="relatorio"><div className="grid gap-x-6 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]"><Section title="Relatório de revisão" acoes={<Button variant="outline" size="sm" onClick={()=>action('Exportar revisão',async()=>{const {exportTextPDF}=await import('@/lib/legal/export');await exportTextPDF(`${c.nome}\n${readiness(state)}\n\n${items.map(i=>`${i.item}: ${i.status}\n${i.constatacao}\nProvidência: ${i.providencia}\nFonte: ${i.localizacao}`).join('\n\n')}\n\n${notes}\n\nPendências:\n${pending.join('\n')}`,'REVISAO FINAL CHECKLIST.pdf');})}><Download/>Checklist e relatório PDF</Button>}><Textarea value={notes} aria-label="Relatório de revisão" onChange={e=>setNotes(e.target.value)} className="min-h-80 leading-relaxed"/></Section><Section title="Fatos e documentos novos">{work.novosFatos?.length?<ul className="superficie list-disc space-y-2 py-3 pl-8 pr-4 text-sm">{work.novosFatos.map((f,i)=><li key={i}>{f}</li>)}</ul>:<p className="superficie px-3 py-6 text-center text-sm text-muted-foreground">Nenhum fato novo registrado.</p>}</Section></div></TabsContent>
    <TabsContent value="pendencias"><Section title="Pendências para resolução"><div className="max-w-3xl"><div className="mb-3 flex gap-2"><Input value={newPending} onChange={e=>setNewPending(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&newPending.trim()){e.preventDefault();setPending([...pending,newPending.trim()]);setNewPending('');}}} placeholder="Gravidade, responsável e providência" aria-label="Nova pendência"/><Button size="icon" className="shrink-0" aria-label="Adicionar pendência" disabled={!newPending.trim()} onClick={()=>{setPending([...pending,newPending.trim()]);setNewPending('');}}><Plus/></Button></div>{pending.length?<div className="superficie divide-y">{pending.map((p,i)=><div key={i} className="flex items-center justify-between gap-3 py-1.5 pl-3 pr-1.5 text-sm"><p className="min-w-0 break-words">{p}</p><Button variant="ghost" size="icon-sm" className="shrink-0" title="Resolver pendência" aria-label={`Resolver pendência ${i+1}`} onClick={()=>{/* Desfazer em vez de confirmação (referência: Fuse Undo Button do MicroKit e do React Bits): resolver é interno e reversível até salvar. */setPending(pending.filter((_,x)=>x!==i));toast('Pendência resolvida',{description:p,action:{label:'Desfazer',onClick:()=>setPending(atual=>[...atual.slice(0,i),p,...atual.slice(i)])}});}}><X/></Button></div>)}</div>:<p className="superficie px-3 py-6 text-center text-sm text-muted-foreground">Nenhuma pendência registrada.</p>}<p className="mt-2 text-xs text-muted-foreground">As pendências entram na revisão ao clicar em Salvar revisão.</p></div></Section></TabsContent>
  </Tabs>
</>;}
