import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { ComponentType } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { AVISO_ACESSO_NAO_LIBERADO, erroNoRetorno, mensagemErroLogin } from '@/lib/acesso-liberado';

/**
 * Cadastro fechado (plano de 08/12/2026, A01): a tela de login não cria conta, o servidor de login só cria a conta de um
 * e-mail liberado pelo escritório (gatilho em docs/sql/A01_cadastro_fechado.sql) e a recusa aparece escrita na tela.
 */

const mocks = vi.hoisted(() => ({
  signUp: vi.fn(),
  signIn: vi.fn(),
  oauth: vi.fn(),
  replace: vi.fn(),
}));
vi.mock('@tanstack/react-router', () => ({
  createFileRoute: () => (opcoes: Record<string, unknown>) => ({ ...opcoes, options: opcoes, useSearch: () => ({}) }),
  useRouter: () => ({ history: { replace: mocks.replace } }),
}));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    auth: {
      getUser: async () => ({ data: { user: null } }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
      signInWithPassword: mocks.signIn,
      signUp: mocks.signUp,
    },
  },
}));
vi.mock('@/integrations/lovable/index', () => ({ lovable: { auth: { signInWithOAuth: mocks.oauth } } }));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

const raiz = path.resolve(__dirname, '../..');
const sql = (arquivo: string) => readFileSync(path.join(raiz, 'docs/sql', arquivo), 'utf8').replace(/\r\n/g, '\n');

async function telaDeLogin() {
  const { Route } = await import('@/routes/auth');
  const Tela = (Route as unknown as { options: { component: ComponentType } }).options.component;
  return render(<Tela />);
}

beforeEach(() => {
  vi.clearAllMocks();
  window.history.replaceState(null, '', '/auth');
});
afterEach(cleanup);

describe('mensagem de erro do login', () => {
  it('recusa do gatilho vira o aviso de acesso não liberado', () => {
    expect(mensagemErroLogin('Database error saving new user')).toBe(AVISO_ACESSO_NAO_LIBERADO);
    expect(mensagemErroLogin('MANAGER ADV: acesso não liberado pelo escritório')).toBe(AVISO_ACESSO_NAO_LIBERADO);
  });
  it('senha errada e falha genérica continuam com os textos de antes', () => {
    expect(mensagemErroLogin('Invalid login credentials')).toBe('E-mail ou senha incorretos.');
    expect(mensagemErroLogin('popup closed')).toBe('Não foi possível entrar. Tente novamente.');
    expect(mensagemErroLogin(undefined)).toBe('Não foi possível entrar. Tente novamente.');
  });
  it('lê o erro do endereço de retorno, na busca ou depois do #', () => {
    expect(erroNoRetorno('?error=server_error&error_description=Database+error+saving+new+user', '')).toBe('Database error saving new user');
    expect(erroNoRetorno('', '#error=server_error&error_description=Database%20error%20saving%20new%20user')).toBe('Database error saving new user');
    expect(erroNoRetorno('?redirect=%2Fatendimento', '')).toBeNull();
  });
});

describe('tela de login sem cadastro', () => {
  it('não oferece criar conta e mantém e-mail, senha e os dois logins sociais', async () => {
    await telaDeLogin();
    expect(screen.queryByText(/Cadastre-se/i)).toBeNull();
    expect(screen.queryByText(/Criar conta/i)).toBeNull();
    expect(screen.getByLabelText('E-mail')).toBeTruthy();
    expect(screen.getByLabelText('Senha')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Continuar com Google' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Continue with Lovable' })).toBeTruthy();
    expect(screen.getByText(/Primeiro acesso\? Peça ao escritório/)).toBeTruthy();
  });
  it('o botão Entrar só faz login, nunca cadastro', async () => {
    mocks.signIn.mockResolvedValue({ error: null });
    await telaDeLogin();
    fireEvent.change(screen.getByLabelText('E-mail'), { target: { value: 'pessoa@exemplo.com' } });
    fireEvent.change(screen.getByLabelText('Senha'), { target: { value: 'segredo-123' } });
    fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));
    await waitFor(() => expect(mocks.signIn).toHaveBeenCalledTimes(1));
    expect(mocks.signUp).not.toHaveBeenCalled();
  });
  it('Google recusado por falta de liberação mostra o aviso na tela', async () => {
    mocks.oauth.mockResolvedValue({ error: new Error('Database error saving new user') });
    await telaDeLogin();
    fireEvent.click(screen.getByRole('button', { name: 'Continuar com Google' }));
    expect((await screen.findByRole('alert')).textContent).toBe(AVISO_ACESSO_NAO_LIBERADO);
  });
  it('retorno do login com o erro do servidor mostra o aviso na tela', async () => {
    window.history.replaceState(null, '', '/auth?error=server_error&error_description=Database+error+saving+new+user');
    await telaDeLogin();
    expect((await screen.findByRole('alert')).textContent).toBe(AVISO_ACESSO_NAO_LIBERADO);
  });
});

