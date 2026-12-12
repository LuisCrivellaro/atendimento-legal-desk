import { readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * A11b (11/12/2026): conta própria do Luis com o acesso administrativo do escritório, nos mesmos dados, sem os atos de
 * advogado. Dados fictícios. O SQL fica em docs/sql e é aplicado à mão no Lovable, com autorização da Dra.; aqui são
 * conferidos o SQL, as regras de papel e a trava da entrada do WhatsApp com duas contas de gestão.
 */

const supabaseAdmin = { from: vi.fn() };
vi.mock('@tanstack/react-start', () => ({
  createServerFn: () => {
    const b = { middleware: () => b, inputValidator: () => b, handler: (fn: unknown) => fn };
    return b;
  },
}));
vi.mock('@/integrations/supabase/auth-middleware', () => ({ requireSupabaseAuth: {} }));
vi.mock('@/integrations/supabase/client.server', () => ({ supabaseAdmin }));
vi.mock('@/lib/projuris/consultas.server', () => ({ criarConsultasProjuris: vi.fn() }));
vi.mock('@/lib/atendimento/processo-redacao.server', () => ({ redigirNoticiaProcesso: vi.fn() }));

import { salvarEntradaWhatsApp } from '@/lib/atendimento/envio.functions';
import { entradaAbertaEmOutraConta } from '@/lib/atendimento/entrada-whatsapp';
import { canApproveMaterial, canViewOffice, podeDecidirBaseJuridica } from '@/lib/approval-rules';
import { paginaPermitida, soAtendimento } from '@/lib/escritorio';

const raiz = path.resolve(__dirname, '../..');
const ler = (relativo: string) => readFileSync(path.join(raiz, relativo), 'utf8').replace(/\r\n/g, '\n');
const semComentarios = (sql: string) => sql.split('\n').filter((l) => !l.trimStart().startsWith('--')).join('\n');
const aplicar = ler('docs/sql/A11b_acesso_administrativo.sql');
const desfazer = ler('docs/sql/A11b_acesso_administrativo_desfazer.sql');
const a11 = ler('docs/sql/A11_equipe_nos_casos.sql');
const EMAIL = 'lipecrivellaro468@gmail.com';

/** Corpo de uma função do SQL (do CREATE até o fim do corpo). */
function corpo(sql: string, funcao: string) {
  const inicio = sql.indexOf(`CREATE OR REPLACE FUNCTION public.${funcao}(`);
  expect(inicio).toBeGreaterThanOrEqual(0);
  return sql.slice(inicio, sql.indexOf('$function$;', inicio));
}

describe('papel de administração: acesso do escritório sem ato de advogado', () => {
  it('admin vê o escritório inteiro, como a advogada sênior, e não fica preso ao Atendimento', () => {
    expect(canViewOffice(['admin'])).toBe(canViewOffice(['advogada_senior']));
    expect(soAtendimento(['admin'])).toBe(false);
    for (const url of ['/', '/producao', '/auditoria', '/protocolo', '/andamentos', '/clientes', '/configuracoes', '/atendimento']) expect(paginaPermitida(url, ['admin'])).toBe(true);
  });
  it('aprovação jurídica de checklist e minuta só com papel de advogado', () => {
    expect(canApproveMaterial(['admin'])).toBe(false);
    expect(canApproveMaterial(['admin', 'atendente'])).toBe(false);
    expect(canApproveMaterial(['advogada_senior'])).toBe(true);
    expect(canApproveMaterial(['advogado_junior'])).toBe(true);
  });
  it('base jurídica (teses, provas, conferência): só a advogada sênior aprova; a administração propõe', () => {
    expect(podeDecidirBaseJuridica(['advogada_senior'])).toBe(true);
    expect(podeDecidirBaseJuridica(['advogada_senior', 'admin'])).toBe(true);
    for (const papeis of [['admin'], ['advogado_junior'], ['operacoes'], ['atendente'], []]) expect(podeDecidirBaseJuridica(papeis)).toBe(false);
  });
});

describe('SQL da A11b', () => {
  const executavel = semComentarios(aplicar);
  it('roda numa transação e para se A01, A11 ou A03 não estiverem aplicadas', () => {
    expect(executavel.trimStart().startsWith('BEGIN;')).toBe(true);
    expect(executavel.trimEnd().endsWith('COMMIT;')).toBe(true);
    expect(executavel).toContain("to_regclass('public.acesso_liberado') IS NULL");
    expect(executavel).toContain("to_regclass('public.escritorio_conta') IS NULL");
    expect(executavel).toContain("has_function_privilege('anon', 'public.material_status(uuid)', 'EXECUTE')");
  });
  it('dá à conta do e-mail informado só o papel admin, nunca papel de advogado', () => {
    expect(executavel).toContain(`v_email constant text := '${EMAIL}'`);
    expect(executavel).toContain("INSERT INTO public.user_roles (user_id, role) VALUES (v_uid, 'admin')");
    expect(executavel).toContain("VALUES (v_email, 'admin',");
    expect(executavel).not.toMatch(/VALUES\s*\([^)]*'(advogada_senior|advogado_junior)'/);
    // Conta que já tenha papel de advogado: para tudo e pede a conferência da Dra.
    expect(executavel).toMatch(/role IN \('advogada_senior', 'advogado_junior'\)\) THEN\s+RAISE EXCEPTION/);
    // A própria conta do escritório nunca é tratada como a conta nova.
    expect(executavel).toContain('IF v_uid = v_conta THEN');
  });
  it('não abre dados nem enfraquece regras de acesso', () => {
    expect(executavel).not.toMatch(/DISABLE ROW LEVEL SECURITY|USING \(true\)|WITH CHECK \(true\)|\bTO (anon|PUBLIC)\b|CREATE POLICY|DROP POLICY|DELETE FROM|UPDATE public\.(casos|office_workspace)/i);
  });
  it('aprovar exige advogada sênior ou advogado júnior; o resto da função é o da A11', () => {
    const nova = corpo(executavel, 'approve_material');
    expect(nova).toContain("IF NOT (public.has_role(auth.uid(),'advogada_senior') OR public.has_role(auth.uid(),'advogado_junior')) THEN RAISE EXCEPTION");
    const semTrava = (s: string) => s.split('\n').filter((l) => !l.includes('THEN RAISE EXCEPTION') || l.includes("'Tipo inválido'") || l.includes('Caso indisponível') || l.includes('Checklist incompleto') || l.includes('A minuta exige')).join('\n');
    expect(semTrava(nova)).toBe(semTrava(corpo(a11, 'approve_material')));
    const status = corpo(executavel, 'material_status');
    expect(status).toContain("'canApprove',public.has_role(auth.uid(),'advogada_senior') OR public.has_role(auth.uid(),'advogado_junior')");
    // A administração continua vendo o estado da aprovação de qualquer caso.
    expect(status).toContain("v_super := public.has_role(auth.uid(),'advogada_senior') OR public.has_role(auth.uid(),'admin');");
  });
  it('o desfazer tira o admin, a liberação não usada e volta às funções da A11', () => {
    const d = semComentarios(desfazer);
    expect(d).toContain("r.role = 'admin'");
    expect(d).toContain(`lower(btrim(u.email)) = '${EMAIL}'`);
    expect(d).toContain(`DELETE FROM public.acesso_liberado WHERE email = '${EMAIL}' AND usado_em IS NULL`);
    expect(corpo(d, 'approve_material')).toBe(corpo(a11, 'approve_material'));
    expect(corpo(d, 'material_status')).toBe(corpo(a11, 'material_status'));
    expect(d).not.toMatch(/DELETE FROM public\.(casos|office_workspace|legal_approvals|checklist_itens)/i);
  });
});

