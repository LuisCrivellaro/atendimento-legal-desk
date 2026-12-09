import { useState, type CSSProperties, type ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import {
  Activity, AlarmClock, AlertTriangle, ArrowRight, BadgeCheck, BellRing, CalendarClock, CalendarDays, ClipboardCheck, CornerUpLeft, Eye, FileText, Gavel,
  Landmark, LayoutGrid, MessageCircle, RefreshCw, ScrollText, ShieldCheck, Sun, Undo2, type LucideIcon,
} from 'lucide-react';
import { buildAssessor, daysUntil, diaEvento, rotuloEvento, type AssessorCase, type TipoTarefa } from '@/lib/assessor';
import { deadlineState } from '@/lib/dashboard';
import { dataHoraCurta } from '@/lib/atendimento';
import { PIPELINE } from '@/lib/mock-data';
import { usePilula } from '@/hooks/use-pilula';
import { cn } from '@/lib/utils';

// Peças do Painel no formato do Assessor do Váltrio ADV (AppMain.astro e AppAside.astro): resumo do dia, filtro por
// etapa, indicadores, quadro de trabalho, prazos e a lateral (hoje no escritório, agenda, atividade e casos por etapa).
// Tudo vem dos mesmos dados e regras de antes (`buildAssessor` e o painel do servidor); nada aqui é demonstração. A
// urgência continua sendo só o que o sistema já marca (prazo fatal em até 2 dias e aviso prioritário da equipe).

export type DadosAssessor = ReturnType<typeof buildAssessor>;
type Tarefa = DadosAssessor['tasks'][number];
export type PrazoAgenda = { data: string; texto: string; nome: string; caseId: string; fatal?: boolean };

const TIPOS: Record<TipoTarefa, { rotulo: string; icone: LucideIcon }> = {
  'prazo-fatal': { rotulo: 'Prazo fatal', icone: AlertTriangle },
  'vence-hoje': { rotulo: 'Vence hoje', icone: CalendarClock },
  retorno: { rotulo: 'Retorno pendente', icone: Undo2 },
  aviso: { rotulo: 'Aviso da equipe', icone: BellRing },
  consulta: { rotulo: 'Consulta hoje', icone: CalendarDays },
  conversas: { rotulo: 'Atendimento', icone: MessageCircle },
  protocolos: { rotulo: 'Protocolo', icone: Landmark },
  revisao: { rotulo: 'Revisão pendente', icone: ClipboardCheck },
  devolvido: { rotulo: 'Devolvido pela auditoria', icone: CornerUpLeft },
};
const DESTINO: Record<string, string> = { '/andamentos': 'Andamentos', '/atendimento': 'Atendimento', '/protocolo': 'Protocolo', '/auditoria': 'Auditoria', '/aprovacoes': 'Aprovações', '/producao': 'Produção' };
// Quantas tarefas comuns aparecem antes de "Ver todas"; as urgentes aparecem sempre todas.
const VISIVEIS = 6;
const AGENDA_LIMITE = 12;

const dataBr = (iso: string) => iso.slice(0, 10).split('-').reverse().join('/');
const diaMes = (iso: string) => iso.slice(0, 10).split('-').reverse().slice(0, 2).join('/');
const css = (v: Record<string, string | number>) => v as CSSProperties;

/* Etapas do caso agrupadas como os módulos do menu (filtro do Painel). ---------------------------------------------- */
export const GRUPOS_ETAPA = [
  { id: 'todos', rotulo: 'Todos', icone: LayoutGrid, etapas: null },
  { id: 'atendimento', rotulo: 'Atendimento', icone: MessageCircle, etapas: [0, 1] },
  { id: 'producao', rotulo: 'Produção', icone: FileText, etapas: [2, 3] },
  { id: 'auditoria', rotulo: 'Auditoria', icone: ShieldCheck, etapas: [4, 5] },
  { id: 'protocolo', rotulo: 'Protocolo', icone: Landmark, etapas: [6, 7] },
  { id: 'andamentos', rotulo: 'Andamentos', icone: Activity, etapas: [8, 9] },
] as const;
export type GrupoEtapa = (typeof GRUPOS_ETAPA)[number]['id'];

/* Resumo do dia (sx-hello) ------------------------------------------------------------------------------------------ */
const RAIO = 34;
const VOLTA = 2 * Math.PI * RAIO;

export function ResumoDoDia({
  nome, carregado, a, aguardando, aprovadas, total, escopo, atualizado, atualizando, atualizar, verPrazos,
}: {
  nome: string; carregado: boolean; a: DadosAssessor; aguardando: number; aprovadas: number; total: number; escopo: string;
  atualizado: string; atualizando: boolean; atualizar: () => void; verPrazos: () => void;
}) {
  const agora = new Date();
  const hora = agora.getHours();
  const saudacao = hora < 12 ? 'Bom dia' : hora < 18 ? 'Boa tarde' : 'Boa noite';
  const hoje = agora.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const urgentes = a.tasks.filter((t) => t.urgent).length;
  const fracao = total ? aprovadas / total : 0;
  return (
    <section className="sx-hello" aria-labelledby="painel-titulo" data-enter style={css({ '--d': 80 })}>
      <div className="sx-orb sx-orb--a" aria-hidden />
      <div className="sx-orb sx-orb--b" aria-hidden />
      <div className="sx-grid-lines" aria-hidden />
      <div className="relative flex flex-wrap items-center justify-between gap-6">
        <div className="min-w-0 max-w-[56ch]">
          <p className="sx-hello-sub flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
            <Sun aria-hidden className="size-[15px]" />
            <span className="first-letter:uppercase">{hoje}</span>
            <span aria-hidden>·</span>
            <span>Painel de casos</span>
          </p>
          <h1 id="painel-titulo" className="mt-2 text-[clamp(1.6rem,3vw,2.25rem)] font-medium leading-tight tracking-[-0.025em] text-white">
            {saudacao}, {nome}
          </h1>
          <p className="mt-2 text-[15px] leading-[1.55] text-white/80">
            {carregado ? (
              <>
                {a.tasks.length ? `${a.tasks.length} ${a.tasks.length === 1 ? 'tarefa' : 'tarefas'} para hoje. ` : 'Nenhuma tarefa para hoje. '}
                {urgentes > 0 && <strong className="font-medium text-white">{urgentes} {urgentes === 1 ? 'é urgente' : 'são urgentes'}. </strong>}
                {aguardando} {aguardando === 1 ? 'conversa aguarda' : 'conversas aguardam'} resposta no Atendimento.
              </>
            ) : (
              'Carregando o painel…'
            )}
          </p>
          <div className="mt-5 flex flex-wrap gap-2">
            <Link to="/aprovacoes" className="sx-btn-light">
              <BadgeCheck aria-hidden className="size-4" />
              Ver aprovações
            </Link>
            <button type="button" className="sx-btn-ghost-dark" onClick={verPrazos}>
              <AlarmClock aria-hidden className="size-4" />
              Prazos em aberto
            </button>
          </div>
        </div>
        {carregado && (
          <div className="sx-ring" role="img" aria-label={`${aprovadas} de ${total} casos com a checklist aprovada pela advogada`}>
            <svg viewBox="0 0 80 80" width="132" height="132" aria-hidden>
              <circle cx="40" cy="40" r={RAIO} className="sx-ring-track" />
              <circle cx="40" cy="40" r={RAIO} className="sx-ring-bar" style={css({ '--len': VOLTA, '--val': VOLTA * (1 - fracao) })} />
            </svg>
            <span className="sx-ring-text">
              <span className="text-[28px] font-medium leading-none tabular-nums text-white">
                {aprovadas}/{total}
              </span>
              <span className="mt-1 max-w-[10ch] text-center text-2xs leading-tight text-white/75">checklists aprovadas</span>
            </span>
          </div>
        )}
      </div>
      <div className="relative mt-5 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-white/10 pt-4 text-xs text-white/75">
        <span>
          <span className="font-medium text-white">{escopo}</span> · {atualizado}
        </span>
        <button
          type="button"
          onClick={atualizar}
          disabled={atualizando}
          aria-label="Atualizar painel"
          title="Atualizar painel"
          className="ml-auto grid size-8 cursor-pointer place-items-center rounded-lg border border-white/20 pointer-coarse:size-11 bg-white/5 text-white transition-colors duration-[var(--motion-quick)] hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 disabled:cursor-not-allowed disabled:opacity-60"
        >
          <RefreshCw aria-hidden className={cn('size-4', atualizando && 'animate-spin')} />
        </button>
      </div>
    </section>
  );
}

/* Filtro por etapa (sx-chips) ---------------------------------------------------------------------------------------- */
export function FiltroEtapas({ grupo, setGrupo, contagem }: { grupo: GrupoEtapa; setGrupo: (g: GrupoEtapa) => void; contagem: Record<GrupoEtapa, number> }) {
  const { ref, pos } = usePilula<HTMLDivElement>('[aria-pressed="true"]', [grupo, Object.values(contagem).join()]);
  return (
    <div ref={ref} role="group" aria-label="Filtrar por etapa do caso" className="sx-chips" data-pilula={pos ? '' : undefined} data-enter style={css({ '--d': 160 })}>
      {pos && <span aria-hidden className="sx-chips-pill" style={{ transform: `translateX(${pos.x}px)`, width: pos.w }} />}
      {GRUPOS_ETAPA.map((g) => (
        <button key={g.id} type="button" className="sx-chips-btn" aria-pressed={grupo === g.id} onClick={() => setGrupo(g.id)}>
          <g.icone aria-hidden />
          {g.rotulo}
          <span className="sx-chip-count">{contagem[g.id]}</span>
        </button>
      ))}
    </div>
  );
}

/* Indicadores (sx-kpi) ----------------------------------------------------------------------------------------------- */
export type Indicador = {
  rotulo: string; valor: number; nota: string; icone: LucideIcon; to: '/andamentos' | '/aprovacoes' | '/atendimento' | '/auditoria';
  tom?: 'alerta' | 'destaque'; barras?: { h: number; hoje?: boolean }[];
};
export function Indicadores({ itens }: { itens: Indicador[] }) {
  return (
    <div className="sx-kpis">
      {itens.map((k, i) => (
        <Link
          key={k.rotulo}
          to={k.to}
          aria-label={`${k.rotulo}: ${k.valor}. ${k.nota}. Abrir ${DESTINO[k.to]}`}
          className={cn('sx-kpi', k.tom === 'alerta' && 'sx-kpi--alert', k.tom === 'destaque' && 'sx-kpi--accent')}
          data-enter
          style={css({ '--d': 220 + i * 70 })}
        >
          <span className="flex items-start justify-between gap-2">
            <span className="sx-kpi-label">{k.rotulo}</span>
            <span className="sx-kpi-icon" aria-hidden>
              <k.icone />
            </span>
          </span>
          <span className="mt-3 flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <span className="sx-kpi-value">{k.valor}</span>
            <span className="sx-kpi-note">{k.nota}</span>
          </span>
          {k.barras && (
            <span className="sx-spark" aria-hidden>
              {k.barras.map((b, j) => (
                <i key={j} className={cn(b.hoje && 'is-hoje')} style={css({ '--h': `${b.h}px`, '--j': j })} />
              ))}
            </span>
          )}
        </Link>
      ))}
    </div>
  );
}

/* Quadro do dia (sx-board) ------------------------------------------------------------------------------------------- */
function Coluna({ id, titulo, icone: Icone, total, vazio, children }: { id: string; titulo: string; icone: LucideIcon; total: number; vazio: string; children: ReactNode }) {
  return (
    <section className="sx-col" data-col={id} aria-label={`${titulo}: ${total}`}>
      <header className="sx-col-head">
        <span className="flex items-center gap-2">
          <span className="sx-col-icon" aria-hidden>
            <Icone />
          </span>
          {titulo}
        </span>
        <span className="sx-col-count" aria-hidden>
          {total}
        </span>
      </header>
      {total ? <ul className="sx-col-list">{children}</ul> : <p className="sx-col-empty">{vazio}</p>}
    </section>
  );
}

function Cartao({ to, caseId, k, titulo, detalhe, rotulo, icone: Icone, alerta = false, extra }: {
  to: string; caseId?: string | undefined; k: number; titulo: string; detalhe?: string | undefined; rotulo: string; icone: LucideIcon; alerta?: boolean; extra?: ReactNode;
}) {
  return (
    <li>
      <Link to={to} search={caseId ? { caseId } : {}} className="sx-card group" style={css({ '--k': Math.min(k, 8) })}>
        <span className="block text-sm font-medium leading-snug">{titulo}</span>
        {detalhe && <span className={cn('mt-1 block text-xs leading-snug', alerta ? 'text-destructive-soft-foreground' : 'text-[var(--sx-muted)]')}>{detalhe}</span>}
        <span className="mt-2.5 flex flex-wrap items-center gap-1.5">
          <span className={cn('sx-chip', alerta && 'sx-chip-alert')}>
            <Icone aria-hidden className="size-3" />
            {rotulo}
          </span>
          {extra}
        </span>
        <span className="sx-card-actions">
          <span className="sx-act sx-act--review">
            Abrir {DESTINO[to] ?? ''}
            <ArrowRight aria-hidden className="transition-transform duration-[var(--motion-quick)] group-hover:translate-x-0.5" />
          </span>
        </span>
      </Link>
    </li>
  );
}

function CartaoTarefa({ t, k }: { t: Tarefa; k: number }) {
  const tipo = TIPOS[t.tipo];
  return (
    <Cartao
      to={t.to}
      caseId={t.caseId}
      k={k}
      titulo={t.cliente ?? t.detalhe}
      detalhe={t.cliente ? t.detalhe : undefined}
      rotulo={tipo.rotulo}
      icone={tipo.icone}
      alerta={t.urgent}
      extra={t.urgent ? <span className="text-2xs font-medium text-destructive-soft-foreground">urgente</span> : undefined}
    />
  );
}

/**
 * Quadro com três colunas: o que é urgente, o que é para hoje e o que vem nos próximos 7 dias (prazos fatais de 3 a 7
 * dias e audiências ou perícias marcadas). Cada cartão leva à tela onde o assunto se resolve; o filtro por etapa é aplicado antes, no Painel.
 */
export function QuadroDoDia({ a, today, etapaDoCaso }: { a: DadosAssessor; today: string; etapaDoCaso: (caseId: string | undefined) => boolean }) {
  const [todas, setTodas] = useState(false);
  const tarefas = a.tasks.filter((t) => etapaDoCaso(t.caseId));
  const urgentes = tarefas.filter((t) => t.urgent);
  const comuns = tarefas.filter((t) => !t.urgent);
  const mostradas = todas ? comuns : comuns.slice(0, VISIVEIS);
  const prazos = a.deadlines.filter((p) => p.days > 2 && p.days <= 7 && etapaDoCaso(p.caseId));
  const eventos = a.events.filter((e) => daysUntil(diaEvento(e.eventoData ?? ''), today) <= 7 && etapaDoCaso(e.caseId));
  const proximos = prazos.length + eventos.length;
  return (
    <div className="sx-board">
      <Coluna id="urgente" titulo="Urgente" icone={AlertTriangle} total={urgentes.length} vazio="Nada urgente agora.">
        {urgentes.map((t, k) => <CartaoTarefa key={t.id} t={t} k={k} />)}
      </Coluna>
      <Coluna id="hoje" titulo="Para hoje" icone={CalendarClock} total={comuns.length} vazio="Nenhuma tarefa para hoje.">
        {mostradas.map((t, k) => <CartaoTarefa key={t.id} t={t} k={k} />)}
        {comuns.length > VISIVEIS && (
          <li>
            <button type="button" aria-expanded={todas} onClick={() => setTodas((v) => !v)} className="sx-link-btn w-full justify-center">
              {todas ? 'Mostrar menos' : `Ver todas as ${comuns.length} tarefas`}
            </button>
          </li>
        )}
      </Coluna>
      <Coluna id="acompanhar" titulo="Próximos 7 dias" icone={Eye} total={proximos} vazio="Nada marcado para os próximos dias.">
        {prazos.map((p, k) => (
          <Cartao key={`p-${p.caseId}-${p.data}`} to="/andamentos" caseId={p.caseId} k={k} titulo={p.client} detalhe={p.texto} rotulo={`Prazo fatal · ${dataBr(p.data)}`} icone={AlertTriangle} extra={<span className="text-2xs text-[var(--sx-muted)]">em {p.days} dias</span>} />
        ))}
        {eventos.map((e, k) => (
          <Cartao key={`e-${e.id}`} to="/andamentos" caseId={e.caseId} k={prazos.length + k} titulo={e.client} detalhe={e.eventoData ? rotuloEvento(e.eventoData) : 'Data não informada'} rotulo={e.tipo === 'perícia' ? 'Perícia' : 'Audiência'} icone={Gavel} />
        ))}
      </Coluna>
    </div>
  );
}

/* Prazos (sx-deadline) ----------------------------------------------------------------------------------------------- */
export function ListaPrazos({ prazos, today }: { prazos: PrazoAgenda[]; today: string }) {
  const [todos, setTodos] = useState(false);
  if (!prazos.length) return <p className="sx-empty-note">Nenhum prazo em aberto.</p>;
  const mostrados = todos ? prazos : prazos.slice(0, AGENDA_LIMITE);
  return (
    <>
      <ol className="sx-deadlines">
        {mostrados.map((p, i) => {
          const d = daysUntil(p.data, today);
          const alerta = !!p.fatal || d <= 0;
          const rotuloDias = d < 0 ? (d === -1 ? 'dia atrás' : 'dias atrás') : d === 0 ? 'hoje' : d === 1 ? 'dia' : 'dias';
          return (
            <li key={`${p.caseId}-${p.data}-${i}`} className="sx-deadline" style={css({ '--k': Math.min(i, 8), '--fill': Math.min(1, Math.max(0.08, 1 - d / 14)) })}>
              <span className={cn('sx-days', alerta && 'is-fatal')} aria-hidden>
                <span className="text-[22px] font-medium leading-none tabular-nums">{Math.abs(d)}</span>
                <span className="text-2xs">{rotuloDias}</span>
              </span>
              <Link to="/andamentos" search={{ caseId: p.caseId }} className="group min-w-0 flex-1 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-medium group-hover:text-[var(--sx-accent-ink)]">{p.texto}</span>
                  {p.fatal && (
                    <span className="sx-chip sx-chip-alert">
                      <AlertTriangle aria-hidden className="size-3" />
                      Prazo fatal
                    </span>
                  )}
                </span>
                <span className="mt-1 block text-2xs text-[var(--sx-muted)]">
                  {p.nome} · <span className="tabular-nums">{dataBr(p.data)}</span> · {deadlineState(p.data, today)}
                </span>
                <span className="sx-deadline-bar" aria-hidden>
                  <i />
                </span>
              </Link>
            </li>
          );
        })}
      </ol>
      {prazos.length > AGENDA_LIMITE && (
        <button type="button" aria-expanded={todos} onClick={() => setTodos((v) => !v)} className="sx-link-btn mt-3">
          {todos ? `Mostrar só os ${AGENDA_LIMITE} mais próximos` : `Ver todos os ${prazos.length} prazos`}
        </button>
      )}
    </>
  );
}

/* Lateral: hoje no escritório ---------------------------------------------------------------------------------------- */
type ItemResumo = { rotulo: string; valor: number; to: '/andamentos' | '/protocolo' | '/auditoria' | '/atendimento'; icone: LucideIcon; risco?: boolean };

/** Os seis números do dia, cada linha levando à tela onde o assunto se resolve. Zero em cinza; prazo fatal em vermelho. */
export function HojeNoEscritorio({ a }: { a: DadosAssessor }) {
  const itens: ItemResumo[] = [
    { rotulo: 'Prazos fatais em 2 dias', valor: a.metrics.fatal, to: '/andamentos', icone: AlertTriangle, risco: true },
    { rotulo: 'Audiências e perícias', valor: a.metrics.events, to: '/andamentos', icone: Gavel },
    { rotulo: 'Protocolos pendentes', valor: a.metrics.protocols, to: '/protocolo', icone: Landmark },
    { rotulo: 'Auditorias pendentes', valor: a.metrics.audits, to: '/auditoria', icone: ShieldCheck },
    { rotulo: 'Atendimentos de hoje', valor: a.metrics.attendances, to: '/atendimento', icone: CalendarDays },
    { rotulo: 'Retornos de sexta', valor: a.metrics.returns, to: '/atendimento', icone: Undo2 },
  ];
  return (
    <section className="sx-panel" aria-labelledby="painel-resumo" data-enter style={css({ '--d': 300 })}>
      <h2 id="painel-resumo" className="sx-h2">
        Hoje no escritório
      </h2>
      <ul className="mt-3 grid gap-0.5">
        {itens.map((i, k) => {
          const alerta = !!i.risco && i.valor > 0;
          return (
            <li key={i.rotulo}>
              <Link
                to={i.to}
                aria-label={`${i.rotulo}: ${i.valor}. Abrir ${DESTINO[i.to]}`}
                className={cn(
                  'sx-feed-item group items-center outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                  alerta ? 'bg-destructive-soft/60 hover:bg-destructive-soft' : '',
                )}
                style={css({ '--k': k })}
              >
                <span className={cn('sx-feed-icon', alerta ? 'is-alert' : i.valor === 0 && 'bg-[var(--sx-canvas)] text-[var(--sx-muted)]')} aria-hidden>
                  <i.icone />
                </span>
                <span className={cn('min-w-0 flex-1 text-sm', alerta && 'font-medium text-destructive-soft-foreground')}>{i.rotulo}</span>
                <span className={cn('text-base font-medium tabular-nums', alerta ? 'text-destructive' : i.valor === 0 && 'text-[var(--sx-muted)]')}>{i.valor}</span>
                <ArrowRight aria-hidden className="size-3.5 text-[var(--sx-muted)] transition-transform duration-[var(--motion-quick)] group-hover:translate-x-0.5 group-hover:text-[var(--sx-accent)]" />
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/* Lateral: agenda ---------------------------------------------------------------------------------------------------- */
type ItemAgenda = { id: string; tipo: 'fatais' | 'eventos' | 'retornos'; ordem: string; quando: string; titulo: string; detalhe: string; icone: LucideIcon; alerta: boolean; to: '/andamentos' | '/atendimento'; caseId: string };
const FILTROS_AGENDA = [
  { id: 'todos', rotulo: 'Tudo' },
  { id: 'fatais', rotulo: 'Prazos fatais' },
  { id: 'eventos', rotulo: 'Audiências e perícias' },
  { id: 'retornos', rotulo: 'Retornos de sexta' },
] as const;

/**
 * Agenda numa linha do tempo (sx-agenda do Váltrio): prazos fatais, audiências e perícias e retornos de sexta, em ordem de
 * data, com o filtro que antes eram as abas. A lista longa rola dentro do bloco.
 */
export function AgendaLateral({ a }: { a: DadosAssessor }) {
  const itens: ItemAgenda[] = [
    ...a.deadlines.map((p) => ({
      id: `f-${p.caseId}-${p.data}`, tipo: 'fatais' as const, ordem: p.data, quando: diaMes(p.data), titulo: p.client,
      detalhe: `Prazo fatal · ${p.days < 0 ? 'vencido' : p.days === 0 ? 'vence hoje' : `em ${p.days} dias`} · ${p.texto}`,
      icone: AlertTriangle, alerta: p.days <= 2, to: '/andamentos' as const, caseId: p.caseId,
    })),
    ...a.events.map((e) => ({
      id: `e-${e.id}`, tipo: 'eventos' as const, ordem: e.eventoData ?? '', quando: e.eventoData ? diaMes(diaEvento(e.eventoData)) : '—', titulo: e.client,
      detalhe: `${e.tipo === 'perícia' ? 'Perícia' : 'Audiência'} · ${e.eventoData ? rotuloEvento(e.eventoData) : 'data não informada'}`,
      icone: Gavel, alerta: false, to: '/andamentos' as const, caseId: e.caseId,
    })),
    ...a.returns.map((c) => ({
      id: `r-${c.id}`, tipo: 'retornos' as const, ordem: c.retornoAgendado ?? '', quando: diaMes(c.retornoAgendado ?? ''), titulo: c.nome,
      detalhe: `Retorno de sexta · ${dataHoraCurta(c.retornoAgendado ?? '')}`, icone: Undo2, alerta: false, to: '/atendimento' as const, caseId: c.id,
    })),
  ].sort((x, y) => x.ordem.localeCompare(y.ordem));
  const [filtro, setFiltro] = useState<(typeof FILTROS_AGENDA)[number]['id']>('todos');
  const visiveis = filtro === 'todos' ? itens : itens.filter((i) => i.tipo === filtro);
  const contar = (id: (typeof FILTROS_AGENDA)[number]['id']) => (id === 'todos' ? itens.length : itens.filter((i) => i.tipo === id).length);
  return (
    <section className="sx-panel" aria-labelledby="painel-agenda" data-enter style={css({ '--d': 360 })}>
      <div className="flex items-center justify-between gap-2">
        <h2 id="painel-agenda" className="sx-h2">
          Agenda
        </h2>
        <span className="sx-chip">
          <span className="tabular-nums">{itens.length}</span>&nbsp;{itens.length === 1 ? 'compromisso' : 'compromissos'}
        </span>
      </div>
      <div role="group" aria-label="Filtrar a agenda" className="mt-3 flex flex-wrap gap-1.5">
        {FILTROS_AGENDA.map((f) => {
          const ativo = filtro === f.id;
          const n = contar(f.id);
          return (
            <button
              key={f.id}
              type="button"
              aria-pressed={ativo}
              onClick={() => setFiltro(f.id)}
              className={cn(
                'inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 text-2xs font-medium outline-none pointer-coarse:h-10 transition-colors duration-[var(--motion-quick)] focus-visible:ring-2 focus-visible:ring-ring',
                ativo ? 'border-transparent bg-[var(--sx-ink)] text-white' : 'border-[var(--sx-line)] bg-card text-[var(--sx-ink-2)] hover:border-[var(--sx-line-strong)]',
              )}
            >
              {f.rotulo}
              <span className={cn('tabular-nums', f.id === 'fatais' && a.metrics.fatal > 0 && !ativo ? 'font-semibold text-destructive' : ativo ? 'text-white/80' : 'text-[var(--sx-muted)]')}>{n}</span>
            </button>
          );
        })}
      </div>
      {visiveis.length ? (
        <div tabIndex={0} role="region" aria-label="Itens da agenda" className="-mx-1.5 mt-3 max-h-[26rem] overflow-y-auto px-1.5 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
          <ol className="sx-agenda">
            {visiveis.map((i, k) => (
              <li key={i.id}>
                <Link to={i.to} search={{ caseId: i.caseId }} className={cn('sx-agenda-item outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring', i.alerta && 'is-fatal')} style={css({ '--k': Math.min(k, 8) })}>
                  <span className="text-2xs tabular-nums text-[var(--sx-muted)]">{i.quando}</span>
                  <span className="sx-agenda-dot" aria-hidden />
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium">{i.titulo}</span>
                    <span className={cn('mt-0.5 flex items-start gap-1 text-2xs', i.alerta ? 'text-destructive-soft-foreground' : 'text-[var(--sx-muted)]')}>
                      <i.icone aria-hidden className="mt-0.5 size-3 shrink-0" />
                      <span className="min-w-0">{i.detalhe}</span>
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ol>
        </div>
      ) : (
        <p className="sx-empty-note mt-3">
          {filtro === 'fatais' ? 'Nenhum prazo fatal identificado.' : filtro === 'eventos' ? 'Nenhum evento registrado.' : filtro === 'retornos' ? 'Nenhum retorno agendado.' : 'Nada na agenda.'}
        </p>
      )}
      <Link to="/andamentos" className="sx-link-btn mt-3 -ml-2">
        Ver andamentos e eventos
        <ArrowRight aria-hidden />
      </Link>
    </section>
  );
}

/* Lateral: atividade ------------------------------------------------------------------------------------------------- */
/** Os andamentos mais recentes dos casos (os mesmos de Andamentos), do mais novo para o mais antigo. */
export function AtividadeRecente({ cases, atualizado }: { cases: AssessorCase[]; atualizado: string }) {
  const itens = cases
    .flatMap((c) => (c.movements ?? []).map((m) => ({ ...m, cliente: c.nome, caseId: c.id })))
    .sort((x, y) => (y.criadoEm ?? y.data).localeCompare(x.criadoEm ?? x.data))
    .slice(0, 6);
  return (
    <section className="sx-panel" aria-labelledby="painel-atividade" data-enter style={css({ '--d': 420 })}>
      <div className="flex items-center justify-between gap-2">
        <h2 id="painel-atividade" className="sx-h2">
          Atividade
        </h2>
        <span className="sx-live">
          <span className="sx-live-dot" aria-hidden />
          {atualizado}
        </span>
      </div>
      {itens.length ? (
        <ul className="sx-feed mt-3">
          {itens.map((m, k) => (
            <li key={`${m.caseId}-${m.id}`}>
              <Link to="/andamentos" search={{ caseId: m.caseId }} className="sx-feed-item outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring" style={css({ '--k': k })}>
                <span className={cn('sx-feed-icon', m.fatal ? 'is-alert' : m.tipo ? 'is-ink' : '')} aria-hidden>
                  {m.fatal ? <AlertTriangle /> : m.tipo ? <Gavel /> : <ScrollText />}
                </span>
                <span className="min-w-0 flex-1 text-[13px] leading-[1.45]">
                  <span className="font-medium">{m.cliente}</span>
                  {m.nova && <span className="sx-chip ml-1.5 align-middle">Novo</span>}
                  <span className="mt-0.5 line-clamp-2 block text-[var(--sx-ink-2)]">{m.texto}</span>
                </span>
                <span className="shrink-0 text-2xs tabular-nums text-[var(--sx-muted)]">{diaMes(m.data)}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="sx-empty-note mt-3">Nenhum andamento registrado ainda.</p>
      )}
    </section>
  );
}

/* Lateral: casos por etapa ------------------------------------------------------------------------------------------- */
export function CasosPorEtapa({ cases }: { cases: { pipeline: number }[] }) {
  const etapas = PIPELINE.map((rotulo, i) => ({ rotulo, valor: cases.filter((c) => c.pipeline === i).length })).filter((e) => e.valor > 0);
  const max = Math.max(1, ...etapas.map((e) => e.valor));
  return (
    <section className="sx-panel" aria-labelledby="painel-etapas" data-enter style={css({ '--d': 480 })}>
      <div className="flex items-center justify-between gap-2">
        <h2 id="painel-etapas" className="sx-h2">
          Casos por etapa
        </h2>
        <span className="text-2xs tabular-nums text-[var(--sx-muted)]">{cases.length} {cases.length === 1 ? 'caso' : 'casos'}</span>
      </div>
      {etapas.length ? (
        <ul className="mt-4 grid gap-2.5">
          {etapas.map((s, i) => (
            <li key={s.rotulo} style={css({ '--w': s.valor / max, '--k': i })}>
              <span className="flex items-center justify-between text-2xs">
                <span className="text-[var(--sx-ink-2)]">{s.rotulo}</span>
                <span className="font-medium tabular-nums">{s.valor}</span>
              </span>
              <span className="sx-stage-bar" aria-hidden>
                <i />
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="sx-empty-note mt-3">Nenhum caso em andamento.</p>
      )}
    </section>
  );
}

