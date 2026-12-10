import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import { Bot, Building2, ChevronsUpDown, Keyboard, LogOut, Settings, ShieldCheck } from "lucide-react";
import { navegacaoVisivel } from "@/components/navegacao";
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
  useSidebar,
} from "@/components/ui/sidebar";
import { ESTADO_SAUDE, hora, useSaudeAna } from "@/components/office/integracoes-estado";
import { cn } from "@/lib/utils";

// O que cada contador do menu conta (mesmas regras de buildAssessor/replyQueue). Aparece na dica do menu recolhido e
// no texto para leitor de tela, para o número não ficar sem significado.
const CONTADOR: Record<string, (n: number) => string> = {
  "/": (n) => (n === 1 ? "1 prazo fatal vencido ou em até 7 dias" : `${n} prazos fatais vencidos ou em até 7 dias`),
  "/atendimento": (n) => (n === 1 ? "1 conversa aguardando resposta" : `${n} conversas aguardando resposta`),
  "/producao": (n) => (n === 1 ? "1 caso em coleta, produção ou devolvido pela auditoria" : `${n} casos em coleta, produção ou devolvidos pela auditoria`),
  "/auditoria": (n) => (n === 1 ? "1 caso aguardando revisão" : `${n} casos aguardando revisão`),
  "/protocolo": (n) => (n === 1 ? "1 caso aguardando autuação ou protocolo" : `${n} casos aguardando autuação ou protocolo`),
  "/andamentos": (n) => (n === 1 ? "1 movimentação nova" : `${n} movimentações novas`),
};

export type PerfilMenu = { nome: string; email?: string | undefined; papel?: string | undefined; papeis: string[]; iniciais: string };

/** Abre a lista de atalhos (quem escuta é a busca rápida, que já controla esse diálogo). */
export const abrirAtalhos = () => window.dispatchEvent(new CustomEvent("manager:atalhos"));

type Pilula = { x: number; y: number; w: number; h: number };

/**
 * Menu lateral no padrão do Váltrio ADV (`AppSidebar.astro` da demonstração /sistema), reescrito em React sobre o
 * Sidebar do shadcn, que continua cuidando do menu recolhido (só ícones, Ctrl/⌘+B) e da gaveta no celular. Fundo em
 * degradê do teal profundo com o brilho que flutua no topo, a marca MANAGER ADV com a logo CS oficial, o escritório,
 * os grupos em caixa alta, a pílula do item ativo que desliza até o destino, o estado da Anne lido do monitor de 5 min
 * (só sênior/admin, como no painel de Integrações) e a pessoa conectada no rodapé. Mesmos destinos, grupos, regras de
 * acesso e contadores de antes (`navegacao.ts`, `buildAssessor`).
 */
