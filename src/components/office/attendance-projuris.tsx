import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import { ArrowUpRight, FileText, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { attendanceProcesses, savedDate } from '@/lib/attendance-projuris';
import type { Conversa } from '@/lib/mock-data';
import type { OfficeCase } from '@/lib/office';
import { rotuloEvento } from '@/lib/assessor';
import { TextoExpansivel } from './blocos';

// Aba "ProJuris" do painel do cliente (redesenho de 03/12/2026): seções separadas por divisória, títulos de 15px, os
// três números numa faixa e o texto de cada andamento com prévia ("Ver texto completo", texto original inteiro).
export function AttendanceProjuris({ c, work, loading, error, refresh }: {
  c: Conversa; work: OfficeCase; loading: boolean; error: boolean; refresh: () => Promise<unknown>;
}) {
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState(false);
  const processes = attendanceProcesses(c, work);
  const movements = work.movements ?? [];
  const reload = async () => {
    setRefreshing(true); setRefreshError(false);
    try { await refresh(); } catch { setRefreshError(true); } finally { setRefreshing(false); }
  };
  return (
    <div className="divide-y text-xs">
      <section className="space-y-1.5 px-4 py-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="section-title">ProJuris</h3>
          <Button variant="ghost" size="icon-sm" className="text-muted-foreground hover:text-foreground" aria-label="Atualizar registros do cliente" title="Atualizar registros locais" disabled={loading || refreshing} onClick={reload}>
            <RefreshCw className={refreshing ? 'size-3.5 animate-spin' : 'size-3.5'} />
          </Button>
        </div>
        <p className="text-sm font-medium">{c.nome}</p>
        <p className="tabular-nums text-muted-foreground">{c.cpf} · {c.atendimento}</p>
        <p className="text-muted-foreground">Registros guardados no MANAGER ADV (processos e andamentos lançados ou importados). Esta aba não consulta o ProJuris.</p>
        <Button asChild variant="link" className="h-auto p-0 text-xs"><Link to="/integracoes">Ver conexão<ArrowUpRight className="size-3" /></Link></Button>
      </section>
      {loading ? <p className="px-4 py-4 text-muted-foreground">Carregando registros do cliente…</p>
        : error || refreshError ? <p role="alert" className="px-4 py-4 text-destructive">Não foi possível atualizar todos os registros. Tente novamente.</p>
        : <>
          <dl className="grid grid-cols-3 divide-x">
            <div className="px-3 py-3"><dt className="text-muted-foreground">Processos</dt><dd className="mt-0.5 text-lg font-semibold tabular-nums">{processes.length}</dd></div>
            <div className="px-3 py-3"><dt className="text-muted-foreground">Andamentos</dt><dd className="mt-0.5 text-lg font-semibold tabular-nums">{movements.length}</dd></div>
            <div className="px-3 py-3"><dt className="text-muted-foreground">Prazos abertos</dt><dd className="mt-0.5 text-lg font-semibold tabular-nums">{movements.filter(m => m.prazo && !m.concluido).length}</dd></div>
          </dl>
          <section className="space-y-3 px-4 py-4">
            <h3 className="section-title">Processos e andamentos</h3>
            {!processes.length && <p className="text-muted-foreground">Nenhum processo registrado para esta conversa.</p>}
            {processes.map(p => (
              <details key={p.cnj} open className="border-b pb-3 last:border-b-0 last:pb-0">
                <summary className="cursor-pointer rounded-sm font-mono leading-relaxed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{p.cnj}</summary>
                <div className="space-y-2 pt-2">
                  <p className="text-muted-foreground">{p.vara || 'Vara não informada'}</p>
                  <p>{p.status || 'Status não informado'}</p>
                  {p.homologado !== undefined && <p className={p.homologado ? 'text-success-soft-foreground' : 'text-muted-foreground'}>{p.homologado ? 'Homologado' : 'Não homologado'}</p>}
                  {!p.movements.length && <p className="text-muted-foreground">Nenhum andamento registrado.</p>}
                  <ol className="space-y-3">
                    {p.movements.map(m => (
                      <li key={m.id} className="space-y-1 border-l pl-3">
                        <p className="tabular-nums text-muted-foreground">{savedDate(m.data)}{m.tipo ? ` · ${m.tipo}` : ''}</p>
                        <TextoExpansivel texto={m.texto} linhas={4} className="leading-relaxed" />
                        {m.eventoData && <p>Evento: {rotuloEvento(m.eventoData)}</p>}
                        {m.prazo && <p className={m.concluido ? 'text-success-soft-foreground' : 'text-pending-foreground'}>Prazo: {savedDate(m.prazo)}{m.fatal ? ' · fatal' : ''}</p>}
                        <p className={m.concluido ? 'text-success-soft-foreground' : 'text-muted-foreground'}>{m.concluido ? 'Providência concluída' : 'Providência pendente'}</p>
                      </li>
                    ))}
                  </ol>
                </div>
              </details>
            ))}
          </section>
          <section className="space-y-3 px-4 py-4">
            <h3 className="section-title">Informações do caso</h3>
            <dl className="grid grid-cols-[76px_minmax(0,1fr)] gap-x-3 gap-y-2">
              <dt className="text-muted-foreground">Área</dt><dd>{work.area || 'Não informada'}</dd>
              <dt className="text-muted-foreground">Tribunal</dt><dd>{work.tribunal || 'Não informado'}</dd>
              <dt className="text-muted-foreground">Classe</dt><dd>{work.classe || 'Não informada'}</dd>
              <dt className="text-muted-foreground">Protocolo</dt><dd>{work.recibo || 'Não registrado'}</dd>
              <dt className="text-muted-foreground">Data</dt><dd>{savedDate(work.protocoloData)}</dd>
            </dl>
          </section>
          <section className="space-y-2 px-4 py-4">
            <h3 className="section-title">Arquivos locais ({work.arquivos?.length ?? 0})</h3>
            {work.arquivos?.length
              ? work.arquivos.map(f => <p key={f.id} className="flex items-start gap-2"><FileText aria-hidden className="size-3.5 shrink-0 text-muted-foreground" /><span>{f.nome}</span></p>)
              : <p className="text-muted-foreground">Nenhum arquivo salvo neste caso.</p>}
          </section>
          <div className="px-4 py-4">
            <Button asChild variant="outline" className="w-full"><Link to="/andamentos">Abrir Andamentos<ArrowUpRight className="size-3.5" /></Link></Button>
          </div>
        </>}
    </div>
  );
}
