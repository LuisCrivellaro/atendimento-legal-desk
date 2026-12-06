import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

// Etiquetas no desenho do sx-chip do Váltrio (22px, raio 6px, sem borda): fundo claro e texto escuro do mesmo tom.
const badgeVariants = cva(
  "inline-flex h-[22px] items-center gap-1 whitespace-nowrap rounded-[6px] border border-transparent px-2 text-2xs font-medium leading-none transition-colors focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 [&_svg]:size-3 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "bg-[var(--sx-tint)] text-[var(--sx-accent-ink)]",
        secondary: "border-[var(--sx-line)] bg-[var(--sx-canvas)] text-[var(--sx-ink-2)]",
        destructive: "bg-destructive-soft text-destructive-soft-foreground",
        outline: "border-[var(--sx-line-strong)] text-foreground",
        warning: "bg-pending text-pending-foreground",
        success: "bg-success-soft text-success-soft-foreground",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>, VariantProps<typeof badgeVariants> {}

// <span> (e não <div>): a etiqueta aparece dentro de botões, links e linhas de texto, onde <div> é HTML inválido.
// O visual é o mesmo (inline-flex).
function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export { Badge, badgeVariants };
