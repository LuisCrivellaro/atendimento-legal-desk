import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Kbd } from "@/components/ui/kbd";
import { teclaModificadora } from "@/components/navegacao";

// Lista de atalhos de teclado do sistema (abre com "?" fora de campos de texto ou pela busca rápida). Só descreve os
// atalhos que já existem; nenhum atalho novo nasce aqui além de "?" e do Ctrl+K da busca rápida.
export function AtalhosTeclado({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const mod = teclaModificadora();
  const grupos: { titulo: string; itens: { teclas: string[]; acao: string }[] }[] = [
    {
      titulo: "Em qualquer tela",
      itens: [
        { teclas: [mod, "K"], acao: "Busca rápida: páginas e clientes (no Atendimento, busca de conversas)" },
        { teclas: [mod, "B"], acao: "Recolher ou abrir o menu lateral" },
        { teclas: ["?"], acao: "Esta lista de atalhos" },
      ],
    },
    {
      titulo: "Atendimento",
      itens: [
        { teclas: [mod, "K"], acao: "Buscar conversa" },
        { teclas: ["Alt", "↑"], acao: "Conversa anterior" },
        { teclas: ["Alt", "↓"], acao: "Próxima conversa" },
        { teclas: ["Esc"], acao: "Fechar a conversa" },
        { teclas: ["/"], acao: "Mensagens prontas (no campo de mensagem)" },
        { teclas: ["Enter"], acao: "Enviar a mensagem" },
        { teclas: ["Shift", "Enter"], acao: "Nova linha na mensagem" },
      ],
    },
  ];
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Atalhos de teclado</DialogTitle>
          <DialogDescription>Para trabalhar sem tirar a mão do teclado.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          {grupos.map((g) => (
            <section key={g.titulo}>
              <h3 className="mb-1.5 text-2xs font-semibold text-muted-foreground">{g.titulo}</h3>
              <dl className="divide-y rounded-lg border">
                {g.itens.map((i) => (
                  <div key={g.titulo + i.acao} className="flex items-center justify-between gap-4 px-3 py-2 text-sm">
                    <dt className="min-w-0">{i.acao}</dt>
                    <dd className="flex shrink-0 items-center gap-1">
                      {i.teclas.map((t, n) => (
                        <Kbd key={n}>{t}</Kbd>
                      ))}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
