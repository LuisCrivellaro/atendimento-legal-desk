// Gráficos do Painel de casos, num arquivo próprio: a biblioteca de gráficos (recharts, ~350 KB) carrega em paralelo
// com os dados e não atrasa o restante da tela (indicadores, tarefas, tabela e agenda de prazos).
import { Bar, BarChart, Cell, LabelList, Pie, PieChart, XAxis, YAxis } from 'recharts';
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from '@/components/ui/chart';
import { PIPELINE } from '@/lib/mock-data';

// Cores dos gráficos só pelos tokens chart-* (pendência em âmbar médio, legível; o âmbar claro --pending é fundo de etiqueta).
const CHART_COLORS = { primary: 'var(--chart-1)', success: 'var(--chart-2)', destructive: 'var(--chart-4)', pending: 'var(--chart-3)', muted: 'var(--muted-foreground)' };
const pipelineConfig = { casos: { label: 'Casos', color: CHART_COLORS.primary } } satisfies ChartConfig;
const checklistConfig = { aprovadas: { label: 'Checklists aprovadas', color: CHART_COLORS.success }, pendentes: { label: 'Aguardando aprovação', color: CHART_COLORS.pending } } satisfies ChartConfig;
const prazosConfig = { vencidos: { label: 'Vencidos / hoje', color: CHART_COLORS.destructive }, aVencer: { label: 'A vencer', color: CHART_COLORS.primary } } satisfies ChartConfig;
const pendenciasConfig = { total: { label: 'Pendências', color: CHART_COLORS.pending } } satisfies ChartConfig;

export type CasoGrafico = { pipeline: number; pendencias: string[] };

// Com movimento reduzido no sistema, as barras e os anéis aparecem prontos (o recharts anima por padrão).
const animar = typeof window === 'undefined' || !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

export default function GraficosPainel({cases,due,today,checklistApprovedCount}:{cases:CasoGrafico[];due:{data:string}[];today:string;checklistApprovedCount:number}){
  const pipelineData=PIPELINE.map((label,i)=>({label,casos:cases.filter(c=>c.pipeline===i).length})).filter(d=>d.casos>0);
  const checklistData=[{name:'aprovadas',value:checklistApprovedCount,fill:CHART_COLORS.success},{name:'pendentes',value:cases.length-checklistApprovedCount,fill:CHART_COLORS.pending}];
  const prazosData=[{name:'vencidos',value:due.filter(p=>p.data<=today).length,fill:CHART_COLORS.destructive},{name:'aVencer',value:due.filter(p=>p.data>today).length,fill:CHART_COLORS.primary}];
  const pendenciasData=[{categoria:'Documentos',total:cases.reduce((n,c)=>n+c.pendencias.filter(p=>p.startsWith('Documento:')).length,0)},{categoria:'Verificações',total:cases.reduce((n,c)=>n+c.pendencias.filter(p=>p.startsWith('Verificação:')).length,0)},{categoria:'Outras',total:cases.reduce((n,c)=>n+c.pendencias.filter(p=>!p.startsWith('Documento:')&&!p.startsWith('Verificação:')).length,0)}].filter(d=>d.total>0);
  return <>
  <div className="superficie min-w-0 p-4"><h3 className="section-title mb-2">Casos em andamento por etapa</h3>{pipelineData.length?<ChartContainer config={pipelineConfig} className="aspect-auto w-full" style={{height:Math.max(160,pipelineData.length*28+16)}}><BarChart data={pipelineData} layout="vertical" margin={{left:4,right:32,top:4,bottom:4}}><XAxis type="number" allowDecimals={false} hide/><YAxis type="category" dataKey="label" width={136} interval={0} tickLine={false} axisLine={false}/><ChartTooltip content={<ChartTooltipContent/>}/><Bar isAnimationActive={animar} dataKey="casos" fill="var(--color-casos)" radius={4} maxBarSize={20}><LabelList dataKey="casos" position="right" className="fill-foreground tabular-nums"/></Bar></BarChart></ChartContainer>:<p className="py-10 text-center text-sm text-muted-foreground">Nenhum caso em andamento.</p>}</div>
  <div className="superficie min-w-0 p-4"><h3 className="section-title mb-2">Checklist concluída</h3>{cases.length?<ChartContainer config={checklistConfig} className="aspect-auto h-40 w-full"><PieChart><ChartTooltip content={<ChartTooltipContent nameKey="name"/>}/><Pie isAnimationActive={animar} data={checklistData} dataKey="value" nameKey="name" innerRadius={46} outerRadius={70} strokeWidth={2}>{checklistData.map(d=><Cell key={d.name} fill={d.fill}/>)}</Pie></PieChart></ChartContainer>:<p className="py-10 text-center text-sm text-muted-foreground">Nenhum caso registrado.</p>}<p className="mt-1 text-center text-2xs text-muted-foreground">{checklistApprovedCount} de {cases.length} com aprovação jurídica da checklist</p></div>
  <div className="superficie min-w-0 p-4"><h3 className="section-title mb-2">Prazos em aberto</h3>{due.length?<ChartContainer config={prazosConfig} className="aspect-auto h-40 w-full"><PieChart><ChartTooltip content={<ChartTooltipContent nameKey="name"/>}/><Pie isAnimationActive={animar} data={prazosData} dataKey="value" nameKey="name" innerRadius={46} outerRadius={70} strokeWidth={2}>{prazosData.map(d=><Cell key={d.name} fill={d.fill}/>)}</Pie></PieChart></ChartContainer>:<p className="py-10 text-center text-sm text-muted-foreground">Nenhum prazo em aberto.</p>}<p className="mt-1 text-center text-2xs text-muted-foreground">{due.filter(p=>p.data<=today).length} vencidos ou de hoje · {due.filter(p=>p.data>today).length} a vencer</p></div>
  <div className="superficie min-w-0 p-4"><h3 className="section-title mb-2">Pendências por categoria</h3>{pendenciasData.length?<ChartContainer config={pendenciasConfig} className="aspect-auto h-40 w-full"><BarChart data={pendenciasData} layout="vertical" margin={{left:4,right:16,top:4,bottom:4}}><XAxis type="number" allowDecimals={false} hide/><YAxis type="category" dataKey="categoria" width={88} tickLine={false} axisLine={false}/><ChartTooltip content={<ChartTooltipContent/>}/><Bar isAnimationActive={animar} dataKey="total" fill="var(--color-total)" radius={4} maxBarSize={20}/></BarChart></ChartContainer>:<p className="py-10 text-center text-sm text-muted-foreground">Nenhuma pendência registrada.</p>}</div>
  </>;
}
