import { useState, type ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { AlertTriangle, ArrowRight, BellRing, CalendarClock, CalendarDays, CircleCheck, Gavel, Landmark, ListChecks, MessageCircle, ShieldCheck, Undo2, type LucideIcon } from 'lucide-react';
import { buildAssessor, rotuloEvento, type AssessorCase, type TipoTarefa } from '@/lib/assessor';
import { deadlineState, localDay } from '@/lib/dashboard';
import { dataHoraCurta } from '@/lib/atendimento';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';

// Topo do Painel (redesenho de 03/12/2026, estrutura do Studio Admin, MIT): a fila "O que fazer hoje" vem primeiro; ao
// lado, "Hoje no escritório" com os seis números do dia, cada um levando à tela onde se resolve; embaixo, a agenda num
// bloco só com abas (prazos fatais, audiências e perícias, retornos de sexta e agenda de prazos). Mesmos dados e mesmas
// regras de antes (`buildAssessor`); a urgência continua vindo só do que o sistema já marca (prazo fatal em até 2 dias e
// aviso prioritário da equipe).
const TIPOS: Record<TipoTarefa, { rotulo: string; icone: LucideIcon }> = {
  'prazo-fatal': { rotulo: 'Prazo fatal', icone: AlertTriangle },
  'vence-hoje': { rotulo: 'Vence hoje', icone: CalendarClock },
  retorno: { rotulo: 'Retorno pendente', icone: Undo2 },
  aviso: { rotulo: 'Aviso da equipe', icone: BellRing },
  consulta: { rotulo: 'Consulta hoje', icone: CalendarDays },
  conversas: { rotulo: 'Atendimento', icone: MessageCircle },
  protocolos: { rotulo: 'Protocolo', icone: Landmark },
};
const DESTINO: Record<string, string> = { '/andamentos': 'Andamentos', '/atendimento': 'Atendimento', '/protocolo': 'Protocolo', '/auditoria': 'Auditoria' };
// Quantas tarefas comuns aparecem antes de "Ver todas"; as urgentes aparecem sempre todas.
const VISIVEIS = 6;

type DadosAssessor = ReturnType<typeof buildAssessor>;
type Tarefa = DadosAssessor['tasks'][number];
export type PrazoAgenda = { data: string; texto: string; nome: string };

const dataBr = (iso: string) => iso.slice(0, 10).split('-').reverse().join('/');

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

/** Cabeçalho de bloco do Painel: título de seção com ícone à esquerda e um complemento à direita. */
function CabecalhoBloco({ id, icone: Icone, titulo, children }: { id: string; icone: LucideIcon; titulo: string; children?: ReactNode }) {
  return (
    <div className="flex min-h-12 flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b px-4 py-2">
      <h2 id={id} className="section-title flex items-center gap-2">
        <Icone aria-hidden className="size-4 text-primary" />
        {titulo}
      </h2>
      {children}
    </div>
  );
}

function FilaDoDia({ a, className }: { a: DadosAssessor; className?: string }) {
  const urgentes = a.tasks.filter((t) => t.urgent);
  const comuns = a.tasks.filter((t) => !t.urgent);
  return (
    <section aria-labelledby="painel-hoje" className={cn('superficie min-w-0 overflow-hidden', className)}>
      <CabecalhoBloco id="painel-hoje" icone={ListChecks} titulo="O que fazer hoje">
        <span className="text-2xs tabular-nums text-muted-foreground">
          {a.tasks.length === 1 ? '1 tarefa' : `${a.tasks.length} tarefas`}
          {urgentes.length > 0 && <span className="font-medium text-destructive-soft-foreground"> · {urgentes.length} urgente{urgentes.length > 1 ? 's' : ''}</span>}
        </span>
      </CabecalhoBloco>
      {a.tasks.length ? (
        <div className="divide-y">
          <GrupoTarefas titulo="Urgente" tarefas={urgentes} urgente />
          <GrupoTarefas titulo="Para hoje" tarefas={comuns} limite={VISIVEIS} />
        </div>
      ) : (
        <div className="flex items-start gap-3 px-4 py-4">
          <CircleCheck aria-hidden className="mt-0.5 size-5 shrink-0 text-success-soft-foreground" />
          <div>
            <p className="text-sm font-medium">Nenhuma tarefa para hoje.</p>
            <p className="mt-0.5 text-xs text-muted-foreground">Prazos fatais, retornos, avisos da equipe e consultas do dia aparecem aqui assim que surgirem.</p>
          </div>
        </div>
      )}
    </section>
  );
}

type ItemResumo = { rotulo: string; valor: number; to: '/andamentos' | '/protocolo' | '/auditoria' | '/atendimento'; icone: LucideIcon; risco?: boolean };

/**
 * Os seis números do dia em lista, cada linha levando à tela onde o assunto se resolve. Zero fica em cinza e o prazo
 * fatal pendente em vermelho; o número nunca some. Referência de desenho: "Cartão de indicador" de Yaya12085 no Uiverse
 * (https://uiverse.io/Yaya12085/tiny-emu-37, MIT), em versão de lista: rótulo, número com `tabular-nums` e destino.
 */
function ResumoHoje({ a, className }: { a: DadosAssessor; className?: string }) {
  const itens: ItemResumo[] = [
    { rotulo: 'Prazos fatais em 2 dias', valor: a.metrics.fatal, to: '/andamentos', icone: AlertTriangle, risco: true },
    { rotulo: 'Audiências e perícias', valor: a.metrics.events, to: '/andamentos', icone: Gavel },
    { rotulo: 'Protocolos pendentes', valor: a.metrics.protocols, to: '/protocolo', icone: Landmark },
    { rotulo: 'Auditorias pendentes', valor: a.metrics.audits, to: '/auditoria', icone: ShieldCheck },
    { rotulo: 'Atendimentos de hoje', valor: a.metrics.attendances, to: '/atendimento', icone: CalendarDays },
    { rotulo: 'Retornos de sexta', valor: a.metrics.returns, to: '/atendimento', icone: Undo2 },
  ];
  return (
    <section aria-labelledby="painel-resumo" className={cn('superficie min-w-0 overflow-hidden', className)}>
      <CabecalhoBloco id="painel-resumo" icone={CalendarClock} titulo="Hoje no escritório" />
      <ul className="grid sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-1">
        {itens.map((i) => {
          const alerta = !!i.risco && i.valor > 0;
          return (
            <li key={i.rotulo} className="[box-shadow:0_1px_0_var(--graphite-100)] sm:[box-shadow:1px_0_0_var(--graphite-100),0_1px_0_var(--graphite-100)] xl:[box-shadow:0_1px_0_var(--graphite-100)]">
              <Link
                to={i.to}
                aria-label={`${i.rotulo}: ${i.valor}. Abrir ${DESTINO[i.to]}`}
                className={cn(
                  'group flex min-h-11 items-center gap-3 px-4 py-2 outline-none transition-colors duration-[var(--motion-quick)] hover:bg-surface-subtle focus-visible:bg-surface-subtle focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                  alerta && 'bg-destructive-soft/40',
                )}
              >
                <i.icone aria-hidden className={cn('size-4 shrink-0', alerta ? 'text-destructive' : 'text-graphite-500')} />
                <span className={cn('min-w-0 flex-1 text-sm', alerta ? 'font-medium text-destructive-soft-foreground' : 'text-foreground')}>{i.rotulo}</span>
                <span className={cn('text-md tabular-nums', alerta ? 'font-semibold text-destructive' : i.valor === 0 ? 'text-muted-foreground' : 'font-semibold text-foreground')}>{i.valor}</span>
                <ArrowRight aria-hidden className="size-3.5 text-graphite-400 transition-transform duration-[var(--motion-quick)] group-hover:translate-x-0.5 group-hover:text-primary" />
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Uma linha de agenda: cliente e assunto à esquerda; data e situação à direita. */
function LinhaAgenda({ titulo, detalhe, quando, risco = false }: { titulo: ReactNode; detalhe?: ReactNode; quando: string; risco?: boolean }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-0.5 px-4 py-2.5 text-sm">
      <div className="min-w-0">
        <p className="font-medium">{titulo}</p>
        {detalhe && <p className="text-xs text-muted-foreground">{detalhe}</p>}
      </div>
      <p className={cn('shrink-0 text-xs tabular-nums', risco ? 'font-medium text-destructive' : 'text-primary')}>{quando}</p>
    </li>
  );
}

function ListaAgenda({ rotulo, vazio, children, total }: { rotulo: string; vazio: string; children: ReactNode; total: number }) {
  if (!total) return <p className="px-4 py-4 text-sm text-muted-foreground">{vazio}</p>;
  // Lista longa rola dentro do bloco; a área de rolagem recebe foco para rolar pelo teclado.
  return (
    <div tabIndex={0} role="region" aria-label={rotulo} className="max-h-[26rem] overflow-y-auto outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
      <ul className="divide-y divide-border/70">{children}</ul>
    </div>
  );
}

const AGENDA_LIMITE = 12;

function AgendaPainel({ a, due, today, className }: { a: DadosAssessor; due: PrazoAgenda[]; today: string; className?: string }) {
  const abas = [
    { id: 'fatais', rotulo: 'Prazos fatais', total: a.deadlines.length },
    { id: 'eventos', rotulo: 'Audiências e perícias', total: a.events.length },
    { id: 'retornos', rotulo: 'Retornos de sexta', total: a.returns.length },
    { id: 'prazos', rotulo: 'Agenda de prazos', total: due.length },
  ];
  // Abre na primeira aba com algum item; a pessoa troca quando quiser.
  const [aba, setAba] = useState(() => abas.find((x) => x.total > 0)?.id ?? 'fatais');
  return (
    <section aria-labelledby="painel-agenda" className={cn('superficie min-w-0 overflow-hidden', className)}>
      <Tabs value={aba} onValueChange={setAba}>
        <CabecalhoBloco id="painel-agenda" icone={CalendarDays} titulo="Agenda">
          <div className="-mx-1 min-w-0 max-w-full overflow-x-auto px-1 py-0.5">
            <TabsList className="h-8" aria-label="Agenda">
              {abas.map((x) => (
                <TabsTrigger key={x.id} value={x.id} className="h-6 gap-1.5 px-2.5 text-xs">
                  {x.rotulo}
                  <span className={cn('tabular-nums text-2xs', x.id === 'fatais' && a.metrics.fatal > 0 ? 'font-semibold text-destructive' : 'text-muted-foreground')}>{x.total}</span>
                </TabsTrigger>
              ))}
            </TabsList>
          </div>
        </CabecalhoBloco>
        <TabsContent value="fatais" className="mt-0">
          <ListaAgenda rotulo="Prazos fatais" vazio="Nenhum prazo fatal identificado." total={a.deadlines.length}>
            {a.deadlines.map((p) => (
              <LinhaAgenda
                key={p.caseId + p.data}
                titulo={p.client}
                detalhe={p.texto}
                risco={p.days <= 2}
                quando={`${dataBr(p.data)} · ${p.days < 0 ? 'vencido' : p.days === 0 ? 'vence hoje' : `em ${p.days} dias`}`}
              />
            ))}
          </ListaAgenda>
        </TabsContent>
        <TabsContent value="eventos" className="mt-0">
          <ListaAgenda rotulo="Audiências e perícias" vazio="Nenhum evento registrado." total={a.events.length}>
            {a.events.map((e) => (
              <LinhaAgenda key={e.id} titulo={e.client} detalhe={<span className="capitalize">{e.tipo}</span>} quando={e.eventoData ? rotuloEvento(e.eventoData) : 'Data não informada'} />
            ))}
          </ListaAgenda>
        </TabsContent>
        <TabsContent value="retornos" className="mt-0">
          <ListaAgenda rotulo="Retornos de sexta" vazio="Nenhum retorno agendado." total={a.returns.length}>
            {a.returns.map((c) => (
              <LinhaAgenda key={c.id} titulo={c.nome} quando={dataHoraCurta(c.retornoAgendado ?? '')} />
            ))}
          </ListaAgenda>
        </TabsContent>
        <TabsContent value="prazos" className="mt-0">
          <ListaAgenda rotulo="Agenda de prazos" vazio="Nenhum prazo em aberto." total={due.length}>
            {due.slice(0, AGENDA_LIMITE).map((p, i) => (
              <LinhaAgenda key={i} titulo={p.nome} detalhe={p.texto} risco={p.data <= today} quando={`${dataBr(p.data)} · ${deadlineState(p.data, today)}`} />
            ))}
          </ListaAgenda>
          {due.length > AGENDA_LIMITE && <p className="border-t px-4 py-2 text-2xs text-muted-foreground">Mostrando os {AGENDA_LIMITE} prazos mais próximos de {due.length}.</p>}
        </TabsContent>
      </Tabs>
      <div className="border-t px-4 py-2">
        <Link to="/andamentos" className="inline-flex items-center gap-1 rounded-sm text-xs font-medium text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">
          Ver andamentos e eventos <ArrowRight aria-hidden className="size-3.5" />
        </Link>
      </div>
    </section>
  );
}

/**
 * Topo do Painel. Em telas largas: fila e agenda à esquerda, "Hoje no escritório" à direita. Em telas menores, uma
 * coluna na ordem fila → números do dia → agenda.
 */
export function Assessor({ cases, due }: { cases: AssessorCase[]; due: PrazoAgenda[] }) {
  const today = localDay();
  const a = buildAssessor(cases, today);
  return (
    <div className="mb-8 grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_20rem] xl:grid-rows-[auto_1fr]">
      <FilaDoDia a={a} className="xl:col-start-1 xl:row-start-1" />
      <ResumoHoje a={a} className="xl:col-start-2 xl:row-span-2 xl:row-start-1" />
      <AgendaPainel a={a} due={due} today={today} className="xl:col-start-1 xl:row-start-2" />
    </div>
  );
}
