import { useEffect, useRef } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { Loader2, Pause, PauseCircle, Play, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { confirmar } from '@/components/confirmar';
import { lerEstadoAnne, pausarAnneGeral, retomarAnneGeral } from '@/lib/atendimento/pausa-geral.functions';
import { duracaoPausa, type EstadoPausaGeral } from '@/lib/atendimento/pausa-geral';
import { cn } from '@/lib/utils';

/**
 * Botão geral da Anne (07/12/2026, pedido da Dra. Carolina: "bem grande e aparente"). Três lugares, um só estado (o do
 * servidor, relido a cada 30 s e ao voltar para a aba):
 * - cabeçalho de todas as telas: estado da Anne e o botão Pausar (ou Retomar);
 * - faixa abaixo do cabeçalho enquanto ela estiver pausada: desde quando, por quem e o botão Retomar;
 * - cartão grande no Painel, com o botão em 48px.
 * Pausar é imediato; retomar pede confirmação. Só advogada sênior ou administrador pausa e retoma; o resto da equipe vê
 * o estado. Nunca mostra um estado presumido: sem leitura, diz que o estado está indisponível.
 */

export const CHAVE_ESTADO_ANNE = ['anne-estado'] as const;

const fuso = 'America/Sao_Paulo';
/** "hoje" é comparado com o `agora` recebido (o mesmo de `detalhePausa`), nunca com o relógio da máquina. */
function quando(iso: string | null, agora: Date): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return '';
  const hoje = agora.toLocaleDateString('pt-BR', { timeZone: fuso }) === d.toLocaleDateString('pt-BR', { timeZone: fuso });
  const hora = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: fuso });
  return hoje ? `hoje às ${hora}` : `${d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', timeZone: fuso })} às ${hora}`;
}

/** "desde hoje às 14:32 · há 25 min · por Dra. Carolina" (só o que o servidor registrou). */
export function detalhePausa(e: Extract<EstadoPausaGeral, { estado: 'pausada' }>, agora = new Date()): string {
  const partes = [
    e.desde ? `desde ${quando(e.desde, agora)}` : '',
    e.desde ? `há ${duracaoPausa(e.desde, agora) ?? ''}`.trim() : '',
    e.porNome ? `por ${e.porNome}` : e.origem === null && e.desde ? 'pela chave do agente em Canal e Agente' : '',
  ];
  return partes.filter(p => p && p !== 'há').join(' · ');
}

export function useControleAnne() {
  const ler = useServerFn(lerEstadoAnne);
  const pausarFn = useServerFn(pausarAnneGeral);
  const retomarFn = useServerFn(retomarAnneGeral);
  const qc = useQueryClient();
  const q = useQuery({ queryKey: CHAVE_ESTADO_ANNE, queryFn: () => ler(), staleTime: 15000, refetchInterval: 30000, refetchOnWindowFocus: true, retry: 1 });
  const aplicar = (estado: EstadoPausaGeral) => {
    qc.setQueryData(CHAVE_ESTADO_ANNE, (antes: typeof q.data) => (antes ? { ...antes, estado } : antes));
    void qc.invalidateQueries({ queryKey: CHAVE_ESTADO_ANNE });
    void qc.invalidateQueries({ queryKey: ['canal-config'] });
  };
  const pausar = useMutation({
    mutationFn: () => pausarFn(),
    onSuccess: r => {
      aplicar(r.estado);
      if (!r.ok) { toast.error(r.motivo); return; }
      if (r.jaEstava) toast.info('A Anne já estava pausada.');
      else toast.success('Anne pausada em todas as conversas. Nada automático sai até alguém retomar, nem a confirmação 40 min antes nem o relatório do Fernando.');
      if (!r.auditoria) toast.warning('A pausa valeu, mas o registro na auditoria falhou. Avise o administrador.');
    },
    onError: e => toast.error((e as Error).message || 'Não foi possível pausar a Anne. Tente de novo.'),
  });
  const retomar = useMutation({
    mutationFn: () => retomarFn({ data: { confirmado: true } }),
    onSuccess: r => {
      aplicar(r.estado);
      if (!r.ok) { toast.error(r.motivo); return; }
      if (r.jaEstava) toast.info('A Anne já estava ativa.');
      else toast.success('Anne retomada. Ela volta a responder as mensagens novas.');
      if (!r.auditoria) toast.warning('A retomada valeu, mas o registro na auditoria falhou. Avise o administrador.');
    },
    onError: e => toast.error((e as Error).message || 'Não foi possível retomar a Anne. Ela continua pausada.'),
  });
  const pedirRetomar = async () => {
    const ok = await confirmar({
      titulo: 'Retomar a Anne em todas as conversas?',
      descricao: 'Ela volta a responder sozinha as mensagens novas dos clientes, e a confirmação 40 min antes e o relatório do Fernando voltam a sair. O que chegou durante a pausa, inclusive a confirmação barrada, continua com a equipe, com aviso na conversa. Antes de retomar, confira se o erro que levou à pausa foi resolvido.',
      confirmar: 'Retomar a Anne',
    });
    if (ok) retomar.mutate();
  };
  return {
    estado: q.data?.estado, podeControlar: q.data?.podeControlar ?? false, carregando: q.isPending, erro: q.isError && !q.data,
    recarregar: () => void q.refetch(), pausar: () => pausar.mutate(), pedirRetomar,
    pausando: pausar.isPending, retomando: retomar.isPending,
  };
}

