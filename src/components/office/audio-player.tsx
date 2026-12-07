import { useEffect, useRef, useState } from 'react';
import { AlertCircle, Loader2, Pause, Play } from 'lucide-react';
import { cn } from '@/lib/utils';
import { duracaoAudio } from '@/lib/atendimento/audio';

/** Endereço do áudio: fixo (prévia da gravação) ou pedido ao servidor na hora de tocar (URL assinada curta). */
export type FonteAudio = string | (() => Promise<string>);

const VELOCIDADES = [1, 1.5, 2] as const;
const numeroBR = new Intl.NumberFormat('pt-BR');
const rotuloVelocidade = (v: number) => `${numeroBR.format(v)}×`;
/**
 * Recusa do navegador em tocar sem clique recente (Safari, ou URL que demorou) ou toque interrompido por uma pausa:
 * não é falha do arquivo; o áudio fica pausado e o próximo clique toca.
 */
const recusaDoNavegador = (e: unknown) => e instanceof DOMException && (e.name === 'NotAllowedError' || e.name === 'AbortError');

/**
 * Player das mensagens de voz do Atendimento (07/12/2026): tocar e pausar, barra de progresso (clique, arraste ou
 * setas do teclado), tempo e velocidade. A URL só é pedida ao tocar, para conversas longas não baixarem todos os
 * áudios; se ela expirar no meio, é pedida de novo e o áudio continua do mesmo ponto.
 */
