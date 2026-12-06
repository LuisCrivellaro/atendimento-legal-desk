import { Link, useRouterState } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";
import { NAVEGACAO } from "@/components/navegacao";

/**
 * Trilha da página no cabeçalho (onde estou no sistema), no formato do Váltrio (AppTopbar.astro): escritório › ícone e
 * nome da página. Lê as páginas de `navegacao.ts`, a mesma fonte do menu e da busca rápida, então nunca mostra uma
 * página que o menu não tem. Na ficha de um processo, a página vira link de volta e o número aparece no fim. No
 * celular só aparece a página.
 */
export function TrilhaPagina() {
  const path = useRouterState({ select: (s) => s.location.pathname });
  const achado = NAVEGACAO.flatMap((g) => g.items)
    .filter((i) => (i.url === "/" ? path === "/" : path === i.url || path.startsWith(`${i.url}/`)))
    .sort((a, b) => b.url.length - a.url.length)[0];
  if (!achado) return null;
  const detalhe = path !== achado.url && achado.url !== "/" ? decodeURIComponent(path.slice(achado.url.length + 1)) : "";
  const Icone = achado.icon;
  return (
    <nav aria-label="Você está em" className="min-w-0 shrink">
      <ol className="flex min-w-0 items-center gap-1.5 text-2xs text-[var(--sx-muted)]">
        <li className="hidden items-center gap-1.5 md:flex">
          <span className="whitespace-nowrap">CS Lawyers</span>
          <ChevronRight aria-hidden className="size-3" />
        </li>
        {detalhe ? (
          <>
            <li className="hidden items-center gap-1.5 sm:flex">
              <Link to={achado.url} className="inline-flex items-center gap-1.5 whitespace-nowrap underline-offset-4 hover:text-foreground hover:underline">
                <Icone aria-hidden className="size-[13px]" />
                {achado.title}
              </Link>
              <ChevronRight aria-hidden className="size-3" />
            </li>
            <li className="min-w-0 truncate font-medium text-foreground tabular-nums" aria-current="page">
              {detalhe}
            </li>
          </>
        ) : (
          <li className="flex min-w-0 items-center gap-1.5" aria-current="page">
            <Icone aria-hidden className="size-[13px] shrink-0" />
            <span className="truncate font-medium text-foreground">{achado.title}</span>
          </li>
        )}
      </ol>
    </nav>
  );
}
