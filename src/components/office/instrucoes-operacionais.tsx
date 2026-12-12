import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { toast } from 'sonner';
import { AlertTriangle, CalendarClock, CheckCircle2, CircleCheck, Clock, Loader2, LockKeyhole, Pencil, Plus, Power, RefreshCw, type LucideIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { confirmar } from '@/components/confirmar';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { Bloco } from './shared';
import { SecaoRecolhivel, TextoExpansivel } from './blocos';
import {
  CATEGORIAS_INSTRUCAO, ROTULO_PRIORIDADE, ROTULO_SITUACAO, dataHoraSP, situacaoInstrucao, tempoAte,
  type InstrucaoOperacional, type PrioridadeInstrucao, type SituacaoInstrucao,
} from '@/lib/atendimento/instrucoes-operacionais';
import { desativarInstrucaoAnne, interpretarInstrucaoAnne, lerInstrucoesOperacionaisAnne, salvarInstrucaoAnne } from '@/lib/atendimento/instrucoes-operacionais.functions';

/** Campos datetime-local no horário de Brasília (America/Sao_Paulo, -03:00 fixo desde 2019), independentemente do navegador. */
const paraCampo = (iso: string | null | undefined) => (iso ? new Date(Date.parse(iso) - 3 * 3600000).toISOString().slice(0, 16) : '');
const doCampo = (v: string) => (v ? new Date(`${v}:00-03:00`).toISOString() : undefined);

interface Ajustes { titulo: string; categoria: string; prioridade: PrioridadeInstrucao; tipo: 'temporaria' | 'permanente'; inicio: string; fim: string; semFim: boolean; bloqueioInicio: string; bloqueioFim: string; temBloqueio: boolean; somenteOrientacao: boolean }
type Previa = Awaited<ReturnType<typeof interpretarInstrucaoAnne>>;

const corPrioridade: Record<PrioridadeInstrucao, 'destructive' | 'default' | 'secondary' | 'outline'> = { critica: 'destructive', alta: 'default', normal: 'secondary', baixa: 'outline' };
const corSituacao: Record<SituacaoInstrucao, 'success' | 'default' | 'secondary'> = { ativa: 'success', programada: 'default', expirada: 'secondary', desativada: 'secondary' };
/** Limite do texto aceito pelo servidor (`interpretarInstrucaoAnne`/`salvarInstrucaoAnne`). */
const LIMITE_TEXTO = 1000;
const QUERY_INSTRUCOES = ['instrucoes-operacionais-anne'] as const;

/** Leitura das instruções operacionais (a aba "Avisos operacionais" do Treinamento usa a mesma chave para o contador). */
function useInstrucoesOperacionaisAnne() {
  const ler = useServerFn(lerInstrucoesOperacionaisAnne);
  return useQuery({ queryKey: QUERY_INSTRUCOES, queryFn: () => ler(), staleTime: 30000, retry: false });
}
// Aparência dos campos nativos (select e checkbox) igual à dos componentes Input/Select (só visual).
const campoSelect = 'h-9 w-full cursor-pointer rounded-md border border-input bg-card px-2 text-sm font-normal shadow-xs transition-[border-color,box-shadow] duration-(--motion-fast) focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/25';
const caixaMarcar = 'size-4 shrink-0 cursor-pointer accent-primary disabled:cursor-not-allowed';

/**
 * Avisos e instruções operacionais da Anne (Treinamento de IA → Orientações). A equipe escreve em linguagem natural;
 * o servidor interpreta (datas absolutas em horário de Brasília), mostra a prévia e só ativa depois da confirmação.
 * Criar, editar e desativar: advogada sênior ou admin. Vale imediatamente para a Anne e as rotinas.
 *
 * Redesenho de 03/12/2026 (estrutura do Studio Admin, MIT: https://github.com/arhamkhnz/next-shadcn-admin-dashboard):
 * editor + lista. O editor é um bloco com cabeçalho de 48px e a prévia termina num rodapé com "Ativar"; as vigentes são
 * linhas dentro de blocos (antes, cartões soltos e, no histórico, cartões dentro da seção). `onPendenteChange` avisa a
 * tela quando há texto escrito e não ativado, para o aviso de saída sem salvar (`useAvisoSemSalvar` no Treinamento).
 */
export function InstrucoesOperacionais({ onPendenteChange }: { onPendenteChange?: (pendente: boolean) => void } = {}) {
  const interpretar = useServerFn(interpretarInstrucaoAnne);
  const salvar = useServerFn(salvarInstrucaoAnne);
  const desativar = useServerFn(desativarInstrucaoAnne);
  const qc = useQueryClient();
  const { data, isLoading, error, isFetching } = useInstrucoesOperacionaisAnne();
  const editorRef = useRef<HTMLDivElement>(null);
  const campoRef = useRef<HTMLTextAreaElement>(null);
  const [texto, setTexto] = useState('');
  const [editandoId, setEditandoId] = useState<string | undefined>();
  const [previa, setPrevia] = useState<Previa | undefined>();
  const [ajustes, setAjustes] = useState<Ajustes | undefined>();
  const [confirmado, setConfirmado] = useState(false);
  const [busy, setBusy] = useState(false);
  const [agora, setAgora] = useState(() => new Date());
  // Situação e tempo restante recalculados na tela a cada 30 s (a validade é absoluta; nada é consultado de novo).
  useEffect(() => { const t = setInterval(() => setAgora(new Date()), 30000); return () => clearInterval(t); }, []);
  const recarregar = () => qc.invalidateQueries({ queryKey: ['instrucoes-operacionais-anne'] });

  const grupos = useMemo(() => {
    const g: Record<SituacaoInstrucao, InstrucaoOperacional[]> = { ativa: [], programada: [], expirada: [], desativada: [] };
    for (const i of data?.lista ?? []) g[situacaoInstrucao(i, agora)].push(i);
    const ordem: Record<PrioridadeInstrucao, number> = { critica: 0, alta: 1, normal: 2, baixa: 3 };
    g.ativa.sort((a, b) => ordem[a.prioridade] - ordem[b.prioridade]);
    g.programada.sort((a, b) => a.inicio.localeCompare(b.inicio));
    return g;
  }, [data, agora]);

  const ajustesParaEnvio = (a: Ajustes | undefined) => a ? {
    titulo: a.titulo, categoria: a.categoria, prioridade: a.prioridade, tipo: a.tipo,
    ...(doCampo(a.inicio) ? { inicio: doCampo(a.inicio) } : {}),
    fim: a.tipo === 'permanente' || a.semFim ? null : doCampo(a.fim) ?? null,
    ...(!a.somenteOrientacao && a.temBloqueio && doCampo(a.bloqueioInicio) && doCampo(a.bloqueioFim) ? { periodoBloqueio: { inicio: doCampo(a.bloqueioInicio)!, fim: doCampo(a.bloqueioFim)! } } : {}),
    ...(a.somenteOrientacao ? { somenteOrientacao: true } : {}),
  } : undefined;

  const verPrevia = async (comAjustes: boolean) => {
    if (!texto.trim()) return;
    setBusy(true); setConfirmado(false);
    try {
      const enviar = comAjustes ? ajustesParaEnvio(ajustes) : undefined;
      const r = await interpretar({ data: { texto, ...(editandoId ? { id: editandoId } : {}), ...(enviar ? { ajustes: enviar } : {}) } });
      setPrevia(r);
      if (!comAjustes && r.interpretacao) {
        const i = r.interpretacao;
        const bloqueio = i.regras.find(x => x.tipo === 'bloquear_periodo_agenda');
        const precisaPeriodo = i.esclarecer.some(e => /per[ií]odo a bloquear|datas das f[eé]rias/.test(e));
        setAjustes({
          titulo: i.titulo, categoria: i.categoria, prioridade: i.prioridade, tipo: i.tipo,
          inicio: paraCampo(r.final?.inicio ?? i.inicio), fim: paraCampo(r.final?.fim ?? i.fim), semFim: (r.final?.fim ?? i.fim) === null,
          temBloqueio: !!bloqueio || precisaPeriodo, somenteOrientacao: false,
          bloqueioInicio: bloqueio && 'inicio' in bloqueio ? paraCampo(bloqueio.inicio) : '', bloqueioFim: bloqueio && 'fim' in bloqueio ? paraCampo(bloqueio.fim) : '',
        });
      }
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Não foi possível interpretar a instrução.'); } finally { setBusy(false); }
  };

  const ativar = async () => {
    const enviar = ajustesParaEnvio(ajustes);
    if (!previa?.ok || !confirmado || !enviar) return;
    setBusy(true);
    try {
      const r = await salvar({ data: { texto, ...(editandoId ? { id: editandoId } : {}), ajustes: enviar, confirmado: true } });
      toast.success(`${editandoId ? 'Instrução atualizada' : 'Instrução ativada'}: vale ${r.instrucao.situacao === 'programada' ? `a partir de ${dataHoraSP(r.instrucao.inicio)}` : 'agora'}.${r.consultasSinalizadas ? ` ${r.consultasSinalizadas} consulta(s) já marcada(s) sinalizada(s) para a equipe.` : ''}`);
      setTexto(''); setEditandoId(undefined); setPrevia(undefined); setAjustes(undefined); setConfirmado(false);
      await recarregar();
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Não foi possível ativar a instrução.'); } finally { setBusy(false); }
  };

  const editar = (i: InstrucaoOperacional) => {
    setTexto(i.texto); setEditandoId(i.id); setPrevia(undefined); setConfirmado(false);
    const bloqueio = i.regras.find(x => x.tipo === 'bloquear_periodo_agenda');
    setAjustes({ titulo: i.titulo, categoria: i.categoria, prioridade: i.prioridade, tipo: i.tipo, inicio: paraCampo(i.inicio), fim: paraCampo(i.fim), semFim: i.fim === null, temBloqueio: !!bloqueio, somenteOrientacao: i.regras.every(r => r.tipo === 'comportamental'), bloqueioInicio: bloqueio && 'inicio' in bloqueio ? paraCampo(bloqueio.inicio) : '', bloqueioFim: bloqueio && 'fim' in bloqueio ? paraCampo(bloqueio.fim) : '' });
    // Leva ao editor (no topo da aba) e põe o cursor no texto; sem animação de rolagem com movimento reduzido.
    const reduzir = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    editorRef.current?.scrollIntoView({ behavior: reduzir ? 'auto' : 'smooth', block: 'start' });
    campoRef.current?.focus({ preventScroll: true });
  };
  const desligar = async (i: InstrucaoOperacional) => {
    if (!(await confirmar({ titulo: `Desativar a instrução "${i.titulo}"?`, descricao: 'A Anne deixa de segui-la imediatamente; o registro fica no histórico.', confirmar: 'Desativar agora', perigo: true }))) return;
    setBusy(true);
    try { await desativar({ data: { id: i.id } }); toast.success('Instrução desativada.'); await recarregar(); }
    catch (e) { toast.error(e instanceof Error ? e.message : 'Não foi possível desativar.'); } finally { setBusy(false); }
  };

  const podeEditar = !!data?.podeEditar;
  const set = (p: Partial<Ajustes>) => { setAjustes(a => (a ? { ...a, ...p } : a)); setConfirmado(false); };

  const emEdicao = editandoId ? data?.lista.find(i => i.id === editandoId) : undefined;
  // Texto escrito e ainda não ativado (nova instrução) ou edição com texto mudado ou já interpretado: a tela avisa ao sair.
  const pendente = editandoId ? texto !== (emEdicao?.texto ?? '') || !!previa : texto.trim().length > 0;
  useEffect(() => { onPendenteChange?.(pendente); }, [pendente, onPendenteChange]);
  useEffect(() => () => onPendenteChange?.(false), [onPendenteChange]);
  const encerradas = [...grupos.expirada, ...grupos.desativada].sort((a, b) => (b.desativadoEm ?? b.fim ?? '').localeCompare(a.desativadoEm ?? a.fim ?? ''));
  const historico = encerradas.slice(0, 30);

  // Uma instrução como linha da lista: título e estado na primeira linha, validade em destaque enquanto vigente.
  const cartao = (i: InstrucaoOperacional) => {
    const s = situacaoInstrucao(i, agora);
    const vigente = s === 'ativa' || s === 'programada';
    return (
      <li key={i.id} className={cn('px-4 py-3 text-sm', vigente && i.prioridade === 'critica' && 'bg-destructive-soft/40', editandoId === i.id && 'bg-accent ring-2 ring-inset ring-ring/40')}>
        <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1.5">
          <p className="min-w-0 break-words font-medium">{i.titulo}</p>
          <div className="flex shrink-0 flex-wrap items-center gap-1.5">
            <Badge variant={corPrioridade[i.prioridade]}>{ROTULO_PRIORIDADE[i.prioridade]}</Badge>
            <Badge variant={corSituacao[s]}>{ROTULO_SITUACAO[s]}</Badge>
          </div>
        </div>
        <p className="mt-0.5 text-xs text-muted-foreground">{CATEGORIAS_INSTRUCAO[i.categoria] ?? i.categoria} · {i.tipo === 'permanente' ? 'Permanente' : 'Temporária'}</p>
        {i.titulo !== i.texto && <TextoExpansivel texto={i.texto} linhas={3} className="mt-2 text-muted-foreground" />}
        <p className="mt-2 text-xs">{i.interpretacao}</p>
        <p className={cn('mt-2 flex flex-wrap items-center gap-1.5 text-xs', s === 'ativa' ? 'font-medium text-foreground' : 'text-muted-foreground')}>
          <Clock aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
          {s === 'ativa' && (i.fim ? `Termina em ${dataHoraSP(i.fim)} · restam ${tempoAte(i.fim, agora)}` : 'Sem término: vale até ser desativada')}
          {s === 'programada' && `Começa em ${dataHoraSP(i.inicio)} (em ${tempoAte(i.inicio, agora)})`}
          {s === 'expirada' && `Expirou em ${dataHoraSP(i.fim)}`}
          {s === 'desativada' && `Desativada${i.desativadoPor ? ` por ${i.desativadoPor}` : ''}${i.desativadoEm ? ` em ${dataHoraSP(i.desativadoEm)}` : ''}`}
        </p>
        <p className="mt-1 text-xs text-muted-foreground">Criada por {i.criadoPor} em {dataHoraSP(i.criadoEm)}{i.atualizadoPor ? ` · editada por ${i.atualizadoPor} em ${dataHoraSP(i.atualizadoEm ?? null)} (versão ${i.versao})` : ''}</p>
        {podeEditar && vigente && (
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm" variant="outline" disabled={busy} onClick={() => editar(i)}><Pencil />Editar</Button>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => void desligar(i)}><Power />Desativar agora</Button>
          </div>
        )}
      </li>
    );
  };
  // Lista de instruções num bloco com cabeçalho de 48px; vazia, uma linha só.
  const lista = (titulo: string, itens: InstrucaoOperacional[], vazio: string, icone: LucideIcon) => (
    <Bloco nivel={3} icone={icone} titulo={<>{titulo} <span className="font-normal tabular-nums text-muted-foreground">({itens.length})</span></>}>
      {itens.length ? <ul className="divide-y">{itens.map(cartao)}</ul> : <p className="px-4 py-3 text-sm text-muted-foreground">{vazio}</p>}
    </Bloco>
  );
  const campoClasse = 'flex flex-col gap-1.5 text-xs font-medium';
  const listas = (
    <>
      {lista('Ativas', grupos.ativa, 'Nenhuma instrução ativa.', CircleCheck)}
      {lista('Programadas', grupos.programada, 'Nenhuma instrução programada.', CalendarClock)}
    </>
  );

  return (
    <section aria-labelledby="instrucoes-operacionais-titulo" className="min-w-0">
      <div className="mb-4">
        <h2 id="instrucoes-operacionais-titulo" className="section-title">Avisos e instruções operacionais</h2>
        <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
          Avisos com prazo para a Anne e as automações (ex.: “Não agendar consultas para as próximas 2 horas”). Valem na hora, sem republicar,
          e expiram sozinhos. Nunca liberam o que as regras de segurança, de agenda ou da OAB proíbem; consultas já marcadas nunca são canceladas ou
          alteradas por uma instrução. Horários em horário de Brasília.
        </p>
      </div>
      {isLoading ? <p className="flex items-center gap-2 text-xs text-muted-foreground"><Loader2 aria-hidden className="size-4 animate-spin" />Carregando instruções…</p> : error ? (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg border border-destructive-border bg-destructive-soft px-3 py-2 text-xs text-destructive-soft-foreground">
          <span className="flex items-center gap-2"><AlertTriangle aria-hidden className="size-4 shrink-0" />Instruções indisponíveis.</span>
          <Button size="sm" variant="outline" disabled={isFetching} onClick={() => void recarregar()}><RefreshCw className={isFetching ? 'animate-spin' : ''} />Tentar novamente</Button>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Editor + lista: em telas largas o editor fica à esquerda e as vigentes à direita; abaixo disso, um embaixo do outro. */}
          <div className={cn('grid items-start gap-4', podeEditar && 'xl:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]')}>
          {podeEditar ? (
            <div ref={editorRef} className="min-w-0 scroll-mt-28">
              <Bloco
                nivel={3}
                icone={emEdicao ? Pencil : Plus}
                titulo={
                  <label htmlFor="nova-instrucao-operacional" className="min-w-0 break-words">
                    {emEdicao ? <>Editando: {emEdicao.titulo} <span className="font-normal text-muted-foreground">(versão {emEdicao.versao})</span></> : 'Nova instrução'}
                  </label>
                }
                acoes={<span className={cn('text-2xs tabular-nums', texto.length > LIMITE_TEXTO ? 'font-medium text-destructive' : 'text-muted-foreground')}>{texto.length}/{LIMITE_TEXTO}</span>}
              >
              <div className="space-y-3 p-4">
              <Textarea id="nova-instrucao-operacional" ref={campoRef} value={texto} onChange={e => { setTexto(e.target.value); setPrevia(undefined); setConfirmado(false); }} placeholder="Escreva a instrução como falaria com a Anne. Ex.: Não agendar consultas amanhã das 14h às 17h." className="min-h-28" />
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <Button disabled={busy || !texto.trim()} onClick={() => void verPrevia(false)}>{busy ? <Loader2 className="animate-spin" /> : editandoId ? <RefreshCw /> : <Plus />}{editandoId ? 'Reinterpretar' : 'Adicionar instrução'}</Button>
                {editandoId && <Button variant="ghost" disabled={busy} onClick={() => { setEditandoId(undefined); setTexto(''); setPrevia(undefined); setAjustes(undefined); }}>Cancelar edição</Button>}
                <p className="min-w-0 flex-1 basis-48 text-xs text-muted-foreground">Nada muda para a Anne até você conferir a interpretação e ativar.</p>
              </div>
              </div>
              {previa && ajustes && (
                <div role="region" aria-label="Interpretação da Anne" className="entrada-suave border-t text-sm">
                  <div className="space-y-4 p-4">
                  <div className="space-y-2">
                    <h4 className="text-sm font-semibold">Como a Anne entendeu</h4>
                    <div className="rounded-lg border border-info-border bg-info-soft px-3 py-2.5 text-info-soft-foreground">
                      {previa.final ? <p>{previa.final.interpretacao}</p> : previa.interpretacao && <p>{previa.interpretacao.resumo}</p>}
                      {previa.interpretacao?.afeta.length ? <ul className="mt-2 list-disc space-y-0.5 pl-5 text-xs">{previa.interpretacao.afeta.map(a => <li key={a}>{a}</li>)}</ul> : null}
                    </div>
                    {previa.erros.length > 0 && (
                      <ul role="alert" className="space-y-1 rounded-lg border border-destructive-border bg-destructive-soft px-3 py-2 text-xs font-medium text-destructive-soft-foreground">
                        {previa.erros.map(e => <li key={e} className="flex gap-1.5"><AlertTriangle aria-hidden className="mt-px size-3.5 shrink-0" />{e}</li>)}
                      </ul>
                    )}
                    {previa.avisos.length > 0 && <ul className="list-disc space-y-0.5 pl-5 text-xs text-muted-foreground">{previa.avisos.map(a => <li key={a}>{a}</li>)}</ul>}
                    {previa.consultas.length > 0 && (
                      <div className="rounded-lg border border-pending-border bg-pending px-3 py-2 text-xs text-pending-foreground">
                        <p className="font-medium">Consultas já marcadas nesse período ({previa.consultas.length}) — serão sinalizadas à equipe; nada é cancelado ou alterado:</p>
                        <ul className="mt-1 list-disc pl-5">{previa.consultas.map(c => <li key={`${c.conversaId}${c.inicio}`}>{c.nome} · {c.quando}</li>)}</ul>
                      </div>
                    )}
                  </div>
                  <fieldset className="min-w-0 border-t pt-4">
                    <legend className="float-left mb-3 w-full text-sm font-semibold">Ajustes</legend>
                    {/* clear-both: a grade abre contexto de bloco próprio e, sem ele, ia para o lado da legenda flutuante (largura 0). */}
                    <div className="clear-both grid gap-3 sm:grid-cols-2">
                      <label className={campoClasse}>Título<Input value={ajustes.titulo} onChange={e => set({ titulo: e.target.value })} /></label>
                      <label className={campoClasse}>Categoria
                        <select className={campoSelect} value={ajustes.categoria} onChange={e => set({ categoria: e.target.value })}>
                          {Object.entries(CATEGORIAS_INSTRUCAO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                        </select>
                      </label>
                      <label className={campoClasse}>Prioridade
                        <select className={campoSelect} value={ajustes.prioridade} onChange={e => set({ prioridade: e.target.value as PrioridadeInstrucao })}>
                          {Object.entries(ROTULO_PRIORIDADE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                        </select>
                      </label>
                      <label className={campoClasse}>Tipo
                        <select className={campoSelect} value={ajustes.tipo} onChange={e => set({ tipo: e.target.value as Ajustes['tipo'] })}>
                          <option value="temporaria">Temporária</option><option value="permanente">Permanente</option>
                        </select>
                      </label>
                      <label className={campoClasse}>Início da validade<Input type="datetime-local" value={ajustes.inicio} onChange={e => set({ inicio: e.target.value })} /></label>
                      {/* Campo e caixa em rótulos separados: clicar em "Sem término" marca a caixa (antes focava o campo de data). */}
                      <div className={campoClasse}>
                        <label htmlFor="instrucao-termino">Término da validade</label>
                        <Input id="instrucao-termino" type="datetime-local" value={ajustes.fim} disabled={ajustes.semFim || ajustes.tipo === 'permanente'} onChange={e => set({ fim: e.target.value })} />
                        <label className="mt-0.5 flex min-h-6 cursor-pointer items-center gap-2 font-normal"><input type="checkbox" className={caixaMarcar} checked={ajustes.semFim || ajustes.tipo === 'permanente'} disabled={ajustes.tipo === 'permanente'} onChange={e => set({ semFim: e.target.checked })} /> Sem término (até ser desativada)</label>
                      </div>
                      <label className="flex cursor-pointer items-start gap-2 text-xs sm:col-span-2"><input type="checkbox" className={`mt-px ${caixaMarcar}`} checked={ajustes.somenteOrientacao} onChange={e => set({ somenteOrientacao: e.target.checked })} /> Tratar só como orientação para a Anne (sem bloqueio automático) — use quando a leitura automática não corresponder à intenção</label>
                      {ajustes.temBloqueio && !ajustes.somenteOrientacao && <>
                        <label className={campoClasse}>Bloquear horários a partir de<Input type="datetime-local" value={ajustes.bloqueioInicio} onChange={e => set({ bloqueioInicio: e.target.value })} /></label>
                        <label className={campoClasse}>Bloquear horários até<Input type="datetime-local" value={ajustes.bloqueioFim} onChange={e => set({ bloqueioFim: e.target.value })} /></label>
                      </>}
                    </div>
                  </fieldset>
                  </div>
                  {/* Rodapé da prévia: conferir e ativar, no fim do bloco. */}
                  <div className="flex flex-col items-start gap-3 border-t bg-surface-subtle px-4 py-3 md:flex-row md:flex-wrap md:items-center">
                    <Button size="sm" variant="outline" disabled={busy} onClick={() => void verPrevia(true)}><RefreshCw className={busy ? 'animate-spin' : ''} />Atualizar prévia com os ajustes</Button>
                    <label className="flex min-h-8 cursor-pointer items-center gap-2 text-xs md:ml-auto"><input type="checkbox" className={caixaMarcar} checked={confirmado} disabled={!previa.ok} onChange={e => setConfirmado(e.target.checked)} /> Confirmo a interpretação, a validade e as funções afetadas</label>
                    <Button size="sm" disabled={busy || !previa.ok || !confirmado} onClick={() => void ativar()}><CheckCircle2 />{editandoId ? 'Salvar alteração' : 'Ativar instrução'}</Button>
                    {!previa.ok && <p className="w-full text-xs text-muted-foreground">Ajuste o texto ou os campos e clique em “Atualizar prévia”: a instrução só é ativada sem pendências.</p>}
                  </div>
                </div>
              )}
              </Bloco>
            </div>
          ) : <p className="flex items-start gap-2 rounded-lg border bg-surface-subtle px-3 py-2 text-xs text-muted-foreground"><LockKeyhole aria-hidden className="mt-px size-3.5 shrink-0" />Somente advogada sênior ou admin cria, edita ou desativa instruções. Você pode acompanhar as vigentes abaixo.</p>}
          {/* Vigentes: lado a lado de 1024 a 1279px; na coluna da direita a partir de 1280px (com o editor). */}
          <div className={cn('grid min-w-0 items-start gap-4 lg:grid-cols-2', podeEditar && 'xl:grid-cols-1')}>{listas}</div>
          </div>
          {/* Histórico recolhido por padrão (a um clique), com a contagem no resumo. */}
          <SecaoRecolhivel
            titulo="Expiradas e desativadas (histórico)"
            nivel={3}
            resumo={encerradas.length ? (encerradas.length > historico.length ? `${historico.length} mais recentes de ${encerradas.length}` : `${encerradas.length} ${encerradas.length === 1 ? 'registro' : 'registros'}`) : 'Nenhuma instrução encerrada.'}
          >
            {historico.length ? <ul className="-mx-4 -mb-4 -mt-3 divide-y">{historico.map(cartao)}</ul> : <p className="text-xs text-muted-foreground">Nenhuma instrução encerrada.</p>}
          </SecaoRecolhivel>
        </div>
      )}
    </section>
  );
}
