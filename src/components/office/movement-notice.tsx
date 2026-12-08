import { useEffect, useState } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { useQueryClient } from '@tanstack/react-query';
import { Send, Sparkles, AlertTriangle, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Textarea } from '@/components/ui/textarea';
import { atendimentoAI } from '@/lib/atendimento.functions';
import { enviarMensagemEquipe } from '@/lib/atendimento/envio.functions';
import { estadoAviso, idAvisoAndamento } from '@/lib/andamentos-aviso';
import { executar } from '@/lib/executar';
import type { Conversa } from '@/lib/mock-data';
import { TempoDecorrido } from './blocos';

/** Andamento a avisar: registro manual do MANAGER ADV ou andamento lido do ProJuris (chave de `andamentos-aviso.ts`). */
export interface AlvoAviso { chave: string; cnj: string; texto: string }

// Avisar o cliente de um andamento. Desde 08/12/2026 (A30) o aviso sai de verdade, pelo mesmo envio da equipe do
// Atendimento: id fixo por andamento (nunca sai duas vezes), "enviado" só com o aceite do UltraMsg e, como em todo envio
// da equipe, a conversa passa para a equipe. Antes, o botão só simulava (e dava erro com o canal ligado). A revisão é
// explícita: quem envia confirma que conferiu o texto com o andamento original.
export function MovementNotice({ alvo, conversa, onClose, onSent }: {
  alvo: AlvoAviso | undefined; conversa: Conversa; onClose: () => void; onSent?: (chave: string) => Promise<unknown> | void;
}) {
  const ai = useServerFn(atendimentoAI);
  const enviar = useServerFn(enviarMensagemEquipe);
  const qc = useQueryClient();
  const [text, setText] = useState('');
  const [alerts, setAlerts] = useState<string[]>([]);
  const [conferido, setConferido] = useState(false);
  const [erro, setErro] = useState('');
  const [busy, setBusy] = useState(false);
  // Só para o indicador visual: qual das duas ações está rodando (a trava continua sendo `busy`).
  const [rodando, setRodando] = useState<'' | 'ia' | 'envio'>('');
  const id = alvo ? idAvisoAndamento(conversa.id, alvo.chave) : '';
  const estado = alvo ? estadoAviso(conversa, id) : { tipo: 'nenhum' as const };
  // Tentativa anterior que com certeza não saiu: o servidor reenvia o mesmo texto, então ele aparece travado.
  const repetir = estado.tipo === 'falhou';
  const textoAnterior = estado.tipo === 'falhou' ? estado.texto : '';
  useEffect(() => { if (textoAnterior) setText(textoAnterior); }, [textoAnterior]);
  const fechar = () => { onClose(); setText(''); setAlerts([]); setConferido(false); setErro(''); };
  const telefone = conversa.telefone?.trim();
  return (
    <Dialog open={!!alvo} onOpenChange={(v) => { if (!v && !busy) fechar(); }}>
      <DialogContent className="max-h-[85vh] max-w-2xl gap-4 overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Avisar o cliente</DialogTitle>
          {alvo?.cnj && <DialogDescription className="tabular-nums">Processo {alvo.cnj}</DialogDescription>}
        </DialogHeader>
        <section className="space-y-1.5">
          <h3 className="text-sm font-semibold">Texto original</h3>
          <p className="whitespace-pre-wrap rounded-md border bg-surface-subtle px-3 py-2.5 text-justify font-doc text-base leading-relaxed">{alvo?.texto}</p>
        </section>
        <section className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <h3 className="text-sm font-semibold">Linguagem simples</h3>
            {!repetir && (
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={async () => {
                  if (!alvo) return;
                  setBusy(true);
                  setRodando('ia');
                  await executar('Simplificar andamento', async () => {
                    const r = await ai({ data: { casoId: conversa.id, kind: 'andamento', texto: alvo.texto } });
                    setText(r.texto);
                    setAlerts(r.alertas);
                    setConferido(false);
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
            )}
          </div>
          <Textarea aria-label="Aviso em linguagem simples" className="min-h-32" value={text} readOnly={repetir} onChange={(e) => { setText(e.target.value); setConferido(false); }} />
          {repetir && <p className="text-xs text-muted-foreground">A tentativa anterior não saiu{estado.erro ? ` (${estado.erro.replace(/\.$/, '')})` : ''}. “Tentar de novo” reenvia este mesmo texto.</p>}
        </section>
        {alerts.length > 0 && (
          <p className="flex items-start gap-2 rounded-md border border-pending-border bg-pending px-3 py-2 text-xs text-pending-foreground">
            <AlertTriangle className="size-4 shrink-0 text-warning-700" />
            <span>[ATENÇÃO] Revise: {alerts.join(', ')}</span>
          </p>
        )}
        <section className="space-y-2 rounded-md border bg-surface-subtle px-3 py-2.5 text-sm">
          <p>Vai para <b>{conversa.nome}</b>{telefone ? <> · <span className="tabular-nums">{telefone}</span></> : null}, pelo WhatsApp do escritório, como mensagem da equipe. Como em todo envio da equipe, a conversa passa para a equipe e a Anne fica pausada nela.</p>
          <label className="flex cursor-pointer items-start gap-2">
            <Checkbox className="mt-0.5" checked={conferido} disabled={busy} onCheckedChange={(v) => setConferido(v === true)} />
            Conferi o aviso com o texto original do andamento.
          </label>
        </section>
        {erro && <p role="alert" className="text-sm text-destructive">{erro}</p>}
        <DialogFooter className="pt-1">
          <Button
            disabled={busy || !text.trim() || !conferido}
            onClick={async () => {
              if (!alvo) return;
              setBusy(true);
              setRodando('envio');
              setErro('');
              try {
                const r = await enviar({ data: { conversaId: conversa.id, mensagemId: id, texto: text } });
                if (!r.ok) {
                  setErro(r.ambiguo ? `${r.erro} O aviso pode ter chegado ao cliente: confira a conversa no Atendimento antes de enviar de novo.` : r.erro);
                  return;
                }
                const status = r.mensagem?.status;
                if (status === 'simulada') toast.info('Canal desligado: o aviso ficou registrado na conversa e nada foi enviado ao cliente.');
                else toast.success(r.repetida ? 'Este aviso já tinha sido enviado.' : 'Aviso enviado pelo WhatsApp do escritório.');
                if (status && status !== 'simulada') await onSent?.(alvo.chave);
                fechar();
              } catch (e) {
                setErro(e instanceof Error ? e.message : 'Não foi possível enviar o aviso.');
              } finally {
                await qc.invalidateQueries({ queryKey: ['casos'] });
                setBusy(false);
                setRodando('');
              }
            }}
          >
            {rodando === 'envio' ? <Loader2 className="animate-spin" /> : <Send />}
            {repetir ? 'Tentar de novo' : alerts.length ? 'Enviar mesmo assim' : 'Enviar aviso'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