/* Entrada do WhatsApp com duas contas de gestão ------------------------------------------------------------------ */

const DRA = '9d3c1a2b-4e5f-4a6b-8c7d-0e1f2a3b4c5d';
const LUIS = '1b2c3d4e-5f60-4718-8293-a4b5c6d7e8f9';

function consulta(resultado: () => unknown, aoAtualizar?: (dados: unknown) => void) {
  let atualizando = false;
  const q: Record<string, unknown> = {};
  for (const m of ['select', 'eq', 'in', 'order', 'limit']) q[m] = () => q;
  q['update'] = (v: { dados: unknown }) => { atualizando = true; aoAtualizar?.(v.dados); return q; };
  q['insert'] = (v: { dados: unknown }) => { atualizando = true; aoAtualizar?.(v.dados); return q; };
  const valor = () => (atualizando ? { data: [{ owner_id: 'gravado' }], error: null } : resultado());
  q['maybeSingle'] = async () => valor();
  q['single'] = async () => valor();
  q['then'] = (ok: (v: unknown) => unknown, erro?: (e: unknown) => unknown) => Promise.resolve(valor()).then(ok, erro);
  return q;
}

/** Login de gestão (admin). `conta`: o que conta_escritorio devolve; `null` = função ainda não criada (sem A11). */
function login(userId: string, conta: string | null, gravacoes: unknown[]) {
  return {
    userId,
    claims: {},
    supabase: {
      rpc: async (fn: string, args?: { _role?: string }) => {
        if (fn === 'has_role') return { data: args?._role === 'admin', error: null };
        if (fn === 'conta_escritorio') return conta ? { data: conta, error: null } : { data: null, error: { code: 'PGRST202', message: 'Could not find the function public.conta_escritorio' } };
        return { data: null, error: null };
      },
      from: (tabela: string) => {
        if (tabela === 'profiles') return consulta(() => ({ data: { nome: 'Pessoa Fictícia' }, error: null }));
        if (tabela === 'user_roles') return consulta(() => ({ data: [{ role: 'admin' }], error: null }));
        return consulta(() => ({ data: { dados: {}, updated_at: '2026-12-11T10:00:00Z' }, error: null }), (d) => gravacoes.push(d));
      },
    },
  };
}

