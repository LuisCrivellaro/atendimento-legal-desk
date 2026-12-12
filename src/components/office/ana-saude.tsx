import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { lerSaudeAna } from '@/lib/monitoramento/saude.functions';
import { AlertTriangle, ChevronRight, HeartPulse, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { EstadoServico } from './blocos';
import { CabecalhoBloco } from './shared';
import { ESTADO_SAUDE, useSaudeAna } from './integracoes-estado';

const fmt = (v?: string | null) => v ? new Date(v).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : '—';

// Redesenho de 03/12/2026: cabeçalho de 48px do sistema (`CabecalhoBloco`) com o estado geral em pílula ao lado de
// "Verificar agora". Mesma leitura (`useSaudeAna`), mesmos números e mesmos textos de antes.
export function AnaSaudePanel() {
  const ler = useServerFn(lerSaudeAna);
  const qc = useQueryClient();
  const q = useSaudeAna();
  const agora = useMutation({ mutationFn: () => ler({ data: { agora: true } }), onSuccess: () => qc.invalidateQueries({ queryKey: ['ana-saude'] }) });
  if (q.isError) return (
    <section id="monitor-anne" aria-labelledby="monitor-anne-titulo" className="superficie min-w-0 scroll-mt-20 overflow-hidden">
      <CabecalhoBloco id="monitor-anne-titulo" icone={HeartPulse} titulo="Monitoramento 24h da Anne" />
      <div className="p-4">
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg border border-destructive-border bg-destructive-soft px-3 py-2.5 text-sm text-destructive-soft-foreground">
          <AlertTriangle aria-hidden="true" className="size-4 shrink-0 text-destructive" />
          <span className="min-w-0 flex-1">Não foi possível ler o monitoramento da Anne.</span>
          <Button size="sm" variant="outline" disabled={q.isFetching} onClick={() => void q.refetch()}><RefreshCw className={q.isFetching ? 'animate-spin' : ''} />Tentar novamente</Button>
        </div>
      </div>
    </section>
  );
  if (!q.data?.autorizado) return null;
  const s = q.data.saude;
  const ind: [string, string][] = s ? [
    ['Última execução bem-sucedida', fmt(s.ultimaExecucaoOk)], ['Última mensagem recebida', fmt(s.ultimaRecebida)], ['Última mensagem enviada', fmt(s.ultimaEnviada)],
    ['Erros nas últimas 24h', String(s.errosUltimas24h)], ['Mensagens pendentes', `${s.pendentes}${s.incertas ? ` · ${s.incertas} incertas` : ''}`], ['Consumo de IA hoje', `${s.ia.chamadasHoje} / ${s.ia.limite} chamadas`],
  ] : [];
  const historico = q.data.historico ?? [];
  return (
    <section id="monitor-anne" aria-labelledby="monitor-anne-titulo" className="superficie min-w-0 scroll-mt-20 overflow-hidden">
      <CabecalhoBloco
        id="monitor-anne-titulo"
        icone={HeartPulse}
        titulo="Monitoramento 24h da Anne"
        descricao={<>Verificado automaticamente a cada 5 minutos pelo servidor · último: <span className="tabular-nums">{fmt(s?.verificadoEm)}</span></>}
      >
        <EstadoServico variante="pilula" estado={s ? ESTADO_SAUDE[s.geral].estado : 'nao-verificado'} rotulo={s ? ESTADO_SAUDE[s.geral].rotulo : undefined} />
        <Button size="sm" variant="outline" disabled={agora.isPending} onClick={() => agora.mutate()}><RefreshCw className={agora.isPending ? 'animate-spin' : ''}/>{agora.isPending ? 'Verificando…' : 'Verificar agora'}</Button>
      </CabecalhoBloco>
      {!s ? <p className="px-4 py-3 text-sm text-muted-foreground">Nenhuma verificação registrada ainda.</p> : <>
        <div className="space-y-4 p-4">
          {s.alertas.length > 0 && <div role="alert" className="flex gap-2 rounded-lg border border-destructive-border bg-destructive-soft px-3 py-2.5 text-sm text-destructive-soft-foreground"><AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-destructive"/><div><strong className="font-semibold">Alertas:</strong><ul className="list-disc pl-5">{s.alertas.map(a => <li key={a}>{a}</li>)}</ul></div></div>}
          <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">{ind.map(([k, v]) => <div key={k} className="min-w-0"><dt className="text-2xs text-muted-foreground">{k}</dt><dd className="text-sm font-medium tabular-nums">{v}</dd></div>)}</dl>
        </div>
        {/* O estado de cada serviço verificado aparece na visão geral, no topo da página (uma linha por serviço). */}
        <p className="border-t px-4 py-2.5 text-xs text-muted-foreground">{s.servicos.length} serviços verificados ({s.servicos.map(x => x.nome).join(', ')}): estado de cada um na visão geral, no topo da página.</p>
        {historico.length > 0 && (
          <details className="group border-t px-4 py-2.5">
            <summary className="inline-flex min-h-6 cursor-pointer list-none items-center gap-1 rounded-md text-xs font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden"><ChevronRight aria-hidden="true" className="size-3.5 transition-transform duration-(--motion-fast) group-open:rotate-90" />Histórico de alertas ({historico.length})</summary>
            <ul className="space-y-0.5 pt-2 text-xs text-muted-foreground">{historico.map(h => <li key={h.criado_em}><span className="tabular-nums">{fmt(h.criado_em)}</span> · {h.resumo}</li>)}</ul>
          </details>
        )}
      </>}
    </section>
  );
}
