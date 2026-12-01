import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import { AlertTriangle, ArrowRight, BellRing, CalendarClock, CalendarDays, Landmark, ListChecks, MessageCircle, Undo2, type LucideIcon } from 'lucide-react';
import { buildAssessor, rotuloEvento, type AssessorCase, type TipoTarefa } from '@/lib/assessor';
import { localDay } from '@/lib/dashboard';
import { dataHoraCurta } from '@/lib/atendimento';
import { cn } from '@/lib/utils';

// Resumo do dia no Painel (refinamento de 01/12/2026): as tarefas de hoje separadas em "Urgente" e "Para hoje", cada uma
// com tipo, cliente, motivo e a tela onde se resolve; depois os seis indicadores e as três colunas de agenda.
// A urgência vem só do que o sistema já marca (prazo fatal em até 2 dias e aviso prioritário da equipe).
const TIPOS: Record<TipoTarefa, { rotulo: string; icone: LucideIcon }> = {
  'prazo-fatal': { rotulo: 'Prazo fatal', icone: AlertTriangle },
  'vence-hoje': { rotulo: 'Vence hoje', icone: CalendarClock },
  retorno: { rotulo: 'Retorno pendente', icone: Undo2 },
  aviso: { rotulo: 'Aviso da equipe', icone: BellRing },
  consulta: { rotulo: 'Consulta hoje', icone: CalendarDays },
  conversas: { rotulo: 'Atendimento', icone: MessageCircle },
  protocolos: { rotulo: 'Protocolo', icone: Landmark },
};
const DESTINO: Record<string, string> = { '/andamentos': 'Andamentos', '/atendimento': 'Atendimento', '/protocolo': 'Protocolo' };
// Quantas tarefas comuns aparecem antes de "Ver todas"; as urgentes aparecem sempre todas.
const VISIVEIS = 6;

type Tarefa = ReturnType<typeof buildAssessor>['tasks'][number];

function LinhaTarefa({ t }: { t: Tarefa }) {
  const tipo = TIPOS[t.tipo];
  const Icone = tipo.icone;
  return (
    <li>
      <Link
        to={t.to}
        search={t.caseId ? { caseId: t.caseId } : {}}
        className="group grid min-h-11 grid-cols-[1.25rem_minmax(0,1fr)_auto] items-center gap-x-3 px-4 py-2 outline-none transition-colors duration-[var(--motion-quick)] hover:bg-surface-subtle focus-visible:bg-surface-subtle focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <Icone aria-hidden className={cn('size-4', t.urgent ? 'text-destructive' : 'text-graphite-500')} />
        <span className="min-w-0">
          <span className="block text-sm leading-snug">
            {t.cliente ? (
              <>
                <span className="font-medium text-foreground">{t.cliente}</span>
                <span className="text-muted-foreground"> · </span>
                <span className={t.urgent ? 'text-destructive-soft-foreground' : 'text-foreground'}>{t.detalhe}</span>
              </>
            ) : (
              <span className="font-medium text-foreground">{t.detalhe}</span>
            )}
          </span>
          <span className={cn('mt-0.5 block text-2xs', t.urgent ? 'font-medium text-destructive-soft-foreground' : 'text-muted-foreground')}>
            {tipo.rotulo}
            {t.urgent && ' · urgente'}
          </span>
        </span>
        <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-primary">
          <span className="hidden sm:inline">Abrir {DESTINO[t.to] ?? ''}</span>
          <ArrowRight aria-hidden className="size-4 transition-transform duration-[var(--motion-quick)] group-hover:translate-x-0.5" />
        </span>
      </Link>
    </li>
  );
}

function GrupoTarefas({ titulo, tarefas, urgente = false, limite }: { titulo: string; tarefas: Tarefa[]; urgente?: boolean; limite?: number }) {
  const [todas, setTodas] = useState(false);
  if (!tarefas.length) return null;
  const mostradas = limite && !todas ? tarefas.slice(0, limite) : tarefas;
  return (
    <div className={cn(urgente && 'bg-destructive-soft/40')}>
      <h3 className={cn('flex items-center gap-1.5 px-4 pb-1 pt-2.5 text-2xs font-semibold', urgente ? 'text-destructive-soft-foreground' : 'text-muted-foreground')}>
        {urgente && <AlertTriangle aria-hidden className="size-3.5" />}
        {titulo} · <span className="tabular-nums">{tarefas.length}</span>
      </h3>
      <ul className="divide-y divide-border/70">{mostradas.map((t) => <LinhaTarefa key={t.id} t={t} />)}</ul>
      {limite && tarefas.length > limite && (
        <button
          type="button"
          aria-expanded={todas}
          onClick={() => setTodas((v) => !v)}
          className="w-full cursor-pointer border-t px-4 py-2 text-left text-xs font-medium text-primary outline-none hover:bg-surface-subtle focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          {todas ? 'Mostrar menos' : `Ver todas as ${tarefas.length} tarefas`}
        </button>
      )}
    </div>
  );
}

