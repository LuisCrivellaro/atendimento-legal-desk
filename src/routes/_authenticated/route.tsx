import { createFileRoute, Link, Outlet, redirect, useNavigate, useRouter, useRouterState } from "@tanstack/react-router";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { useServerFn } from "@tanstack/react-start";
import { officeDashboard } from "@/lib/office.functions";
import { buildAssessor } from "@/lib/assessor";
import { replyQueue } from "@/lib/atendimento";
import { consultaCasos } from "@/lib/casos";
import { useCasosRealtime } from "@/hooks/use-casos-realtime";
import { useContaEscritorio } from "@/hooks/use-conta-escritorio";
import { paginaPermitida, soAtendimento } from "@/lib/escritorio";
import { localDay } from "@/lib/dashboard";
import { setAuditUser } from "@/services/integracoes";
import { useOfficeNotifications } from "@/hooks/use-office-notifications";
import { supabase } from "@/integrations/supabase/client";
import { SidebarProvider, SidebarTrigger, useSidebar } from "@/components/ui/sidebar";
import { AppSidebar } from "@/components/app-sidebar";
import { QuickSearch } from '@/components/quick-search';
import { TrilhaPagina } from '@/components/trilha-pagina';
import { AnneCabecalho, FaixaAnnePausada } from '@/components/office/anne-controle';
import logoManagerAdv from '@/assets/brand/manager-adv-logo.png';

/** Usuário cuja sessão já foi conferida no servidor de login nesta aba. */
let usuarioConferido: string | undefined;

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  // A sessão é conferida no servidor de login uma vez (ao abrir o sistema ou ao trocar de usuário); nas trocas de
  // tela seguintes basta a sessão local, que o Supabase renova sozinho. Antes, cada clique no menu esperava essa ida
  // ao servidor. Os dados continuam protegidos pelo RLS e pela conferência do token nas funções do servidor; ao
  // sair, o onAuthStateChange do __root invalida o roteador e esta checagem manda para o login.
  beforeLoad: async ({ location }) => {
    const { data: { session } } = await supabase.auth.getSession();
    let user = session?.user ?? null;
    if (user && usuarioConferido !== user.id) {
      const { data } = await supabase.auth.getUser();
      user = data.user;
      usuarioConferido = user?.id;
    }
    if (!user) throw redirect({ to: "/auth", search: { redirect: location.href } });
    return { user };
  },
  component: Layout,
});

const roleLabel: Record<string, string> = {
  advogada_senior: "Advogada Sênior", advogado_junior: "Advogado Júnior", atendente: "Atendente/Assessora", operacoes: "Operações", admin: "Administrador",
};

