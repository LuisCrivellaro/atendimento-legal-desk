import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';

/**
 * A14 + A15 (plano de 08/12/2026): etapas do caso gravadas no evento certo, aprovações que só caem quando o conteúdo
 * jurídico muda, arquivo recebido que não some ao salvar e Painel da sênior com a aprovação lida com o login dela.
 * O SQL fica em docs/sql e é aplicado à mão no Lovable; estes testes conferem o texto dele e o código.
 */

const mock = vi.hoisted(() => ({ salvo: undefined as unknown, gravado: [] as unknown[] }));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { dados: mock.salvo, updated_at: 'v1' }, error: null }) }) }),
      update: (valor: unknown) => { mock.gravado.push(valor); return { eq: () => ({ eq: () => ({ select: async () => ({ data: [{ owner_id: 'owner' }], error: null }) }) }) }; },
    }),
  },
}));
vi.mock('@tanstack/react-start', () => ({
  createServerFn: () => {
    const b = { middleware: () => b, inputValidator: () => b, handler: (fn: unknown) => fn };
    return b;
  },
}));
vi.mock('@/integrations/supabase/auth-middleware', () => ({ requireSupabaseAuth: {} }));
const admin = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('@/integrations/supabase/client.server', () => ({ supabaseAdmin: admin }));

import { ETAPA, etapaDepois, etapaValida } from '@/lib/etapas-caso';
import { defaultState, manterArquivosDoServidor, type CaseFile, type OfficeCase, type OfficeState } from '@/lib/office';
import { saveOffice } from '@/lib/office-store';
import { officeDashboard } from '@/lib/office.functions';

const raiz = path.resolve(__dirname, '../..');
const ler = (relativo: string) => readFileSync(path.join(raiz, relativo), 'utf8').replace(/\r\n/g, '\n');

describe('A14 · etapas do caso', () => {
  it('cada evento leva à etapa em andamento e o caso nunca volta', () => {
    expect(etapaDepois(2, 'checklist-aprovado')).toBe(ETAPA.producao);
    expect(etapaDepois(3, 'enviado-auditoria')).toBe(ETAPA.auditoriaIA);
    expect(etapaDepois(4, 'auditoria-ia')).toBe(ETAPA.auditoriaHumana);
    expect(etapaDepois(5, 'auditoria-validada')).toBe(ETAPA.autuacao);
    expect(etapaDepois(6, 'protocolo-registrado')).toBe(ETAPA.protocolo);
    expect(etapaDepois(7, 'protocolo-confirmado')).toBe(ETAPA.cadastroProjuris);
    expect(etapaDepois(8, 'processo-no-projuris')).toBe(ETAPA.andamentos);
    expect(etapaDepois(7, 'checklist-aprovado')).toBe(7);
    expect(etapaDepois(9, 'auditoria-ia')).toBe(9);
  });
  it('auditoria validada sem a IA, ou confirmação sem salvar antes, ainda avança até o evento', () => {
    expect(etapaDepois(4, 'auditoria-validada')).toBe(ETAPA.autuacao);
    expect(etapaDepois(6, 'protocolo-confirmado')).toBe(ETAPA.cadastroProjuris);
  });
  it('dados do protocolo salvos antes da auditoria validada não avançam; processo no ProJuris só depois da confirmação', () => {
    expect(etapaDepois(5, 'protocolo-registrado')).toBe(5);
    expect(etapaDepois(7, 'processo-no-projuris')).toBe(7);
  });
  it('etapa gravada fora do intervalo vira um número válido', () => {
    expect(etapaValida(undefined)).toBe(0);
    expect(etapaValida(12)).toBe(9);
    expect(etapaValida(-1)).toBe(0);
    expect(etapaValida(3.7)).toBe(3);
  });
  it('as telas avançam a etapa no evento, e ninguém grava número solto', () => {
    const producao = ler('src/components/office/production.tsx');
    const auditoria = ler('src/components/office/audit.tsx');
    const protocolo = ler('src/components/office/protocol.tsx');
    expect(producao).toContain("o.avancarEtapa(c.id, 'checklist-aprovado')");
    expect(producao).toContain("o.avancarEtapa(c.id, 'enviado-auditoria')");
    expect(auditoria).toContain("o.avancarEtapa(c.id, 'auditoria-ia')");
    expect(auditoria).toContain("o.avancarEtapa(c.id, 'auditoria-validada')");
    expect(protocolo).toContain("o.avancarEtapa(c.id, 'protocolo-registrado')");
    expect(protocolo).toContain("o.avancarEtapa(c.id, 'protocolo-confirmado')");
    for (const t of [producao, auditoria, protocolo]) expect(t).not.toMatch(/setPipeline/);
  });
});

const arquivo = (id: string, extra: Partial<CaseFile> = {}): CaseFile => ({ id, nome: `${id}.pdf`, path: `o/c/${id}.pdf`, mime: 'application/pdf', bytes: 10, hash: id, revisado: false, contrato: false, ...extra });

