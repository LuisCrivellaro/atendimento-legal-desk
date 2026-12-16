import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { AlertTriangle, ChevronRight, Play, RefreshCw, Send, Workflow } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { camadaAtrasada, execucaoCortada, intervaloEsperadoMin, proximaExecucao, ROTULO_PARTE, ultimaAgendada } from '@/lib/atendimento/operacional/camada-estado';
import { ROTULO_STATUS_TAREFA, type StatusTarefa, type TipoTarefa } from '@/lib/atendimento/operacional/tarefas';
import { enviarTesteAutomacao, executarAutomacoesAgora } from '@/lib/atendimento/operacional/automacoes.functions';
import { EstadoServico } from './blocos';
import { CabecalhoBloco } from './shared';
import { estadoCamada, fmt, hora, ROTULO_RELATORIO, semPermissaoAutomacoes, useAutomacoesCriticas } from './integracoes-estado';

const VARIANTE: Partial<Record<StatusTarefa | keyof typeof ROTULO_RELATORIO, 'success' | 'warning' | 'destructive' | 'secondary'>> = {
  enviada: 'success', entregue: 'success', enviado: 'success', retentando: 'warning', incerta: 'warning', incerto: 'warning', processando: 'secondary', enviando: 'secondary', pendente: 'secondary',
  falhou: 'destructive', perdida: 'destructive', bloqueada: 'warning', bloqueado: 'destructive', cancelada: 'secondary',
};
// Resumo aberto/fechado com a mesma aparência em toda a tela (seta + texto em turquesa).
// Botão com rótulo longo (nome e número): quebra a linha em vez de cortar o texto ou alargar a tela.
const botaoLongo = 'h-auto min-h-8 max-w-full whitespace-normal py-1.5 text-left';
const ROTULO_TESTE: Record<TipoTarefa, string> = { relatorio_fernando: 'relatório', confirmacao_consulta: 'confirmação', agente_confirmacao: 'Agente de Confirmação', agente_grupo: 'grupo EQUIPE CS' };
const resumoClasse = 'inline-flex min-h-6 cursor-pointer list-none items-center gap-1 rounded-md text-xs font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden';

/**
 * Painel das automações críticas (Integrações, sênior/admin): estado do agendador, última e próxima execução,
 * relatórios do Fernando, confirmações de hoje, tarefas com tentativas e motivos, estado do WhatsApp e testes.
 *
 * Redesenho de 03/12/2026: cabeçalho de 48px do sistema com o estado em pílula (`EstadoServico variante="pilula"`) e as
 * listas de ponta a ponta no bloco, em duas colunas a partir de 1280px (antes, caixas com borda dentro do bloco).
 * Mesmas leituras, mesmos botões, mesmos textos.
 */
