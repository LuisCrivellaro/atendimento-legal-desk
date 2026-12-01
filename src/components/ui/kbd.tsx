import * as React from "react";
import { cn } from "@/lib/utils";

// Tecla de atalho (refinamento de componentes, 01/12/2026). Referência: "Keyboard Shortcuts (kbd)" do Spell UI
// (https://spell.sh/docs/kbd, MIT) e o Kbd do shadcn; reescrito com os tokens do projeto, sem dependência.
function Kbd({ className, ...props }: React.HTMLAttributes<HTMLElement>) {
  return (
    <kbd
      className={cn(
        "inline-flex h-5 min-w-5 items-center justify-center rounded border border-border-strong bg-surface-subtle px-1 font-sans text-2xs font-medium leading-none text-graphite-700 shadow-[0_1px_0_var(--border-strong)]",
        className,
      )}
      {...props}
    />
  );
}

export { Kbd };
