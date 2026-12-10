// Confirmação do "Trato feito" (pedido da Dra., 10/12/2026): o clique no botão só abre esta janela com a mensagem
// oficial 05 (pedido dos documentos base). Nada é criado, gravado ou enviado antes de "Enviar e registrar".
import { Loader2, Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';

type Props = {
  /** Mensagem oficial 05 já montada com o nome do cadastro; null fecha a janela. */
  texto: string | null;
  canalReal: boolean;
  enviando: boolean;
  onVoltar: () => void;
  onConfirmar: () => void;
};

export function ConfirmarTratoFeito({ texto, canalReal, enviando, onVoltar, onConfirmar }: Props) {
  return (
    <Dialog open={texto !== null} onOpenChange={aberto => { if (!aberto && !enviando) onVoltar(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Enviar a mensagem do Trato feito?</DialogTitle>
          <DialogDescription>
            Ao confirmar, o Trato feito é registrado: a pasta do cliente fica pronta no Google Drive, os documentos base
            entram no checklist e a mensagem abaixo vai ao cliente pelo WhatsApp. Em "Voltar", nada é registrado nem enviado.
          </DialogDescription>
        </DialogHeader>
        <section className="rounded-lg border bg-surface-subtle p-3 text-sm">
          <h3 className="mb-1 text-2xs font-semibold text-muted-foreground">Mensagem ao cliente</h3>
          <p className="max-h-60 overflow-auto whitespace-pre-wrap break-words">{texto}</p>
        </section>
        {!canalReal && (
          <p className="rounded-lg border border-pending-border bg-pending px-3 py-2 text-xs text-pending-foreground">
            WhatsApp não está ativo: o Trato feito é registrado, mas a mensagem não chega ao cliente.
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" disabled={enviando} onClick={onVoltar}>Voltar</Button>
          <Button disabled={enviando} onClick={onConfirmar}>
            {enviando ? <Loader2 className="animate-spin" /> : <Send />}Enviar e registrar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
