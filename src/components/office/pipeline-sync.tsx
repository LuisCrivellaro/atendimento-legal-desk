import { useState } from 'react';
import { Cloud, Loader2, Circle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { PIPELINE, type Sync } from '@/lib/mock-data';
import { executar } from '@/lib/executar';
import { cn } from '@/lib/utils';
// P2-2 (D5): sem operação de escrita autorizada no ProJuris, a etapa concluída é registrada no Manager ADV e vira
// um item "Lançar no ProJuris" para a equipe. Nada aqui diz "sincronizado" sem escrita real.
type Props = { caseId: string; stage: number; syncs: Sync[]; onSync?: ((i: number, s: Sync) => Promise<void>) | undefined; onLancar?: ((i: number, etapa: string) => Promise<void>) | undefined; disabled?: boolean; compact?: boolean };

export function PipelineSync({ caseId: _caseId, stage, syncs, onLancar, disabled = false, compact = false }: Props) {
  const [busy, setBusy] = useState(-1);
  // Estado de registro de uma etapa concluída: texto fixo quando já sincronizada; botão para registrar nos demais casos.
  const registro = (p: string, i: number, mostrarSincronizado: boolean) =>
    syncs[i] === 'sincronizado' && mostrarSincronizado ? (
      <span className="text-2xs font-medium text-success-soft-foreground">sincronizado</span>
    ) : !onLancar && !disabled && mostrarSincronizado ? (
      // Na Produção o registro é feito pelo Atendimento: mostra a situação em texto legível (um botão desativado
      // deixava "erro" quase apagado), com a mesma dica.
      <span title="Registre pela tela de Atendimento" className={`text-2xs font-medium ${syncs[i] === 'erro' ? 'text-destructive-soft-foreground' : 'text-pending-foreground'}`}>
        {syncs[i] === 'erro' ? 'erro' : 'lançar no ProJuris'}
      </span>
    ) : (
      <Button
        size="sm"
        variant="ghost"
        className={`h-6 px-1 text-2xs pointer-coarse:min-h-8 ${syncs[i] === 'erro' ? 'text-destructive' : syncs[i] === 'sincronizado' ? 'text-success' : 'text-pending-foreground'}`}
        disabled={disabled || !onLancar || busy >= 0}
        title={disabled ? 'Seu perfil não permite esta ação' : !onLancar ? 'Registre pela tela de Atendimento' : 'Registra a etapa e cria o item "Lançar no ProJuris" para a equipe (escrita automática no ProJuris não autorizada)'}
        onClick={async () => {
          if (!onLancar) return;
          setBusy(i);
          await executar('Registrar etapa para o ProJuris', async () => {
            await onLancar(i, p);
          });
          setBusy(-1);
        }}
      >
        {busy === i ? <Loader2 className="size-3 animate-spin" /> : syncs[i] === 'sincronizado' ? 'sincronizado' : syncs[i] === 'erro' ? 'erro' : 'lançar no ProJuris'}
      </Button>
    );

  // Versão compacta (popover das etapas no Atendimento): lista vertical, igual à anterior.
  if (compact)
    return (
      <div className="flex flex-col gap-1 bg-card p-3">
        {PIPELINE.map((p, i) => (
          <div key={p} className="flex min-h-7 items-center justify-between gap-2 border-b text-xs">
            <span className={i === stage ? 'font-semibold text-primary' : i < stage ? 'text-graphite-700' : 'text-muted-foreground'}>
              {i < stage ? <Cloud className="mr-1 inline size-3.5 align-[-3px]" /> : <Circle className="mr-1 inline size-3.5 align-[-3px]" />}
              {p}
            </span>
            {i < stage && registro(p, i, false)}
          </div>
        ))}
      </div>
    );

  // Trilha das etapas (Produção, refinamento de 01/12/2026): o fio das 10 etapas com o nome de cada uma e, nas
  // concluídas, a situação do registro no ProJuris. Substitui o fio da barra do caso nesta tela (era a mesma
  // informação duas vezes). Abaixo de 1024px vira uma lista em colunas, sem o fio.
  const total = PIPELINE.length;
  const atual = Number.isFinite(stage) ? Math.min(Math.max(Math.trunc(stage), 0), total - 1) : 0;
  // A linha vai do centro do primeiro nó ao centro do último (colunas iguais dentro do recuo de 0,5rem).
  const ponta = `calc(0.5rem + (100% - 1rem) * ${0.5 / total})`;
  return (
    <div className="superficie relative px-3 pb-3 pt-3 lg:px-2 lg:pt-4">
      <span aria-hidden="true" className="pointer-events-none absolute top-[21px] hidden h-0.5 bg-border lg:block" style={{ left: ponta, right: ponta }} />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute top-[21px] hidden h-0.5 origin-left bg-brand-strong transition-transform duration-[var(--motion-focal)] ease-[var(--ease-out)] lg:block"
        style={{ left: ponta, right: ponta, transform: `scaleX(${atual / (total - 1)})` }}
      />
      <ol aria-label="Etapas do caso e registro no ProJuris" className="relative grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-10 lg:gap-x-0 lg:gap-y-0">
        {PIPELINE.map((p, i) => {
          const estado = i < atual ? 'concluída' : i === atual ? 'atual' : 'a fazer';
          return (
            <li
              key={p}
              aria-current={i === atual ? 'step' : undefined}
              className="flex min-h-7 min-w-0 items-center justify-between gap-2 border-b py-0.5 text-xs last:border-b-0 lg:flex-col lg:items-center lg:justify-start lg:gap-1 lg:border-b-0 lg:px-1 lg:py-0 lg:text-center"
            >
              <span className="flex min-w-0 items-center gap-1.5 lg:flex-col lg:gap-1.5">
                <span aria-hidden="true" className="flex h-3 w-3 shrink-0 items-center justify-center">
                  <span
                    className={cn(
                      'relative block shrink-0 rounded-full',
                      i < atual && 'size-2.5 bg-brand-strong',
                      i === atual && 'size-3 bg-brand-strong ring-2 ring-brand-strong ring-offset-2 ring-offset-card',
                      i > atual && 'size-2.5 border-2 border-input bg-card',
                    )}
                  />
                </span>
                <span className={cn('min-w-0 leading-tight', i === atual ? 'font-semibold text-primary' : i < atual ? 'text-graphite-700' : 'text-muted-foreground')}>
                  {p}
                  <span className="sr-only"> ({estado})</span>
                </span>
              </span>
              {i < atual && <span className="shrink-0">{registro(p, i, true)}</span>}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