export function Assessor({ cases }: { cases: AssessorCase[] }) {
  const a = buildAssessor(cases, localDay());
  const urgentes = a.tasks.filter((t) => t.urgent);
  const comuns = a.tasks.filter((t) => !t.urgent);
  const indicators = [
    ['Prazos fatais em 2 dias', a.metrics.fatal],
    ['Audiências e perícias', a.metrics.events],
    ['Protocolos pendentes', a.metrics.protocols],
    ['Auditorias pendentes', a.metrics.audits],
    ['Atendimentos de hoje', a.metrics.attendances],
    ['Retornos de sexta', a.metrics.returns],
  ] as const;
  return (
    <section className="mb-8">
      <section aria-labelledby="assessor-hoje" className="superficie mb-4 overflow-hidden">
        <div className="flex items-center justify-between gap-2 border-b px-4 py-2.5">
          <h2 id="assessor-hoje" className="section-title flex items-center gap-2">
            <ListChecks aria-hidden="true" className="size-4 text-primary" />O que fazer hoje
          </h2>
          <span className="text-2xs tabular-nums text-muted-foreground">
            {a.tasks.length === 1 ? '1 tarefa' : `${a.tasks.length} tarefas`}
            {urgentes.length > 0 && <span className="font-medium text-destructive-soft-foreground"> · {urgentes.length} urgente{urgentes.length > 1 ? 's' : ''}</span>}
          </span>
        </div>
        {a.tasks.length ? (
          <div className="divide-y">
            <GrupoTarefas titulo="Urgente" tarefas={urgentes} urgente />
            <GrupoTarefas titulo="Para hoje" tarefas={comuns} limite={VISIVEIS} />
          </div>
        ) : (
          <p className="px-4 py-3 text-sm text-muted-foreground">Nenhuma tarefa para hoje.</p>
        )}
      </section>
      <div className="faixa-indicadores mb-4">
        {indicators.map(([label, n], i) => (
          <div key={label} className="indicador">
            <span className={`indicador-valor ${i === 0 && n > 0 ? 'text-destructive' : n === 0 ? 'text-muted-foreground' : ''}`}>{n}</span>
            <span className="indicador-rotulo">{label}</span>
          </div>
        ))}
      </div>
      <div className="superficie grid divide-y lg:grid-cols-3 lg:divide-x lg:divide-y-0">
        <section className="min-w-0 px-4 py-3">
          <h2 className="section-title mb-1">Prazos fatais</h2>
          {a.deadlines.length ? (
            <ul className="divide-y">
              {a.deadlines.map((p) => (
                <li key={p.caseId + p.data} className="py-2 text-sm">
                  <p className="font-medium">{p.client}</p>
                  {p.texto && <p className="text-xs text-muted-foreground">{p.texto}</p>}
                  <p className={`text-xs tabular-nums ${p.days <= 2 ? 'font-medium text-destructive' : 'text-primary'}`}>
                    {p.data.split('-').reverse().join('/')} · {p.days < 0 ? 'vencido' : p.days === 0 ? 'vence hoje' : `em ${p.days} dias`}
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="py-2 text-sm text-muted-foreground">Nenhum prazo fatal identificado.</p>
          )}
        </section>
        <section className="min-w-0 px-4 py-3">
          <h2 className="section-title mb-1">Audiências e perícias</h2>
          {a.events.length ? (
            <ul className="divide-y">
              {a.events.map((e) => (
                <li key={e.id} className="py-2 text-sm">
                  <p>
                    <span className="capitalize">{e.tipo}</span> · <span className="font-medium">{e.client}</span>
                  </p>
                  <p className="text-xs tabular-nums text-primary">{e.eventoData ? rotuloEvento(e.eventoData) : 'Data não informada'}</p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="py-2 text-sm text-muted-foreground">Nenhum evento registrado.</p>
          )}
        </section>
        <section className="min-w-0 px-4 py-3">
          <h2 className="section-title mb-1">Retornos de sexta</h2>
          {a.returns.length ? (
            <ul className="divide-y">
              {a.returns.map((c) => (
                <li key={c.id} className="py-2 text-sm">
                  <p className="font-medium">{c.nome}</p>
                  <p className="text-xs tabular-nums text-primary">{dataHoraCurta(c.retornoAgendado ?? '')}</p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="py-2 text-sm text-muted-foreground">Nenhum retorno agendado.</p>
          )}
        </section>
      </div>
    </section>
  );
}
