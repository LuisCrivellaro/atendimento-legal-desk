// Sincronização da base própria CS.IA (ProJuris, só leitura) em Clientes. Redesenho de 03/12/2026: mesma seção
// recolhível de uma linha, agora com o estado numa pílula (`EstadoServico variante="pilula"`, referência de
// Zain-Muhammad no Uiverse, https://uiverse.io/Zain-Muhammad/plastic-gecko-7, MIT) para ser lido de relance; os mesmos
// números, a mesma lista por processo e os mesmos botões.
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { RefreshCw, Loader2, Database, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SecaoRecolhivel, EstadoServico, TextoExpansivel, type EstadoServicoTipo } from './blocos';
import { monitorarProjuris, sincronizarProjurisManual, historicoAndamentosProjuris } from '@/lib/projuris-sync.functions';
import { dataLegivel, type AndamentoPJ } from '@/lib/projuris/processos';
import { dadosDesatualizados } from '@/lib/projuris/base';
import { dataHoraCurta } from '@/lib/atendimento';
import { toast } from 'sonner';

export function ProjurisSync() {
  const ler = useServerFn(monitorarProjuris); const sync = useServerFn(sincronizarProjurisManual);
  const qc = useQueryClient(); const [busy, setBusy] = useState(false); const [progresso, setProgresso] = useState('');
  const q = useQuery({ queryKey: ['projuris-monitor'], queryFn: () => ler(), retry: false });
  const atualizar = async (codigos?: number[]) => {
    if (busy) return; setBusy(true);
    try {
      if (!codigos) { setProgresso('Sincronizando cadastros…'); const r = await sync({ data: {} }); if (!r.ok) throw new Error(r.erro); toast.success(`${r.total} cadastros sincronizados.`); }
      else {
        let novas = 0, falhas = 0;
        const lote=codigos.slice(0,20);
        for (const [i, codigo] of lote.entries()) { setProgresso(`Processo ${i + 1} de ${lote.length}`); try { const r = await sync({ data: { codigo } }); if (r.ok) novas += r.novas; else falhas++; } catch { falhas++; } }
        toast[falhas ? 'warning' : 'success'](`${novas} versões novas · ${falhas} processos com falha.`);
      }
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Sincronização não concluída.'); }
    finally { setBusy(false); setProgresso(''); await Promise.all([qc.invalidateQueries({ queryKey: ['projuris-monitor'] }), qc.invalidateQueries({ queryKey: ['projuris-clientes'] }), qc.invalidateQueries({ queryKey: ['projuris-nomes-conversas'] })]); }
  };
  const d = q.data;
  const titulo = <span className="flex items-center gap-2"><Database aria-hidden="true" className="size-4 text-primary"/>Base própria CS.IA</span>;
  // Enquanto lê, mostra a mesma linha (sem números) para a tabela não pular quando a leitura termina.
  if (q.isPending) return <div className="superficie mb-4 flex min-h-12 flex-wrap items-center gap-3 px-4 py-2"><span className="section-title">{titulo}</span><EstadoServico estado="carregando" rotulo="Consultando…" variante="pilula"/></div>;
  if (!d?.autorizado) return q.isError ? <p role="alert" className="mb-4 rounded-lg border border-destructive-border bg-destructive-soft px-3 py-2.5 text-sm text-destructive-soft-foreground">Monitoramento indisponível.</p> : null;
  const falhas = d.processos.filter(p => p.estado?.erro).length;
  const pendentes = d.processos.filter(p => !p.estado?.ultimo_sucesso).length;
  const desatualizados = d.processos.filter(p => dadosDesatualizados(p.estado?.ultimo_sucesso)).length;
  // A sincronização é informação técnica: fica numa seção recolhível de uma linha (estado com ícone + palavra, data do
  // cadastro e falhas) com os dois botões sempre à vista. Números, nota da rotina automática e lista por processo ficam
  // a um clique. Erro geral nunca fica recolhido.
  const situacao = busy || d.sincronizando ? 'Sincronizando' : d.erro || falhas ? 'Falha na sincronização' : dadosDesatualizados(d.ultima) || desatualizados ? 'Dados desatualizados ou incompletos' : 'Dados sincronizados';
  const estado: EstadoServicoTipo = busy || d.sincronizando ? 'sincronizando' : d.erro || falhas ? 'falha' : situacao === 'Dados sincronizados' ? 'operacional' : 'atencao';
  // No resumo, em tela estreita, o detalhe encolhe primeiro (shrink alto) e só depois a pílula, que corta o texto dentro dela.
  const detalhe = `${falhas ? `${falhas} ${falhas === 1 ? 'processo' : 'processos'} com falha · ` : ''}Cadastro: ${d.ultima ? dataHoraCurta(d.ultima) : 'ainda não sincronizado'}`;
  return (
    <section className="mb-4" aria-label="Sincronização ProJuris">
      <SecaoRecolhivel
        titulo={titulo}
        resumo={<span className="flex min-w-0 max-w-full items-center gap-2"><EstadoServico estado={estado} rotulo={situacao} variante="pilula" className="max-w-full"/><span className="min-w-0 shrink-[999] truncate" title={detalhe}>{detalhe}</span></span>}
        acoes={<>
          {busy && <p role="status" className="text-xs text-muted-foreground">{progresso}</p>}
          <Button variant="outline" size="sm" disabled={busy || d.sincronizando} onClick={() => void atualizar()}><RefreshCw/>Sincronizar cadastros</Button>
          <Button variant="outline" size="sm" disabled={busy || !d.processos.length} onClick={() => void atualizar([...d.processos].sort((a,b)=>Date.parse(a.estado?.ultimo_sucesso??'1970-01-01')-Date.parse(b.estado?.ultimo_sucesso??'1970-01-01')).map(p => p.codigo))}>{busy ? <Loader2 className="animate-spin"/> : <RefreshCw/>}Sincronizar andamentos (até 20)</Button>
        </>}
      >
        <dl className="faixa-indicadores -mx-4 -mt-3 rounded-none border-0 border-b bg-transparent">
          {[['Cadastros', d.clientes], ['Processos monitorados', d.processos.length], ['Versões de andamentos', d.versoes], ['Processos com falha', falhas]].map(([k, v]) => (
            <div key={k} className="indicador"><dt className="indicador-rotulo order-2">{k}</dt><dd className={`indicador-valor ${k === 'Processos com falha' && Number(v) > 0 ? 'text-destructive' : ''}`}>{v}</dd></div>
          ))}
        </dl>
        <p className="mt-3 text-2xs text-muted-foreground">Cadastro: {d.ultima ? dataHoraCurta(d.ultima) : 'ainda não sincronizado'} · {pendentes} {pendentes === 1 ? 'processo aguarda' : 'processos aguardam'} primeira sincronização · Automática: até 10 processos de clientes vinculados a cada 10 min, pelo monitor de 5 min (primeiro os com audiência ou perícia mais próxima)</p>
        {!!d.processos.length && (
          <details className="group mt-3">
            <summary className="inline-flex cursor-pointer list-none items-center gap-1.5 rounded-md text-sm font-medium text-foreground hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden"><ChevronRight aria-hidden="true" className="size-4 transition-transform duration-(--motion-fast) group-open:rotate-90"/>Processos e histórico de sincronização</summary>
            <ul className="-mx-4 -mb-4 mt-2 max-h-80 divide-y overflow-auto border-t">
              {d.processos.map(p => (
                <li key={p.codigo} className="px-4 py-2.5">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0 text-sm">
                      <p className="break-words font-medium">{p.cliente} · Processo {p.numero}</p>
                      <p className="text-2xs text-muted-foreground">{p.estado?.ultimo_sucesso ? `Andamentos: ${dataHoraCurta(p.estado.ultimo_sucesso)}` : 'Andamentos ainda não sincronizados'} · {p.estado?.atuais && Array.isArray(p.estado.atuais) ? p.estado.atuais.length : 0} registros</p>
                      {p.estado?.erro && <p className="text-2xs text-destructive">{p.estado.erro} · {p.estado.falhas} falha(s) · {p.estado.tentativa_em ? dataHoraCurta(p.estado.tentativa_em) : ''}</p>}
                    </div>
                    <Button variant="ghost" size="icon-sm" disabled={busy} aria-label={`Sincronizar processo ${p.numero}`} onClick={() => void atualizar([p.codigo])}><RefreshCw/></Button>
                  </div>
                  {p.estado?.ultimo_sucesso && <Historico codigo={p.codigo}/>}
                </li>
              ))}
            </ul>
          </details>
        )}
      </SecaoRecolhivel>
      {d.erro && <p role="alert" className="mt-2 rounded-lg border border-destructive-border bg-destructive-soft px-3 py-2.5 text-sm text-destructive-soft-foreground">{d.erro}</p>}
    </section>
  );
}

function Historico({ codigo }: { codigo: number }) {
  const [aberto, setAberto] = useState(false); const ler = useServerFn(historicoAndamentosProjuris);
  const q = useQuery({ queryKey: ['projuris-historico', codigo], queryFn: () => ler({ data: { codigo } }), enabled: aberto, retry: false });
  return <details onToggle={e => setAberto(e.currentTarget.open)} className="group/hist mt-1.5 text-sm"><summary className="inline-flex cursor-pointer list-none items-center gap-1 rounded-md text-xs font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden"><ChevronRight aria-hidden="true" className="size-3.5 transition-transform duration-(--motion-fast) group-open/hist:rotate-90"/>Ver movimentos e versões anteriores</summary>{q.isFetching ? <Loader2 className="mt-3 size-4 animate-spin text-muted-foreground"/> : q.error ? <p role="alert" className="mt-2 text-xs text-destructive">Histórico indisponível.</p> : q.data?.map(r => { const a = r.dados as unknown as AndamentoPJ; return <article key={r.id} className="mt-2.5 space-y-1 border-l pl-3"><p className="font-medium">{dataLegivel(a.data) ?? 'Data do andamento não informada'}{a.privado ? ' · Privado, não enviado ao cliente' : ''}</p><TextoExpansivel texto={a.descricao} linhas={3} previaCompacta/><p className="text-2xs text-muted-foreground">Identificado: {dataHoraCurta(r.identificado_em)} · {r.origem}</p></article>; })}</details>;
}
