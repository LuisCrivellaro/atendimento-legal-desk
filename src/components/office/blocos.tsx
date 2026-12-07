// Padrões de bloco compartilhados pelas telas (refinamento de 01/12/2026, docs/DESIGN_SYSTEM.md "Padrões de bloco").
// Servem para mostrar a informação certa no momento certo sem tirar nada da tela: o que é secundário ou técnico fica
// recolhido a um clique, texto longo mostra uma prévia com "Ver texto completo" e o estado de cada serviço é dito com
// ícone + palavra (nunca só cor).
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  CircleDashed,
  CircleOff,
  FlaskConical,
  Loader2,
  PowerOff,
  RefreshCw,
  Unplug,
  XCircle,
} from 'lucide-react';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { cn } from '@/lib/utils';

/**
 * Seção recolhível: título de seção (15px) que abre e fecha o conteúdo, com um resumo de uma linha quando fechada.
 * Para informação técnica ou secundária que precisa continuar acessível (sincronização, endpoints, filtros
 * avançados). O conteúdo continua montado quando fechado só se `manterMontado` for verdadeiro (formulários com estado).
 */
export function SecaoRecolhivel({
  titulo,
  resumo,
  acoes,
  children,
  aberto,
  onAbertoChange,
  padraoAberto = false,
  manterMontado = false,
  superficie = true,
  nivel = 2,
  className,
}: {
  titulo: ReactNode;
  resumo?: ReactNode;
  acoes?: ReactNode;
  children: ReactNode;
  aberto?: boolean;
  onAbertoChange?: (aberto: boolean) => void;
  padraoAberto?: boolean;
  manterMontado?: boolean;
  superficie?: boolean;
  /** Nível do título para leitor de tela (padrão de acordeão: o botão fica dentro do cabeçalho). 0 = sem cabeçalho. */
  nivel?: 0 | 2 | 3 | 4;
  className?: string;
}) {
  const [interno, setInterno] = useState(padraoAberto);
  const estaAberto = aberto ?? interno;
  const mudar = (v: boolean) => {
    if (aberto === undefined) setInterno(v);
    onAbertoChange?.(v);
  };
  const Titulo = (nivel ? `h${nivel}` : 'div') as 'h2' | 'h3' | 'h4' | 'div';
  return (
    <Collapsible open={estaAberto} onOpenChange={mudar} className={cn(superficie && 'superficie', 'min-w-0', className)}>
      <div className={cn('flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1', superficie ? 'px-4 py-2' : 'py-1')}>
        {/* Largura mínima no título: quando título + ações não cabem, as ações descem para a linha de baixo em vez de
            cobrir o título (antes, em 390px, "Integrações preparadas" era cortado pelos botões). */}
        <Titulo className="m-0 flex min-w-[min(100%,14rem)] flex-1 text-base font-normal">
          <CollapsibleTrigger className="group/secao -mx-1 flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-md px-1 py-1 text-left pointer-coarse:min-h-11 outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <ChevronDown
              aria-hidden
              className="size-4 shrink-0 -rotate-90 text-muted-foreground transition-transform duration-[var(--motion-quick)] ease-[var(--ease-out)] group-data-[state=open]/secao:rotate-0"
            />
            <span className="section-title max-w-full shrink-0">{titulo}</span>
            {resumo && (
              // No celular o resumo quebra em até duas linhas (em 390px "Nenhuma instrução encerrada." virava "Nen…").
              <span className="min-w-0 text-xs text-muted-foreground max-sm:line-clamp-2 sm:truncate" title={typeof resumo === 'string' ? resumo : undefined}>
                {resumo}
              </span>
            )}
          </CollapsibleTrigger>
        </Titulo>
        {acoes && <div className="flex flex-wrap items-center gap-2">{acoes}</div>}
      </div>
      <CollapsibleContent
        {...(manterMontado ? { forceMount: true as const } : {})}
        className={cn(
          'overflow-hidden data-[state=closed]:animate-collapsible-up data-[state=open]:animate-collapsible-down',
          manterMontado && 'data-[state=closed]:hidden',
        )}
      >
        <div className={cn(superficie ? 'border-t px-4 pb-4 pt-3' : 'pt-2')}>{children}</div>
      </CollapsibleContent>
    </Collapsible>
  );
}

