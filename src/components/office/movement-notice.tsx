import { useState } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { Send, Sparkles, AlertTriangle, Loader2 } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { atendimentoAI } from '@/lib/atendimento.functions';
import { n8n } from '@/services/integracoes';
import { executar } from '@/lib/executar';
import type { Movement } from '@/lib/office';
import { TempoDecorrido } from './blocos';

// Avisar o cliente de um andamento (redesenho de 03/12/2026): texto original e versão em linguagem simples em duas
// partes com título, processo na descrição do diálogo e indicador de andamento no botão que está rodando. Mesmo fluxo,
// mesmos textos e mesmas travas de antes.
export function MovementNotice({ movement, caseId, onClose, onSent }: { movement: Movement | undefined; caseId: string; onClose: () => void; onSent: (id: string) => Promise<unknown> }) {
  const ai = useServerFn(atendimentoAI);
  const [text, setText] = useState('');
  const [alerts, setAlerts] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  // Só para o indicador visual: qual das duas ações está rodando (a trava continua sendo `busy`).
  const [rodando, setRodando] = useState<'' | 'ia' | 'envio'>('');
  return (
    <Dialog
      open={!!movement}
      onOpenChange={(v) => {
        if (!v && !busy) {
          onClose();
          setText('');
          setAlerts([]);
        }
      }}
    >
      <DialogContent className="max-h-[85vh] max-w-2xl gap-4 overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Avisar o cliente</DialogTitle>
          {movement?.cnj && <DialogDescription className="tabular-nums">Processo {movement.cnj}</DialogDescription>}
        </DialogHeader>
        <section className="space-y-1.5">
          <h3 className="text-sm font-semibold">Texto original</h3>
          <p className="whitespace-pre-wrap rounded-md border bg-surface-subtle px-3 py-2.5 text-justify font-doc text-base leading-relaxed">{movement?.texto}</p>
        </section>
        <section className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <h3 className="text-sm font-semibold">Linguagem simples</h3>
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={async () => {
                if (!movement) return;
                setBusy(true);
                setRodando('ia');
                await executar('Simplificar andamento', async () => {
                  const r = await ai({ data: { casoId: caseId, kind: 'andamento', texto: movement.texto } });
                  setText(r.texto);
                  setAlerts(r.alertas);
                });
                setBusy(false);
                setRodando('');
              }}
            >
              {rodando === 'ia' ? (
                <>
                  <Loader2 className="animate-spin" />
                  Gerando · <TempoDecorrido />
                </>
              ) : (
                <>
                  <Sparkles />
                  Gerar com IA
                </>
              )}
            </Button>
          </div>
          <Textarea aria-label="Aviso em linguagem simples" className="min-h-32" value={text} onChange={(e) => setText(e.target.value)} />
        </section>
        {alerts.length > 0 && (
          <p className="flex items-start gap-2 rounded-md border border-pending-border bg-pending px-3 py-2 text-xs text-pending-foreground">
            <AlertTriangle className="size-4 shrink-0 text-warning-700" />
            <span>[ATENÇÃO] Revise: {alerts.join(', ')}</span>
          </p>
        )}
        <DialogFooter className="pt-1">
          <Button
            disabled={busy || !text.trim()}
            onClick={async () => {
              if (!movement) return;
              setBusy(true);
              setRodando('envio');
              await executar('Avisar cliente', async () => {
                await n8n.enviarAvisoAndamento({ processo: movement.cnj, texto: text });
                await onSent(movement.id);
                onClose();
                setText('');
              });
              setBusy(false);
              setRodando('');
            }}
          >
            {rodando === 'envio' ? <Loader2 className="animate-spin" /> : <Send />}
            {alerts.length ? 'Enviar mesmo assim' : 'Enviar aviso'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
