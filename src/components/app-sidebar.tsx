import { Link, useRouterState } from "@tanstack/react-router";
import { ChevronsUpDown, Keyboard, LogOut, Settings, ShieldCheck } from "lucide-react";
import { NAVEGACAO } from "@/components/navegacao";
import logoManagerAdv from "@/assets/brand/manager-adv-logo.png";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Kbd } from "@/components/ui/kbd";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuBadge,
  useSidebar,
} from "@/components/ui/sidebar";

// O que cada contador do menu conta (mesmas regras de buildAssessor/replyQueue). Aparece na dica do menu recolhido e
// no texto para leitor de tela, para o número não ficar sem significado.
const CONTADOR: Record<string, (n: number) => string> = {
  "/": (n) => (n === 1 ? "1 prazo fatal vencido ou em até 7 dias" : `${n} prazos fatais vencidos ou em até 7 dias`),
  "/atendimento": (n) => (n === 1 ? "1 conversa aguardando resposta" : `${n} conversas aguardando resposta`),
  "/producao": (n) => (n === 1 ? "1 caso em coleta ou produção" : `${n} casos em coleta ou produção`),
  "/auditoria": (n) => (n === 1 ? "1 caso em auditoria" : `${n} casos em auditoria`),
  "/protocolo": (n) => (n === 1 ? "1 caso aguardando autuação ou protocolo" : `${n} casos aguardando autuação ou protocolo`),
  "/andamentos": (n) => (n === 1 ? "1 movimentação nova" : `${n} movimentações novas`),
};

export type PerfilMenu = { nome: string; email?: string | undefined; papel?: string | undefined; papeis: string[]; iniciais: string };

/** Abre a lista de atalhos (quem escuta é a busca rápida, que já controla esse diálogo). */
export const abrirAtalhos = () => window.dispatchEvent(new CustomEvent("manager:atalhos"));

/**
 * Menu lateral no padrão do Studio Admin (arhamkhnz/next-shadcn-admin-dashboard, MIT: `app-sidebar.tsx`, `nav-main.tsx`
 * e `nav-user.tsx`), reescrito com os tokens do MANAGER ADV: altura total, marca no topo, grupos no meio e a pessoa
 * conectada no rodapé. O fundo petróleo é o da identidade visual (docs/IDENTIDADE_VISUAL.md). "Fluxo do caso" mantém a
 * linha que liga as etapas na ordem do escritório (o fio do processo).
 */
export function AppSidebar({
  badges = {},
  podeContencioso = false,
  perfil,
  onSair,
}: {
  badges?: Record<string, number>;
  podeContencioso?: boolean;
  perfil?: PerfilMenu | undefined;
  onSair: () => void;
}) {
  const path = useRouterState({ select: (r) => r.location.pathname });
  // No celular o menu abre por cima da tela; fecha ao escolher um destino.
  const { isMobile, setOpenMobile } = useSidebar();
  const fecharNoCelular = () => isMobile && setOpenMobile(false);
  const ativo = (url: string) => (url === "/" ? path === "/" : path === url || path.startsWith(`${url}/`));
  return (
    <Sidebar collapsible="icon" className="border-r-0">
      <SidebarHeader className="h-[var(--header-h)] justify-center px-3 py-0 group-data-[collapsible=icon]:px-2.5">
        <Link
          to="/"
          onClick={fecharNoCelular}
          aria-label="MANAGER ADV — ir para o Painel"
          className="flex min-w-0 items-center gap-2.5 rounded-md outline-none ring-sidebar-ring focus-visible:ring-2"
        >
          <img src={logoManagerAdv} alt="" width={25} height={30} className="brand-logo h-[30px]" />
          <span translate="no" className="brand-lockup brand-lockup-escuro truncate text-[15px] group-data-[collapsible=icon]:hidden">
            MANAGER ADV
          </span>
        </Link>
      </SidebarHeader>
      <SidebarContent className="office-nav gap-0 pb-2">
        {NAVEGACAO.filter((g) => !g.restrito || podeContencioso).map((g, gi) => (
          // Recolhido (56px): 12px de cada lado centralizam o ícone de 32px.
          <SidebarGroup key={g.label ?? gi} className="py-1 group-data-[collapsible=icon]:px-3">
            {g.label && <SidebarGroupLabel className="office-nav-label h-7">{g.label}</SidebarGroupLabel>}
            <SidebarGroupContent>
              <SidebarMenu className={g.flow ? "office-flow gap-0.5" : "gap-0.5"}>
                {g.items.map((i) => {
                  const n = badges[i.url] ?? 0;
                  // O Painel conta prazos fatais (crítico); os demais, itens aguardando a etapa.
                  const critico = i.url === "/";
                  const descricao = n > 0 ? (CONTADOR[i.url]?.(n) ?? String(n)) : "";
                  return (
                    <SidebarMenuItem key={i.url}>
                      <SidebarMenuButton asChild isActive={ativo(i.url)} tooltip={n > 0 ? `${i.title} · ${descricao}` : i.title}>
                        <Link to={i.url} onClick={fecharNoCelular} aria-current={ativo(i.url) ? "page" : undefined}>
                          <i.icon />
                          <span>{i.title}</span>
                          {n > 0 && <span className="sr-only"> ({descricao})</span>}
                        </Link>
                      </SidebarMenuButton>
                      {n > 0 && (
                        <>
                          <SidebarMenuBadge
                            aria-hidden
                            className={
                              // O item ativo/hover deixa o texto branco; o número mantém a cor própria.
                              critico
                                ? "bg-sidebar-badge-critical text-sidebar-badge-critical-foreground peer-hover/menu-button:text-sidebar-badge-critical-foreground peer-data-[active=true]/menu-button:text-sidebar-badge-critical-foreground"
                                : "bg-sidebar-badge text-sidebar-badge-foreground peer-hover/menu-button:text-sidebar-badge-foreground peer-data-[active=true]/menu-button:text-sidebar-badge-foreground"
                            }
                          >
                            {n}
                          </SidebarMenuBadge>
                          {/* Menu recolhido: ponto no canto do ícone; o número aparece no tooltip. */}
                          <span
                            aria-hidden
                            className={`pointer-events-none absolute right-0.5 top-0.5 hidden size-2 rounded-full ring-2 ring-sidebar group-data-[collapsible=icon]:block ${critico ? "bg-destructive" : "bg-warning-500"}`}
                          />
                        </>
                      )}
                    </SidebarMenuItem>
                  );
                })}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        ))}
      </SidebarContent>
      <SidebarFooter className="border-t border-sidebar-border p-2 group-data-[collapsible=icon]:px-2">
        <MenuPessoa perfil={perfil} onSair={onSair} aoNavegar={fecharNoCelular} />
      </SidebarFooter>
    </Sidebar>
  );
}

