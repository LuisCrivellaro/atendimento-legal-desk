import { createClient } from "@supabase/supabase-js";
import { ToolError, type ToolContext } from "@lovable.dev/mcp-js";
import { PAPEIS_GESTOR } from "@/lib/atendimento/gestores.server";

type RuntimeGlobals = typeof globalThis & {
  process?: { env?: Record<string, string | undefined> };
};

function env(names: readonly string[]): string | undefined {
  const runtime = globalThis as RuntimeGlobals;
  for (const name of names) {
    const value = runtime.process?.env?.[name]?.trim();
    if (value) return value;
  }
  return undefined;
}

function supabaseProjectUrl(): string {
  const url = env(["SUPABASE_URL", "VITE_SUPABASE_URL"]);
  if (!url) throw new Error("SUPABASE_URL is required");
  return url;
}

function supabasePublishableKey(): string {
  const key = env([
    "SUPABASE_PUBLISHABLE_KEY",
    "VITE_SUPABASE_PUBLISHABLE_KEY",
    "SUPABASE_ANON_KEY",
  ]);
  if (!key) throw new Error("SUPABASE_PUBLISHABLE_KEY is required");
  return key;
}

export function supabaseForUser(ctx: ToolContext) {
  const token = ctx.getToken();
  if (!token) throw new Error("supabaseForUser requires a verified OAuth token");
  return createClient(supabaseProjectUrl(), supabasePublishableKey(), {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** Chave para desligar as ferramentas do MCP sem publicar código: `MANAGER_MCP_DESLIGADO=1` nos segredos do servidor. */
export function mcpDesligado(): boolean {
  const valor = env(["MANAGER_MCP_DESLIGADO"]);
  return valor === "1" || valor === "true";
}

/**
 * Cliente do banco para uma ferramenta do MCP, só para advogada sênior ou admin (plano de 08/12/2026, A33). O MCP
 * deixa um assistente de fora (ChatGPT, Claude etc.) ler nomes de clientes e checklists com o login da pessoa; antes,
 * qualquer conta podia ligar um assistente desses. Os papéis são lidos com o próprio login (a regra do banco só mostra
 * os papéis da pessoa). Falha na leitura recusa o pedido.
 */
export async function supabaseMcpAutorizado(ctx: ToolContext) {
  if (mcpDesligado()) throw new ToolError("O acesso por assistentes externos está desligado no MANAGER ADV.");
  if (!ctx.isAuthenticated()) throw new ToolError("Não autenticado.");
  const sb = supabaseForUser(ctx);
  const { data, error } = await sb.from("user_roles").select("role");
  if (error) throw new ToolError("Não foi possível conferir o perfil.");
  const papeis = ((data ?? []) as { role: string }[]).map((r) => r.role);
  if (!papeis.some((p) => PAPEIS_GESTOR.includes(p))) {
    throw new ToolError("O acesso por assistentes externos é só da advogada sênior ou de admin.");
  }
  return sb;
}
