import * as React from "react";
import { Check, Copy } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Copiar com um clique (componentes de 01/12/2026): número CNJ, CPF, telefone, código do atendimento. Referências:
 * "Copy Button" do Spell UI (https://spell.sh/docs/copy-button, MIT) e o de Özer no 21st.dev
 * (https://21st.dev/@ddoemonn/components/copy-button, MIT); reescrito sem `motion`: o ícone troca por um tique por
 * 1,6 s e o leitor de tela ouve "copiado". Só copia o texto que já está na tela; não grava nada.
 */
export function BotaoCopiar({ valor, rotulo, className }: { valor: string; rotulo: string; className?: string }) {
  const [estado, setEstado] = React.useState<"ok" | "erro" | null>(null);
  const tempo = React.useRef<ReturnType<typeof setTimeout>>(undefined);
  React.useEffect(() => () => clearTimeout(tempo.current), []);
  const copiar = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const fim = (s: "ok" | "erro") => {
      setEstado(s);
      clearTimeout(tempo.current);
      tempo.current = setTimeout(() => setEstado(null), 1600);
    };
    if (!navigator.clipboard) return fim("erro");
    navigator.clipboard.writeText(valor).then(() => fim("ok"), () => fim("erro"));
  };
  return (
    <>
      <button
        type="button"
        onClick={copiar}
        aria-label={`Copiar ${rotulo}`}
        title={estado === "ok" ? "Copiado" : estado === "erro" ? "Não foi possível copiar" : `Copiar ${rotulo}`}
        className={cn(
          "inline-grid size-6 shrink-0 cursor-pointer place-items-center rounded text-muted-foreground pointer-coarse:relative pointer-coarse:after:absolute pointer-coarse:after:-inset-2.5 transition-[color,background-color,opacity] duration-[var(--motion-quick)] hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          className,
          estado && "opacity-100",
        )}
      >
        {estado === "ok" ? <Check aria-hidden className="size-3.5 text-success" /> : <Copy aria-hidden className="size-3.5" />}
      </button>
      <span className="sr-only" aria-live="polite">
        {estado === "ok" ? `${rotulo} copiado` : estado === "erro" ? "Não foi possível copiar" : ""}
      </span>
    </>
  );
}

/**
 * Texto com botão de copiar ao lado. Com mouse, o botão aparece ao passar sobre o texto ou ao focar com o teclado (as
 * tabelas ficam limpas); em tela de toque fica sempre visível.
 */
export function TextoCopiavel({ valor, rotulo, children, className }: { valor: string; rotulo: string; children?: React.ReactNode; className?: string }) {
  if (!valor) return <>{children}</>;
  return (
    <span className={cn("group/copia inline-flex min-w-0 max-w-full items-center gap-1 align-middle", className)}>
      <span className="min-w-0">{children ?? valor}</span>
      <BotaoCopiar
        valor={valor}
        rotulo={rotulo}
        className="opacity-0 group-hover/copia:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100"
      />
    </span>
  );
}
