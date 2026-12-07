import { useEffect, useRef, useState } from 'react';
import { Loader2, Mic, RotateCcw, Send, Square, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { confirmar } from '@/components/confirmar';
import { cn } from '@/lib/utils';
import { GRAVACAO_MAX_SEGUNDOS, GRAVACAO_MIN_SEGUNDOS, duracaoAudio, formatoGravacao } from '@/lib/atendimento/audio';
import { lerOggOpus, webmParaOgg } from '@/lib/atendimento/ogg-opus';
import { PlayerAudio } from './audio-player';

export interface AudioGravado { bytes: Uint8Array; duracaoSeg: number }

type Fase =
  | { fase: 'ocioso' }
  | { fase: 'pedindo' }
  | { fase: 'gravando' }
  | { fase: 'preparando' }
  | { fase: 'pronto' | 'enviando'; url: string; audio: AudioGravado };

const BARRAS = 28;

/** Mensagem clara para cada recusa do microfone (o navegador dá só o nome do erro). */
function motivoMicrofone(e: unknown): string {
  const nome = (e as { name?: string } | undefined)?.name;
  if (nome === 'NotAllowedError' || nome === 'SecurityError') return 'O navegador não liberou o microfone. Clique no cadeado da barra de endereço, permita o microfone para este site e tente de novo.';
  if (nome === 'NotFoundError' || nome === 'OverconstrainedError') return 'Nenhum microfone encontrado. Conecte um microfone e tente de novo.';
  if (nome === 'NotReadableError') return 'O microfone está em uso por outro programa. Feche o outro programa e tente de novo.';
  return 'Não foi possível usar o microfone. Tente de novo.';
}

/**
 * Gravação de mensagem de voz no campo de resposta do Atendimento (07/12/2026). Grava no navegador (MediaRecorder, sem
 * dependência), mostra tempo e nível do microfone, deixa ouvir, regravar ou descartar e pede confirmação antes de
 * enviar. O Chrome grava Opus em WebM: antes do envio o envelope vira OGG (o WhatsApp só aceita nota de voz em Opus),
 * sem recodificar. Quem envia é o servidor (`aoEnviar`), pelas mesmas regras das mensagens da equipe.
 * `onAtivo` avisa a tela para esconder o campo de texto enquanto a gravação ou a prévia estão abertas.
 */
export function GravadorAudio({ nomeCliente, canalReal, desabilitado, aoEnviar, onAtivo }: {
  nomeCliente: string;
  canalReal: boolean;
  desabilitado?: boolean;
  /** Guarda e envia; true fecha o gravador (a mensagem já está na conversa, enviada ou com a falha registrada). */
  aoEnviar: (audio: AudioGravado) => Promise<boolean>;
  onAtivo?: (ativo: boolean) => void;
}) {
  const [estado, setEstado] = useState<Fase>({ fase: 'ocioso' });
  const [segundos, setSegundos] = useState(0);
  const [niveis, setNiveis] = useState<number[]>(() => new Array(BARRAS).fill(0));
  const r = useRef<{ stream?: MediaStream | undefined; gravador?: MediaRecorder | undefined; partes: Blob[]; contexto?: AudioContext | undefined; quadro?: number | undefined; relogio?: number | undefined; inicio: number; descartar: boolean; formato?: string | undefined }>({ partes: [], inicio: 0, descartar: false });
  const urlAtual = useRef<string | undefined>(undefined);
  const ativo = estado.fase !== 'ocioso';

  useEffect(() => { onAtivo?.(ativo); }, [ativo, onAtivo]);

  const liberarMicrofone = () => {
    const x = r.current;
    if (x.quadro) cancelAnimationFrame(x.quadro);
    if (x.relogio) clearInterval(x.relogio);
    x.stream?.getTracks().forEach(t => t.stop());
    void x.contexto?.close().catch(() => undefined);
    x.quadro = undefined; x.relogio = undefined; x.stream = undefined; x.contexto = undefined;
  };
  const limparPrevia = () => { if (urlAtual.current) URL.revokeObjectURL(urlAtual.current); urlAtual.current = undefined; };

  // Sair da conversa ou da tela no meio: para tudo e não guarda nada.
  useEffect(() => () => {
    r.current.descartar = true;
    if (r.current.gravador?.state === 'recording') r.current.gravador.stop();
    liberarMicrofone();
    limparPrevia();
  }, []);

  const preparar = async () => {
    const x = r.current;
    liberarMicrofone();
    if (x.descartar) { x.partes = []; setEstado({ fase: 'ocioso' }); return; }
    setEstado({ fase: 'preparando' });
    try {
      const bruto = new Uint8Array(await new Blob(x.partes, { type: x.formato ?? 'audio/webm' }).arrayBuffer());
      x.partes = [];
      // Microfone que não entregou som nenhum (desligado, ocupado por outro programa ou bloqueado pelo sistema).
      if (!bruto.length) { toast.error('Nada foi gravado. Confira se o microfone está ligado e grave de novo.'); setEstado({ fase: 'ocioso' }); return; }
      let audio: AudioGravado | undefined;
      if (x.formato?.startsWith('audio/ogg')) {
        const lido = lerOggOpus(bruto);
        if (lido.ok) audio = { bytes: bruto, duracaoSeg: lido.duracaoSeg };
      } else {
        const convertido = webmParaOgg(bruto);
        if (convertido.ok) audio = { bytes: convertido.bytes, duracaoSeg: convertido.duracaoSeg };
      }
      if (!audio) { toast.error('Não foi possível preparar o áudio para o WhatsApp. Grave de novo.'); setEstado({ fase: 'ocioso' }); return; }
      if (audio.duracaoSeg < GRAVACAO_MIN_SEGUNDOS) { toast.warning('Áudio curto demais. Grave pelo menos 1 segundo.'); setEstado({ fase: 'ocioso' }); return; }
      limparPrevia();
      const url = URL.createObjectURL(new Blob([audio.bytes as BlobPart], { type: 'audio/ogg' }));
      urlAtual.current = url;
      setEstado({ fase: 'pronto', url, audio });
    } catch {
      toast.error('Não foi possível preparar o áudio. Grave de novo.');
      setEstado({ fase: 'ocioso' });
    }
  };

  const iniciar = async () => {
    if (desabilitado || (estado.fase !== 'ocioso' && estado.fase !== 'pronto')) return;
    if (typeof window === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      toast.error('Este navegador não grava áudio. Use o Chrome, o Edge ou o Firefox atualizados.');
      return;
    }
    const formato = formatoGravacao(t => MediaRecorder.isTypeSupported(t));
    if (!formato) {
      toast.error('Este navegador grava num formato que o WhatsApp não aceita como mensagem de voz. Use o Chrome, o Edge ou o Firefox.');
      return;
    }
    limparPrevia();
    setEstado({ fase: 'pedindo' });
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
    } catch (e) {
      toast.error(motivoMicrofone(e));
      setEstado({ fase: 'ocioso' });
      return;
    }
    const x = r.current;
    x.stream = stream; x.partes = []; x.descartar = false; x.formato = formato;
    try {
      const gravador = new MediaRecorder(stream, { mimeType: formato, audioBitsPerSecond: 32000 });
      x.gravador = gravador;
      gravador.ondataavailable = e => { if (e.data.size) x.partes.push(e.data); };
      gravador.onstop = () => { void preparar(); };
      gravador.start(250);
    } catch {
      liberarMicrofone();
      toast.error('Não foi possível começar a gravação. Tente de novo.');
      setEstado({ fase: 'ocioso' });
      return;
    }
    x.inicio = performance.now();
    setSegundos(0);
    setNiveis(new Array(BARRAS).fill(0));
    setEstado({ fase: 'gravando' });
    // Tempo e limite de 10 minutos.
    x.relogio = window.setInterval(() => {
      const s = (performance.now() - x.inicio) / 1000;
      setSegundos(s);
      if (s >= GRAVACAO_MAX_SEGUNDOS && x.gravador?.state === 'recording') { toast.info(`Gravação encerrada no limite de ${duracaoAudio(GRAVACAO_MAX_SEGUNDOS)}.`); x.gravador.stop(); }
    }, 200);
    // Nível real do microfone (volume RMS), mostrado como barras que andam da direita para a esquerda.
    try {
      const contexto = new AudioContext();
      x.contexto = contexto;
      const analisador = contexto.createAnalyser();
      analisador.fftSize = 1024;
      contexto.createMediaStreamSource(stream).connect(analisador);
      const amostras = new Uint8Array(analisador.fftSize);
      let ultimo = 0;
      const medir = (agora: number) => {
        if (agora - ultimo > 90) {
          ultimo = agora;
          analisador.getByteTimeDomainData(amostras);
          let soma = 0;
          for (const v of amostras) { const d = (v - 128) / 128; soma += d * d; }
          const nivel = Math.min(1, Math.sqrt(soma / amostras.length) * 3.2);
          setNiveis(n => [...n.slice(1), nivel]);
        }
        x.quadro = requestAnimationFrame(medir);
      };
      x.quadro = requestAnimationFrame(medir);
    } catch { /* sem medidor: a gravação continua */ }
  };

  const parar = () => { if (r.current.gravador?.state === 'recording') r.current.gravador.stop(); };
  /** Gravação de 10 s ou mais só sai depois de confirmar: não há como recuperar o áudio descartado. */
  const confirmarDescarte = async (): Promise<boolean> => {
    const seg = estado.fase === 'pronto' ? estado.audio.duracaoSeg : (performance.now() - r.current.inicio) / 1000;
    if (estado.fase === 'pedindo' || seg < 10) return true;
    return confirmar({ titulo: 'Descartar o áudio?', descricao: `A gravação de ${duracaoAudio(seg)} será apagada e não poderá ser recuperada.`, confirmar: 'Descartar', perigo: true });
  };
  const descartar = async () => {
    if (!(await confirmarDescarte())) return;
    if (estado.fase === 'gravando' || estado.fase === 'pedindo') { r.current.descartar = true; if (r.current.gravador?.state === 'recording') r.current.gravador.stop(); else { liberarMicrofone(); setEstado({ fase: 'ocioso' }); } return; }
    limparPrevia();
    setEstado({ fase: 'ocioso' });
  };
  const regravar = async () => { if (!(await confirmarDescarte())) return; limparPrevia(); setEstado({ fase: 'ocioso' }); void iniciar(); };
  const enviar = async () => {
    if (estado.fase !== 'pronto') return;
    const atual = estado;
    const dur = duracaoAudio(atual.audio.duracaoSeg);
    const ok = await confirmar({
      titulo: 'Enviar o áudio ao cliente?',
      descricao: canalReal
        ? `Mensagem de voz de ${dur} para ${nomeCliente}, pelo WhatsApp do escritório. Ao enviar, a Anne fica pausada nesta conversa, como em qualquer envio da equipe.`
        : `O WhatsApp está desligado: o áudio de ${dur} fica registrado na conversa como simulado e nada sai do sistema.`,
      confirmar: 'Enviar áudio',
    });
    if (!ok) return;
    setEstado({ ...atual, fase: 'enviando' });
    let fechar = false;
    try { fechar = await aoEnviar(atual.audio); } catch { fechar = false; }
    if (fechar) { limparPrevia(); setEstado({ fase: 'ocioso' }); }
    else setEstado({ ...atual, fase: 'pronto' });
  };

  if (!ativo) {
    return <Button type="button" size="icon" variant="ghost" className="mb-0.5 size-9 shrink-0 text-muted-foreground hover:text-foreground pointer-coarse:size-10" aria-label="Gravar mensagem de voz" title="Gravar mensagem de voz" disabled={desabilitado} onClick={() => void iniciar()}><Mic /></Button>;
  }

  const gravando = estado.fase === 'gravando' || estado.fase === 'pedindo';
  return (
    <div className="entrada-suave flex min-h-10 min-w-0 flex-1 items-center gap-1.5" role="group" aria-label={gravando ? 'Gravação de mensagem de voz' : 'Prévia da mensagem de voz'}>
      <Button type="button" size="icon" variant="ghost" className="size-9 shrink-0 text-muted-foreground hover:bg-destructive-soft hover:text-destructive" aria-label={gravando ? 'Descartar gravação' : 'Descartar áudio'} title={gravando ? 'Descartar gravação' : 'Descartar áudio'} disabled={estado.fase === 'enviando' || estado.fase === 'preparando'} onClick={() => void descartar()}><Trash2 /></Button>
      {gravando || estado.fase === 'preparando' ? (
        <>
          <span className="flex shrink-0 items-center gap-2 rounded-md px-1 text-sm font-medium tabular-nums text-foreground" aria-live="polite">
            <span aria-hidden="true" className={cn('size-2.5 rounded-full bg-destructive', estado.fase === 'gravando' && 'gravacao-ponto')} />
            <span className="sr-only">{estado.fase === 'pedindo' ? 'Aguardando o microfone' : estado.fase === 'preparando' ? 'Preparando o áudio' : 'Gravando'}</span>
            <span aria-hidden="true">{duracaoAudio(segundos) || '0:00'}</span>
          </span>
          <span aria-hidden="true" className="flex h-8 min-w-0 flex-1 items-center justify-end gap-[3px] overflow-hidden rounded-md bg-surface-subtle px-2">
            {niveis.map((n, i) => <span key={i} className="gravacao-barra h-6 w-[3px] shrink-0 rounded-full bg-primary" style={{ transform: `scaleY(${Math.max(3, Math.round(n * 24)) / 24})`, opacity: 0.35 + n * 0.65 }} />)}
          </span>
          <span className="hidden shrink-0 text-2xs text-muted-foreground sm:inline">{estado.fase === 'pedindo' ? 'Permita o microfone…' : estado.fase === 'preparando' ? 'Preparando…' : `até ${duracaoAudio(GRAVACAO_MAX_SEGUNDOS)}`}</span>
          <Button type="button" size="icon" className="size-10 shrink-0 rounded-full" aria-label="Parar gravação" title="Parar e ouvir antes de enviar" disabled={estado.fase !== 'gravando'} onClick={parar}>{estado.fase === 'preparando' ? <Loader2 className="animate-spin" /> : <Square className="fill-current" />}</Button>
        </>
      ) : (estado.fase === 'pronto' || estado.fase === 'enviando') && (
        <>
          <PlayerAudio fonte={estado.url} duracao={estado.audio.duracaoSeg} rotulo={`Prévia da mensagem de voz de ${duracaoAudio(estado.audio.duracaoSeg)}`} className="min-w-0 flex-1 rounded-lg bg-surface-subtle px-2 py-1" />
          <Button type="button" size="icon" variant="ghost" className="size-9 shrink-0 text-muted-foreground hover:text-foreground" aria-label="Regravar" title="Apagar esta prévia e gravar de novo" disabled={estado.fase === 'enviando'} onClick={() => void regravar()}><RotateCcw /></Button>
          <Button type="button" size="icon" className="size-10 shrink-0" aria-label="Enviar áudio" title={canalReal ? 'Enviar ao cliente pelo WhatsApp' : 'WhatsApp desligado: fica simulado'} disabled={estado.fase === 'enviando'} onClick={() => void enviar()}>{estado.fase === 'enviando' ? <Loader2 className="animate-spin" /> : <Send />}</Button>
        </>
      )}
    </div>
  );
}