describe('A15 · arquivo recebido não some ao salvar', () => {
  const lido: Record<string, OfficeCase> = { c1: { peticao: 'Minuta', arquivos: [arquivo('a'), arquivo('b')] } };
  it('arquivo que o servidor acrescentou depois da leitura fica', () => {
    const proximo = { c1: { ...lido['c1'], peticao: 'Minuta nova' } };
    const banco = { c1: { ...lido['c1'], arquivos: [arquivo('a'), arquivo('b'), arquivo('novo')] } };
    const r = manterArquivosDoServidor(proximo, lido, banco);
    expect(r['c1']?.peticao).toBe('Minuta nova');
    expect(r['c1']?.arquivos?.map(f => f.id)).toEqual(['a', 'b', 'novo']);
  });
  it('arquivo que a tela tirou de propósito continua fora, e a conferência da tela vale', () => {
    const proximo = { c1: { ...lido['c1'], arquivos: [arquivo('a', { revisado: true })] } };
    const r = manterArquivosDoServidor(proximo, lido, lido);
    expect(r['c1']?.arquivos).toEqual([arquivo('a', { revisado: true })]);
  });
  it('caso que só o servidor tem entra inteiro; caso novo dos dois lados junta os arquivos', () => {
    const banco = { ...lido, c2: { arquivos: [arquivo('x')] }, c3: { arquivos: [arquivo('y')] } };
    const proximo = { ...lido, c3: { fatos: 'Fatos', arquivos: [arquivo('z')] } };
    const r = manterArquivosDoServidor(proximo, lido, banco);
    expect(r['c2']).toEqual({ arquivos: [arquivo('x')] });
    expect(r['c3']).toEqual({ fatos: 'Fatos', arquivos: [arquivo('z'), arquivo('y')] });
  });
  it('sem a leitura de origem, o salvamento grava o que a tela mandou (como antes)', () => {
    const proximo = { c1: { peticao: 'X' } };
    expect(manterArquivosDoServidor(proximo, undefined, { c1: { arquivos: [arquivo('a')] } })).toBe(proximo);
  });
  it('saveOffice usa a leitura de origem e mantém o arquivo do WhatsApp', async () => {
    const base: OfficeState = { ...defaultState, casos: lido };
    mock.salvo = { ...base, casos: { c1: { ...lido['c1'], arquivos: [arquivo('a'), arquivo('b'), arquivo('whatsapp')] } } };
    await saveOffice('owner', { ...base, casos: { c1: { ...lido['c1'], fatos: 'Fatos novos' } } }, base);
    const gravado = mock.gravado.at(-1) as { dados: OfficeState };
    expect(gravado.dados.casos['c1']?.fatos).toBe('Fatos novos');
    expect(gravado.dados.casos['c1']?.arquivos?.map(f => f.id)).toEqual(['a', 'b', 'whatsapp']);
  });
});

describe('A15 · Painel da sênior com a aprovação real', () => {
  it('material_status é lido com o login de quem pede, mesmo vendo o escritório inteiro', async () => {
    const rpc = vi.fn(async () => ({ data: { checklist: true, draft: false }, error: null }));
    const tabela = (dados: unknown[]) => {
      const q = { select: () => q, order: () => q, eq: () => q, range: () => q, then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: dados, error: null }).then(ok) };
      return q;
    };
    const linhas: Record<string, unknown[]> = {
      user_roles: [{ role: 'advogada_senior' }],
      casos: ['c1', 'c2', 'c3'].map(id => ({ id, owner_id: 'outra', nome: 'Cliente', etapa: 'producao', updated_at: '2026-12-08T10:00:00Z', etapaPipeline: 3 })),
      office_workspace: [], profiles: [], checklist_itens: [], legal_approvals: [{ caso_id: 'c1' }, { caso_id: 'c1' }],
    };
    const fromAdmin = vi.fn((t: string) => tabela(linhas[t] ?? []));
    Object.assign(admin, { from: fromAdmin, rpc: admin.rpc });
    const contexto = { userId: 'senior', supabase: { from: (t: string) => tabela(linhas[t] ?? []), rpc } };
    const painel = await (officeDashboard as unknown as (a: { context: unknown }) => Promise<{ cases: { checklistApproved: boolean }[] }>)({ context: contexto });
    expect(rpc).toHaveBeenCalledWith('material_status', { p_case: 'c1' });
    // 15/12/2026: caso sem aprovação registrada não gasta uma chamada ao banco (eram 415 por minuto em cada tela).
    expect((rpc.mock.calls as unknown as [string][]).filter(([nome]) => nome === 'material_status')).toHaveLength(1);
    expect(admin.rpc).not.toHaveBeenCalled();
    expect(painel.cases.map(c => c.checklistApproved)).toEqual([true, false, false]);
  });
  it('falha ao ler as aprovações não mostra zero: o painel avisa e mantém o que estava na tela', async () => {
    const tabela = (dados: unknown[], error: unknown = null) => {
      const q = { select: () => q, order: () => q, eq: () => q, range: () => q, then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: error ? null : dados, error }).then(ok) };
      return q;
    };
    const linhas: Record<string, unknown[]> = { user_roles: [{ role: 'advogada_senior' }] };
    Object.assign(admin, { from: (t: string) => tabela(linhas[t] ?? [], t === 'legal_approvals' ? new Error('fora') : null), rpc: admin.rpc });
    const contexto = { userId: 'senior', supabase: { from: (t: string) => tabela(linhas[t] ?? []), rpc: async () => ({ data: null, error: null }) } };
    await expect((officeDashboard as unknown as (a: { context: unknown }) => Promise<unknown>)({ context: contexto })).rejects.toThrow('Não foi possível atualizar o painel.');
  });
});

