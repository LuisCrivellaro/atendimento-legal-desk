import * as React from "react";
import * as SwitchPrimitives from "@radix-ui/react-switch";
import { Check, X } from "lucide-react";

import { cn } from "@/lib/utils";

/**
 * Interruptor (redesenho de 03/12/2026). O estado não depende só da cor: o botão mostra ✓ quando ligado e ✕ quando
 * desligado. Referência: interruptor de Galahhad no Uiverse (https://uiverse.io/Galahhad/modern-quail-75, MIT), só o
 * visual, sobre o Switch do Radix (teclado, `role="switch"` e `aria-checked` continuam do Radix), com foco visível e
 * movimento curto sem rebote. Mesmo tamanho de antes (20×36px) para não mexer no layout das telas.
 */
const Switch = React.forwardRef<
  React.ElementRef<typeof SwitchPrimitives.Root>,
  React.ComponentPropsWithoutRef<typeof SwitchPrimitives.Root>
>(({ className, ...props }, ref) => (
  <SwitchPrimitives.Root
    className={cn(
      "peer group/switch inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent shadow-xs transition-colors duration-[var(--motion-quick)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:bg-primary data-[state=unchecked]:bg-input",
      className,
    )}
    {...props}
    ref={ref}
  >
    <SwitchPrimitives.Thumb className="pointer-events-none grid size-4 place-items-center rounded-full bg-background shadow-sm ring-0 transition-transform duration-[var(--motion-base)] ease-[var(--ease-out)] data-[state=checked]:translate-x-4 data-[state=unchecked]:translate-x-0">
      <Check aria-hidden strokeWidth={3} className="hidden size-2.5 text-primary group-data-[state=checked]/switch:block" />
      <X aria-hidden strokeWidth={3} className="hidden size-2.5 text-graphite-500 group-data-[state=unchecked]/switch:block" />
    </SwitchPrimitives.Thumb>
  </SwitchPrimitives.Root>
));
Switch.displayName = SwitchPrimitives.Root.displayName;

export { Switch };
