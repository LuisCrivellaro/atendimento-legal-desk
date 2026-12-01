import * as React from "react";
import * as TabsPrimitive from "@radix-ui/react-tabs";

import { cn } from "@/lib/utils";

const Tabs = TabsPrimitive.Root;

/**
 * Lista de abas com o fundo da aba ativa deslizando até a aba escolhida (componentes de 01/12/2026). Referência:
 * "Glide Pill Tabs" do MicroKit (https://microkit.co/components/glide-pill-tabs, MIT, só React + ResizeObserver),
 * reescrito sobre o Radix Tabs: a mudança de aba mostra de onde para onde foi. Sem o indicador medido (primeiro
 * quadro, ambiente sem layout), a aba ativa mantém o fundo próprio, como antes. `indicador={false}` desliga (abas com
 * outro desenho, como o sublinhado do painel do cliente no Atendimento). Movimento reduzido: troca instantânea pela
 * regra global de styles.css.
 */
const TabsList = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.List>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.List> & { indicador?: boolean }
>(({ className, indicador = true, children, ...props }, ref) => {
  const local = React.useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = React.useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const juntarRef = React.useCallback(
    (el: HTMLDivElement | null) => {
      local.current = el;
      if (typeof ref === "function") ref(el);
      else if (ref) ref.current = el;
    },
    [ref],
  );
  React.useLayoutEffect(() => {
    const lista = local.current;
    if (!indicador || !lista) return;
    const medir = () => {
      const ativo = lista.querySelector<HTMLElement>('[role="tab"][data-state="active"]');
      if (!ativo || !ativo.offsetWidth) {
        setPos(null);
        return;
      }
      const novo = { x: ativo.offsetLeft, y: ativo.offsetTop, w: ativo.offsetWidth, h: ativo.offsetHeight };
      setPos((p) => (p && p.x === novo.x && p.y === novo.y && p.w === novo.w && p.h === novo.h ? p : novo));
    };
    medir();
    const mo = new MutationObserver(medir);
    mo.observe(lista, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-state"] });
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(medir);
    ro?.observe(lista);
    lista.querySelectorAll('[role="tab"]').forEach((t) => ro?.observe(t));
    return () => {
      mo.disconnect();
      ro?.disconnect();
    };
  }, [indicador]);
  return (
    <TabsPrimitive.List
      ref={juntarRef}
      data-indicador={indicador && pos ? "" : undefined}
      className={cn(
        "group/abas relative inline-flex h-9 items-center justify-center rounded-lg bg-muted p-1 text-muted-foreground",
        className,
      )}
      {...props}
    >
      {indicador && pos && (
        <span
          aria-hidden
          className="pointer-events-none absolute left-0 top-0 rounded-md bg-card shadow-xs transition-[transform,width,height] duration-[var(--motion-base)] ease-[var(--ease-out)]"
          style={{ transform: `translate(${pos.x}px, ${pos.y}px)`, width: pos.w, height: pos.h }}
        />
      )}
      {children}
    </TabsPrimitive.List>
  );
});
TabsList.displayName = TabsPrimitive.List.displayName;

const TabsTrigger = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.Trigger>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.Trigger>
>(({ className, ...props }, ref) => (
  <TabsPrimitive.Trigger
    ref={ref}
    className={cn(
      "relative inline-flex items-center justify-center whitespace-nowrap rounded-md px-3 py-1 text-sm font-medium ring-offset-background cursor-pointer transition-[color,background-color,box-shadow] duration-150 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 disabled:cursor-not-allowed data-[state=active]:bg-card data-[state=active]:text-foreground data-[state=active]:shadow-xs group-data-[indicador]/abas:data-[state=active]:bg-transparent group-data-[indicador]/abas:data-[state=active]:shadow-none",
      className,
    )}
    {...props}
  />
));
TabsTrigger.displayName = TabsPrimitive.Trigger.displayName;

const TabsContent = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.Content>
>(({ className, ...props }, ref) => (
  <TabsPrimitive.Content
    ref={ref}
    className={cn(
      "mt-2 ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
      className,
    )}
    {...props}
  />
));
TabsContent.displayName = TabsPrimitive.Content.displayName;

export { Tabs, TabsList, TabsTrigger, TabsContent };
