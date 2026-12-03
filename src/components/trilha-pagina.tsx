import { Link, useRouterState } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";
import { NAVEGACAO } from "@/components/navegacao";

/**
 * Trilha da página no cabeçalho (onde estou no sistema). Lê os grupos e páginas de `navegacao.ts`, a mesma fonte do
 * menu e da busca rápida, então nunca mostra uma página que o menu não tem. Grupo em cinza, página em destaque; na
 * ficha de um processo, "Processos" vira link de volta. No celular só aparece a página.
 */
export function TrilhaPagina() {
  const path = useRouterState({ select: (s) => s.location.pathname });
  const achado = NAVEGACAO.flatMap((g) => g.items.map((i) => ({ ...i, grupo: g.label })))
    .filter((i) => (i.url === "/" ? path === "/" : path === i.url || path.startsWith(`${i.url}/`)))
    .sort((a, b) => b.url.length - a.url.length)[0];
  if (!achado) return null;
  const detalhe = path !== achado.url && achado.url !== "/" ? decodeURIComponent(path.slice(achado.url.length + 1)) : "";
  return (
    <nav aria-label="Você está em" className="min-w-0">
      <ol className="flex min-w-0 items-center gap-1.5 text-sm">
        {achado.grupo && (
          <li className="hidden items-center gap-1.5 text-muted-foreground md:flex">
            <span className="whitespace-nowrap">{achado.grupo}</span>
            <ChevronRight aria-hidden className="size-3.5 text-graphite-400" />
          </li>
        )}
        {detalhe ? (
          <>
            <li className="hidden items-center gap-1.5 sm:flex">
              <Link to={achado.url} className="whitespace-nowrap text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
                {achado.title}
              </Link>
              <ChevronRight aria-hidden className="size-3.5 text-graphite-400" />
            </li>
            <li className="min-w-0 truncate font-medium tabular-nums" aria-current="page">
              {detalhe}
            </li>
          </>
        ) : (
          <li className="min-w-0 truncate font-medium" aria-current="page">
            {achado.title}
          </li>
        )}
      </ol>
    </nav>
  );
}
