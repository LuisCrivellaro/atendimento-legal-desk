import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { cn } from "@/lib/utils";

// Cabeçalho de coluna que ordena a tabela (Contencioso e Painel). Referência de comportamento: tabelas ordenáveis do
// 21st.dev (https://21st.dev/@ephraimduncan/components/table-05, MIT) e o padrão de dados do shadcn, sem
// @tanstack/react-table: só um botão no <th> com aria-sort e a seta do sentido.
export function CabecalhoOrdenavel({
  rotulo,
  dica,
  ativo,
  direcao,
  ordenar,
  className,
}: {
  rotulo: string;
  dica: string;
  ativo: boolean;
  direcao: "ascending" | "descending";
  ordenar: () => void;
  className?: string;
}) {
  const Seta = !ativo ? ArrowUpDown : direcao === "ascending" ? ArrowUp : ArrowDown;
  return (
    <th scope="col" aria-sort={ativo ? direcao : undefined} className={className}>
      <button
        type="button"
        title={dica}
        onClick={ordenar}
        className={cn(
          "-mx-1 inline-flex cursor-pointer items-center gap-1 rounded-sm px-1 py-1 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          ativo && "text-foreground",
        )}
      >
        {rotulo}
        <Seta aria-hidden="true" className={cn("size-3.5", !ativo && "opacity-50")} />
      </button>
    </th>
  );
}