function Layout() {
  const { user } = Route.useRouteContext();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const router = useRouter();
  const navegando = useRouterState({ select: (s) => s.status === "pending" });
  const { data: perfil } = useQuery({
    queryKey: ["perfil", user.id],
    queryFn: async () => {
      const [p, r] = await Promise.all([
        supabase.from("profiles").select("nome").eq("id", user.id).maybeSingle(),
        supabase.from("user_roles").select("role").eq("user_id", user.id),
      ]);
      return { nome: p.data?.nome ?? user.email ?? "", roleIds: (r.data ?? []).map(x=>x.role), roles: (r.data ?? []).map((x) => roleLabel[x.role] ?? x.role) };
    },
  });

  const read=useServerFn(officeDashboard);
  // Painel pesado (escritório inteiro + status de aprovação por caso): 60 s bastam; conversas chegam pelo tempo real.
  const dashboard=useQuery({queryKey:["dashboard",user.id],queryFn:()=>read(),refetchInterval:60000});
  // A11: as conversas são da conta do escritório; o tempo real escuta a conta dela (a própria antes do SQL da A11).
  const conta=useContaEscritorio(user.id).data;
  useCasosRealtime(conta??user.id);
  // Só observa o cache das conversas (nunca busca aqui): quando o Atendimento já carregou, o contador do menu usa
  // exatamente a mesma lista e a mesma regra da aba "Aguardando".
  const {data:casos}=useQuery({...consultaCasos,enabled:false});
  useOfficeNotifications(dashboard.data?.cases,{eu:user.id,podeRevisar:!!dashboard.data?.podeRevisar});
  const assessor=buildAssessor(dashboard.data?.cases??[],localDay()).badges;
  const badges=casos?{...assessor,'/atendimento':replyQueue(casos).length}:assessor;
  useEffect(()=>{if(perfil)setAuditUser({id:user.id,nome:perfil.nome,perfil:perfil.roles.join(", ")});},[perfil,user.id]);
  const sair = async () => {
    setAuditUser({id:"",nome:"",perfil:""});
    await qc.cancelQueries();
    qc.clear();
    await supabase.auth.signOut();
    await router.invalidate();
    navigate({ to: "/auth", search: { redirect: undefined }, replace: true });
  };

  const papelPrincipal = roleLabel[['advogada_senior','advogado_junior','admin','atendente','operacoes'].find(r=>perfil?.roleIds.includes(r as typeof perfil.roleIds[number]))??''];
  const iniciais = (perfil?.nome ?? '').split(/[\s@.]+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join('');

  const podeContencioso = !!perfil?.roleIds.some((r) => r === "advogada_senior" || r === "admin");
  // A11 (decisão da Dra. de 08/12/2026): quem é só atendente fica no Atendimento; outra tela leva de volta para ele.
  const soConversas = !!perfil && soAtendimento(perfil.roleIds);
  const caminho = useRouterState({ select: (s) => s.location.pathname });
  const telaBloqueada = soConversas && !paginaPermitida(caminho, perfil?.roleIds ?? []);
  useEffect(() => { if (telaBloqueada) navigate({ to: "/atendimento", replace: true }); }, [telaBloqueada, navigate]);

  // Estrutura no padrão do Studio Admin (dashboard/layout.tsx, MIT): menu de altura total à esquerda e, na coluna do
  // conteúdo, um cabeçalho fixo de 48px com o botão do menu, a trilha da página e a busca rápida. A marca e a pessoa
  // conectada ficam no próprio menu (topo e rodapé), como no modelo.
  return (
    <SidebarProvider>
      <RecolherMenuNoAtendimento />
      <a href="#conteudo" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[60] focus:rounded-md focus:bg-card focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:shadow-lg focus:ring-2 focus:ring-ring">Pular para o conteúdo</a>
      <AppSidebar
        badges={badges}
        podeContencioso={podeContencioso}
        soConversas={soConversas}
        perfil={perfil ? { nome: perfil.nome, email: user.email ?? undefined, papel: papelPrincipal, papeis: perfil.roles, iniciais } : undefined}
        onSair={sair}
      />
      <div className="office-coluna flex min-h-svh min-w-0 flex-1 flex-col">
        {/* Barra superior no padrão do Váltrio (AppTopbar.astro): fixa, translúcida sobre o canvas, com o botão do menu, a
            trilha (escritório › página), a busca rápida em forma de campo e a ação principal. */}
        <header className="office-header sx-top sticky top-0 z-30">
          <div className="flex h-full items-center gap-3 px-4 sm:gap-3.5 sm:px-6">
            <SidebarTrigger className="sx-icon-btn sx-icon-btn--light size-10 shrink-0 rounded-[10px] p-0 [&_svg]:size-[18px]" />
            {/* Celular: o menu fica fechado, então a marca aparece aqui. */}
            <span className="shrink-0 md:hidden"><img src={logoManagerAdv} alt="" width={20} height={24} className="brand-logo h-6" /></span>
            <TrilhaPagina />
            <QuickSearch podeContencioso={podeContencioso} soConversas={soConversas} />
            <div className="ml-auto flex shrink-0 items-center gap-2">
              {/* Botão geral da Anne (07/12/2026): estado e Pausar/Retomar à vista em todas as telas. */}
              <AnneCabecalho />
              {!soConversas && <Button asChild className="sx-btn-accent h-10 rounded-[10px] px-3.5 text-sm">
                <Link to="/clientes" search={{ novo: '1' }} title="Cadastrar cliente e caso" aria-label="Novo caso: cadastrar cliente e caso">
                  <Plus aria-hidden />
                  <span className="hidden sm:inline">Novo caso</span>
                </Link>
              </Button>}
            </div>
          </div>
          {navegando && <div className="barra-navegacao" role="progressbar" aria-label="Carregando a tela" />}
        </header>
        <FaixaAnnePausada />
        <main id="conteudo" tabIndex={-1} className="conteudo-transicao min-w-0 flex-1 outline-none">{telaBloqueada ? null : <Outlet />}</main>
      </div>
    </SidebarProvider>
  );
}

// No Atendimento, em telas com menos de 1536px, o menu abre recolhido (só ícones, com tooltip) para a conversa ganhar
// espaço. A pessoa pode abrir o menu quando quiser; ao sair do Atendimento, o menu volta como estava, a menos que a
// pessoa tenha mexido nele no meio do caminho.
function RecolherMenuNoAtendimento() {
  const path = useRouterState({ select: (s) => s.location.pathname });
  const { open, setOpen, isMobile } = useSidebar();
  const recolhidoAqui = useRef(false);
  const abertoAntes = useRef(open);
  const noAtendimento = path === "/atendimento";
  // Se a pessoa reabrir o menu no Atendimento, ele não volta a fechar sozinho nem muda ao sair.
  useEffect(() => {
    if (noAtendimento && open && !abertoAntes.current) recolhidoAqui.current = false;
    abertoAntes.current = open;
  }, [noAtendimento, open]);
  useEffect(() => {
    if (isMobile) return;
    if (noAtendimento && open && window.innerWidth < 1536) { recolhidoAqui.current = true; setOpen(false); return; }
    if (!noAtendimento && recolhidoAqui.current) { recolhidoAqui.current = false; if (!open) setOpen(true); }
    // Só reage à troca de tela: abrir ou fechar o menu dentro do Atendimento é escolha da pessoa.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [noAtendimento, isMobile]);
  return null;
}
