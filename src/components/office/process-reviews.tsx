import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { Check, Pencil, X, Loader2, Newspaper, Link2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { confirmarVinculoProjuris, listarRevisoesProcesso, revisarPedidoProcesso } from '@/lib/atendimento/consulta-processo.functions';
import type { PedidoProcesso } from '@/lib/atendimento/consulta-processo';
import { Route as AuthRoute } from '@/routes/_authenticated/route';
import { supabase } from '@/integrations/supabase/client';

export function ProcessReviews({ conversaId }: { conversaId?: string }) {
  const { user } = AuthRoute.useRouteContext();
  const roles = useQuery({ queryKey: ['attendance-roles', user.id], queryFn: async () => {
    const r = await supabase.from('user_roles').select('role').eq('user_id', user.id);
    if (r.error) throw r.error;
    return r.data.map(x => x.role);
  } });
  const autorizado = roles.data?.some(x => x === 'admin' || x === 'advogada_senior') ?? false;
  const read = useServerFn(listarRevisoesProcesso); const decide = useServerFn(revisarPedidoProcesso);
  const qc = useQueryClient();
  const query = useQuery({ queryKey: ['process-reviews', user.id, conversaId], queryFn: () => read({ data: { conversaId } }), enabled: autorizado, refetchInterval: 15000 });
  const [selected, setSelected] = useState<PedidoProcesso | null>(null);
  const [corrigir, setCorrigir] = useState(false); const [texto, setTexto] = useState(''); const [busy, setBusy] = useState(false);
  async function revisar(acao: 'aprovar' | 'corrigir' | 'recusar') {
    if (!selected) return;
    setBusy(true);
    try {
      await decide({ data: { conversaId: selected.conversaId, codigo: selected.codigo, hash: selected.hash, acao, ...(acao === 'corrigir' ? { texto } : {}) } });
      toast.success(acao === 'recusar' ? 'Pedido recusado. Anne pausada nesta conversa.' : 'Texto aprovado enviado ao cliente.');
      setSelected(null);
    } catch (e) { toast.error((e as Error).message); }
    finally { setBusy(false); await Promise.all([qc.invalidateQueries({ queryKey: ['process-reviews'] }), qc.invalidateQueries({ queryKey: ['casos'] })]); }
  }
  if (!autorizado) return null;
  // No Atendimento (com conversaId) é uma faixa compacta do centro de avisos; erro de leitura é aviso crítico.
  const naConversa = conversaId !== undefined;
  // Fora do Atendimento (página Aprovações, redesenho de 03/12/2026): cabeçalho de bloco de 48px com o título de seção
  // (15px); vazio, carregando ou erro ficam na mesma linha do título; abaixo, uma linha por pedido (cliente, código,
  // processo(s) e data, com "Revisar" à direita) e só a lista rola. A versão do Atendimento (com conversaId) não mudou.
  const estadoLista = query.isPending ? <p className={naConversa ? 'pl-6 text-muted-foreground' : 'text-sm text-muted-foreground'}>Carregando revisões…</p> : query.isError ? <p role="alert" className={naConversa ? 'pl-6 font-medium text-destructive-soft-foreground' : 'text-sm font-medium text-destructive-soft-foreground'}>Não foi possível carregar as revisões.</p> : !query.data?.length ? <p className={naConversa ? 'pl-6 text-muted-foreground' : 'text-sm text-muted-foreground'}>Nenhum pedido pendente.</p> : null;
  const abrir = (p: PedidoProcesso) => { setSelected(p); setTexto(p.textoProposto); setCorrigir(false); };
  return <section aria-label="Revisão de notícias processuais" data-tom={query.isError ? 'erro' : 'alerta'} data-critico={naConversa && query.isError ? '' : undefined} data-resumo={`Notícias processuais pendentes${query.data ? ` (${query.data.length})` : ''}`} className={naConversa ? cn('max-h-56 shrink-0 overflow-y-auto border-t px-3 py-1.5 text-xs', query.isError ? 'border-destructive-border bg-destructive-soft' : 'bg-card') : cn('min-w-0', query.isError ? 'bg-destructive-soft' : 'bg-card')}>
    {naConversa ? <h2 className="flex min-h-6 items-center gap-2 text-xs font-semibold"><Newspaper aria-hidden="true" className={cn('size-4 shrink-0', query.isError ? 'text-destructive' : 'text-warning-600')} />Notícias processuais pendentes {query.data ? `(${query.data.length})` : ''}</h2>
      : <div className="flex min-h-12 flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2"><h2 className="section-title flex items-center gap-2"><Newspaper aria-hidden="true" className={cn('size-4 shrink-0', query.isError ? 'text-destructive' : query.data?.length ? 'text-warning-600' : 'text-muted-foreground')} />Notícias processuais pendentes {query.data ? <span className="font-normal tabular-nums text-muted-foreground">({query.data.length})</span> : ''}</h2>{estadoLista}</div>}
    {naConversa ? (estadoLista ?? query.data?.map(p => <div key={p.conversaId + p.codigo} className="ml-6 flex items-center justify-between gap-3 border-t py-1.5">
      <div className="min-w-0"><p className="truncate font-medium">{p.codigo} · {p.contato.nome}</p><p className="text-2xs text-muted-foreground">{new Date(p.criadoEm).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}</p></div>
      <Button variant="outline" size="sm" className="shrink-0" onClick={() => abrir(p)}><Pencil className="size-4" />Revisar</Button>
    </div>)) : !estadoLista && <ul className="max-h-72 divide-y divide-border/70 overflow-y-auto border-t">{query.data?.map(p => <li key={p.conversaId + p.codigo} className="flex items-center justify-between gap-3 px-4 py-2">
      <div className="min-w-0 text-sm"><p className="truncate"><span className="font-medium">{p.contato.nome}</span> <span className="tabular-nums text-muted-foreground">· {p.codigo}</span></p><p className="truncate text-xs text-muted-foreground">{p.processos.map(x => x.identificacao).join(' / ')}{p.processos.length ? ' · ' : ''}<time dateTime={p.criadoEm} className="tabular-nums">{new Date(p.criadoEm).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}</time></p></div>
      <Button variant="outline" size="sm" className="shrink-0" aria-label={`Revisar notícia ${p.codigo} de ${p.contato.nome}`} onClick={() => abrir(p)}><Pencil className="size-4" />Revisar</Button>
    </li>)}</ul>}
    <Dialog open={!!selected} onOpenChange={v => { if (!v && !busy) setSelected(null); }}><DialogContent className="max-h-[90svh] max-w-3xl overflow-y-auto"><DialogHeader><DialogTitle>{selected?.codigo} · {selected?.contato.nome}</DialogTitle><DialogDescription>Notícia processual aguardando decisão</DialogDescription></DialogHeader>
      {/* Texto das movimentações sempre inteiro (é o que a revisão precisa ler); data, hora e tipo numa linha própria. */}
      {selected?.processos.map(p => <div key={p.codigo} className="border-b pb-3 text-sm"><p className="font-semibold break-words">{p.identificacao}</p>{p.segredo ? <p className="mt-1">Segredo de justiça · sem detalhes ao cliente</p> : p.andamentos.map((a, i) => <div key={i} className="mt-2.5"><p className="text-xs font-medium tabular-nums text-muted-foreground">{a.data} {a.hora} · {a.tipo}</p><p className="mt-0.5 whitespace-pre-wrap break-words leading-relaxed">{a.descricao}</p></div>)}</div>)}
      <h3 className="section-title">Texto proposto</h3><p className="whitespace-pre-wrap break-words rounded-lg border bg-surface-subtle p-3 text-sm">{selected?.textoProposto}</p>
      {corrigir && <label className="text-sm">Texto corrigido<Textarea aria-label="Texto corrigido da notícia processual" className="mt-2 min-h-36" value={texto} onChange={e => setTexto(e.target.value)} /></label>}
      <div className="flex flex-wrap justify-end gap-2"><Button variant="destructive" disabled={busy} onClick={() => revisar('recusar')}><X />Recusar</Button><Button variant="outline" disabled={busy} onClick={() => setCorrigir(v => !v)}><Pencil />Corrigir</Button><Button disabled={busy || corrigir && !texto.trim()} onClick={() => revisar(corrigir ? 'corrigir' : 'aprovar')}>{busy ? <Loader2 className="animate-spin" /> : <Check />}{corrigir ? 'Enviar correção' : 'Aprovar e enviar'}</Button></div>
    </DialogContent></Dialog>
  </section>;
}
/** Vínculo por CPF aguardando a equipe: mostra a pessoa encontrada e libera a consulta só depois da confirmação. */
export function VinculoPendente({ conversaId, vinculo }: { conversaId: string; vinculo?: import('@/lib/projuris/vinculo').VinculoProjuris | undefined }) {
  const { user } = AuthRoute.useRouteContext();
  const roles = useQuery({ queryKey: ['attendance-roles', user.id], queryFn: async () => {
    const r = await supabase.from('user_roles').select('role').eq('user_id', user.id);
    if (r.error) throw r.error;
    return r.data.map(x => x.role);
  } });
  const autorizado = roles.data?.some(x => x === 'admin' || x === 'advogada_senior') ?? false;
  const confirmar = useServerFn(confirmarVinculoProjuris);
  const qc = useQueryClient();
  const [aberto, setAberto] = useState(false); const [busy, setBusy] = useState(false);
  if (!autorizado || vinculo?.status !== 'pendente') return null;
  async function executar() {
    setBusy(true);
    try {
      const r = await confirmar({ data: { conversaId } });
      toast.success(r.consultaRetomada ? 'Vínculo confirmado. A consulta do processo seguiu para a revisão.' : 'Vínculo confirmado.');
      setAberto(false);
    } catch (e) { toast.error((e as Error).message); }
    finally { setBusy(false); await qc.invalidateQueries({ queryKey: ['casos'] }); }
  }
  return <section aria-label="Vínculo pendente com o ProJuris" data-tom="alerta" data-resumo={`Vínculo pendente: cliente informou CPF ${vinculo.cpfMascarado}`} className="flex min-h-10 shrink-0 items-center gap-2 border-t bg-card px-3 py-1 text-xs text-foreground">
    <Link2 aria-hidden="true" className="size-4 shrink-0 text-warning-600" />
    <p className="aviso-texto min-w-0 flex-1"><b>Vínculo pendente:</b> cliente informou CPF {vinculo.cpfMascarado}. Confira antes de liberar a consulta.</p>
    <Button size="sm" variant="outline" className="shrink-0" onClick={() => setAberto(true)}>Confirmar vínculo</Button>
    <Dialog open={aberto} onOpenChange={v => { if (!busy) setAberto(v); }}><DialogContent><DialogHeader><DialogTitle>Confirmar vínculo</DialogTitle><DialogDescription>Pessoa encontrada no ProJuris pelo CPF informado na conversa.</DialogDescription></DialogHeader>
      <p className="text-sm"><b>{vinculo.nome}</b><br />Código no ProJuris: {vinculo.codigoPessoa}<br />CPF: {vinculo.cpfMascarado}</p>
      <label className="flex items-start gap-2 text-sm text-muted-foreground"><input type="checkbox" disabled className="mt-1" />Atualizar telefone no ProJuris — ainda não disponível: a alteração de cadastro no ProJuris aguarda liberação. Atualize o telefone principal direto no ProJuris, se necessário.</label>
      <div className="flex justify-end gap-2"><Button variant="outline" disabled={busy} onClick={() => setAberto(false)}>Cancelar</Button><Button disabled={busy} onClick={executar}>{busy ? <Loader2 className="animate-spin" /> : <Check />}Confirmar vínculo</Button></div>
    </DialogContent></Dialog>
  </section>;
}
