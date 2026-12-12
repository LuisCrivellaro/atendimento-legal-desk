import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium cursor-pointer transition-[color,background-color,border-color,box-shadow,scale] duration-(--motion-fast) ease-(--ease-out-quart) active:scale-(--press-scale) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-50 disabled:cursor-not-allowed [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        // Desativado em cinza (e não turquesa a 50%), para não parecer um botão disponível de outra cor.
        default: "bg-primary text-primary-foreground shadow-[0_8px_20px_-10px_color-mix(in_srgb,var(--primary)_90%,transparent)] hover:bg-primary-hover disabled:bg-graphite-200 disabled:text-graphite-600 disabled:opacity-100 disabled:shadow-none",
        destructive: "bg-destructive text-destructive-foreground shadow-xs hover:bg-destructive/90",
        outline:
          "border border-[var(--sx-line-strong)] bg-card text-[var(--sx-ink)] hover:border-[var(--sx-ink)]",
        secondary: "bg-[var(--sx-tint)] text-[var(--sx-accent-ink)] hover:bg-[var(--sx-pale)]",
        ghost: "hover:bg-[var(--sx-tint)] hover:text-[var(--sx-accent-ink)]",
        link: "text-primary underline-offset-4 hover:underline",
      },
      size: {
        // Toque (celular e tablet): altura mínima de 40–44px; no mouse continuam 32–40px. Altura mínima, e não fixa, para
        // o botão que cresce com o conteúdo (h-auto) não ficar cortado.
        default: "h-9 px-3.5 py-2 pointer-coarse:min-h-11",
        sm: "h-8 gap-1.5 rounded-sm px-2.5 text-xs pointer-coarse:min-h-10",
        lg: "h-10 rounded-md px-6 pointer-coarse:min-h-11",
        icon: "h-9 w-9 pointer-coarse:size-11",
        "icon-sm": "h-8 w-8 rounded-sm pointer-coarse:size-10",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return (
      <Comp className={cn(buttonVariants({ variant, size, className }))} ref={ref} {...props} />
    );
  },
);
Button.displayName = "Button";

export { Button, buttonVariants };