export function AppSidebar({
  badges = {},
  podeContencioso = false,
  soConversas = false,
  perfil,
  onSair,
}: {
  badges?: Record<string, number>;
  podeContencioso?: boolean;
  /** A11: quem é só do Atendimento vê só o Atendimento no menu. */
  soConversas?: boolean;
  perfil?: PerfilMenu | undefined;
  onSair: () => void;
}) {
  const path = useRouterState({ select: (r) => r.location.pathname });
  // No celular o menu abre por cima da tela; fecha ao escolher um destino.
  const { isMobile, setOpenMobile, state, openMobile } = useSidebar();
  const fecharNoCelular = () => isMobile && setOpenMobile(false);
  // Qualquer troca de tela (link do conteúdo, busca rápida, voltar do aparelho) também fecha a gaveta do celular.
  useEffect(() => {
    setOpenMobile(false);
  }, [path, setOpenMobile]);
  const ativo = (url: string) => (url === "/" ? path === "/" : path === url || path.startsWith(`${url}/`));
  const grupos = navegacaoVisivel(podeContencioso, soConversas);

  // Pílula do item ativo (sx-nav-pill): medida no próprio menu e movida com transform, como no original.
  const conteudo = useRef<HTMLDivElement | null>(null);
  const [pilula, setPilula] = useState<Pilula | null>(null);
  useLayoutEffect(() => {
    const raiz = conteudo.current;
    if (!raiz) return;
    const medir = () => {
      const alvo = raiz.querySelector<HTMLElement>('a[data-sidebar="menu-button"][data-active="true"]');
      if (!alvo || !alvo.offsetWidth) {
        setPilula(null);
        return;
      }
      // Posição pelos offsets (ignoram transform): medida com getBoundingClientRect, a pílula ficava 14px abaixo do
      // item quando o menu entrava animado (data-enter desloca cada item antes de assentar).
      let x = 0;
      let y = 0;
      let no: HTMLElement | null = alvo;
      while (no && no !== raiz) {
        x += no.offsetLeft;
        y += no.offsetTop;
        no = no.offsetParent as HTMLElement | null;
      }
      if (no !== raiz) return;
      const novo = { x, y, w: alvo.offsetWidth, h: alvo.offsetHeight };
      setPilula((p) => (p && p.x === novo.x && p.y === novo.y && p.w === novo.w && p.h === novo.h ? p : novo));
    };
    medir();
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(medir);
    ro?.observe(raiz);
    raiz.querySelectorAll('a[data-sidebar="menu-button"]').forEach((a) => ro?.observe(a));
    return () => ro?.disconnect();
  }, [path, state, openMobile, podeContencioso, soConversas, isMobile]);

  return (
    <Sidebar collapsible="icon" className="border-r-0">
      <span aria-hidden className="sx-side-glow" />
      <SidebarHeader className="relative gap-0 px-3 pb-0 pt-[18px] group-data-[collapsible=icon]:px-2.5">
        <Link
          to="/"
          onClick={fecharNoCelular}
          aria-label="MANAGER ADV, ir para o Painel"
          className="flex min-w-0 items-center gap-2.5 rounded-lg px-1 outline-none ring-sidebar-ring focus-visible:ring-2 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0"
        >
          <img src={logoManagerAdv} alt="" width={25} height={30} className="brand-logo h-[30px]" />
          <span translate="no" className="brand-lockup brand-lockup-escuro truncate text-md group-data-[collapsible=icon]:hidden">
            MANAGER ADV
          </span>
        </Link>
        {/* Escritório (sx-office): só identificação; o sistema atende um escritório e não tem troca. O "!" é necessário:
            as classes sx- ficam fora das camadas do Tailwind e o display delas vencia o hidden do menu recolhido. */}
        <div className="sx-office mt-[18px] group-data-[collapsible=icon]:!hidden">
          <span aria-hidden className="grid size-8 flex-none place-items-center rounded-lg bg-sidebar-avatar text-sidebar-avatar-foreground">
            <Building2 className="size-4" />
          </span>
          <span className="min-w-0 flex-1 text-left">
            <span className="block truncate text-xs font-medium text-sidebar-accent-foreground">CS Lawyers | Advocacia</span>
            <span className="block truncate text-2xs text-sidebar-muted">Escritório</span>
          </span>
        </div>
      </SidebarHeader>
      <SidebarContent ref={conteudo} data-pilula={pilula ? "" : undefined} className="sx-nav relative mt-4 gap-0 pb-2">
        {pilula && (
          <span
            aria-hidden
            className="sx-nav-pill"
            style={{ transform: `translate(${pilula.x}px, ${pilula.y}px)`, width: pilula.w, height: pilula.h }}
          />
        )}
        {grupos.map((g, gi) => (
          // Recolhido (56px): 12px de cada lado centralizam o ícone de 32px.
          <SidebarGroup key={g.label ?? gi} className="px-3 py-1 group-data-[collapsible=icon]:px-3">
            {g.label && <SidebarGroupLabel className="sx-side-label h-6 px-2.5">{g.label}</SidebarGroupLabel>}
            <SidebarGroupContent>
              <SidebarMenu className="gap-0.5">
                {g.items.map((i, ii) => {
                  const n = badges[i.url] ?? 0;
                  // O Painel conta prazos fatais (crítico); os demais, itens aguardando a etapa.
                  const critico = i.url === "/";
                  const descricao = n > 0 ? (CONTADOR[i.url]?.(n) ?? String(n)) : "";
                  const eAtivo = ativo(i.url);
                  return (
                    <SidebarMenuItem key={i.url} data-enter="" style={{ "--d": 120 + (gi * 3 + ii) * 40 } as CSSProperties}>
                      <SidebarMenuButton asChild isActive={eAtivo} tooltip={n > 0 ? `${i.title} · ${descricao}` : i.title} className="pointer-coarse:h-11">
                        <Link to={i.url} onClick={fecharNoCelular} aria-current={eAtivo ? "page" : undefined}>
                          <i.icon />
                          <span className="flex-1 truncate">{i.title}</span>
                          {n > 0 && <span className="sr-only"> ({descricao})</span>}
                          {n > 0 && (
                            <span
                              aria-hidden
                              className={cn(
                                "sx-nav-count group-data-[collapsible=icon]:hidden",
                                critico && "is-critico",
                                eAtivo && !critico && "!bg-white/20 !text-sidebar-accent-foreground",
                              )}
                            >
                              {n}
                            </span>
                          )}
                        </Link>
                      </SidebarMenuButton>
                      {n > 0 && (
                        // Menu recolhido: ponto no canto do ícone; o número aparece no tooltip.
                        <span
                          aria-hidden
                          className={`pointer-events-none absolute right-0.5 top-0.5 z-[2] hidden size-2 rounded-full ring-2 ring-sidebar group-data-[collapsible=icon]:block ${critico ? "bg-destructive" : "bg-warning-500"}`}
                        />
                      )}
                    </SidebarMenuItem>
                  );
                })}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        ))}
      </SidebarContent>
      <SidebarFooter className="relative gap-3 p-3 group-data-[collapsible=icon]:px-2">
        <CartaoAnne aoNavegar={fecharNoCelular} />
        <MenuPessoa perfil={perfil} onSair={onSair} aoNavegar={fecharNoCelular} />
      </SidebarFooter>
    </Sidebar>
  );
}

