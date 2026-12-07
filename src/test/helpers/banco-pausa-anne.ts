/* eslint-disable @typescript-eslint/no-explicit-any -- dublê do Supabase, como nos demais testes de servidor. */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';

/**
 * Banco em memória para os testes da pausa geral da Anne (07/12/2026): tabelas como listas de linhas, filtros `eq`/`in`
 * de verdade, update condicional (CAS de `casos` por `updated_at`), upsert/insert por `id`, `range` para leituras em
 * páginas, `has_role` lido de `user_roles` e auditoria guardada. `semPermissao` simula a política de linha (RLS) que
 * não deixa a pessoa gravar a tabela: o update devolve zero linhas.
 */
export type Linha = Record<string, unknown>;
const copia = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

export function bancoPausa(inicial: Record<string, Linha[]>, opcoes: { semPermissao?: string[] } = {}) {
  const tabelas: Record<string, Linha[]> = Object.fromEntries(Object.entries(inicial).map(([k, v]) => [k, v.map(l => ({ ...l }))]));
  const audit: Record<string, unknown>[] = [];
  const from = (tabela: string) => {
    let op: 'select' | 'update' | 'upsert' | 'insert' = 'select';
    let valor: Linha = {};
    let devolver = false;
    let inicio = 0;
    let limite = Infinity;
    const filtros: ((l: Linha) => boolean)[] = [];
    const exec = (unica: boolean) => {
      const linhas = (tabelas[tabela] ??= []);
      if (op === 'upsert' || op === 'insert') {
        const i = linhas.findIndex(l => l['id'] === valor['id']);
        if (op === 'insert' && i >= 0) return { data: null, error: { message: 'duplicate key value violates unique constraint' } };
        if (i >= 0) linhas[i] = { ...linhas[i], ...copia(valor) };
        else linhas.push(copia(valor));
        return { data: devolver ? [{ id: valor['id'] }] : null, error: null };
      }
      const alvo = linhas.filter(l => filtros.every(f => f(l)));
      if (op === 'update') {
        if (opcoes.semPermissao?.includes(tabela)) return { data: [], error: null };
        for (const l of alvo) Object.assign(l, copia(valor));
        return { data: devolver ? alvo.map(l => ({ id: l['id'] })) : null, error: null };
      }
      const lista = alvo.slice(inicio, inicio + limite).map(l => copia(l));
      return unica ? { data: lista[0] ?? null, error: null } : { data: lista, error: null };
    };
    const q: any = {
      select: () => { if (op !== 'select') devolver = true; return q; },
      update: (v: Linha) => { op = 'update'; valor = v; return q; },
      upsert: (v: Linha) => { op = 'upsert'; valor = v; return q; },
      insert: (v: Linha) => { op = 'insert'; valor = v; return q; },
      eq: (c: string, v: unknown) => { filtros.push(l => l[c] === v); return q; },
      in: (c: string, vs: unknown[]) => { filtros.push(l => vs.includes(l[c])); return q; },
      gte: () => q, lt: () => q, like: () => q, order: () => q,
      limit: (n: number) => { limite = n; return q; },
      range: (a: number, b: number) => { inicio = a; limite = b - a + 1; return q; },
      maybeSingle: async () => exec(true),
      single: async () => { const r = exec(true); return r.data ? r : { data: null, error: { message: 'nenhuma linha' } }; },
      then: (ok: (v: unknown) => unknown, erro?: (e: unknown) => unknown) => Promise.resolve(exec(false)).then(ok, erro),
    };
    return q;
  };
  const rpc = async (nome: string, args: Record<string, unknown>) => {
    if (nome === 'has_role') return { data: (tabelas['user_roles'] ?? []).some(r => r['user_id'] === args['_user_id'] && r['role'] === args['_role']), error: null };
    if (nome === 'registrar_audit_log') { audit.push(args); return { data: null, error: null }; }
    return { data: null, error: null };
  };
  return {
    db: { from, rpc } as unknown as SupabaseClient<Database>,
    tabelas,
    audit,
    config: () => tabelas['atendimento_canal_config']?.[0],
    registro: () => tabelas['ana_monitoramento']?.find(l => l['id'] === 'anne-pausa-geral')?.['estado'] as Record<string, unknown> | undefined,
  };
}
