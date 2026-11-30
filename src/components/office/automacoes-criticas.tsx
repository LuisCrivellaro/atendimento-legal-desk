import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { AlertTriangle, Play, Send } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { camadaAtrasada, execucaoCortada, intervaloEsperadoMin, proximaExecucao, ROTULO_PARTE, ultimaAgendada } from '@/lib/atendimento/operacional/camada-estado';
import { ROTULO_STATUS_TAREFA, type StatusTarefa } from '@/lib/atendimento/operacional/tarefas';
import { enviarTesteAutomacao, executarAutomacoesAgora, lerAutomacoesCriticas } from '@/lib/atendimento/operacional/automacoes.functions';

const fmt = (v?: string | null) => v ? new Date(v).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—';
const hora = (v?: string | null) => v ? new Date(v).toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' }) : '—';
const ROTULO_RELATORIO = { enviando: 'Enviando', enviado: 'Aceito pelo WhatsApp', falhou: 'Falhou', incerto: 'Não confirmado (conferindo)', bloqueado: 'Bloqueado' } as const;
const VARIANTE: Partial<Record<StatusTarefa | keyof typeof ROTULO_RELATORIO, 'success' | 'warning' | 'destructive' | 'secondary'>> = {
  enviada: 'success', entregue: 'success', enviado: 'success', retentando: 'warning', incerta: 'warning', incerto: 'warning', processando: 'secondary', enviando: 'secondary', pendente: 'secondary',
  falhou: 'destructive', perdida: 'destructive', bloqueada: 'warning', bloqueado: 'destructive', cancelada: 'secondary',
};

/**
 * Painel das automações críticas (Integrações, sênior/admin): estado do agendador, última e próxima execução,
 * relatórios do Fernando, confirmações de hoje, tarefas com tentativas e motivos, estado do WhatsApp e testes.
 */
