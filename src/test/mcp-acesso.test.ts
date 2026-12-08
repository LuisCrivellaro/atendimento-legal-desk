import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * MCP só para advogada sênior ou admin (plano de 08/12/2026, A33): um assistente de fora conectado ao MANAGER ADV lê
 * nomes de clientes e checklists com o login da pessoa. Conta atendente é recusada, e `MANAGER_MCP_DESLIGADO=1`
 * desliga as ferramentas.
 */

const banco = vi.hoisted(() => ({ papeis: [] as { role: string }[], erroPapeis: false, consultas: [] as string[] }));
vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    from: (tabela: string) => {
      banco.consultas.push(tabela);
      const resultado = () => {
        if (tabela === 'user_roles') return banco.erroPapeis ? { data: null, error: { message: 'falha' } } : { data: banco.papeis, error: null };
        if (tabela === 'casos') return { data: [{ id: 'c1', nome: 'Cliente Fictícia', etapa: 'inicial', updated_at: '2026-12-08T10:00:00Z' }], error: null };
        return { data: [{ nome: 'RG ou CNH', recebido: true, ordem: 0 }], error: null };
      };
      const q = {
        select: () => q, order: () => q, limit: () => q, ilike: () => q, eq: () => q,
        maybeSingle: async () => ({ data: { id: 'c1', nome: 'Cliente Fictícia', etapa: 'inicial' }, error: null }),
        then: (ok: (v: unknown) => unknown) => Promise.resolve(resultado()).then(ok),
      };
      return q;
    },
  }),
}));

import listarCasos from '@/lib/mcp/tools/listar-casos';
import verChecklist from '@/lib/mcp/tools/ver-checklist';

type Ferramenta = { handler: (args: Record<string, unknown>, ctx: unknown) => Promise<{ structuredContent?: unknown }> };
const ctx = (autenticado = true) => ({ isAuthenticated: () => autenticado, getToken: () => (autenticado ? 'token-de-teste' : undefined) });
const listar = (c = ctx()) => (listarCasos as unknown as Ferramenta).handler({}, c);
const checklist = (c = ctx()) => (verChecklist as unknown as Ferramenta).handler({ caso_id: '0d6f4f1e-8a2b-4c6d-9e1f-2a3b4c5d6e7f' }, c);

beforeEach(() => {
  vi.stubEnv('SUPABASE_URL', 'https://projeto-de-teste.supabase.co');
  vi.stubEnv('SUPABASE_PUBLISHABLE_KEY', 'chave-publica-de-teste');
  banco.papeis = [];
  banco.erroPapeis = false;
  banco.consultas = [];
});
afterEach(() => vi.unstubAllEnvs());

describe('ferramentas do MCP', () => {
  it('advogada sênior e admin leem os casos e o checklist', async () => {
    banco.papeis = [{ role: 'advogada_senior' }];
    expect((await listar()).structuredContent).toMatchObject({ casos: [{ id: 'c1', nome: 'Cliente Fictícia' }] });
    banco.papeis = [{ role: 'admin' }];
    expect((await checklist()).structuredContent).toMatchObject({ itens: [{ nome: 'RG ou CNH', recebido: true }] });
  });
  it('conta atendente, júnior ou sem papel é recusada antes de ler qualquer caso', async () => {
    for (const papeis of [[{ role: 'atendente' }], [{ role: 'advogado_junior' }], []]) {
      banco.papeis = papeis;
      banco.consultas = [];
      await expect(listar()).rejects.toThrow('só da advogada sênior ou de admin');
      await expect(checklist()).rejects.toThrow('só da advogada sênior ou de admin');
      expect(banco.consultas).not.toContain('casos');
      expect(banco.consultas).not.toContain('checklist_itens');
    }
  });
  it('falha ao ler os papéis recusa o pedido', async () => {
    banco.erroPapeis = true;
    await expect(listar()).rejects.toThrow('Não foi possível conferir o perfil.');
  });
  it('sem login, recusa como antes', async () => {
    await expect(listar(ctx(false))).rejects.toThrow('Não autenticado.');
  });
  it('MANAGER_MCP_DESLIGADO=1 desliga as ferramentas, mesmo para a sênior', async () => {
    banco.papeis = [{ role: 'advogada_senior' }];
    vi.stubEnv('MANAGER_MCP_DESLIGADO', '1');
    await expect(listar()).rejects.toThrow('desligado');
    await expect(checklist()).rejects.toThrow('desligado');
    expect(banco.consultas).toEqual([]);
  });
});
