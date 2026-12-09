import { useState, type CSSProperties } from 'react';
import { CalendarClock, ClipboardList, Gavel, Stethoscope, Timer, type LucideIcon } from 'lucide-react';
import { COPIA_ASSESSOR_ANTIGA_MS, diaSaoPaulo, horaSaoPaulo, type CategoriaAgenda, type CopiaAssessorPJ, type ItemAgendaPJ } from '@/lib/projuris/prazos';
import { cn } from '@/lib/utils';

/**
 * Agenda do ProJuris no Painel (A22, plano de 08/12/2026; D14: dentro do Painel). Mostra a cópia que o monitor lê do
 * ProJuris a cada 30 minutos (só leitura): prazos, audiências, perícias, compromissos e tarefas em aberto, de 7 dias
 * atrás até 45 dias à frente, com a hora da leitura. Nada aqui marca prazo como fatal nem liga o item a um caso do
 * MANAGER ADV: o ProJuris não tem esses campos conferidos.
 */
export type AgendaProjurisPainel = { copia: CopiaAssessorPJ | null; erro: boolean } | null | undefined;

const CATEGORIA: Record<CategoriaAgenda, { rotulo: string; icone: LucideIcon }> = {
  prazo: { rotulo: 'Prazo', icone: Timer },
  audiencia: { rotulo: 'Audiência', icone: Gavel },
  pericia: { rotulo: 'Perícia', icone: Stethoscope },
  compromisso: { rotulo: 'Compromisso', icone: CalendarClock },
  tarefa: { rotulo: 'Tarefa', icone: ClipboardList },
};
const FILTROS = [
  { id: 'todos', rotulo: 'Tudo' },
  { id: 'atrasados', rotulo: 'Atrasados' },
  { id: 'prazos', rotulo: 'Prazos' },
  { id: 'eventos', rotulo: 'Audiências e perícias' },
  { id: 'outros', rotulo: 'Compromissos e tarefas' },
] as const;
type Filtro = (typeof FILTROS)[number]['id'];
const LIMITE = 40;

const diaMes = (dia: string) => dia.split('-').reverse().slice(0, 2).join('/');
const horaLeitura = (iso: string) => new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(iso)).replace(',', ' às');

function noFiltro(i: ItemAgendaPJ, f: Filtro, hoje: string) {
  if (f === 'atrasados') return diaSaoPaulo(i.inicioMs) < hoje;
  if (f === 'prazos') return i.categoria === 'prazo';
  if (f === 'eventos') return i.categoria === 'audiencia' || i.categoria === 'pericia';
  if (f === 'outros') return i.categoria === 'compromisso' || i.categoria === 'tarefa';
  return true;
}

