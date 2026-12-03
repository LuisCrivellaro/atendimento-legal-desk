import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { Link } from '@tanstack/react-router';
import { RefreshCw, Search, Eye, Save, Loader2, ArrowUpRight, X, Check, ScrollText, Users, ClipboardList } from 'lucide-react';
import { toast } from 'sonner';
import { readApprovalQueue, scheduleDraftReview } from '@/lib/approval-queue.functions';
import { draftStatus, reviewPriority, type ApprovalQueueRow } from '@/lib/approval-queue';
import { localDay, deadlineState } from '@/lib/dashboard';
import { Route as AuthRoute } from '@/routes/_authenticated/route';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { PageHeader, Empty, Bloco, CabecalhoBloco, ChipsFiltro, paginaClasse, type ChipFiltro } from './shared';
import { cn } from '@/lib/utils';
import { ProcessReviews } from './process-reviews';
import { SkeletonTabela } from '@/components/skeletons';

/*
 * Aprovações (redesenho de 03/12/2026). Estrutura das páginas do Studio Admin (Arham Khan,
 * https://github.com/arhamkhnz/next-shadcn-admin-dashboard, MIT), adaptada: notícias processuais e a tabela de minutas
 * na coluna principal; a partir de 1280px, o resumo das minutas e as pendências por advogado numa coluna lateral de
 * 20rem. A barra da tabela fica dentro do bloco, como no "Data Table Toolbar" de Victor Mesquita
 * (https://21st.dev/@skovhm/components/data-table-toolbar, MIT), e os filtros ativos viram chips removíveis
 * (`ChipsFiltro`, do "Filter Toolbar" de kuratlielia, https://21st.dev/@kuratlielia/components/filter-toolbar, MIT).
 * Mesmos dados, filtros, ordem e ações de antes.
 */
const ROTULO_PRAZO: Record<string, string> = { due: 'Vencidas / hoje', none: 'Sem prazo' };