describe('A14 + A15 · SQL do banco', () => {
  const sql = ler('docs/sql/A14_A15_aprovacoes_e_etapas.sql');
  const desfazer = ler('docs/sql/A14_A15_aprovacoes_e_etapas_desfazer.sql');
  const corpo = (texto: string, funcao: string) => texto.slice(texto.indexOf(`FUNCTION public.${funcao}(`)).split('$$;')[0] ?? '';
  it('roda numa transação só', () => {
    expect(sql).toMatch(/^BEGIN;$/m);
    expect(sql).toMatch(/^COMMIT;$/m);
    expect(desfazer).toMatch(/^BEGIN;$/m);
  });
  it('a versão da minuta é só o conteúdo jurídico: nada de mensagens, Anne, avisos, pendências ou arquivo novo', () => {
    const revisao = corpo(sql, 'material_revision');
    for (const campo of ['peticao', 'memorial', 'fatos', 'fontes', 'area', 'nome', 'cpf', 'rg', 'endereco']) expect(revisao).toContain(`'${campo}'`);
    for (const campo of ['mensagens', 'agenteAna', 'avisosEquipe', 'pendencias', 'timeline']) expect(revisao).not.toContain(campo);
    expect(revisao).not.toMatch(/c\.dados\s+-\s/);
    expect(revisao).toContain("WHERE f->>'revisado' = 'true'");
  });
  it('as aprovações que valem hoje ganham cópia com a versão nova, registrada para desfazer', () => {
    const antes = sql.indexOf('CREATE TEMP TABLE a14_validas');
    const troca = sql.indexOf('CREATE OR REPLACE FUNCTION public.material_revision');
    const copia = sql.indexOf('INSERT INTO public.legal_approvals');
    expect(antes).toBeGreaterThan(0);
    expect(antes).toBeLessThan(troca);
    expect(troca).toBeLessThan(copia);
    expect(sql).toContain('INSERT INTO public.a14_aprovacoes_migradas (original_id, nova_id)');
    expect(desfazer).toContain('DELETE FROM public.legal_approvals a USING public.a14_aprovacoes_migradas m WHERE a.id = m.nova_id;');
  });
  it('a aprovação do admin conta', () => {
    expect(corpo(sql, 'material_approved')).toContain("r.role IN ('advogada_senior', 'advogado_junior', 'admin')");
  });
  it('a trava do banco cobre as etapas 6 a 9', () => {
    const guarda = corpo(sql, 'guard_legal_advance');
    expect(guarda).toMatch(/stage >= 6 AND NOT public\.validacao_juridica_vigente\(NEW\.owner_id, NEW\.id, 'audit'\)/);
    expect(guarda).toMatch(/stage >= 8 AND NOT public\.validacao_juridica_vigente\(NEW\.owner_id, NEW\.id, 'protocol'\)/);
    expect(guarda).toContain("stage >= 3 AND NOT public.material_approved(NEW.owner_id, NEW.id, 'checklist')");
    expect(sql).toContain('REVOKE ALL ON FUNCTION public.validacao_juridica_vigente(uuid, uuid, text) FROM PUBLIC, anon, authenticated;');
  });
  it('desfazer volta as funções das migrações 0003 e 0004', () => {
    const m0003 = ler('drizzle/migrations/0003_material_approval_gates.sql');
    const m0004 = ler('drizzle/migrations/0004_harden_approval_insert_gates.sql');
    const so = (t: string) => t.replace(/\s+/g, ' ');
    expect(so(desfazer)).toContain(so(corpo(m0003, 'material_revision')));
    expect(so(desfazer)).toContain(so(corpo(m0003, 'material_approved')));
    expect(so(desfazer)).toContain(so(corpo(m0004, 'guard_legal_advance')));
    expect(desfazer).toContain('DROP FUNCTION IF EXISTS public.validacao_juridica_vigente(uuid, uuid, text);');
  });
});
