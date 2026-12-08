import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';

/**
 * A03 (plano de 08/12/2026): o registro de auditoria grava quem está logado, e as funções com acesso privilegiado não
 * aceitam visitante sem login. As internas não aceitam chamada direta. O SQL fica em docs/sql e é aplicado à mão no
 * Lovable; estes testes conferem o SQL e o servidor.
 */

vi.mock('@tanstack/react-start', () => ({
  createServerFn: () => {
    const b = { middleware: () => b, inputValidator: () => b, handler: (fn: unknown) => fn };
    return b;
  },
}));
vi.mock('@/integrations/supabase/auth-middleware', () => ({ requireSupabaseAuth: {} }));
vi.mock('@/integrations/supabase/client.server', () => ({ supabaseAdmin: {} }));
vi.mock('@/lib/projuris/consultas.server', () => ({ criarConsultasProjuris: vi.fn() }));
vi.mock('@/lib/atendimento/processo-redacao.server', () => ({ redigirNoticiaProcesso: vi.fn() }));

import { registrarAuditoria } from '@/lib/atendimento/envio.functions';

const raiz = path.resolve(__dirname, '../..');
const ler = (relativo: string) => readFileSync(path.join(raiz, relativo), 'utf8').replace(/\r\n/g, '\n');
const aplicar = ler('docs/sql/A03_permissoes_auditoria.sql');
const desfazer = ler('docs/sql/A03_permissoes_auditoria_desfazer.sql');

/** Todos os `rpc('nome'` do código do sistema (fora dos testes). */
function rpcsDoSistema(): Set<string> {
  const nomes = new Set<string>();
  const visitar = (pasta: string) => {
    for (const item of readdirSync(pasta)) {
      const caminho = path.join(pasta, item);
      if (statSync(caminho).isDirectory()) { if (item !== 'test') visitar(caminho); continue; }
      if (!/\.(ts|tsx)$/.test(item) || item === 'types.ts') continue;
      for (const m of readFileSync(caminho, 'utf8').matchAll(/rpc\(\s*['"]([a-z_]+)['"]/g)) nomes.add(m[1]!);
    }
  };
  visitar(path.join(raiz, 'src'));
  return nomes;
}

/** Funções de que a SQL tira a execução de um papel. */
function revogadas(papel: 'anon' | 'authenticated'): string[] {
  return [...aplicar.matchAll(/REVOKE EXECUTE ON FUNCTION public\.([a-z_]+)\([^)]*\) FROM ([^;]+);/g)]
    .filter(m => m[2]!.split(',').map(s => s.trim()).includes(papel))
    .map(m => m[1]!);
}

describe('registro de auditoria pedido pela tela', () => {
  it('grava o nome e os papéis de quem está logado, não o que a tela mandou', async () => {
    const rpc = vi.fn().mockResolvedValue({ error: null });
    const supabase = {
      rpc,
      from: (tabela: string) => {
        const q = {
          select: () => q,
          eq: () => q,
          maybeSingle: async () => ({ data: tabela === 'profiles' ? { nome: 'Dra. Teste' } : null, error: null }),
          then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: [{ role: 'advogada_senior' }], error: null }).then(ok),
        };
        return q;
      },
    };
    const chamar = registrarAuditoria as unknown as (a: { data: Record<string, unknown>; context: { supabase: unknown; userId: string } }) => Promise<unknown>;
    await chamar({ data: { ator: 'Outra Pessoa', perfil: 'sistema', acao: 'teste', resumo: 'Resumo', status: 'sucesso' }, context: { supabase, userId: 'usuario-teste' } });
    expect(rpc).toHaveBeenCalledWith('registrar_audit_log', expect.objectContaining({ p_ator: 'Dra. Teste', p_perfil: 'advogada_senior', p_acao: 'teste' }));
  });
});

describe('SQL da A03', () => {
  const funcao = aplicar.slice(aplicar.indexOf('CREATE OR REPLACE FUNCTION public.registrar_audit_log'), aplicar.indexOf('$$;'));

  it('com login de pessoa, autor e perfil vêm do banco e o id fica gravado', () => {
    expect(funcao).toMatch(/SELECT auth\.uid\(\) AS id/);
    expect(funcao).toMatch(/ELSE left\(coalesce\(nullif\(btrim\(p\.nome\), ''\), 'usuário'\), 60\)/);
    expect(funcao).toMatch(/FROM public\.user_roles r WHERE r\.user_id = u\.id/);
    expect(funcao).toMatch(/usuario_id\)/);
  });
  it('sem login de pessoa (Anne, rotinas, webhook), o autor informado continua valendo', () => {
    expect(funcao).toMatch(/CASE WHEN u\.id IS NULL THEN left\(coalesce\(p_ator, ''\), 60\)/);
    expect(funcao).toMatch(/CASE WHEN u\.id IS NULL THEN left\(coalesce\(p_perfil, ''\), 60\)/);
  });
  it('visitante sem login perde todas as funções privilegiadas que o sistema chama', () => {
    const anon = revogadas('anon');
    for (const f of ['registrar_audit_log', 'material_status', 'approve_material', 'draft_approval_queue', 'schedule_draft_review', 'has_role', 'material_revision', 'material_approved', 'destino_canal']) {
      expect(anon).toContain(f);
    }
  });
  it('nenhuma função que o sistema chama perde a execução para quem está logado', () => {
    const usadas = rpcsDoSistema();
    expect(usadas.has('registrar_audit_log')).toBe(true);
    for (const f of revogadas('authenticated')) expect(usadas.has(f), `${f} ainda é chamada pelo sistema`).toBe(false);
  });
  it('o acesso do servidor (service_role) continua em todas', () => {
    for (const f of [...new Set([...revogadas('anon'), ...revogadas('authenticated')])]) {
      expect(aplicar).toMatch(new RegExp(`GRANT EXECUTE ON FUNCTION public\\.${f}\\([^)]*\\) TO [^;]*service_role;`));
    }
  });
  it('o desfazer devolve a função da migração 0007 e as permissões', () => {
    const migracao = ler('drizzle/migrations/0007_atendimento_canais_config_contatos_audit.sql');
    const inicio = migracao.indexOf('create or replace function public.registrar_audit_log');
    const original = migracao.slice(inicio, migracao.indexOf('$$;', inicio) + 3);
    expect(original.length).toBeGreaterThan(200);
    expect(desfazer).toContain(original);
    for (const f of [...new Set([...revogadas('anon'), ...revogadas('authenticated')])]) {
      expect(desfazer).toMatch(new RegExp(`GRANT EXECUTE ON FUNCTION public\\.${f}\\([^)]*\\) TO anon, authenticated;`));
    }
  });
});