/**
 * Texto longo com prévia: mostra as primeiras `linhas` e um botão "Ver texto completo" só quando o texto passa disso.
 * O texto é sempre o original, inteiro no DOM (busca do navegador e leitor de tela encontram tudo); só a altura muda.
 * `previaCompacta`: na prévia fechada, linhas em branco seguidas viram uma quebra só (um "Vistos.\n\n" não gasta duas das
 * três linhas); todas as palavras continuam lá e, aberto, o texto aparece exatamente como veio.
 */
export function TextoExpansivel({
  texto,
  linhas = 3,
  className,
  rotuloAbrir = 'Ver texto completo',
  rotuloFechar = 'Mostrar menos',
  previaCompacta = false,
}: {
  texto: string;
  linhas?: number;
  className?: string;
  rotuloAbrir?: string;
  rotuloFechar?: string;
  previaCompacta?: boolean;
}) {
  const ref = useRef<HTMLParagraphElement>(null);
  const [aberto, setAberto] = useState(false);
  const [corta, setCorta] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const medir = () => {
      if (aberto) return;
      setCorta(el.scrollHeight - el.clientHeight > 2);
    };
    medir();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    return () => ro.disconnect();
  }, [texto, linhas, aberto]);
  return (
    <div className="min-w-0">
      <p
        ref={ref}
        className={cn('whitespace-pre-wrap break-words', className)}
        style={aberto ? undefined : { display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: linhas, overflow: 'hidden' }}
      >
        {!aberto && previaCompacta ? texto.trim().replace(/\n\s*\n+/g, '\n') : texto}
      </p>
      {(corta || aberto) && (
        <button
          type="button"
          aria-expanded={aberto}
          onClick={() => setAberto((v) => !v)}
          className="mt-1 inline-flex min-h-6 cursor-pointer items-center gap-1 rounded-sm text-xs font-medium text-primary pointer-coarse:min-h-10 underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {aberto ? rotuloFechar : rotuloAbrir}
          <ChevronDown aria-hidden className={cn('size-3.5 transition-transform duration-[var(--motion-quick)]', aberto && 'rotate-180')} />
        </button>
      )}
    </div>
  );
}

/**
 * Tempo decorrido de uma ação demorada (gerar minuta, auditoria com IA). Referência: "Lattice Loader" do React Bits
 * (https://reactbits.dev/micro/lattice-loader, sem dependências), só a parte útil: um cronômetro discreto ao lado do
 * indicador de carregamento, para a pessoa saber que a ação continua rodando. Não promete prazo.
 */
