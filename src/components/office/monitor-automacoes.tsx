import { useId, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { Link } from '@tanstack/react-router';
import { AlertTriangle, CheckCircle2, ChevronDown, Clock, PauseCircle } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { dataHoraCurta } from '@/lib/atendimento';
import { monitorAtrasado, ROTULOS_ETAPA } from '@/lib/atendimento/monitor-estado';
import { camadaAtrasada, ultimaAgendada } from '@/lib/atendimento/operacional/camada-estado';
import { lerMonitorOperacionalAnne, lerSaudeMonitorAnne, retomarIAAnne } from '@/lib/atendimento/secretaria/secretaria.functions';

const ROTULO_PROGRAMADA = { lembrete: 'Lembrete 08h', confirmacao: 'Confirmação de presença' } as const;

function resumoTexto(r: Record<string, unknown> | undefined) {
  if (!r) return '';
  const partes: string[] = [];
  for (const [k, v] of Object.entries(r)) {
    if (k === 'motivos' || typeof v === 'object') continue;
    if (typeof v === 'number' && v === 0) continue;
    partes.push(`${k}: ${String(v)}`);
  }
  return partes.join(' · ');
}

/** Painel do monitor operacional (dentro de "Automações do atendimento"). */
export function MonitorAutomacoes() {
  const ler = useServerFn(lerMonitorOperacionalAnne);
  const { data, isLoading, error } = useQuery({ queryKey: ['monitor-operacional'], queryFn: () => ler(), staleTime: 60000, refetchInterval: 120000, retry: false });
  if (isLoading) return <p className="text-xs text-muted-foreground">Carregando o monitor das automações…</p>;
  if (error || !data) return <p className="text-xs text-destructive">Monitor das automações indisponível.</p>;
  const e = data.estado;
  const atrasado = monitorAtrasado(e);
  const motivos = new Map<string, number>();
  for (const etapa of Object.values(e?.etapas ?? {})) {
    const m = etapa.resumo?.['motivos'];
    if (m && typeof m === 'object') for (const [k, v] of Object.entries(m)) motivos.set(k, (motivos.get(k) ?? 0) + v);
  }
  const falhas = Object.entries(e?.etapas ?? {}).filter(([, r]) => !r.ok && !r.pulada);
  return (
    <section aria-label="Monitor das automações" className="space-y-2 border-b pb-4 text-sm">
      <div className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-xs ${atrasado ? 'border-destructive-border bg-destructive-soft text-destructive-soft-foreground' : falhas.length ? 'border-pending-border bg-pending text-pending-foreground' : 'border-info-border bg-info-soft text-info-soft-foreground'}`}>
        {atrasado ? <AlertTriangle className="size-4 shrink-0 text-destructive" /> : falhas.length ? <AlertTriangle className="size-4 shrink-0 text-warning-700" /> : <CheckCircle2 className="size-4 shrink-0 text-primary" />}
        <div className="min-w-0 space-y-0.5">
          <p className="font-medium">{atrasado ? (e ? `Automações paradas: última execução ${dataHoraCurta(e.ultimaExecucao)}` : 'Automações nunca executaram no servidor') : falhas.length ? 'Automações rodando, com falhas em algumas etapas' : 'Automações funcionando'}</p>
          {e && <p>Última execução {dataHoraCurta(e.ultimaExecucao)} · próxima prevista {dataHoraCurta(e.proximaPrevista)} · ProJuris {e.integracoes.projuris === 'ok' ? 'ok' : e.integracoes.projuris === 'falha' ? 'indisponível' : 'não verificado'} · WhatsApp {e.integracoes.whatsapp}</p>}
          {atrasado && <p>A rotina do servidor não está rodando: confira o agendamento "monitorar-ana" a cada 5 minutos (docs/automacoes-operacionais.md). Nada é enviado enquanto ela estiver parada.</p>}
          {data.testeAutomacoes.ativo && <p className="font-medium">Modo de teste ligado: só o número autorizado recebe automações.</p>}
        </div>
      </div>
      <p className="text-xs text-muted-foreground">Confirmação de presença {data.antecedenciaMin >= 60 ? `${data.antecedenciaMin / 60} h` : `${data.antecedenciaMin} min`} antes · {data.enviadasHoje} mensagem(ns) automática(s) enviada(s) hoje.</p>
      <p className="text-xs text-muted-foreground">
        {data.avisoRotinas.length
          ? `Rotina parada também é avisada pelo WhatsApp: ${data.avisoRotinas.join(', ')}.`
          : 'Rotina parada só aparece aqui e no Atendimento: falta o número da equipe no segredo MANAGER_AVISO_ROTINAS_WHATSAPP.'}
      </p>
      {e && (
        <details>
          <summary className="cursor-pointer text-xs font-medium text-muted-foreground">Etapas da última execução</summary>
          <ul className="space-y-0.5 pt-1 text-xs">
            {Object.entries(e.etapas).map(([nome, r]) => (
              <li key={nome}><span className={r.ok ? '' : 'font-medium text-destructive'}>{ROTULOS_ETAPA[nome] ?? nome}</span>: {r.pulada ? r.pulada : r.ok ? (resumoTexto(r.resumo) || 'ok') : `falha (${r.erro ?? 'sem detalhe'})`}</li>
            ))}
          </ul>
        </details>
      )}
      {!!motivos.size && (
        <details>
          <summary className="cursor-pointer text-xs font-medium text-muted-foreground">Mensagens que não saíram (motivos)</summary>
          <ul className="space-y-0.5 pt-1 text-xs">{[...motivos].map(([m, n]) => <li key={m}>{n}× {m}</li>)}</ul>
        </details>
      )}
      <details open={data.programadas.length > 0 && data.programadas.length <= 6}>
        <summary className="cursor-pointer text-xs font-medium text-muted-foreground">Mensagens programadas (próximas 36 h): {data.programadas.filter(p => p.estado === 'prevista').length}</summary>
        <ul className="space-y-0.5 pt-1 text-xs">
          {data.programadas.length ? data.programadas.map(p => (
            <li key={`${p.conversaId}:${p.tipo}`} className="flex flex-wrap items-center gap-1">
              <Clock className="size-3 text-muted-foreground" />{dataHoraCurta(p.quando)} · {ROTULO_PROGRAMADA[p.tipo]} · {p.nome}
              {' · '}<span className={p.estado === 'nao_sai' ? 'font-medium text-destructive' : p.estado === 'enviada' ? 'text-primary' : ''}>{p.estado === 'prevista' ? 'prevista' : p.estado === 'enviada' ? 'enviada' : `não sai: ${p.motivo ?? ''}`}</span>
            </li>
          )) : <li className="text-muted-foreground">Nenhuma consulta nas próximas 36 h.</li>}
        </ul>
      </details>
      {!!e?.pendenciasAgenda.length && (
        <details>
          <summary className="cursor-pointer text-xs font-medium text-destructive">Compromissos do ProJuris sem vínculo seguro: {e.pendenciasAgenda.length}</summary>
          <ul className="space-y-0.5 pt-1 text-xs">{e.pendenciasAgenda.map((p, i) => <li key={i}>{dataHoraCurta(p.quando)}{p.titulo ? ` · ${p.titulo}` : ''} · {p.motivo}</li>)}</ul>
          <p className="pt-1 text-xs text-muted-foreground">Para a Anne reconhecer consultas marcadas direto no ProJuris, coloque o telefone do cliente no título ou na descrição do compromisso.</p>
        </details>
      )}
      {!!e?.historico.length && <p className="text-xs text-muted-foreground">Últimas execuções: {e.historico.slice(0, 6).map(h => `${dataHoraCurta(h.em).split(' · ')[1] ?? ''}${h.ok ? '' : ' (falha)'}`).join(' · ')}</p>}
    </section>
  );
}

/** Alerta global no Atendimento quando a rotina do servidor parou (sem execução há mais de 15 min). */
export function AlertaMonitorParado() {
  const ler = useServerFn(lerSaudeMonitorAnne);
  const { data } = useQuery({ queryKey: ['monitor-saude'], queryFn: () => ler(), staleTime: 120000, refetchInterval: 300000, retry: false });
  if (!data) return null;
  const critica = data.critica?.ultimaExecucao ? { ultimaExecucao: data.critica.ultimaExecucao, porOrigem: data.critica.porOrigem } : null;
  const criticaParada = camadaAtrasada(critica);
  const monitorParado = monitorAtrasado(data.ultimaExecucao ? { ultimaExecucao: data.ultimaExecucao } : null);
  const zapCaiu = data.critica?.whatsapp === 'desconectado';
  if (!criticaParada && !monitorParado && !zapCaiu) return null;
  const agendada = ultimaAgendada(critica);
  const titulo = criticaParada
    ? (agendada ? `Confirmações e relatório do Fernando parados desde ${dataHoraCurta(agendada)}` : 'Confirmações e relatório do Fernando ainda não rodaram pelo agendador')
    : monitorParado ? (data.ultimaExecucao ? `Automações da Anne paradas desde ${dataHoraCurta(data.ultimaExecucao)}` : 'Automações da Anne ainda não rodaram no servidor')
      : 'WhatsApp (UltraMsg) desconectado';
  // Linha curta sempre à vista (o que parou); o texto completo e o caminho para resolver ficam a um clique.
  const curto = criticaParada ? 'Automações críticas paradas' : monitorParado ? 'Automações da Anne paradas' : 'WhatsApp desconectado';
  return (
    <AlertaCompacto papel="alert" tom="erro" titulo={curto}>
      <p><span className="font-semibold">{titulo}</span>: {zapCaiu && !criticaParada && !monitorParado ? 'confirmações e relatório não saem até reconectar.' : 'lembretes e confirmações não estão saindo.'} Veja <Link to="/integracoes" className="font-medium underline underline-offset-2 hover:no-underline">Integrações → Automações críticas</Link>.</p>
    </AlertaCompacto>
  );
}

/**
 * Aviso global no topo da lista do Atendimento: uma linha com o que parou (sempre visível, nunca some sozinho) e o
 * detalhe a um clique. Ocupa a largura da lista, sem cartão, para não empurrar as conversas.
 */
function AlertaCompacto({ papel, tom, titulo, acao, children }: { papel: 'alert' | 'status'; tom: 'erro' | 'alerta'; titulo: string; acao?: ReactNode; children: ReactNode }) {
  const [aberto, setAberto] = useState(false);
  const id = useId();
  const Icone = tom === 'erro' ? AlertTriangle : PauseCircle;
  return (
    <div role={papel} className={cn('shrink-0 border-b text-xs', tom === 'erro' ? 'border-destructive-border bg-destructive-soft text-destructive-soft-foreground' : 'border-pending-border bg-pending text-pending-foreground')}>
      <button type="button" aria-expanded={aberto} aria-controls={id} onClick={() => setAberto(v => !v)} className="flex w-full items-start gap-2 px-3 py-2 text-left pointer-coarse:py-3.5 transition-colors duration-(--motion-fast) hover:bg-graphite-900/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
        <Icone aria-hidden="true" className={cn('size-4 shrink-0', tom === 'erro' ? 'text-destructive' : 'text-warning-700')} />
        <span className="min-w-0 flex-1 font-semibold leading-4">{titulo}</span>
        <span className="flex shrink-0 items-center gap-0.5 text-2xs font-medium leading-4">{aberto ? 'Menos' : 'Detalhes'}<ChevronDown aria-hidden="true" className={cn('size-3.5 transition-transform duration-(--motion-base) motion-reduce:transition-none', aberto && 'rotate-180')} /></span>
      </button>
      {acao && <div className="-mt-0.5 px-3 pb-2 pl-9">{acao}</div>}
      <div id={id} hidden={!aberto} className="space-y-1.5 px-3 pb-2.5 pl-9 leading-5">{children}</div>
    </div>
  );
}

/**
 * Aviso no Atendimento quando a IA da Anne está pausada (chave do provedor recusada ou limite diário de chamadas): o
 * que continua, o que espera e, para sênior/admin, o botão que retoma. O servidor também confere sozinho a cada 5
 * minutos; a pausa por limite volta à meia-noite ou quando o limite é aumentado.
 */
export function AlertaPausaIA() {
  const ler = useServerFn(lerSaudeMonitorAnne);
  const retomar = useServerFn(retomarIAAnne);
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ['monitor-saude'], queryFn: () => ler(), staleTime: 120000, refetchInterval: 300000, retry: false });
  const acao = useMutation({
    mutationFn: () => retomar(),
    onSuccess: r => {
      if (r.ok) toast.success(r.reenfileiradas ? `IA da Anne retomada. ${r.reenfileiradas} mensagem(ns) recebida(s) na pausa serão respondidas em instantes.` : 'IA da Anne retomada.');
      else toast.error(`${r.motivo} A IA continua pausada.`);
      void qc.invalidateQueries({ queryKey: ['monitor-saude'] });
    },
    onError: e => toast.error((e as Error).message || 'Não foi possível retomar a IA da Anne.'),
  });
  const p = data?.pausaIA;
  if (!p) return null;
  // Pausa por limite diário de chamadas (A05, 08/12/2026): volta sozinha à meia-noite, quando o contador zera.
  const limite = p.limite === true;
  // O botão de retomar fica sempre à vista; o motivo e o que continua funcionando, a um clique.
  return (
    <AlertaCompacto papel="status" tom="alerta" titulo={`IA da Anne pausada${p.desde ? ` desde ${dataHoraCurta(p.desde)}` : ''}`}
      acao={data.podeRetomar ? <Button size="sm" variant="outline" disabled={acao.isPending} onClick={() => acao.mutate()}>{acao.isPending ? (limite ? 'Conferindo o limite…' : 'Testando a chave…') : (limite ? 'Retomar agora' : 'Testar a chave e retomar')}</Button> : undefined}>
      <p>{p.motivo}</p>
      {limite
        ? <p>Confirmações, lembretes, cobrança de documentos e reagendamentos continuam. Mensagens novas esperam e são respondidas a partir da meia-noite, quando o limite do dia volta a zero. Para retomar antes, aumente ANA_LIMITE_CHAMADAS_DIA nos segredos do Lovable Cloud.</p>
        : <p>Confirmações, lembretes, cobrança de documentos e reagendamentos continuam. Mensagens novas esperam e são respondidas quando a chave voltar a funcionar (teste automático a cada 5 minutos).</p>}
    </AlertaCompacto>
  );
}