const MOTIVO_SEM_PERMISSAO = 'Só advogada sênior ou administrador pausa e retoma a Anne.';

/** Estado e botão no cabeçalho (40px, a altura dos outros controles do cabeçalho). */
export function AnneCabecalho() {
  const a = useControleAnne();
  if (a.carregando) return <span aria-hidden className="skeleton-brilho h-10 w-28 shrink-0 rounded-[10px] sm:w-44" />;
  if (a.erro || !a.estado) {
    return (
      <Button variant="outline" className="h-10 shrink-0 rounded-[10px] px-3 text-sm" onClick={a.recarregar} title="Não foi possível ler o estado da Anne. Clique para tentar de novo.">
        <RefreshCw aria-hidden /><span className="hidden sm:inline">Estado da Anne indisponível</span><span className="sr-only sm:hidden">Estado da Anne indisponível. Tentar de novo.</span>
      </Button>
    );
  }
  const e = a.estado;
  if (e.estado === 'sem_whatsapp') {
    return (
      <span className="hidden h-10 shrink-0 items-center gap-2 rounded-[10px] border border-[var(--sx-line)] bg-card px-3 text-sm text-muted-foreground sm:inline-flex" title="Com o WhatsApp desligado, a Anne não responde ninguém.">
        <span aria-hidden className="size-2 rounded-full bg-graphite-400" />Anne sem WhatsApp
      </span>
    );
  }
  const pausada = e.estado === 'pausada';
  return (
    <div role="group" aria-label="Anne, secretária digital"
      className={cn('anne-controle inline-flex h-10 shrink-0 items-center gap-2 rounded-[10px] border pointer-coarse:h-11 sm:pl-3', a.podeControlar ? 'pl-1 pr-1' : 'pl-2.5 pr-3',
        pausada ? 'border-warning-300 bg-warning-50 text-warning-900' : 'border-success-border bg-success-soft text-success-soft-foreground')}>
      {/* Celular: o botão (vermelho Pausar ou Retomar) já diz o estado; o ponto e o rótulo voltam do sm/md em diante. */}
      <span aria-hidden className={cn('anne-ponto size-2.5 shrink-0 rounded-full', a.podeControlar && 'hidden sm:block', pausada ? 'bg-warning-600' : 'bg-success is-ativa')} />
      <span className={cn('text-sm font-semibold', a.podeControlar && 'hidden md:inline')} title={pausada ? detalhePausa(e) : undefined}>{pausada ? 'Anne pausada' : 'Anne ativa'}</span>
      {a.podeControlar && (pausada
        ? <Button size="sm" className="h-8 rounded-[8px] px-3 text-sm" disabled={a.retomando} onClick={() => void a.pedirRetomar()} aria-label="Retomar a Anne em todas as conversas">
            {a.retomando ? <Loader2 aria-hidden className="animate-spin" /> : <Play aria-hidden />}Retomar
          </Button>
        : <Button variant="destructive" size="sm" className="h-8 rounded-[8px] px-3 text-sm font-semibold" disabled={a.pausando} onClick={a.pausar} aria-label="Pausar a Anne em todas as conversas agora">
            {a.pausando ? <Loader2 aria-hidden className="animate-spin" /> : <Pause aria-hidden />}<span>Pausar<span className="hidden lg:inline"> a Anne</span></span>
          </Button>)}
      {!a.podeControlar && <span className="sr-only">{MOTIVO_SEM_PERMISSAO}</span>}
    </div>
  );
}

/**
 * Faixa abaixo do cabeçalho enquanto a Anne estiver pausada, em todas as telas. Publica a própria altura em
 * `--faixa-anne-h` para o Atendimento (altura fixa de tela) descontar e nada ganhar rolagem dupla.
 */