export function TempoDecorrido({ className }: { className?: string }) {
  const [inicio] = useState(() => Date.now());
  const [agora, setAgora] = useState(inicio);
  useEffect(() => {
    const t = setInterval(() => setAgora(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const s = Math.max(0, Math.floor((agora - inicio) / 1000));
  return <span className={cn('tabular-nums opacity-80', className)}>{s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s`}</span>;
}

/**
 * Requisitos de uma ação travada: o que já está cumprido e o que falta, com ícone + texto (nunca só cor). Só mostra;
 * quem trava a ação continua sendo a regra que já existe. Cada item precisa espelhar exatamente uma condição dessa regra.
 */
export type Requisito = { rotulo: ReactNode; ok: boolean; detalhe?: ReactNode };
export function ListaRequisitos({ itens, className, emLinha = false }: { itens: Requisito[]; className?: string; emLinha?: boolean }) {
  return (
    <ul className={cn(emLinha ? 'flex flex-wrap gap-x-4 gap-y-1' : 'space-y-1.5', 'text-xs', className)}>
      {itens.map((r, i) => (
        <li key={i} className="flex min-w-0 items-start gap-1.5">
          {r.ok ? (
            <CheckCircle2 aria-hidden className="mt-px size-3.5 shrink-0 text-success" />
          ) : (
            <CircleDashed aria-hidden className="mt-px size-3.5 shrink-0 text-warning-600" />
          )}
          <span className={cn('min-w-0', r.ok ? 'text-graphite-700' : 'font-medium text-foreground')}>
            {r.rotulo}
            <span className="sr-only">{r.ok ? ' (cumprido)' : ' (pendente)'}</span>
            {r.detalhe && <span className="font-normal text-muted-foreground"> · {r.detalhe}</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}

/**
 * Estado de um serviço ou integração, sempre com ícone + palavra. Usar só o estado real lido do sistema: nada de
 * "operacional" presumido. `rotulo` troca a palavra padrão quando a tela tem um texto mais preciso.
 */
export type EstadoServicoTipo =
  | 'operacional'
  | 'atencao'
  | 'falha'
  | 'desconectado'
  | 'sincronizando'
  | 'desativado'
  | 'simulado'
  | 'carregando'
  | 'nao-verificado';

const ESTADOS: Record<EstadoServicoTipo, { rotulo: string; icone: typeof CheckCircle2; classe: string; pilula: string; gira?: boolean }> = {
  operacional: { rotulo: 'Operacional', icone: CheckCircle2, classe: 'text-success-soft-foreground', pilula: 'border-success-border bg-success-soft' },
  atencao: { rotulo: 'Requer atenção', icone: AlertTriangle, classe: 'text-pending-foreground [&>svg]:text-warning-600', pilula: 'border-pending-border bg-pending' },
  falha: { rotulo: 'Com falha', icone: XCircle, classe: 'text-destructive-soft-foreground', pilula: 'border-destructive-border bg-destructive-soft' },
  desconectado: { rotulo: 'Desconectado', icone: Unplug, classe: 'text-graphite-700 [&>svg]:text-graphite-500', pilula: 'border-border bg-muted' },
  sincronizando: { rotulo: 'Sincronizando', icone: RefreshCw, classe: 'text-info-soft-foreground', pilula: 'border-info-border bg-info-soft', gira: true },
  desativado: { rotulo: 'Desativado', icone: PowerOff, classe: 'text-graphite-700 [&>svg]:text-graphite-500', pilula: 'border-border bg-muted' },
  simulado: { rotulo: 'Simulado', icone: FlaskConical, classe: 'text-info-soft-foreground', pilula: 'border-info-border bg-info-soft' },
  carregando: { rotulo: 'Carregando', icone: Loader2, classe: 'text-muted-foreground', pilula: 'border-border bg-surface-subtle', gira: true },
  'nao-verificado': { rotulo: 'Não verificado', icone: CircleDashed, classe: 'text-graphite-700 [&>svg]:text-graphite-500', pilula: 'border-border bg-muted' },
};

/**
 * `variante="pilula"` (redesenho de 03/12/2026): o mesmo estado dentro de uma pílula com fundo suave, para cabeçalhos de
 * cartão e listas de integrações. Referência: pílula de estado de Zain-Muhammad no Uiverse
 * (https://uiverse.io/Zain-Muhammad/plastic-gecko-7, MIT), reescrita como `<span>` com o texto sempre visível; nada pulsa
 * nos estados estáveis, e só "Sincronizando"/"Carregando" giram o ícone (parado com movimento reduzido).
 */
export function EstadoServico({
  estado,
  rotulo,
  variante = 'texto',
  className,
}: {
  estado: EstadoServicoTipo;
  rotulo?: ReactNode;
  variante?: 'texto' | 'pilula';
  className?: string;
}) {
  const e = ESTADOS[estado] ?? { rotulo: 'Desconhecido', icone: CircleOff, classe: 'text-muted-foreground', pilula: 'border-border bg-muted' };
  const Icone = e.icone;
  return (
    <span
      className={cn(
        'inline-flex min-w-0 items-center gap-1.5 text-xs font-medium',
        variante === 'pilula' && 'h-6 rounded-full border px-2 text-2xs',
        e.classe,
        variante === 'pilula' && e.pilula,
        className,
      )}
    >
      <Icone aria-hidden className={cn('size-3.5 shrink-0', e.gira && 'animate-spin motion-reduce:animate-none')} />
      <span className="min-w-0 truncate">{rotulo ?? e.rotulo}</span>
    </span>
  );
}
