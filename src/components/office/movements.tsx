import { useId, useState } from 'react';
import { MovementNotice } from './movement-notice';
import { Plus, Send, CalendarClock, CheckCircle2, Activity, Scale } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { OfficePage, Bloco, CabecalhoBloco, Empty, action, type Office } from './shared';
import { TextoExpansivel } from './blocos';
import { TextoCopiavel } from '@/components/ui/copiar';
import { n8n } from '@/services/integracoes';
import type { Conversa } from '@/lib/mock-data';
import type { Movement } from '@/lib/office';
import { rotuloEvento } from '@/lib/assessor';

/*
 * Andamentos (redesenho de 03/12/2026). Estrutura das páginas do Studio Admin (Arham Khan,
 * https://github.com/arhamkhnz/next-shadcn-admin-dashboard, MIT), adaptada: números do caso e a lista de
 * movimentações (com o filtro no cabeçalho do bloco) na coluna principal; a partir de 1280px, o registro de andamento e
 * os processos do cliente numa coluna lateral de 20rem. Mesmos campos, travas e ações de antes.
 */
export function MovementsPage() {
  return <OfficePage title="Andamentos" fio>{(o, c) => <Movements o={o} c={c} />}</OfficePage>;
}
function Movements({ o, c }: { o: Office; c: Conversa }) {
  const work = o.state?.casos[c.id] ?? {};
  const movements = work.movements ?? [];
  const [filter, setFilter] = useState('todos');
  const [form, setForm] = useState({ cnj: work.cnj ?? c.processos[0]?.cnj ?? '', data: new Date().toISOString().slice(0, 10), texto: '', prazo: '' });
  const [notice, setNotice] = useState<Movement>();
  const [eventType, setEventType] = useState<'' | 'audiência' | 'perícia'>('');
  const [eventDate, setEventDate] = useState('');
  const [fatal, setFatal] = useState(false);
  const idLista = useId();
  const add = async () => {
    if (!form.texto.trim() || !form.cnj.trim()) return;
    await action('Registrar andamento', async () => {
      await o.patch(c.id, {
        movements: [{ ...form, id: crypto.randomUUID(), concluido: false, nova: true, criadoEm: new Date().toISOString(), fatal, tipo: eventType || undefined, eventoData: eventDate || undefined }, ...movements],
      });
      setForm({ ...form, texto: '', prazo: '' });
    });
  };
  const update = (id: string, patch: Partial<Movement>) => o.patch(c.id, { movements: movements.map((m) => (m.id === id ? { ...m, ...patch } : m)) });
  const prazosAbertos = movements.filter((m) => m.prazo && !m.concluido).length;
  const visible = movements.filter((m) => filter === 'todos' || (filter === 'pendentes' && !m.concluido && m.prazo) || (filter === 'concluidos' && m.concluido));
  // Campos que ainda travam "Registrar andamento" (as mesmas condições do botão).
  const faltaRegistro = [!form.cnj && 'Número CNJ', !form.data && 'Data da movimentação', !form.texto.trim() && 'Movimentação'].filter(Boolean).join(', ');
  const abas = [
    { id: 'todos', rotulo: 'Todos', total: movements.length },
    { id: 'pendentes', rotulo: 'Com prazo', total: prazosAbertos },
    { id: 'concluidos', rotulo: 'Concluídos', total: movements.filter((m) => m.concluido).length },
  ];
  return (
    <>
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-4">
          <div className="faixa-indicadores">
            <div className="indicador">
              <p className="indicador-valor">{c.processos.length + (work.cnj && !c.processos.some((p) => p.cnj === work.cnj) ? 1 : 0)}</p>
              <p className="indicador-rotulo">Processos vinculados</p>
            </div>
            <div className="indicador">
              <p className="indicador-valor">{movements.length}</p>
              <p className="indicador-rotulo">Movimentações registradas</p>
            </div>
            <div className="indicador">
              <p className={prazosAbertos > 0 ? 'indicador-valor text-destructive' : 'indicador-valor'}>{prazosAbertos}</p>
              <p className="indicador-rotulo">Prazos em aberto</p>
            </div>
          </div>

          <Tabs value={filter} onValueChange={setFilter}>
            <section aria-labelledby={idLista} className="superficie min-w-0 overflow-hidden">
              <CabecalhoBloco id={idLista} icone={Activity} titulo="Movimentações e prazos">
                <div className="-mx-1 min-w-0 max-w-full overflow-x-auto px-1 py-0.5">
                  <TabsList className="h-8" aria-label="Filtrar movimentações">
                    {abas.map((a) => (
                      <TabsTrigger key={a.id} value={a.id} className="h-6 gap-1.5 px-2.5 text-xs">
                        {a.rotulo}{' '}
                        <span className="text-2xs tabular-nums text-muted-foreground">{a.total}</span>
                      </TabsTrigger>
                    ))}
                  </TabsList>
                </div>
              </CabecalhoBloco>
              {!visible.length ? (
                <div className="p-4">
                  <Empty text="Nenhuma movimentação neste filtro." dica={filter === 'todos' ? 'Registre o primeiro em “Registrar andamento”.' : undefined} />
                </div>
              ) : (
                <ol aria-label="Movimentações, da mais recente para a mais antiga" className="divide-y">
                  {visible.map((m) => (
                    <li key={m.id} className="grid gap-x-4 gap-y-1.5 px-4 py-3 sm:grid-cols-[5.5rem_minmax(0,1fr)]">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs tabular-nums sm:flex-col sm:items-start">
                        <p className="font-semibold text-foreground">{new Date(`${m.data}T12:00:00`).toLocaleDateString('pt-BR')}</p>
                        {m.concluido && (
                          <p className="inline-flex items-center gap-1 font-medium text-success-soft-foreground">
                            <CheckCircle2 aria-hidden className="size-3.5 text-success" />
                            Concluída
                          </p>
                        )}
                      </div>
                      <article className="min-w-0">
                        <div className="mb-1 flex flex-wrap items-center gap-2">
                          <p className="text-xs tabular-nums text-muted-foreground">
                            <TextoCopiavel valor={m.cnj} rotulo="número do processo" />
                          </p>
                          {m.nova && (
                            <Button
                              size="sm"
                              variant="secondary"
                              title="Marcar como lida"
                              className="h-6 rounded-md border border-pending-border bg-pending px-2 text-2xs text-pending-foreground hover:bg-warning-200 pointer-coarse:min-h-8"
                              onClick={() => action('Marcar andamento como lido', () => update(m.id, { nova: false }))}
                            >
                              Nova
                            </Button>
                          )}
                          {m.tipo && <Badge className="capitalize">{m.tipo}</Badge>}
                        </div>
                        {m.eventoData && <p className="mb-1.5 text-xs font-medium text-primary">Data do evento: {rotuloEvento(m.eventoData)}</p>}
                        <TextoExpansivel texto={m.texto} linhas={4} previaCompacta className="text-sm" />
                        {m.prazo && (
                          <p className="mt-2 inline-flex items-center gap-1.5 rounded-md border border-destructive-border bg-destructive-soft px-2 py-0.5 text-xs font-medium tabular-nums text-destructive-soft-foreground">
                            <CalendarClock className="size-3.5" />
                            Prazo: {new Date(`${m.prazo}T12:00:00`).toLocaleDateString('pt-BR')}
                          </p>
                        )}
                        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-3">
                          <label className="flex cursor-pointer items-center gap-2 text-sm">
                            <Checkbox checked={m.concluido} disabled={o.busy} onCheckedChange={(v) => action('Atualizar tarefa', () => update(m.id, { concluido: v === true }))} />
                            Providência concluída
                          </label>
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                            <p className={m.aviso ? 'text-xs text-success-soft-foreground' : 'text-xs text-muted-foreground'}>{m.aviso ? 'Cliente avisado · demonstração' : 'Cliente ainda não avisado'}</p>
                            <Button size="sm" variant="outline" disabled={m.aviso || o.busy} onClick={() => setNotice(m)}>
                              <Send />
                              Avisar o cliente
                            </Button>
                          </div>
                        </div>
                      </article>
                    </li>
                  ))}
                </ol>
              )}
              <p className="border-t px-4 py-2 text-xs text-muted-foreground">ProJuris / WhatsApp: demonstração · Movimentações registradas manualmente</p>
            </section>
          </Tabs>
        </div>

        {/* Coluna lateral: registrar andamento e processos do cliente. Entre 768 e 1279px, lado a lado. */}
        <div className="grid min-w-0 items-start gap-4 md:grid-cols-2 xl:grid-cols-1">
          <Bloco titulo="Registrar andamento" icone={Plus}>
            <div className="space-y-3 p-4">
              <label className="block text-xs font-medium">
                Número CNJ
                <Input aria-label="CNJ do andamento" className="mt-1 tabular-nums" placeholder="0000000-00.0000.0.00.0000" value={form.cnj} onChange={(e) => setForm({ ...form, cnj: e.target.value })} />
              </label>
              <label className="block text-xs font-medium">
                Data da movimentação
                <Input aria-label="Data da movimentação" type="date" className="mt-1" value={form.data} onChange={(e) => setForm({ ...form, data: e.target.value })} />
              </label>
              <label className="block text-xs font-medium">
                Movimentação
                <Textarea
                  aria-label="Texto do andamento"
                  className="mt-1 min-h-28"
                  placeholder="Ex.: Juntada de contestação. Prazo de 15 dias para réplica."
                  value={form.texto}
                  onChange={(e) => setForm({ ...form, texto: e.target.value })}
                />
              </label>
              <label className="block text-xs font-medium">
                Prazo, se houver
                <Input aria-label="Prazo do andamento" type="date" className="mt-1" value={form.prazo} onChange={(e) => setForm({ ...form, prazo: e.target.value })} />
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-sm">
                <Checkbox checked={fatal} onCheckedChange={(v) => setFatal(v === true)} />
                Prazo fatal
              </label>
              <label className="block text-xs font-medium">
                Tipo de evento
                <select
                  aria-label="Tipo de evento"
                  className="mt-1 h-9 w-full cursor-pointer rounded-md border border-input bg-card px-3 text-sm pointer-coarse:h-11 font-normal shadow-xs transition-[border-color,box-shadow] duration-150 focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/25"
                  value={eventType}
                  onChange={(e) => setEventType(e.target.value as typeof eventType)}
                >
                  <option value="">Movimentação geral</option>
                  <option value="audiência">Audiência</option>
                  <option value="perícia">Perícia</option>
                </select>
              </label>
              {eventType && (
                <label className="block text-xs font-medium">
                  Data e hora do evento
                  <Input aria-label="Data e hora do evento" type="datetime-local" className="mt-1" value={eventDate} onChange={(e) => setEventDate(e.target.value)} />
                </label>
              )}
            </div>
            <div className="space-y-2 border-t bg-surface-subtle px-4 py-3">
              <Button className="w-full" disabled={!form.cnj || !form.data || !form.texto.trim() || o.busy} onClick={add}>
                <Plus />
                Registrar andamento
              </Button>
              {faltaRegistro && <p className="text-xs text-muted-foreground">Falta preencher: {faltaRegistro}</p>}
            </div>
          </Bloco>
          <Bloco titulo="Processos do cliente" icone={Scale}>
            {c.processos.length ? (
              <ul className="divide-y">
                {c.processos.map((p) => (
                  <li key={p.cnj} className="px-4 py-2.5 text-sm">
                    <p className="font-medium tabular-nums">
                      <TextoCopiavel valor={p.cnj} rotulo="número do processo" />
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground">{p.vara}</p>
                    <p className="mt-1">{p.status}</p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-4 py-3 text-sm text-muted-foreground">Nenhum processo vinculado a este cliente.</p>
            )}
          </Bloco>
        </div>
      </div>
      <MovementNotice movement={notice} caseId={c.id} onClose={() => setNotice(undefined)} onSent={(id) => update(id, { aviso: true })} />
    </>
  );
}