export function PlayerAudio({ fonte, duracao, rotulo, className }: { fonte: FonteAudio | undefined; duracao?: number | undefined; rotulo: string; className?: string }) {
  const audio = useRef<HTMLAudioElement>(null);
  const [url, setUrl] = useState<string>();
  const [estado, setEstado] = useState<'parado' | 'carregando' | 'tocando' | 'pausado' | 'erro'>('parado');
  const [tempo, setTempo] = useState(0);
  const [total, setTotal] = useState<number | undefined>(duracao);
  const [velocidade, setVelocidade] = useState<(typeof VELOCIDADES)[number]>(1);
  const querTocar = useRef(false);
  const retomarEm = useRef<number | null>(null);
  const renovou = useRef(false);

  useEffect(() => { if (duracao !== undefined) setTotal(t => t ?? duracao); }, [duracao]);
  // Nova fonte (ex.: gravação refeita): volta ao início.
  useEffect(() => { setUrl(undefined); setEstado('parado'); setTempo(0); renovou.current = false; }, [fonte]);

  const pedirUrl = async (retomar?: number) => {
    if (!fonte) return;
    setEstado('carregando');
    try {
      const u = typeof fonte === 'string' ? fonte : await fonte();
      retomarEm.current = retomar ?? null;
      querTocar.current = true;
      setUrl(u);
    } catch {
      setEstado('erro');
    }
  };

  useEffect(() => {
    const el = audio.current;
    if (!el || !url || !querTocar.current) return;
    querTocar.current = false;
    el.playbackRate = velocidade;
    // Arquivo ruim ou URL vencida chegam pelo onError (que renova a URL uma vez); aqui só sai do "carregando".
    el.play().catch(() => setEstado(e => (e === 'carregando' ? 'pausado' : e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url]);

  const alternar = () => {
    const el = audio.current;
    if (!fonte || estado === 'carregando') return;
    if (!url || estado === 'erro') { renovou.current = false; void pedirUrl(); return; }
    if (el && !el.paused) el.pause();
    else el?.play().catch((err: unknown) => setEstado(recusaDoNavegador(err) ? 'pausado' : 'erro'));
  };

  const mudarVelocidade = () => {
    const proxima = VELOCIDADES[(VELOCIDADES.indexOf(velocidade) + 1) % VELOCIDADES.length]!;
    setVelocidade(proxima);
    if (audio.current) audio.current.playbackRate = proxima;
  };

  const buscar = (s: number) => {
    const el = audio.current;
    setTempo(s);
    if (el && url) el.currentTime = s;
  };

  const duracaoConhecida = total !== undefined && Number.isFinite(total) && total > 0;
  const progresso = duracaoConhecida ? Math.min(100, (tempo / total) * 100) : 0;
  const mostrado = estado === 'tocando' || estado === 'pausado' || tempo > 0 ? duracaoAudio(tempo) : duracaoAudio(total);
  const titulo = !fonte ? 'Áudio não guardado; ouça no celular do escritório' : estado === 'erro' ? 'Não foi possível tocar o áudio. Clique para tentar de novo.' : estado === 'carregando' ? 'Carregando áudio…' : estado === 'tocando' ? 'Pausar' : 'Ouvir';

  return (
    <div className={cn('flex min-w-0 items-center gap-2 py-0.5', className)} role="group" aria-label={rotulo}>
      <button type="button" onClick={alternar} disabled={!fonte || estado === 'carregando'} aria-label={titulo} title={titulo}
        className={cn('flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full transition-colors duration-[var(--motion-quick)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default',
          estado === 'erro' ? 'bg-destructive-soft text-destructive' : 'bg-primary text-primary-foreground enabled:hover:bg-primary-hover disabled:opacity-50')}>
        {estado === 'carregando' ? <Loader2 className="size-4 animate-spin" /> : estado === 'erro' ? <AlertCircle className="size-4" /> : estado === 'tocando' ? <Pause className="size-4 fill-current" /> : <Play className="size-4 translate-x-px fill-current" />}
      </button>
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <input type="range" className="audio-faixa w-full" aria-label="Posição do áudio" min={0} max={duracaoConhecida ? total : 0} step={0.1} value={duracaoConhecida ? Math.min(tempo, total) : 0}
          aria-valuetext={`${duracaoAudio(tempo) || '0:00'} de ${duracaoAudio(total) || 'duração desconhecida'}`}
          disabled={!url || !duracaoConhecida} onChange={e => buscar(Number(e.target.value))}
          style={{ '--progresso': `${progresso}%` } as React.CSSProperties} />
        <span className="flex items-center justify-between gap-2 text-2xs leading-4 text-[var(--zap-meta)]">
          <span className="tabular-nums">{estado === 'erro' ? 'Não foi possível tocar' : !fonte ? 'Áudio não guardado' : mostrado || '—'}</span>
          {url && estado !== 'erro' && <button type="button" onClick={mudarVelocidade} aria-label={`Velocidade ${rotuloVelocidade(velocidade)}; clique para mudar`} className="cursor-pointer rounded-sm px-1 font-semibold tabular-nums hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{rotuloVelocidade(velocidade)}</button>}
        </span>
      </span>
      {url && <audio ref={audio} src={url} preload="auto" className="hidden"
        onLoadedMetadata={e => { const d = e.currentTarget.duration; if (Number.isFinite(d) && d > 0) setTotal(d); if (retomarEm.current !== null) { e.currentTarget.currentTime = retomarEm.current; retomarEm.current = null; } }}
        onDurationChange={e => { const d = e.currentTarget.duration; if (Number.isFinite(d) && d > 0) setTotal(d); }}
        onTimeUpdate={e => setTempo(e.currentTarget.currentTime)}
        onPlay={() => setEstado('tocando')}
        onPause={e => { if (!e.currentTarget.ended) setEstado('pausado'); }}
        onEnded={e => { setEstado('parado'); setTempo(0); e.currentTarget.currentTime = 0; }}
        onError={e => {
          // URL assinada vencida no meio da escuta: pede outra uma vez e continua do mesmo ponto.
          if (typeof fonte === 'function' && !renovou.current) { renovou.current = true; void pedirUrl(e.currentTarget.currentTime || tempo); return; }
          setEstado('erro');
        }} />}
    </div>
  );
}