export function ApprovalsPage() {
  const { user } = AuthRoute.useRouteContext();
  const read = useServerFn(readApprovalQueue);
  const schedule = useServerFn(scheduleDraftReview);
  const qc = useQueryClient();
  const query = useQuery({ queryKey: ['approval-queue', user.id], queryFn: () => read(), refetchInterval: 15000, refetchOnWindowFocus: true });
  const [search, setSearch] = useState('');
  const [lawyer, setLawyer] = useState('all');
  const [status, setStatus] = useState('pending');
  const [deadline, setDeadline] = useState('all');
  const [selected, setSelected] = useState<ApprovalQueueRow | null>(null);
  const [assigned, setAssigned] = useState('none');
  const [dueDate, setDueDate] = useState('');
  const [busy, setBusy] = useState(false);
  const today = localDay();
  const rows = query.data?.rows ?? [];
  const lawyers = query.data?.lawyers ?? [];
  const pending = rows.filter((r) => !r.draftApproved);
  const visible = rows
    .filter(
      (r) =>
        r.name.toLowerCase().includes(search.toLowerCase()) &&
        (lawyer === 'all' || (r.lawyerId ?? 'none') === lawyer) &&
        (status === 'all' || (status === 'pending' ? !r.draftApproved : draftStatus(r) === status)) &&
        (deadline === 'all' || (deadline === 'none' ? !r.dueDate : !r.draftApproved && !!r.dueDate && r.dueDate <= today)),
    )
    .sort((a, b) => reviewPriority(a, today) - reviewPriority(b, today) || (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999') || a.name.localeCompare(b.name));
  // Filtros fora do padrão (busca, advogado, status diferente de "pendentes" ou prazo): habilita "Limpar filtros".
  const filtrosAtivos = search !== '' || lawyer !== 'all' || status !== 'pending' || deadline !== 'all';
  const limparFiltros = () => {
    setSearch('');
    setLawyer('all');
    setStatus('pending');
    setDeadline('all');
  };
  // Cada filtro fora do padrão vira um chip removível (a busca já aparece no próprio campo). Remover volta ao padrão.
  const chips = [
    lawyer !== 'all' && { id: 'advogado', rotulo: `Advogado: ${lawyer === 'none' ? 'Sem advogado definido' : (lawyers.find((l) => l.id === lawyer)?.name ?? lawyer)}`, limpar: () => setLawyer('all') },
    status !== 'pending' && { id: 'status', rotulo: `Status: ${status === 'all' ? 'Todos os status' : status}`, limpar: () => setStatus('pending') },
    deadline !== 'all' && { id: 'prazo', rotulo: `Prazo: ${ROTULO_PRAZO[deadline] ?? deadline}`, limpar: () => setDeadline('all') },
  ].filter((x): x is ChipFiltro => !!x);
  const open = (row: ApprovalQueueRow) => {
    setSelected(row);
    setAssigned(row.lawyerId ?? 'none');
    setDueDate(row.dueDate ?? '');
  };
  const save = async () => {
    if (!selected) return;
    setBusy(true);
    try {
      await schedule({ data: { caseId: selected.id, lawyerId: assigned === 'none' ? null : assigned, dueDate: dueDate || null } });
      await qc.invalidateQueries({ queryKey: ['approval-queue', user.id] });
      toast.success('Responsável e prazo salvos.');
      setSelected(null);
    } catch (error) {
      toast.error('Não foi possível salvar.', { description: (error as Error).message });
    } finally {
      setBusy(false);
    }
  };
  const resumo = [
    { label: 'Minutas pendentes', value: pending.length, risco: false },
    { label: 'Vencidas / hoje', value: pending.filter((r) => r.dueDate && r.dueDate <= today).length, risco: true },
    { label: 'Sem advogado definido', value: pending.filter((r) => !r.lawyerId).length, risco: false },
  ];
  return (
    <div className={paginaClasse}>
      {/* Escopo (escritório inteiro ou só os meus casos) e hora da última leitura ficam na descrição, sob o título. */}
      <PageHeader
        title="Aprovações"
        descricao={
          query.data ? (
            <>
              {query.data.entireOffice ? 'Escritório inteiro' : 'Meus casos'} · atualizado às{' '}
              <time dateTime={query.data.updatedAt} className="tabular-nums">
                {new Date(query.data.updatedAt).toLocaleTimeString('pt-BR')}
              </time>
            </>
          ) : query.isPending ? (
            'Carregando…'
          ) : undefined
        }
      >
        <Button variant="outline" aria-label="Atualizar aprovações" disabled={query.isFetching} onClick={() => query.refetch()}>
          <RefreshCw className={query.isFetching ? 'animate-spin' : ''} />
          Atualizar
        </Button>
      </PageHeader>

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_20rem] xl:grid-rows-[auto_1fr]">
        {/* Notícias processuais (componente próprio, também usado no Atendimento) numa superfície. Sem permissão o
            componente não desenha nada e a superfície vazia some (empty:hidden). */}
        <div className="superficie min-w-0 overflow-hidden empty:hidden xl:col-start-1 xl:row-start-1">
          <ProcessReviews />
        </div>

        {query.isPending ? (
          <div className="min-w-0 xl:col-span-2">
            <SkeletonTabela rotulo="Carregando aprovações…" />
          </div>
        ) : query.isError ? (
          <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg border border-destructive-border bg-destructive-soft px-3 py-2.5 text-sm text-destructive-soft-foreground xl:col-span-2">
            Não foi possível carregar as aprovações. Tente atualizar.
            <Button variant="outline" size="sm" disabled={query.isFetching} onClick={() => void query.refetch()}>
              <RefreshCw />
              Tentar novamente
            </Button>
          </div>
        ) : (
          <>
            {/* Coluna lateral: resumo e pendências por advogado. Em telas menores vem antes da tabela, lado a lado a partir de 768px. */}
            <div className="grid min-w-0 items-start gap-4 md:grid-cols-2 xl:col-start-2 xl:row-span-2 xl:row-start-1 xl:grid-cols-1">
              <Bloco titulo="Resumo das minutas" icone={ClipboardList}>
                {/* dt antes do dd no HTML (leitor de tela ouve "Minutas pendentes: 3"). */}
                <dl className="divide-y divide-border/70">
                  {resumo.map((item) => (
                    <div key={item.label} className="flex min-h-11 items-center justify-between gap-3 px-4 py-2">
                      <dt className={cn('text-sm', item.risco && item.value > 0 ? 'font-medium text-destructive-soft-foreground' : 'text-foreground')}>{item.label}</dt>
                      <dd className={cn('text-md font-semibold tabular-nums', item.risco && item.value > 0 ? 'text-destructive' : item.value === 0 ? 'font-normal text-muted-foreground' : 'text-foreground')}>{item.value}</dd>
                    </div>
                  ))}
                </dl>
              </Bloco>
              {/* Pendências por advogado: cada nome também filtra a tabela (clicar de novo volta a todos os advogados). */}
              <Bloco titulo="Pendências por advogado" icone={Users} descricao="Escolha um nome para filtrar a tabela.">
                <ul className="divide-y divide-border/70">
                  {[{ id: 'none', name: 'Sem advogado definido' }, ...lawyers].map((l) => {
                    const n = pending.filter((r) => (r.lawyerId ?? 'none') === l.id).length;
                    const ativo = lawyer === l.id;
                    return (
                      <li key={l.id}>
                        <button
                          type="button"
                          aria-pressed={ativo}
                          title={ativo ? 'Mostrar todos os advogados' : `Mostrar só as minutas de ${l.name}`}
                          onClick={() => setLawyer(ativo ? 'all' : l.id)}
                          className={cn(
                            'flex min-h-10 w-full cursor-pointer items-center gap-2 px-4 py-2 text-left text-sm outline-none transition-colors duration-[var(--motion-quick)] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                            ativo ? 'bg-secondary font-medium text-foreground' : 'text-foreground hover:bg-surface-subtle',
                          )}
                        >
                          <span className="min-w-0 flex-1 truncate">{l.name}</span>
                          <Check aria-hidden className={cn('size-4 shrink-0 text-primary', ativo ? 'opacity-100' : 'opacity-0')} />
                          <span className={cn('tabular-nums', n ? 'font-semibold text-foreground' : 'text-muted-foreground')}>{n}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </Bloco>
            </div>

            <section aria-labelledby="aprovacoes-minutas" className="superficie min-w-0 overflow-hidden xl:col-start-1 xl:row-start-2">
              <CabecalhoBloco id="aprovacoes-minutas" icone={ScrollText} titulo="Minutas">
                <p aria-live="polite" className="text-2xs tabular-nums text-muted-foreground">
                  {!!rows.length && `${visible.length} de ${rows.length} ${rows.length === 1 ? 'minuta' : 'minutas'}`}
                </p>
              </CabecalhoBloco>
              {/* Cada filtro tem a largura do valor escolhido (nada cortado); a busca ocupa o resto e tudo quebra de linha
                  quando não cabe lado a lado. */}
              <div className="flex flex-wrap items-center gap-2 border-b p-3">
                <div className="relative w-full sm:w-auto sm:min-w-36 sm:flex-1">
                  <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input aria-label="Buscar minuta" placeholder="Buscar cliente" className="pl-9" value={search} onChange={(e) => setSearch(e.target.value)} />
                </div>
                <Select value={lawyer} onValueChange={setLawyer}>
                  <SelectTrigger className="w-full gap-2 sm:w-auto sm:flex-none" aria-label="Filtrar advogado">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Todos os advogados</SelectItem>
                    <SelectItem value="none">Sem advogado definido</SelectItem>
                    {lawyers.map((l) => (
                      <SelectItem key={l.id} value={l.id}>
                        {l.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select value={status} onValueChange={setStatus}>
                  <SelectTrigger className="w-full gap-2 sm:w-auto sm:flex-none" aria-label="Filtrar aprovação">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="pending">Todas as pendentes</SelectItem>
                    <SelectItem value="all">Todos os status</SelectItem>
                    {['Aguardando aprovação', 'Checklist pendente', 'Nova aprovação necessária', 'Aprovada'].map((s) => (
                      <SelectItem key={s} value={s}>
                        {s}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select value={deadline} onValueChange={setDeadline}>
                  <SelectTrigger className="w-full gap-2 sm:w-auto sm:flex-none" aria-label="Filtrar prazo de aprovação">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Todos os prazos</SelectItem>
                    <SelectItem value="due">Vencidas / hoje</SelectItem>
                    <SelectItem value="none">Sem prazo</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <ChipsFiltro chips={chips} ativo={filtrosAtivos} limparTudo={limparFiltros} />
              {/* Prazo com palavra e etiqueta (Vencido / Hoje), não só cor; o botão de exame diz a ação. */}
              <div className="overflow-x-auto">
                <table className="tabela-dados min-w-[40rem]">
                  <thead>
                    <tr>
                      {['Cliente / origem', 'Advogado revisor', 'Status da minuta', 'Prazo de aprovação', ''].map((h, i) => (
                        <th key={i} className={i === 4 ? 'w-28' : undefined} scope="col">
                          {h || <span className="sr-only">Ações</span>}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {visible.map((r) => {
                      const estadoPrazo = r.dueDate ? deadlineState(r.dueDate, today) : null;
                      const vencida = !r.draftApproved && estadoPrazo === 'Vencido';
                      return (
                        <tr key={r.id}>
                          <td className="max-w-72">
                            <p className="font-medium">{r.name}</p>
                            <p className="mt-0.5 text-2xs text-muted-foreground">{r.ownerName}</p>
                          </td>
                          <td className="max-w-52">{lawyers.find((l) => l.id === r.lawyerId)?.name ?? <span className="text-muted-foreground">Sem advogado definido</span>}</td>
                          <td className="max-w-56">
                            <Badge variant={r.draftApproved ? 'success' : 'warning'}>{draftStatus(r)}</Badge>
                          </td>
                          <td className="whitespace-nowrap">
                            {r.dueDate ? (
                              <div className="flex items-center gap-2">
                                <span className={cn('tabular-nums', vencida ? 'font-medium text-destructive-soft-foreground' : 'text-foreground')}>{r.dueDate.split('-').reverse().join('/')}</span>
                                {r.draftApproved ? (
                                  <span className="text-2xs text-muted-foreground">Concluída</span>
                                ) : estadoPrazo === 'Vencido' ? (
                                  <Badge variant="destructive">Vencido</Badge>
                                ) : estadoPrazo === 'Hoje' ? (
                                  <Badge variant="warning">Hoje</Badge>
                                ) : (
                                  <span className="text-2xs text-muted-foreground">{estadoPrazo}</span>
                                )}
                              </div>
                            ) : (
                              <span className="text-muted-foreground">Sem prazo definido</span>
                            )}
                          </td>
                          <td className="text-right">
                            <Button variant="outline" size="sm" aria-label={`Examinar minuta de ${r.name}`} onClick={() => open(r)}>
                              <Eye />
                              Examinar
                            </Button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {!visible.length && (
                <div className="flex justify-center border-t px-4 py-6">
                  {rows.length ? (
                    <Empty
                      compacto
                      text="Nenhuma minuta corresponde aos filtros."
                      acao={
                        filtrosAtivos ? (
                          <Button variant="outline" size="sm" onClick={limparFiltros}>
                            <X />
                            Limpar filtros
                          </Button>
                        ) : undefined
                      }
                    />
                  ) : (
                    <Empty compacto text="Nenhuma minuta salva para revisão." dica="As minutas salvas na Produção aparecem aqui." />
                  )}
                </div>
              )}
            </section>
          </>
        )}
      </div>

      <Dialog
        open={!!selected}
        onOpenChange={(open) => {
          if (!open && !busy) setSelected(null);
        }}
      >
        <DialogContent className="max-h-[90svh] w-[calc(100%-2rem)] max-w-3xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{selected?.name}</DialogTitle>
            <DialogDescription>
              {selected ? draftStatus(selected) : ''} · {selected?.ownerName}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="min-w-0 text-xs font-medium">
              Advogado revisor
              <Select value={assigned} onValueChange={setAssigned}>
                <SelectTrigger className="mt-1.5" aria-label="Definir advogado revisor">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Sem advogado definido</SelectItem>
                  {lawyers.map((l) => (
                    <SelectItem key={l.id} value={l.id}>
                      {l.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>
            <label className="text-xs font-medium">
              Prazo de aprovação
              <Input aria-label="Definir prazo de aprovação" className="mt-1.5" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
            </label>
          </div>
          <div className="min-w-0">
            <h3 id="aprovacoes-texto-minuta" className="mb-1.5 text-xs font-semibold">Texto da minuta</h3>
            {/* Rola dentro do diálogo; a área recebe foco para rolar pelo teclado. */}
            <div
              tabIndex={0}
              role="region"
              aria-labelledby="aprovacoes-texto-minuta"
              className="max-h-[42svh] overflow-y-auto whitespace-pre-wrap break-words rounded-md border bg-surface-subtle px-4 py-3 font-serif text-sm leading-relaxed outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {selected?.draft}
            </div>
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            {selected?.mine && (
              <Button variant="outline" asChild>
                <Link to="/producao" search={{ caseId: selected.id }}>
                  <ArrowUpRight />
                  Revisão jurídica
                </Link>
              </Button>
            )}
            <Button onClick={save} disabled={busy}>
              {busy ? <Loader2 className="animate-spin" /> : <Save />}
              Salvar responsável e prazo
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