export function AgendaProjuris({ agenda, hoje, agora = Date.now() }: { agenda: AgendaProjurisPainel; hoje: string; agora?: number }) {
  const [filtro, setFiltro] = useState<Filtro>('todos');
  const copia = agenda?.copia ?? null;
  const itens = copia?.itens ?? [];
  const visiveis = itens.filter((i) => noFiltro(i, filtro, hoje));
  const antiga = !!copia && agora - Date.parse(copia.lidoEm) > COPIA_ASSESSOR_ANTIGA_MS;
  return (
    <section className="sx-panel" aria-labelledby="painel-agenda-projuris" data-enter style={{ '--d': 560 } as CSSProperties}>
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <h2 id="painel-agenda-projuris" className="sx-h2">Agenda do ProJuris</h2>
          <p className="mt-0.5 text-xs text-[var(--sx-muted)]">
            Prazos, audiências, perícias e compromissos em aberto no ProJuris, de 7 dias atrás até 45 dias à frente.
          </p>
        </div>
        {copia && (
          <span className={cn('sx-chip', antiga && 'sx-chip-pending')} title={antiga ? 'O monitor lê o ProJuris a cada 30 minutos; esta leitura passou de 75 minutos.' : undefined}>
            {antiga ? 'Leitura atrasada: ' : 'Lido do ProJuris em '}
            <span className="tabular-nums">{horaLeitura(copia.lidoEm)}</span>
          </span>
        )}
      </div>
      {!agenda || (!copia && !agenda.erro) ? (
        <p className="sx-empty-note mt-3">O ProJuris ainda não foi lido para o Painel. O monitor lê a agenda a cada 30 minutos.</p>
      ) : !copia ? (
        <p role="status" className="sx-empty-note mt-3">Não foi possível abrir a última leitura do ProJuris agora. O Painel tenta de novo na próxima atualização.</p>
      ) : (
        <>
          {antiga && (
            <p role="status" className="mt-3 rounded-lg border border-pending-border bg-pending px-3 py-2 text-xs text-pending-foreground">
              Esta é a última leitura que deu certo. O ProJuris pode estar fora do ar ou o monitor parado; confira no próprio ProJuris antes de decidir por um prazo.
            </p>
          )}
          <div role="group" aria-label="Filtrar a agenda do ProJuris" className="mt-3 flex flex-wrap gap-1.5">
            {FILTROS.map((f) => {
              const ativo = filtro === f.id;
              const n = itens.filter((i) => noFiltro(i, f.id, hoje)).length;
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
                  <span className={cn('tabular-nums', f.id === 'atrasados' && n > 0 && !ativo ? 'font-semibold text-destructive' : ativo ? 'text-white/80' : 'text-[var(--sx-muted)]')}>{n}</span>
                </button>
              );
            })}
          </div>
          {visiveis.length ? (
            <div tabIndex={0} role="region" aria-label="Itens da agenda do ProJuris" className="-mx-1.5 mt-3 max-h-[26rem] overflow-y-auto px-1.5 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
              <ol className="sx-agenda">
                {visiveis.slice(0, LIMITE).map((i, k) => {
                  const dia = diaSaoPaulo(i.inicioMs);
                  const atrasado = dia < hoje;
                  const c = CATEGORIA[i.categoria];
                  const hora = horaSaoPaulo(i);
                  return (
                    <li key={i.codigo} className={cn('sx-agenda-item', atrasado && 'is-fatal', dia === hoje && !atrasado && 'is-current')} style={{ '--k': Math.min(k, 8) } as CSSProperties}>
                      <span className="text-2xs tabular-nums text-[var(--sx-muted)]">
                        {dia === hoje ? 'Hoje' : diaMes(dia)}
                        {hora && <span className="block">{hora}</span>}
                      </span>
                      <span className="sx-agenda-dot" aria-hidden />
                      <span className="min-w-0">
                        <span className="block text-sm font-medium [overflow-wrap:anywhere]">{i.titulo || i.tipo}</span>
                        <span className={cn('mt-0.5 flex items-start gap-1 text-2xs', atrasado ? 'text-destructive-soft-foreground' : 'text-[var(--sx-muted)]')}>
                          <c.icone aria-hidden className="mt-0.5 size-3 shrink-0" />
                          <span className="min-w-0 [overflow-wrap:anywhere]">
                            {atrasado ? 'Data passada, ainda em aberto · ' : ''}
                            {i.tipo && i.tipo !== c.rotulo ? `${c.rotulo} · ${i.tipo}` : c.rotulo}
                            {i.processo?.numero ? ` · Processo ${i.processo.numero}` : ''}
                          </span>
                        </span>
                      </span>
                    </li>
                  );
                })}
              </ol>
            </div>
          ) : (
            <p className="sx-empty-note mt-3">{filtro === 'todos' ? 'Nada em aberto no ProJuris neste período.' : 'Nada deste tipo em aberto no ProJuris.'}</p>
          )}
          {visiveis.length > LIMITE && <p className="mt-2 text-2xs text-[var(--sx-muted)]">Mostrando os {LIMITE} primeiros de {visiveis.length}. O restante está no ProJuris.</p>}
        </>
      )}
    </section>
  );
}