function entradasAbertasEm(donos: string[] | 'falha') {
  supabaseAdmin.from.mockImplementation(() => consulta(() => (donos === 'falha' ? { data: null, error: { message: 'timeout' } } : { data: donos.map((owner_id) => ({ owner_id })), error: null })));
}

type Handler = (a: { data: { ativa: boolean }; context: unknown }) => Promise<unknown>;
const salvar = salvarEntradaWhatsApp as unknown as Handler;

describe('entrada do WhatsApp com duas contas de gestão', () => {
  beforeEach(() => supabaseAdmin.from.mockReset());

  it('regra: só conflita com conta diferente da do escritório', () => {
    expect(entradaAbertaEmOutraConta([], DRA)).toBe(false);
    expect(entradaAbertaEmOutraConta([DRA], DRA)).toBe(false);
    expect(entradaAbertaEmOutraConta([DRA], LUIS)).toBe(true);
    expect(entradaAbertaEmOutraConta([DRA, LUIS], DRA)).toBe(true);
  });

  it('com a A11, a administração abre e fecha a entrada na conta do escritório (a mesma da Dra.)', async () => {
    const gravacoes: unknown[] = [];
    entradasAbertasEm([DRA]);
    await expect(salvar({ data: { ativa: true }, context: login(LUIS, DRA, gravacoes) })).resolves.toMatchObject({ ativa: true });
    expect(gravacoes).toHaveLength(1);
    expect(gravacoes[0]).toMatchObject({ entradaWhatsApp: { ativa: true } });
  });

  it('sem a A11, abrir na conta pessoal com a entrada aberta na da Dra. é recusado e nada é gravado', async () => {
    const gravacoes: unknown[] = [];
    entradasAbertasEm([DRA]);
    await expect(salvar({ data: { ativa: true }, context: login(LUIS, null, gravacoes) })).rejects.toThrow('já está aberta em outra conta');
    expect(gravacoes).toHaveLength(0);
  });

  it('falha ao conferir: nada é gravado', async () => {
    const gravacoes: unknown[] = [];
    entradasAbertasEm('falha');
    await expect(salvar({ data: { ativa: true }, context: login(LUIS, DRA, gravacoes) })).rejects.toThrow('Nada foi alterado');
    expect(gravacoes).toHaveLength(0);
  });

  it('fechar a entrada nunca depende da conferência', async () => {
    const gravacoes: unknown[] = [];
    entradasAbertasEm('falha');
    await expect(salvar({ data: { ativa: false }, context: login(DRA, DRA, gravacoes) })).resolves.toMatchObject({ ativa: false });
    expect(supabaseAdmin.from).not.toHaveBeenCalled();
    expect(gravacoes).toHaveLength(1);
  });
});