describe('SQL do cadastro fechado', () => {
  const aplicar = sql('A01_cadastro_fechado.sql');
  const funcao = aplicar.slice(aplicar.indexOf('CREATE OR REPLACE FUNCTION public.handle_new_user()'), aplicar.indexOf('END $$;'));

  it('recusa a conta antes de gravar perfil ou papel', () => {
    const recusa = funcao.indexOf('RAISE EXCEPTION');
    expect(recusa).toBeGreaterThan(0);
    expect(funcao.indexOf('INSERT INTO public.profiles')).toBeGreaterThan(recusa);
    expect(funcao.indexOf('INSERT INTO public.user_roles')).toBeGreaterThan(recusa);
  });
  it('usa a liberação uma vez só e dá o papel liberado, não um papel fixo', () => {
    expect(funcao).toMatch(/usado_em IS NULL/);
    expect(funcao).toMatch(/SET usado_em = now\(\)/);
    expect(funcao).toMatch(/VALUES \(NEW\.id, v_papel\)/);
    expect(funcao).not.toMatch(/'atendente'/);
  });
  it('conta nova não recebe os casos de demonstração (A13)', () => {
    expect(funcao).not.toMatch(/casos_modelo|INSERT INTO public\.casos|checklist_itens/);
  });
  it('a lista de liberados fica fora do alcance do navegador', () => {
    expect(aplicar).toMatch(/REVOKE ALL ON public\.acesso_liberado FROM PUBLIC, anon, authenticated;/);
    expect(aplicar).toMatch(/ALTER TABLE public\.acesso_liberado ENABLE ROW LEVEL SECURITY;/);
    expect(aplicar).not.toMatch(/CREATE POLICY/);
  });
  it('A13: a lista dos casos de demonstração só lê, e o apagar fica comentado e preso ao nome e ao CPF de demonstração', () => {
    const a13 = sql('A13_casos_demonstracao.sql');
    const ativo = a13.split('\n').filter(l => !l.trim().startsWith('--')).join('\n');
    expect(ativo).not.toMatch(/\b(delete|update|insert|drop|truncate)\b/i);
    expect(ativo).toMatch(/join public\.casos_modelo m on m\.dados->>'nome' = c\.nome and m\.dados->>'cpf' = c\.dados->>'cpf'/);
    expect(a13).toMatch(/-- delete from public\.casos c\n-- where c\.id in \([^)]*\)\n--   and exists \(select 1 from public\.casos_modelo m where m\.dados->>'nome' = c\.nome and m\.dados->>'cpf' = c\.dados->>'cpf'\)/);
  });
  it('o desfazer devolve exatamente a função da migração 0000', () => {
    const migracao = readFileSync(path.join(raiz, 'drizzle/migrations/0000_auth_profiles_casos.sql'), 'utf8').replace(/\r\n/g, '\n');
    const original = migracao.slice(migracao.indexOf('CREATE OR REPLACE FUNCTION public.handle_new_user()'), migracao.indexOf('END $$;', migracao.indexOf('handle_new_user')) + 'END $$;'.length);
    const desfazer = sql('A01_cadastro_fechado_desfazer.sql');
    expect(original.length).toBeGreaterThan(200);
    expect(desfazer).toContain(original);
    expect(desfazer).toMatch(/DROP TABLE IF EXISTS public\.acesso_liberado;/);
  });
});
