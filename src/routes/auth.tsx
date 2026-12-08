import { createFileRoute, useRouter } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import "@lovable.dev/cloud-auth-js/styles.css";
import { supabase } from "@/integrations/supabase/client";
import { lovable } from "@/integrations/lovable/index";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { oauthReturnPath } from "@/lib/oauth-return-path";
import { AVISO_ACESSO_NAO_LIBERADO, erroNoRetorno, mensagemErroLogin } from "@/lib/acesso-liberado";
import logoManagerAdv from "@/assets/brand/manager-adv-logo.png";

const destinoSeguro = (r?: string) => oauthReturnPath(r);
const urlRetorno = (r?: string) => new URL(destinoSeguro(r), window.location.origin).href;

export const Route = createFileRoute("/auth")({
  validateSearch: (s: Record<string, unknown>) => ({
    redirect: typeof s["redirect"] === "string" ? s["redirect"] : undefined,
  }),
  head: () => ({
    meta: [
      { title: "Entrar — Manager ADV" },
      { name: "description", content: "Acesso da equipe CS Lawyers ao Manager ADV." },
      { property: "og:title", content: "Entrar — Manager ADV" },
      { property: "og:description", content: "Acesso da equipe CS Lawyers ao Manager ADV." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: AuthPage,
});

function AuthPage() {
  const { redirect } = Route.useSearch();
  const router = useRouter();
  const ir = () => router.history.replace(destinoSeguro(redirect));
  const [email, setEmail] = useState("");
  const [senha, setSenha] = useState("");
  const [carregando, setCarregando] = useState(false);
  // Recusa do servidor de login (conta sem acesso liberado, A01): fica escrita na tela, não só num aviso passageiro.
  const [aviso, setAviso] = useState<string | null>(null);

  useEffect(() => {
    const erro = erroNoRetorno(window.location.search, window.location.hash);
    if (erro) setAviso(mensagemErroLogin(erro));
  }, []);

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => {
      if (data.user) ir();
    });
    const { data: sub } = supabase.auth.onAuthStateChange((e) => {
      if (e === "SIGNED_IN") ir();
    });
    return () => sub.subscription.unsubscribe();
  }, [router, redirect]); // eslint-disable-line react-hooks/exhaustive-deps

  const enviar = async (e: React.FormEvent) => {
    e.preventDefault();
    setCarregando(true);
    try {
      const { error } = await supabase.auth.signInWithPassword({ email, password: senha });
      if (error) throw error;
    } catch (err) {
      const m = (err as Error).message;
      toast.error(m.includes("Invalid login") ? "E-mail ou senha incorretos." : m);
    } finally {
      setCarregando(false);
    }
  };

  const social = async (p: "google" | "lovable") => {
    const r = await lovable.auth.signInWithOAuth(p, { redirect_uri: urlRetorno(redirect) });
    if (!r.error) return;
    const m = mensagemErroLogin(r.error.message);
    if (m === AVISO_ACESSO_NAO_LIBERADO) setAviso(m);
    else toast.error(m);
  };

  // Layout dividido do Studio Admin (tela de login "v2", https://github.com/arhamkhnz/next-shadcn-admin-dashboard, MIT),
  // adaptado à identidade: painel da marca em petróleo à esquerda (logo CS oficial, sem alteração, + MANAGER ADV) e o
  // formulário à direita; no celular e no tablet, uma coluna com a marca numa faixa no topo. Mesma lógica de entrada,
  // retorno e login social de antes. O cadastro pela tela saiu em 08/12/2026 (A01): conta nova só com acesso liberado
  // pelo escritório, conferido no banco.
  return (
    <div className="grid min-h-svh grid-rows-[auto_1fr] bg-card lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:grid-rows-1">
      <aside className="flex flex-col bg-petrol px-5 py-5 text-sidebar-foreground sm:px-8 lg:px-12 lg:py-12">
        {/* Celular e tablet: faixa com a logo e o nome. */}
        <div className="flex items-center gap-3 lg:hidden">
          <img src={logoManagerAdv} alt="" width={34} height={40} className="brand-logo h-10" />
          <p className="brand-lockup text-xl !text-white">MANAGER ADV</p>
        </div>
        {/* Telas largas: a marca no centro do painel e a nota de uso interno no pé. */}
        <div className="hidden flex-1 flex-col justify-center lg:flex">
          {/* self-start: numa coluna flex a imagem esticaria na largura; assim a proporção oficial fica intacta. */}
          <img src={logoManagerAdv} alt="" width={54} height={64} className="brand-logo h-16 self-start" />
          <p className="brand-lockup mt-8 text-4xl !text-white">MANAGER ADV</p>
          <p className="mt-4 max-w-sm text-md leading-relaxed text-sidebar-foreground">
            Do primeiro contato do cliente ao andamento do processo, com revisão da advogada em cada
            etapa.
          </p>
        </div>
        <p className="hidden text-xs text-sidebar-muted lg:block">
          Uso interno da equipe do escritório.
        </p>
      </aside>
      <main className="flex flex-col px-5 py-10 sm:px-8 sm:py-16 lg:px-12">
        <div className="entrada-suave mx-auto w-full max-w-sm sm:my-auto">
          <h1 className="mb-1 text-2xl font-semibold leading-tight">Entrar no Manager ADV</h1>
          <p className="mb-6 text-sm text-muted-foreground">Use o e-mail cadastrado pelo escritório.</p>
          {aviso && (
            <p
              role="alert"
              className="mb-4 rounded-lg border border-destructive-border bg-destructive-soft px-3 py-2.5 text-sm text-destructive-soft-foreground"
            >
              {aviso}
            </p>
          )}
          <form onSubmit={enviar} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="email">E-mail</Label>
              <Input
                id="email"
                name="email"
                type="email"
                autoComplete="email"
                spellCheck={false}
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="senha">Senha</Label>
              <Input
                id="senha"
                name="senha"
                type="password"
                autoComplete="current-password"
                required
                minLength={6}
                value={senha}
                onChange={(e) => setSenha(e.target.value)}
              />
            </div>
            <Button type="submit" className="mt-1 w-full" disabled={carregando}>
              {carregando && <Loader2 className="animate-spin" />}
              Entrar
            </Button>
          </form>
          <div className="my-4 flex items-center gap-2 text-xs text-muted-foreground">
            <div className="h-px flex-1 bg-border" />
            ou
            <div className="h-px flex-1 bg-border" />
          </div>
          <div className="space-y-2">
            <Button variant="outline" className="w-full" onClick={() => social("google")}>
              Continuar com Google
            </Button>
            <button
              type="button"
              className="lovable-auth-button w-full"
              onClick={() => social("lovable")}
            >
              Continue with Lovable
            </button>
          </div>
          <p className="mt-4 text-center text-sm text-muted-foreground">
            Primeiro acesso? Peça ao escritório para liberar o seu e-mail.
          </p>
        </div>
        {/* No celular e no tablet o painel da marca é só uma faixa: a nota de uso interno fica no pé do formulário. */}
        <p className="mt-10 text-center text-xs text-muted-foreground lg:hidden">
          Uso interno da equipe do escritório.
        </p>
      </main>
    </div>
  );
}