export function AutomacoesCriticasPanel() {
  const executar = useServerFn(executarAutomacoesAgora);
  const testar = useServerFn(enviarTesteAutomacao);
  const qc = useQueryClient();
  const q = useAutomacoesCriticas();
  const agora = useMutation({
    mutationFn: () => executar(),
    onSuccess: r => { if (r.ok) toast.success('Automações críticas executadas.'); else toast.error('motivo' in r ? `Não executou: ${r.motivo}` : `Executou com falha em: ${(r.falhas ?? []).join(', ')}`); void qc.invalidateQueries({ queryKey: ['automacoes-criticas'] }); },
    onError: e => toast.error((e as Error).message || 'Não foi possível executar agora.'),
  });
  const teste = useMutation({
    mutationFn: (tipo: TipoTarefa) => testar({ data: { tipo } }),
    onSuccess: r => { if (r.ok) toast.success(`Teste aceito pelo WhatsApp (${r.destino}).`); else toast.error(`Teste não enviado: ${r.erro}`); void qc.invalidateQueries({ queryKey: ['automacoes-criticas'] }); },
    onError: e => toast.error((e as Error).message || 'Teste não enviado.'),
  });
  if (q.error && semPermissaoAutomacoes(q.error)) return null; // perfil sem permissão: o painel não aparece
  const d = q.data;
  const c = d?.camada ?? null;
  const atrasada = d ? camadaAtrasada(c, new Date(d.agora)) : false;
  const cortada = d ? execucaoCortada(d.inicio, c, new Date(d.agora)) : false;
  const zap = c?.whatsapp?.estado;
  const minuto = c?.porOrigem?.minuto;
  const confirmacoes = (d?.tarefas ?? []).filter(t => t.tipo !== 'relatorio_fernando' && !t.teste);
  const testes = (d?.tarefas ?? []).filter(t => t.teste).slice(0, 4);
  const geral = estadoCamada(d);
  const annePausada = !!d && d.canal.whatsapp === 'ultramsg' && !d.canal.anneConversacional;
  return (
    <section id="automacoes-criticas" aria-labelledby="automacoes-criticas-titulo" className="superficie min-w-0 scroll-mt-20 overflow-hidden">
      <CabecalhoBloco
        id="automacoes-criticas-titulo"
        icone={Workflow}
        titulo="Automações críticas: confirmação de consulta e relatório do Fernando"
        descricao="Rodam no servidor, sem o sistema aberto, e param com a Anne pausada · atualiza a cada minuto"
      >
        {!q.error && <EstadoServico variante="pilula" estado={geral.estado} rotulo={geral.rotulo} />}
        <Button size="sm" variant="outline" disabled={agora.isPending || !d} onClick={() => agora.mutate()}><Play />{agora.isPending ? 'Executando…' : 'Executar agora'}</Button>
      </CabecalhoBloco>
      {q.error ? (
        <div className="p-4">
          <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg border border-destructive-border bg-destructive-soft px-3 py-2.5 text-sm text-destructive-soft-foreground">
            <AlertTriangle aria-hidden="true" className="size-4 shrink-0 text-destructive" />
            <span className="min-w-0 flex-1">Não foi possível ler o estado das automações críticas. {(q.error as Error).message}</span>
            <Button size="sm" variant="outline" disabled={q.isFetching} onClick={() => void q.refetch()}><RefreshCw className={q.isFetching ? 'animate-spin' : ''} />Tentar novamente</Button>
          </div>
        </div>
      ) : !d ? <p role="status" className="p-4 text-sm text-muted-foreground">Carregando…</p> : <div className="text-sm">
        {/* Avisos críticos sempre à vista, no topo do bloco. */}
        {(atrasada || cortada || zap === 'desconectado' || d.canal.whatsapp !== 'ultramsg' || annePausada) && (
          <div className="border-b p-4">
            <div role="alert" className="flex gap-2 rounded-lg border border-destructive-border bg-destructive-soft px-3 py-2.5 text-destructive-soft-foreground">
              <AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-destructive" />
              <ul className="space-y-1">
                {atrasada && <li><strong className="font-semibold">{ultimaAgendada(c) ? `O agendador não chama as automações críticas desde ${fmt(ultimaAgendada(c))}.` : 'Nenhum agendador chamou as automações críticas ainda.'}</strong> Confira no Lovable (More → Database → Manage → Jobs) se os jobs de <code className="break-words">/api/public/atendimento/automacoes-operacionais</code> (1 min) e <code>monitorar-ana</code> (5 min) estão ativos. "Executar agora" roda uma vez, mas não substitui o agendador.</li>}
                {cortada && <li><strong className="font-semibold">Execuções começam e não terminam (última iniciada {fmt(d.inicio?.em)}, {d.inicio?.segundoPlano ? 'em segundo plano' : 'dentro da chamada do agendador'}).</strong> O agendador está cortando a chamada antes do fim. Envios já reservados são conferidos e retomados na execução seguinte.</li>}
                {zap === 'desconectado' && <li><strong className="font-semibold">WhatsApp desconectado no UltraMsg ({c?.whatsapp?.bruto}).</strong> Confirmações e relatório não saem até reconectar; as tarefas ficam em nova tentativa.</li>}
                {d.canal.whatsapp !== 'ultramsg' && <li><strong className="font-semibold">WhatsApp desligado no Manager.</strong> Nada é enviado aos clientes nem ao Fernando.</li>}
                {annePausada && <li><strong className="font-semibold">Anne pausada.</strong> Confirmações e relatório do Fernando não saem até ela ser retomada. Cada confirmação barrada vira aviso na conversa, com o texto pronto, e não sai depois da retomada.</li>}
              </ul>
            </div>
          </div>
        )}
        <dl className="grid gap-x-6 gap-y-3 border-b p-4 sm:grid-cols-2 lg:grid-cols-3">
          <div className="min-w-0"><dt className="text-2xs text-muted-foreground">Agendador</dt><dd className="font-medium">{minuto && intervaloEsperadoMin(c, new Date(d.agora)) === 1 ? `Job de 1 min ativo (último ${hora(minuto)})` : c?.porOrigem?.monitor ? `Só o monitor de 5 min (último ${hora(c.porOrigem.monitor)})` : c?.porOrigem?.manual ? `Nenhum job detectado; só execução manual (${hora(c.porOrigem.manual)})` : 'Nenhuma execução registrada'}</dd></div>
          <div className="min-w-0"><dt className="text-2xs text-muted-foreground">Última execução concluída</dt><dd className="font-medium tabular-nums">{fmt(c?.ultimaExecucao)}{c ? ` · ${(c.duracaoMs / 1000).toFixed(1)} s · ${c.segundoPlano ? 'segundo plano' : 'dentro da chamada'}` : ''}</dd></div>
          <div className="min-w-0"><dt className="text-2xs text-muted-foreground">Próxima prevista</dt><dd className="font-medium tabular-nums">{fmt(proximaExecucao(c, new Date(d.agora)))}</dd></div>
          <div className="min-w-0"><dt className="text-2xs text-muted-foreground">WhatsApp (UltraMsg)</dt><dd className="font-medium">{zap === 'conectado' ? 'Conectado' : zap === 'desconectado' ? 'Desconectado' : zap === 'carregando' ? 'Conectando' : c?.whatsapp ? `Não confirmado (${c.whatsapp.bruto})` : 'Não verificado'}{c?.whatsapp ? ` · ${hora(c.whatsapp.verificadoEm)}` : ''}</dd></div>
          <div className="min-w-0"><dt className="text-2xs text-muted-foreground">Anne</dt><dd className="font-medium">{d.canal.anneConversacional ? 'Ativa' : <>Pausada <span className="font-normal text-muted-foreground">(estas automações também param)</span></>}</dd></div>
          <div className="min-w-0"><dt className="text-2xs text-muted-foreground">Confirmação de consulta</dt><dd className="font-medium">{d.agenteConfirmacao ? 'Agente de Confirmação ligado' : `${d.antecedenciaMin} min antes`}</dd></div>
        </dl>

        <div className="grid divide-y xl:grid-cols-2 xl:divide-x xl:divide-y-0">
          <section className="min-w-0" aria-label="Relatório do Fernando">
            <div className="flex min-h-12 flex-wrap items-center justify-between gap-2 px-4 py-2">
              <h3 className="text-sm font-semibold">Relatório do Fernando</h3>
              <Button size="sm" variant="outline" className={botaoLongo} disabled={teste.isPending} onClick={() => teste.mutate('relatorio_fernando')}><Send />Enviar teste a {d.teste.responsavel} ({d.teste.numeroResponsavel})</Button>
            </div>
            <p className="px-4 pb-2 text-xs text-muted-foreground">Próximos: <span className="tabular-nums">{d.proximosRelatorios.flatMap(p => p.proximos.map(x => `${fmt(x)}${d.proximosRelatorios.length > 1 ? ` (${p.responsavel})` : ''}`)).join(' · ') || 'nenhum configurado'}</span></p>
            <ul className="divide-y border-t">
              {d.relatorios.length ? d.relatorios.slice(0, 6).map(r => (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2">
                  <span className="tabular-nums">{r.horario.replace('T', ' às ')}</span>
                  <span className="min-w-0 flex-1 text-xs text-muted-foreground">{r.pendentes !== null ? `${r.pendentes} cliente(s) · ` : ''}{r.verificacao === 'com_falhas' ? 'cadastro do ProJuris fora na leitura · ' : ''}tentativa {r.tentativas}{r.erro ? ` · ${r.erro}` : ''}</span>
                  <Badge variant={VARIANTE[r.estado] ?? 'secondary'}>{ROTULO_RELATORIO[r.estado]}</Badge>
                </li>
              )) : <li className="px-4 py-2.5 text-muted-foreground">Nenhum relatório nos últimos 3 dias.</li>}
            </ul>
          </section>

          <section className="min-w-0" aria-label="Confirmações de consulta">
            <div className="flex min-h-12 flex-wrap items-center justify-between gap-2 px-4 py-2">
              <h3 className="text-sm font-semibold">Confirmações de consulta (hoje)</h3>
              <Button size="sm" variant="outline" className={botaoLongo} disabled={teste.isPending || !d.teste.numeroConfirmacao} title={d.teste.numeroConfirmacao ? undefined : 'Configure o número de teste em Automações do atendimento → Secretaria digital'} onClick={() => teste.mutate(d.agenteConfirmacao ? 'agente_confirmacao' : 'confirmacao_consulta')}><Send />{d.teste.numeroConfirmacao ? `Enviar teste ao número de teste (${d.teste.numeroConfirmacao})` : 'Teste: configure o número de teste'}</Button>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 pb-2">
              <p className="min-w-0 basis-full text-xs text-muted-foreground sm:flex-1 sm:basis-0">{d.agenteConfirmacao ? 'As mensagens saem no início do dia, 3 horas antes e 30 minutos antes, com o link.' : 'O Agente de Confirmação está desligado. Para ligar: Automações do atendimento → Secretaria digital.'}</p>
              <Button size="sm" variant="outline" className={botaoLongo} disabled={teste.isPending} onClick={() => { if (window.confirm('Enviar um aviso de teste ao grupo EQUIPE CS? Todos do grupo vão ver a mensagem.')) teste.mutate('agente_grupo'); }}><Send />Enviar teste ao grupo EQUIPE CS</Button>
            </div>
            <ul className="divide-y border-t">
              {d.consultasHoje.length ? d.consultasHoje.map(x => (
                <li key={x.conversaId} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2">
                  <span><span className="font-medium tabular-nums">{hora(x.inicio)}</span> · {x.nome} · {x.telefone}</span>
                  {x.agente ? (
                    <span className="flex min-w-0 flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                      <span className="font-medium text-foreground">{x.agente.situacao}{x.situacao ? ` · ${x.situacao}` : ''}</span>
                      {x.agente.etapas.map(e => <span key={e.etapa} className="tabular-nums">{e.rotulo}: {e.enviadaEm ? `enviada ${hora(e.enviadaEm)}` : `a partir de ${hora(e.desde)}`}</span>)}
                    </span>
                  ) : <span className="text-xs text-muted-foreground">confirmação às {hora(x.previstaPara)} · {x.situacao}</span>}
                </li>
              )) : <li className="px-4 py-2.5 text-muted-foreground">Nenhuma consulta a começar hoje.</li>}
            </ul>
            {!!confirmacoes.length && (
              <details className="group border-t px-4 py-2" open={confirmacoes.some(t => ['falhou', 'perdida', 'incerta', 'bloqueada'].includes(t.status))}>
                <summary className={resumoClasse}><ChevronRight aria-hidden="true" className="size-3.5 transition-transform duration-(--motion-fast) group-open:rotate-90" />Registro das confirmações (últimas 36 h): {confirmacoes.length}</summary>
                <ul className="space-y-1 pb-1 pt-2 text-xs">
                  {confirmacoes.map(t => (
                    <li key={t.id} className="flex flex-wrap items-center gap-2">
                      <Badge variant={VARIANTE[t.status] ?? 'secondary'}>{ROTULO_STATUS_TAREFA[t.status]}</Badge>
                      {t.etapa && <span className="font-medium">{t.etapa}</span>}
                      <span className="tabular-nums">{t.inicio ? `consulta ${fmt(t.inicio)} · ` : ''}{t.tipo === 'agente_grupo' ? 'grupo EQUIPE CS' : t.telefone ?? '—'} · tentativas {t.tentativas}/{t.maxTentativas}</span>
                      {t.aceitaEm && <span className="text-muted-foreground">aceita {hora(t.aceitaEm)}</span>}
                      {t.entregueEm && <span className="text-muted-foreground">entregue (recibo) {hora(t.entregueEm)}</span>}
                      {(t.motivo || t.erro) && <span className="text-muted-foreground">· {t.motivo ?? t.erro}</span>}
                    </li>
                  ))}
                </ul>
              </details>
            )}
            {!!testes.length && <p className="border-t px-4 py-2 text-xs text-muted-foreground">Testes recentes: {testes.map(t => `${ROTULO_TESTE[t.tipo]} ${hora(t.previstaPara)} (${ROTULO_STATUS_TAREFA[t.status].toLowerCase()})`).join(' · ')}</p>}
          </section>
        </div>

        {c && (
          <details className="group border-t px-4 py-2.5">
            <summary className={resumoClasse}><ChevronRight aria-hidden="true" className="size-3.5 transition-transform duration-(--motion-fast) group-open:rotate-90" />Partes da última execução e histórico</summary>
            <ul className="space-y-0.5 pt-2 text-xs">
              {Object.entries(c.partes).map(([nome, p]) => <li key={nome}><span className={p.ok ? '' : 'font-medium text-destructive'}>{ROTULO_PARTE[nome] ?? nome}</span>: {p.ok ? Object.entries(p.resumo ?? {}).filter(([k, v]) => k !== 'motivos' && v !== 0).map(([k, v]) => `${k}: ${String(v)}`).join(' · ') || 'ok' : `falha (${p.erro ?? 'sem detalhe'})`}</li>)}
            </ul>
            <p className="pt-2 text-xs text-muted-foreground">Últimas execuções: {c.historico.slice(0, 10).map(h => `${hora(h.em)} ${h.origem === 'minuto' ? '1 min' : h.origem === 'monitor' ? '5 min' : 'manual'}${h.ok ? '' : ' (falha)'}`).join(' · ')}</p>
          </details>
        )}
      </div>}
    </section>
  );
}
