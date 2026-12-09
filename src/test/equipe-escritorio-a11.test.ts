import { describe, it, expect } from 'vitest';
import { contaDoEscritorio, conversaDoEscritorio, exigirEquipeDosCasos, funcaoAusente, paginaPermitida, soAtendimento } from '@/lib/escritorio';
import { navegacaoVisivel } from '@/components/navegacao';

/**
 * A11 (plano de 08/12/2026; D01 = login próprio para cada pessoa): a equipe trabalha nos casos da conta do escritório.
 * Antes do SQL da A11 a função `conta_escritorio` não existe e cada login segue com a própria conta, como antes.
 */
const CONTA = '9d3c1a2b-4e5f-4a6b-8c7d-0e1f2a3b4c5d';
const PESSOA = 'pessoa-da-equipe';
type Resposta = { data: unknown; error: { code?: string; message?: string } | null };

function banco(rpc: Resposta, dono?: string, papeis: string[] = []) {
  const consulta = (tabela: string) => {
    const r = tabela === 'casos' ? { data: dono ? { owner_id: dono } : null, error: null } : { data: papeis.map(role => ({ role })), error: null };
    const q = { select: () => q, eq: () => q, maybeSingle: async () => r, then: (ok: (v: unknown) => unknown) => Promise.resolve(r).then(ok) };
    return q;
  };
  return { from: consulta, rpc: async () => rpc } as never;
}
const SEM_SQL: Resposta = { data: null, error: { code: 'PGRST202', message: 'Could not find the function public.conta_escritorio without parameters' } };

describe('conta do escritório', () => {
  it('antes do SQL da A11, cada login usa a própria conta', async () => {
    expect(await contaDoEscritorio(banco(SEM_SQL), PESSOA)).toBe(PESSOA);
    expect(await contaDoEscritorio(banco({ data: null, error: { code: '42883', message: 'function public.conta_escritorio() does not exist' } }), PESSOA)).toBe(PESSOA);
  });
  it('depois do SQL, a equipe usa a conta do escritório', async () => {
    expect(await contaDoEscritorio(banco({ data: CONTA, error: null }), PESSOA)).toBe(CONTA);
  });
  it('fora da equipe a função devolve nada e a pessoa fica com os próprios dados', async () => {
    expect(await contaDoEscritorio(banco({ data: null, error: null }), PESSOA)).toBe(PESSOA);
    expect(await contaDoEscritorio(banco({ data: 'não é uuid', error: null }), PESSOA)).toBe(PESSOA);
  });
  it('outra falha para a ação: nada do escritório vai para a conta pessoal por engano', async () => {
    await expect(contaDoEscritorio(banco({ data: null, error: { code: '57014', message: 'canceling statement due to statement timeout' } }), PESSOA)).rejects.toThrow('conta do escritório');
    expect(funcaoAusente({ code: '57014', message: 'timeout' })).toBe(false);
  });
  it('conversa da própria conta ou da conta do escritório é aceita; de outra conta, não', async () => {
    await expect(conversaDoEscritorio(banco({ data: CONTA, error: null }, CONTA), PESSOA, 'c1')).resolves.toEqual({ ownerId: CONTA, conta: CONTA });
    await expect(conversaDoEscritorio(banco(SEM_SQL, PESSOA), PESSOA, 'c1')).resolves.toEqual({ ownerId: PESSOA, conta: PESSOA });
    await expect(conversaDoEscritorio(banco({ data: CONTA, error: null }, 'outra-conta'), PESSOA, 'c1')).rejects.toThrow('indisponível');
    await expect(conversaDoEscritorio(banco({ data: CONTA, error: null }), PESSOA, 'c1')).rejects.toThrow('indisponível');
  });
});

describe('perfil da atendente (decisão da Dra.: só o Atendimento)', () => {
  it('só atendente (ou sem papel) fica no Atendimento; qualquer papel de caso libera as outras telas', () => {
    expect(soAtendimento(['atendente'])).toBe(true);
    expect(soAtendimento([])).toBe(true);
    for (const papel of ['advogada_senior', 'advogado_junior', 'admin', 'operacoes']) expect(soAtendimento(['atendente', papel])).toBe(false);
  });
  it('portão das telas', () => {
    expect(paginaPermitida('/atendimento', ['atendente'])).toBe(true);
    for (const url of ['/', '/producao', '/auditoria', '/protocolo', '/andamentos', '/clientes', '/contencioso/processos', '/configuracoes']) {
      expect(paginaPermitida(url, ['atendente'])).toBe(false);
      expect(paginaPermitida(url, ['advogado_junior'])).toBe(true);
    }
  });
  it('menu e busca rápida mostram só o Atendimento para a atendente', () => {
    const paginas = (g: ReturnType<typeof navegacaoVisivel>) => g.flatMap(x => x.items.map(i => i.url));
    expect(paginas(navegacaoVisivel(false, true))).toEqual(['/atendimento']);
    const junior = paginas(navegacaoVisivel(false, false));
    expect(junior).toContain('/producao');
    expect(junior).not.toContain('/contencioso/processos');
    expect(paginas(navegacaoVisivel(true, false))).toContain('/contencioso/processos');
  });
  it('funções do caso recusam quem é só atendente', async () => {
    await expect(exigirEquipeDosCasos(banco(SEM_SQL, undefined, ['atendente']), PESSOA)).rejects.toThrow('equipe jurídica');
    await expect(exigirEquipeDosCasos(banco(SEM_SQL, undefined, ['atendente', 'operacoes']), PESSOA)).resolves.toEqual(['atendente', 'operacoes']);
  });
});
