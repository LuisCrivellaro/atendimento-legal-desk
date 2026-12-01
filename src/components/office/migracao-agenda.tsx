import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { RefreshCw, Calendar, ArrowRight, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { confirmar } from '@/components/confirmar';
import { conferirMigracaoAgenda, executarMigracaoAgenda } from '@/lib/projuris-migracao.functions';
import { CHAVE_CONFERENCIA, contagemMigracao } from './integracoes-estado';

type Dados = Awaited<ReturnType<typeof conferirMigracaoAgenda>>;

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
  return <section id="migracao-agenda" aria-labelledby="migracao-agenda-titulo" className="superficie mb-6 scroll-mt-20">
    <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"><div className="min-w-0"><h2 id="migracao-agenda-titulo" className="section-title">Migração da agenda</h2><p className="text-xs text-muted-foreground">Google Calendar ativo · Originais preservados · Troca de agenda não aprovada · Conferência só quando você pedir</p></div><Button variant="outline" size="sm" disabled={busy} onClick={() => void atualizar()}><RefreshCw className={busy ? 'animate-spin' : ''}/>{busy ? 'Conferindo…' : 'Conferir Google e ProJuris'}</Button></div>
    {(mensagem || dados) && <div className="space-y-3 border-t px-4 py-3">
    {mensagem && <p role={mensagemErro ? 'alert' : 'status'} className={mensagemErro ? 'rounded-lg border border-destructive-border bg-destructive-soft px-3 py-2 text-sm text-destructive-soft-foreground' : 'rounded-lg border bg-surface-subtle px-3 py-2 text-sm'}>{mensagem}</p>}
    {dados && dados.historico.length > 0 && <div className="text-sm"><p>{dados.historico.filter(r => r.etapa === 'verificado').length} migrações verificadas · {dados.historico.filter(r => r.etapa === 'intencao' && !dados.historico.some(x => x.origem === r.origem && x.etapa === 'verificado')).length} tentativas aguardando conferência</p><details className="group mt-1"><summary className="inline-flex cursor-pointer list-none items-center gap-1 rounded-md text-xs font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden"><ChevronRight aria-hidden="true" className="size-3.5 transition-transform duration-150 group-open:rotate-90"/>Histórico da migração</summary><div className="mt-1.5 space-y-0.5 text-xs text-muted-foreground">{dados.historico.map((r, n) => <p className="break-words" key={n}><span className="tabular-nums">{new Date(r.em).toLocaleString('pt-BR')}</span> · {r.etapa} · {dados.itens.find(i => i.origem === r.origem)?.evento.summary ?? 'Evento de origem registrado'}</p>)}</div></details></div>}
    {dados && <><div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2"><p className="text-sm tabular-nums">{dados.total} eventos futuros · {dados.itens.filter(i => i.estado === 'pronto').length} aptos à conferência · {dados.itens.filter(i => i.estado === 'conflito').length} conflitos · {dados.itens.filter(i => i.estado === 'pendente').length} pendentes · {dados.itens.filter(i => i.estado === 'cancelado').length} cancelados</p>
      <label className="flex min-h-8 cursor-pointer items-center gap-2 text-sm"><input type="checkbox" className="size-4 cursor-pointer accent-primary" checked={todos} onChange={e => setTodos(e.target.checked)}/>Mostrar todos os eventos</label></div>
      <div className="-mx-4 -mb-3 max-h-[650px] divide-y overflow-auto border-t empty:hidden">{itens.map(i => <article className="px-4 py-3" key={i.evento.id ?? i.origem}>
        <div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><h3 className="break-words text-sm font-semibold">{i.evento.summary ?? 'Evento sem título'}</h3><p className="text-sm tabular-nums">{data(i.inicio)}{i.fim > i.inicio ? ` · ${(i.fim-i.inicio)/60000} minutos` : ''}</p><p className="text-xs text-muted-foreground">Cliente: {i.cliente || 'A conferir'} · Responsável: {i.evento.organizer?.self ? 'Dra. Carolina' : 'A conferir'}</p><p className="mt-1.5 text-sm">{i.motivo}</p>{i.conflitos.map(c => <p key={c.codigo} className="text-sm text-destructive">ProJuris: {c.titulo || 'Compromisso sem título'}</p>)}</div>
          {i.estado === 'pronto' && <Button variant="outline" size="sm" disabled={busy} onClick={async () => { if (!i.evento.id || !i.evento.etag || !(await confirmar({ titulo: `Migrar ${i.evento.summary}?`, descricao: `Consulta de ${data(i.inicio)}. Ela passa para a agenda da Dra. Carolina; o original não será alterado.`, confirmar: 'Migrar consulta' }))) return; setBusy(true); try { const r = await migrar({ data: { id: i.evento.id, etag: i.evento.etag, confirmado: true } }); setMensagem(r.verificado ? 'Compromisso migrado e conferido no ProJuris. Google preservado.' : 'Registro exige conferência humana. Google preservado.'); setMensagemErro(false); guardar(await conferir()); } catch(e) { setMensagem(e instanceof Error ? e.message : 'Migração não confirmada.'); setMensagemErro(true); } finally { setBusy(false); } }}><Calendar/>Migrar consulta<ArrowRight/></Button>}
        </div>{i.evento.description && <details className="group mt-1.5 text-sm"><summary className="inline-flex cursor-pointer list-none items-center gap-1 rounded-md text-xs font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden"><ChevronRight aria-hidden="true" className="size-3.5 transition-transform duration-150 group-open:rotate-90"/>Descrição original</summary><p className="max-w-[80ch] whitespace-pre-wrap break-words py-2">{i.evento.description}</p></details>}
      </article>)}</div></>}
    </div>}
  </section>;
}