export function AutomacoesCriticasPanel() {
  const ler = useServerFn(lerAutomacoesCriticas);
  const executar = useServerFn(executarAutomacoesAgora);
  const testar = useServerFn(enviarTesteAutomacao);
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['automacoes-criticas'], queryFn: () => ler(), refetchInterval: 60000, retry: false });
  const agora = useMutation({
    mutationFn: () => executar(),
    onSuccess: r => { if (r.ok) toast.success('Automações críticas executadas.'); else toast.error('motivo' in r ? `Não executou: ${r.motivo}` : `Executou com falha em: ${(r.falhas ?? []).join(', ')}`); void qc.invalidateQueries({ queryKey: ['automacoes-criticas'] }); },
    onError: e => toast.error((e as Error).message || 'Não foi possível executar agora.'),
  });
  const teste = useMutation({
    mutationFn: (tipo: 'relatorio_fernando' | 'confirmacao_consulta') => testar({ data: { tipo } }),
    onSuccess: r => { if (r.ok) toast.success(`Teste aceito pelo WhatsApp (${r.destino}).`); else toast.error(`Teste não enviado: ${r.erro}`); void qc.invalidateQueries({ queryKey: ['automacoes-criticas'] }); },
    onError: e => toast.error((e as Error).message || 'Teste não enviado.'),
  });
  if (q.error) return null; // perfil sem permissão: o painel não aparece
  const d = q.data;
  const c = d?.camada ?? null;
  const atrasada = d ? camadaAtrasada(c, new Date(d.agora)) : false;
  const cortada = d ? execucaoCortada(d.inicio, c, new Date(d.agora)) : false;
  const falhas = c ? Object.entries(c.partes).filter(([, p]) => !p.ok) : [];
  const zap = c?.whatsapp?.estado;
  const minuto = c?.porOrigem?.minuto;
  const confirmacoes = (d?.tarefas ?? []).filter(t => t.tipo === 'confirmacao_consulta' && !t.teste);
  const testes = (d?.tarefas ?? []).filter(t => t.teste).slice(0, 4);
  return (
    <Card className="mb-6">
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0 border-b py-3">
        <div className="min-w-0">
          <h2 className="section-title">Automações críticas: confirmação 40 min antes e relatório do Fernando</h2>
          <p className="text-xs text-muted-foreground">Rodam no servidor, sem o sistema aberto e independentes da Anne conversacional · atualiza a cada minuto</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {d && <Badge variant={atrasada || cortada ? 'destructive' : falhas.length || zap === 'desconectado' ? 'warning' : 'success'}>{atrasada ? 'Parada' : cortada ? 'Execuções cortadas' : falhas.length || zap === 'desconectado' ? 'Com falhas' : 'Funcionando'}</Badge>}
          <Button size="sm" variant="outline" disabled={agora.isPending || !d} onClick={() => agora.mutate()}><Play />{agora.isPending ? 'Executando…' : 'Executar agora'}</Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-5 pt-4 text-sm">
        {!d ? <p className="text-muted-foreground">Carregando…</p> : <>
          {(atrasada || cortada || zap === 'desconectado' || d.canal.whatsapp !== 'ultramsg') && (
            <div role="alert" className="flex gap-2 rounded-lg border border-destructive-border bg-destructive-soft px-3 py-2.5 text-destructive-soft-foreground">
              <AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-destructive" />
              <ul className="space-y-1">
                {atrasada && <li><strong className="font-semibold">{ultimaAgendada(c) ? `O agendador não chama as automações críticas desde ${fmt(ultimaAgendada(c))}.` : 'Nenhum agendador chamou as automações críticas ainda.'}</strong> Confira no Lovable (More → Database → Manage → Jobs) se os jobs de <code>/api/public/atendimento/automacoes-operacionais</code> (1 min) e <code>monitorar-ana</code> (5 min) estão ativos. "Executar agora" roda uma vez, mas não substitui o agendador.</li>}
                {cortada && <li><strong className="font-semibold">Execuções começam e não terminam (última iniciada {fmt(d.inicio?.em)}, {d.inicio?.segundoPlano ? 'em segundo plano' : 'dentro da chamada do agendador'}).</strong> O agendador está cortando a chamada antes do fim. Envios já reservados são conferidos e retomados na execução seguinte.</li>}
                {zap === 'desconectado' && <li><strong className="font-semibold">WhatsApp desconectado no UltraMsg ({c?.whatsapp?.bruto}).</strong> Confirmações e relatório não saem até reconectar; as tarefas ficam em nova tentativa.</li>}
                {d.canal.whatsapp !== 'ultramsg' && <li><strong className="font-semibold">WhatsApp desligado no Manager.</strong> Nada é enviado aos clientes nem ao Fernando.</li>}
              </ul>
            </div>
          )}
          <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
            <div><dt className="text-2xs text-muted-foreground">Agendador</dt><dd className="font-medium">{minuto && intervaloEsperadoMin(c, new Date(d.agora)) === 1 ? `Job de 1 min ativo (último ${hora(minuto)})` : c?.porOrigem?.monitor ? `Só o monitor de 5 min (último ${hora(c.porOrigem.monitor)})` : c?.porOrigem?.manual ? `Nenhum job detectado; só execução manual (${hora(c.porOrigem.manual)})` : 'Nenhuma execução registrada'}</dd></div>
            <div><dt className="text-2xs text-muted-foreground">Última execução concluída</dt><dd className="font-medium tabular-nums">{fmt(c?.ultimaExecucao)}{c ? ` · ${(c.duracaoMs / 1000).toFixed(1)} s · ${c.segundoPlano ? 'segundo plano' : 'dentro da chamada'}` : ''}</dd></div>
            <div><dt className="text-2xs text-muted-foreground">Próxima prevista</dt><dd className="font-medium tabular-nums">{fmt(proximaExecucao(c, new Date(d.agora)))}</dd></div>
            <div><dt className="text-2xs text-muted-foreground">WhatsApp (UltraMsg)</dt><dd className="font-medium">{zap === 'conectado' ? 'Conectado' : zap === 'desconectado' ? 'Desconectado' : zap === 'carregando' ? 'Conectando' : c?.whatsapp ? `Não confirmado (${c.whatsapp.bruto})` : 'Não verificado'}{c?.whatsapp ? ` · ${hora(c.whatsapp.verificadoEm)}` : ''}</dd></div>
            <div><dt className="text-2xs text-muted-foreground">Anne conversacional</dt><dd className="font-medium">{d.canal.anneConversacional ? 'Ligada' : 'Desligada'} <span className="font-normal text-muted-foreground">(não afeta estas automações)</span></dd></div>
            <div><dt className="text-2xs text-muted-foreground">Antecedência da confirmação</dt><dd className="font-medium">{d.antecedenciaMin} min antes</dd></div>
          </dl>

          <section className="space-y-2 border-t pt-4" aria-label="Relatório do Fernando">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">Relatório do Fernando</h3>
              <Button size="sm" variant="outline" disabled={teste.isPending} onClick={() => teste.mutate('relatorio_fernando')}><Send />Enviar teste a {d.teste.responsavel} ({d.teste.numeroResponsavel})</Button>
            </div>
            <p className="text-xs text-muted-foreground">Próximos: {d.proximosRelatorios.flatMap(p => p.proximos.map(x => `${fmt(x)}${d.proximosRelatorios.length > 1 ? ` (${p.responsavel})` : ''}`)).join(' · ') || 'nenhum configurado'}</p>
            <ul className="divide-y rounded-lg border">
              {d.relatorios.length ? d.relatorios.slice(0, 6).map(r => (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                  <span className="tabular-nums">{r.horario.replace('T', ' às ')}</span>
                  <span className="text-xs text-muted-foreground">{r.pendentes !== null ? `${r.pendentes} cliente(s) · ` : ''}verificação {r.verificacao ?? '—'} · tentativa {r.tentativas}{r.erro ? ` · ${r.erro}` : ''}</span>
                  <Badge variant={VARIANTE[r.estado] ?? 'secondary'}>{ROTULO_RELATORIO[r.estado]}</Badge>
                </li>
              )) : <li className="px-3 py-2 text-muted-foreground">Nenhum relatório nos últimos 3 dias.</li>}
            </ul>
          </section>

          <section className="space-y-2 border-t pt-4" aria-label="Confirmações de consulta">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">Confirmações de consulta (hoje)</h3>
              <Button size="sm" variant="outline" disabled={teste.isPending || !d.teste.numeroConfirmacao} title={d.teste.numeroConfirmacao ? undefined : 'Configure o número de teste em Automações do atendimento → Secretaria digital'} onClick={() => teste.mutate('confirmacao_consulta')}><Send />{d.teste.numeroConfirmacao ? `Enviar teste ao número de teste (${d.teste.numeroConfirmacao})` : 'Teste: configure o número de teste'}</Button>
            </div>
            <ul className="divide-y rounded-lg border">
              {d.consultasHoje.length ? d.consultasHoje.map(x => (
                <li key={x.conversaId} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                  <span><span className="font-medium tabular-nums">{hora(x.inicio)}</span> · {x.nome} · {x.telefone}</span>
                  <span className="text-xs text-muted-foreground">confirmação às {hora(x.previstaPara)} · {x.situacao}</span>
                </li>
              )) : <li className="px-3 py-2 text-muted-foreground">Nenhuma consulta a começar hoje.</li>}
            </ul>
            {!!confirmacoes.length && (
              <details open={confirmacoes.some(t => ['falhou', 'perdida', 'incerta', 'bloqueada'].includes(t.status))}>
                <summary className="cursor-pointer text-xs font-medium text-muted-foreground">Registro das confirmações (últimas 36 h): {confirmacoes.length}</summary>
                <ul className="space-y-1 pt-2 text-xs">
                  {confirmacoes.map(t => (
                    <li key={t.id} className="flex flex-wrap items-center gap-2">
                      <Badge variant={VARIANTE[t.status] ?? 'secondary'}>{ROTULO_STATUS_TAREFA[t.status]}</Badge>
                      <span className="tabular-nums">consulta {fmt(t.inicio)} · {t.telefone ?? '—'} · tentativas {t.tentativas}/{t.maxTentativas}</span>
                      {t.aceitaEm && <span className="text-muted-foreground">aceita {hora(t.aceitaEm)}</span>}
                      {t.entregueEm && <span className="text-muted-foreground">entregue (recibo) {hora(t.entregueEm)}</span>}
                      {(t.motivo || t.erro) && <span className="text-muted-foreground">· {t.motivo ?? t.erro}</span>}
                    </li>
                  ))}
                </ul>
              </details>
            )}
            {!!testes.length && <p className="text-xs text-muted-foreground">Testes recentes: {testes.map(t => `${t.tipo === 'relatorio_fernando' ? 'relatório' : 'confirmação'} ${hora(t.previstaPara)} (${ROTULO_STATUS_TAREFA[t.status].toLowerCase()})`).join(' · ')}</p>}
          </section>

          {c && (
            <details className="border-t pt-3">
              <summary className="cursor-pointer text-xs font-medium text-muted-foreground">Partes da última execução e histórico</summary>
              <ul className="space-y-0.5 pt-2 text-xs">
                {Object.entries(c.partes).map(([nome, p]) => <li key={nome}><span className={p.ok ? '' : 'font-medium text-destructive'}>{ROTULO_PARTE[nome] ?? nome}</span>: {p.ok ? Object.entries(p.resumo ?? {}).filter(([k, v]) => k !== 'motivos' && v !== 0).map(([k, v]) => `${k}: ${String(v)}`).join(' · ') || 'ok' : `falha (${p.erro ?? 'sem detalhe'})`}</li>)}
              </ul>
              <p className="pt-2 text-xs text-muted-foreground">Últimas execuções: {c.historico.slice(0, 10).map(h => `${hora(h.em)} ${h.origem === 'minuto' ? '1 min' : h.origem === 'monitor' ? '5 min' : 'manual'}${h.ok ? '' : ' (falha)'}`).join(' · ')}</p>
            </details>
          )}
        </>}
      </CardContent>
    </Card>
  );
}