export function FaixaAnnePausada() {
  const a = useControleAnne();
  const ref = useRef<HTMLDivElement | null>(null);
  const pausada = a.estado?.estado === 'pausada';
  useEffect(() => {
    const raiz = document.documentElement;
    const el = ref.current;
    if (!pausada || !el) { raiz.style.removeProperty('--faixa-anne-h'); return; }
    const medir = () => raiz.style.setProperty('--faixa-anne-h', `${el.offsetHeight}px`);
    medir();
    const obs = new ResizeObserver(medir);
    obs.observe(el);
    return () => { obs.disconnect(); raiz.style.removeProperty('--faixa-anne-h'); };
  }, [pausada]);
  if (!pausada || a.estado?.estado !== 'pausada') return null;
  const detalhe = detalhePausa(a.estado);
  return (
    <div ref={ref} role="status" aria-live="polite" data-critico="" className="faixa-anne entrada-suave border-b border-warning-300 bg-warning-50 text-warning-900">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5 sm:px-6">
        <PauseCircle aria-hidden className="hidden size-6 shrink-0 text-warning-700 sm:block" />
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-semibold leading-snug">A Anne está pausada em todas as conversas</p>
          <p className="text-[13px] leading-snug text-warning-800">
            {detalhe && <span className="font-medium">{detalhe}. </span>}
            Nada automático sai, nem a confirmação 40 min antes nem o relatório do Fernando; quem escrever fica com a equipe, com aviso na conversa.
          </p>
        </div>
        {a.podeControlar
          ? <Button className="h-10 shrink-0 rounded-[10px] px-4 text-sm font-semibold max-sm:w-full" disabled={a.retomando} onClick={() => void a.pedirRetomar()}>
              {a.retomando ? <Loader2 aria-hidden className="animate-spin" /> : <Play aria-hidden />}Retomar a Anne
            </Button>
          : <p className="text-[13px] text-warning-800">{MOTIVO_SEM_PERMISSAO}</p>}
      </div>
    </div>
  );
}

/** Cartão do Painel: o estado em destaque e o botão grande (48px). */
export function CartaoAnne() {
  const a = useControleAnne();
  const e = a.estado;
  const pausada = e?.estado === 'pausada';
  const ativa = e?.estado === 'ativa';
  return (
    <section aria-labelledby="anne-cartao-titulo" data-enter
      className={cn('sx-panel anne-cartao flex flex-wrap items-center gap-x-6 gap-y-4 border-2',
        pausada ? 'border-warning-300 bg-warning-50' : ativa ? 'border-success-border' : 'border-[var(--sx-line)]')}>
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <span aria-hidden className={cn('mt-1.5 size-3 shrink-0 rounded-full', pausada ? 'bg-warning-600' : ativa ? 'anne-ponto is-ativa bg-success' : 'bg-graphite-400')} />
        <div className="min-w-0">
          <h2 id="anne-cartao-titulo" className="text-lg font-semibold leading-tight tracking-[-0.015em]">
            {a.carregando ? 'Anne · lendo o estado…' : a.erro || !e ? 'Estado da Anne indisponível' : pausada ? 'A Anne está pausada' : ativa ? 'A Anne está respondendo os clientes' : 'A Anne não responde: WhatsApp desligado'}
          </h2>
          <p className="mt-1 max-w-[68ch] text-sm text-[var(--sx-muted)]">
            {a.carregando
              ? 'Conferindo no servidor se ela está ativa ou pausada.'
              : a.erro || !e
              ? 'Não foi possível ler o estado agora. Tente de novo antes de concluir que ela está ativa ou pausada.'
              : pausada
                ? <>{detalhePausa(e) && <span className="font-medium text-warning-900">{detalhePausa(e)}. </span>}Nenhuma resposta automática sai. Quem escrever fica com a equipe, com aviso na conversa. A confirmação 40 min antes da consulta e o relatório do Fernando também param: cada confirmação barrada vira aviso na conversa, com o texto pronto para a equipe enviar.</>
                : ativa
                  ? 'Se ela errar e não houver ninguém para acompanhar, pause aqui: ela para na hora em todas as conversas, junto com a confirmação 40 min antes e o relatório do Fernando. A equipe continua enviando normalmente.'
                  : 'Ligue o WhatsApp em Canal e Agente, no Atendimento, para a Anne voltar a atender.'}
          </p>
          {!a.podeControlar && (pausada || ativa) && <p className="mt-1 text-xs text-[var(--sx-muted)]">{MOTIVO_SEM_PERMISSAO}</p>}
        </div>
      </div>
      {(a.erro || (!e && !a.carregando)) && <Button variant="outline" className="h-12 rounded-[10px] px-5 text-base" onClick={a.recarregar}><RefreshCw aria-hidden />Tentar de novo</Button>}
      {a.podeControlar && ativa && (
        <Button variant="destructive" className="h-12 rounded-[10px] px-6 text-base font-semibold max-sm:w-full [&_svg]:size-5" disabled={a.pausando} onClick={a.pausar}>
          {a.pausando ? <Loader2 aria-hidden className="animate-spin" /> : <Pause aria-hidden />}{a.pausando ? 'Pausando…' : 'Pausar a Anne agora'}
        </Button>
      )}
      {a.podeControlar && pausada && (
        <Button className="h-12 rounded-[10px] px-6 text-base font-semibold max-sm:w-full [&_svg]:size-5" disabled={a.retomando} onClick={() => void a.pedirRetomar()}>
          {a.retomando ? <Loader2 aria-hidden className="animate-spin" /> : <Play aria-hidden />}Retomar a Anne
        </Button>
      )}
    </section>
  );
}