/**
 * Estado da Anne no menu (sx-assistant do Váltrio). Lido do monitor de 5 minutos (`useSaudeAna`, a mesma leitura do
 * painel de Integrações); só aparece para quem já vê esse painel (sênior/admin). Sem leitura, não mostra nada: o estado
 * nunca é presumido. O texto diz só o que o monitor gravou (estado geral, última mensagem enviada e pendências).
 * No menu recolhido (56px) o cartão vira um botão de ícone com o ponto de estado e o mesmo texto na dica; antes o cartão
 * continuava aberto ali e o texto quebrava letra a letra.
 */
function CartaoAnne({ aoNavegar }: { aoNavegar: () => void }) {
  const q = useSaudeAna({ staleTime: 60000 });
  const s = q.data?.autorizado ? q.data.saude : null;
  if (!s) return null;
  const estado = ESTADO_SAUDE[s.geral];
  const classe = s.geral === "ok" ? "" : s.geral === "atencao" ? "is-atencao" : "is-falha is-parado";
  const pendentes = s.pendentes > 0 ? ` · ${s.pendentes} ${s.pendentes === 1 ? "pendente" : "pendentes"}` : "";
  const resumo = `Anne · ${estado.rotulo}. Última mensagem enviada às ${hora(s.ultimaEnviada)}${pendentes}.`;
  return (
    <>
      {/* pl-1: o rodapé tem 8px de margem no recolhido; com mais 4px o ícone fica na coluna dos itens do menu (12px). */}
      <SidebarMenu className="hidden group-data-[collapsible=icon]:flex group-data-[collapsible=icon]:pl-1">
        <SidebarMenuItem>
          <SidebarMenuButton asChild tooltip={resumo} className="pointer-coarse:h-11">
            <Link
              to="/integracoes"
              hash="monitor-anne"
              onClick={aoNavegar}
              aria-label={`${resumo} Abrir o monitoramento em Integrações`}
            >
              <Bot aria-hidden />
              {/* Envoltório: a sx-live-dot fica fora das camadas do Tailwind e fixa position: relative. */}
              <span aria-hidden className="pointer-events-none absolute right-1 top-1 flex">
                <span className={cn("sx-live-dot", classe)} />
              </span>
            </Link>
          </SidebarMenuButton>
        </SidebarMenuItem>
      </SidebarMenu>
      <Link
        to="/integracoes"
        hash="monitor-anne"
        onClick={aoNavegar}
        data-enter=""
        style={{ "--d": 620 } as CSSProperties}
        className="sx-assistant outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring group-data-[collapsible=icon]:!hidden"
        aria-label={`Anne: monitoramento ${estado.rotulo}. Abrir o monitoramento em Integrações`}
      >
        <span className="flex items-center gap-2 text-2xs font-medium text-turquoise-200">
          <span aria-hidden className={cn("sx-live-dot", classe)} />
          Anne · {estado.rotulo}
        </span>
        <span className="mt-1.5 block text-2xs leading-[1.45] text-white/75">
          Última mensagem enviada às <span className="tabular-nums">{hora(s.ultimaEnviada)}</span>
          {s.pendentes > 0 ? (
            <>
              {" "}
              · <span className="tabular-nums">{s.pendentes}</span> {s.pendentes === 1 ? "pendente" : "pendentes"}
            </>
          ) : null}
          .
        </span>
      </Link>
    </>
  );
}

/** Pessoa conectada no rodapé do menu: avatar redondo, nome e papel (menu com perfis, atalhos e perfil) e o botão Sair. */
function MenuPessoa({ perfil, onSair, aoNavegar }: { perfil?: PerfilMenu | undefined; onSair: () => void; aoNavegar: () => void }) {
  const { isMobile, state } = useSidebar();
  return (
    <SidebarMenu>
      <SidebarMenuItem className="flex items-center gap-1">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton
              size="lg"
              tooltip={perfil?.nome ?? "Conta"}
              aria-label={`Conta de ${perfil?.nome ?? "usuário"}: perfis, atalhos e sair`}
              className="h-12 min-w-0 flex-1 gap-3 rounded-xl px-2 hover:bg-white/5 data-[state=open]:bg-white/10 group-data-[collapsible=icon]:!size-8 pointer-coarse:group-data-[collapsible=icon]:!size-8 pointer-coarse:group-data-[collapsible=icon]:!p-0"
            >
              <span aria-hidden className="sx-avatar size-9 text-2xs group-data-[collapsible=icon]:size-8">
                {perfil?.iniciais || "·"}
              </span>
              <span className="grid min-w-0 flex-1 text-left leading-tight">
                <span className="truncate text-xs font-medium text-sidebar-accent-foreground">{perfil?.nome || "Carregando…"}</span>
                <span className="truncate text-2xs text-white/60">{perfil?.papel ?? ""}</span>
              </span>
              <ChevronsUpDown aria-hidden className="ml-auto !size-3.5 text-white/50" />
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
        {/* Sair direto, como no rodapé do Váltrio (a mesma ação do item "Sair" do menu da conta). */}
        <button type="button" onClick={onSair} aria-label="Sair" title="Sair" className="sx-icon-btn group-data-[collapsible=icon]:!hidden">
          <LogOut aria-hidden className="size-4" />
        </button>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