/** Pessoa conectada no rodapé do menu (padrão "nav-user" do Studio Admin): perfis de acesso, atalhos, perfil e sair. */
function MenuPessoa({ perfil, onSair, aoNavegar }: { perfil?: PerfilMenu | undefined; onSair: () => void; aoNavegar: () => void }) {
  const { isMobile, state } = useSidebar();
  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton
              size="lg"
              tooltip={perfil?.nome ?? "Conta"}
              aria-label={`Conta de ${perfil?.nome ?? "usuário"}: perfis, atalhos e sair`}
              className="h-11 gap-2.5 data-[state=open]:bg-sidebar-accent group-data-[collapsible=icon]:!size-8"
            >
              <span
                aria-hidden
                className="grid size-8 shrink-0 place-items-center rounded-md bg-sidebar-avatar text-2xs font-semibold text-sidebar-avatar-foreground"
              >
                {perfil?.iniciais || "·"}
              </span>
              <span className="grid min-w-0 flex-1 text-left leading-tight">
                <span className="truncate text-xs font-medium text-sidebar-accent-foreground">{perfil?.nome || "Carregando…"}</span>
                <span className="truncate text-2xs text-sidebar-muted">{perfil?.papel ?? ""}</span>
              </span>
              <ChevronsUpDown aria-hidden className="ml-auto !size-3.5 text-sidebar-muted" />
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            className="w-(--radix-dropdown-menu-trigger-width) min-w-60"
            side={isMobile ? "top" : state === "collapsed" ? "right" : "top"}
            align={isMobile || state !== "collapsed" ? "start" : "end"}
            sideOffset={6}
          >
            <DropdownMenuLabel className="font-normal">
              <span className="block truncate text-sm font-medium">{perfil?.nome}</span>
              {perfil?.email && <span className="block truncate text-2xs text-muted-foreground">{perfil.email}</span>}
            </DropdownMenuLabel>
            {!!perfil?.papeis.length && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuLabel className="flex items-start gap-2 text-2xs font-normal text-muted-foreground">
                  <ShieldCheck aria-hidden className="mt-0.5 size-3.5 shrink-0" />
                  <span>
                    <span className="block font-medium text-foreground">Perfis de acesso</span>
                    {perfil.papeis.join(" · ")}
                  </span>
                </DropdownMenuLabel>
              </>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuItem asChild>
                <Link to="/configuracoes" onClick={aoNavegar}>
                  <Settings />
                  Meu perfil e configurações
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => abrirAtalhos()}>
                <Keyboard />
                <span className="flex-1">Atalhos de teclado</span>
                <Kbd>?</Kbd>
              </DropdownMenuItem>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={onSair}>
              <LogOut />
              Sair
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
