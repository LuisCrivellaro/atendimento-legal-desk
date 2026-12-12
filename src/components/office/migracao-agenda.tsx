import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { RefreshCw, Calendar, ArrowRight, ChevronRight, CalendarSync } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { confirmar } from '@/components/confirmar';
import { conferirMigracaoAgenda, executarMigracaoAgenda } from '@/lib/projuris-migracao.functions';
import { CHAVE_CONFERENCIA, contagemMigracao } from './integracoes-estado';
import { CabecalhoBloco } from './shared';
import { TextoExpansivel } from './blocos';

type Dados = Awaited<ReturnType<typeof conferirMigracaoAgenda>>;

// Redesenho de 03/12/2026: cabeçalho de 48px do sistema, lista de eventos de ponta a ponta no bloco (rola pelo teclado),
// "Mostrar todos os eventos" como interruptor (`Switch`, ✓/✕ no botão) e a descrição original de cada evento como texto
// com prévia de 2 linhas e "Ver texto completo" (`TextoExpansivel`, texto original intacto). Mesmas leituras e ações.
export function MigracaoAgendaPanel() {
  const conferir = useServerFn(conferirMigracaoAgenda); const migrar = useServerFn(executarMigracaoAgenda);
  const qc = useQueryClient();
  const [dados, setDados] = useState<Dados | null>(null);
  const [busy, setBusy] = useState(false); const [mensagem, setMensagem] = useState('');
  // Só aparência: mensagem de erro em vermelho, de resultado em neutro (o texto é o mesmo de antes).
  const [mensagemErro, setMensagemErro] = useState(false);
  const [todos, setTodos] = useState(false);
  const data = (ms: number) => ms ? new Date(ms).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : 'Horário a conferir';
  const guardar = (d: Dados) => { setDados(d); qc.setQueryData(CHAVE_CONFERENCIA, contagemMigracao(d)); };
  async function atualizar() { setBusy(true); setMensagem(''); setMensagemErro(false); try { guardar(await conferir()); } catch (e) { const m = e instanceof Error ? e.message : 'Conferência indisponível.'; setMensagem(m); setMensagemErro(true); qc.setQueryData(CHAVE_CONFERENCIA, { em: new Date().toISOString(), erro: m }); } finally { setBusy(false); } }
  const itens = dados?.itens.filter(i => todos || /consulta/i.test(i.evento.summary ?? '') || i.evento.extendedProperties?.private?.conversa) ?? [];
  const migrarItem = async (i: Dados['itens'][number]) => { if (!i.evento.id || !i.evento.etag || !(await confirmar({ titulo: `Migrar ${i.evento.summary}?`, descricao: `Consulta de ${data(i.inicio)}. Ela passa para a agenda da Dra. Carolina; o original não será alterado.`, confirmar: 'Migrar consulta' }))) return; setBusy(true); try { const r = await migrar({ data: { id: i.evento.id, etag: i.evento.etag, confirmado: true } }); setMensagem(r.verificado ? 'Compromisso migrado e conferido no ProJuris. Google preservado.' : 'Registro exige conferência humana. Google preservado.'); setMensagemErro(false); guardar(await conferir()); } catch(e) { setMensagem(e instanceof Error ? e.message : 'Migração não confirmada.'); setMensagemErro(true); } finally { setBusy(false); } };
  return <section id="migracao-agenda" aria-labelledby="migracao-agenda-titulo" className="superficie min-w-0 scroll-mt-20 overflow-hidden">
    <CabecalhoBloco id="migracao-agenda-titulo" icone={CalendarSync} titulo="Migração da agenda" descricao="Google Calendar ativo · Originais preservados · Troca de agenda não aprovada · Conferência só quando você pedir">
      <Button variant="outline" size="sm" disabled={busy} onClick={() => void atualizar()}><RefreshCw className={busy ? 'animate-spin' : ''}/>{busy ? 'Conferindo…' : 'Conferir Google e ProJuris'}</Button>
    </CabecalhoBloco>
    {!mensagem && !dados && <p className="px-4 py-3 text-xs text-muted-foreground">Nenhuma conferência feita nesta sessão.</p>}
    {(mensagem || dados) && <div className="space-y-3 px-4 py-3">
      {mensagem && <p role={mensagemErro ? 'alert' : 'status'} className={mensagemErro ? 'rounded-lg border border-destructive-border bg-destructive-soft px-3 py-2 text-sm text-destructive-soft-foreground' : 'rounded-lg border bg-surface-subtle px-3 py-2 text-sm'}>{mensagem}</p>}
      {dados && dados.historico.length > 0 && <div className="text-sm"><p>{dados.historico.filter(r => r.etapa === 'verificado').length} migrações verificadas · {dados.historico.filter(r => r.etapa === 'intencao' && !dados.historico.some(x => x.origem === r.origem && x.etapa === 'verificado')).length} tentativas aguardando conferência</p><details className="group mt-1"><summary className="inline-flex min-h-6 cursor-pointer list-none items-center gap-1 rounded-md text-xs font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden"><ChevronRight aria-hidden="true" className="size-3.5 transition-transform duration-(--motion-fast) group-open:rotate-90"/>Histórico da migração</summary><div className="mt-1.5 space-y-0.5 text-xs text-muted-foreground">{dados.historico.map((r, n) => <p className="break-words" key={n}><span className="tabular-nums">{new Date(r.em).toLocaleString('pt-BR')}</span> · {r.etapa} · {dados.itens.find(i => i.origem === r.origem)?.evento.summary ?? 'Evento de origem registrado'}</p>)}</div></details></div>}
      {dados && <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2"><p className="text-sm tabular-nums">{dados.total} eventos futuros · {dados.itens.filter(i => i.estado === 'pronto').length} aptos à conferência · {dados.itens.filter(i => i.estado === 'conflito').length} conflitos · {dados.itens.filter(i => i.estado === 'pendente').length} pendentes · {dados.itens.filter(i => i.estado === 'cancelado').length} cancelados</p>
        <div className="flex min-h-8 items-center gap-2"><Switch id="migracao-mostrar-todos" checked={todos} onCheckedChange={setTodos}/><Label htmlFor="migracao-mostrar-todos" className="cursor-pointer text-sm font-normal">Mostrar todos os eventos</Label></div></div>}
    </div>}
    {dados && itens.length > 0 && <div tabIndex={0} role="region" aria-label="Eventos da agenda" className="max-h-[650px] divide-y overflow-auto border-t outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">{itens.map(i => <article className="px-4 py-3" key={i.evento.id ?? i.origem}>
      <div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0 flex-1 basis-64"><h3 className="break-words text-sm font-semibold">{i.evento.summary ?? 'Evento sem título'}</h3><p className="text-sm tabular-nums">{data(i.inicio)}{i.fim > i.inicio ? ` · ${(i.fim-i.inicio)/60000} minutos` : ''}</p><p className="text-xs text-muted-foreground">Cliente: {i.cliente || 'A conferir'} · Responsável: {i.evento.organizer?.self ? 'Dra. Carolina' : 'A conferir'}</p><p className="mt-1.5 text-sm">{i.motivo}</p>{i.conflitos.map(c => <p key={c.codigo} className="text-sm text-destructive">ProJuris: {c.titulo || 'Compromisso sem título'}</p>)}</div>
        {i.estado === 'pronto' && <Button variant="outline" size="sm" disabled={busy} onClick={() => void migrarItem(i)}><Calendar/>Migrar consulta<ArrowRight/></Button>}
      </div>{i.evento.description && <div className="mt-2 max-w-[80ch]"><p className="text-2xs font-medium text-muted-foreground">Descrição original</p><TextoExpansivel texto={i.evento.description} linhas={2} className="text-sm" /></div>}
    </article>)}</div>}
  </section>;
}
