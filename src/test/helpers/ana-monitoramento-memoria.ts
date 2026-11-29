import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';

/**
 * `ana_monitoramento` em memória para os testes das automações (tarefas, travas, estado da camada), com os filtros
 * usados pelo código: eq (inclusive `estado->>campo`), like 'prefixo%', gte/lt em `verificado_em`, order, limit,
 * insert (chave primária única), update condicional com `.select('id')` e upsert. As demais tabelas vão para o banco
 * falso original de cada teste.
 */
export interface LinhaMonitoramento { id: string; estado: unknown; verificado_em: string }

export function comMonitoramento<T extends object>(base: T, inicial: LinhaMonitoramento[] = []) {
  const linhas = new Map(inicial.map(l => [l.id, JSON.parse(JSON.stringify(l)) as LinhaMonitoramento]));
  const campo = (l: LinhaMonitoramento, col: string): unknown => {
    if (col === 'id') return l.id;
    if (col === 'verificado_em') return l.verificado_em;
    if (col.startsWith('estado->>')) { const v = (l.estado as Record<string, unknown> | null)?.[col.slice(9)]; return v === undefined || v === null ? undefined : String(v); }
    return undefined;
  };
  const consulta = () => {
    let op: 'select' | 'insert' | 'update' | 'upsert' = 'select';
    let valor: Partial<LinhaMonitoramento> = {};
    let comSelect = false;
    let limite = Infinity;
    let ordem: { col: string; asc: boolean } | undefined;
    const filtros: ((l: LinhaMonitoramento) => boolean)[] = [];
    const exec = (single: boolean) => {
      if (op === 'insert') {
        if (!valor.id || linhas.has(valor.id)) return { error: { message: 'duplicate key value violates unique constraint' }, data: null };
        linhas.set(valor.id, JSON.parse(JSON.stringify({ id: valor.id, estado: valor.estado ?? {}, verificado_em: valor.verificado_em ?? new Date().toISOString() })) as LinhaMonitoramento);
        return { error: null, data: comSelect ? [{ id: valor.id }] : null };
      }
      if (op === 'upsert') {
        if (!valor.id) return { error: { message: 'sem id' }, data: null };
        linhas.set(valor.id, JSON.parse(JSON.stringify({ id: valor.id, estado: valor.estado ?? {}, verificado_em: valor.verificado_em ?? new Date().toISOString() })) as LinhaMonitoramento);
        return { error: null, data: null };
      }
      const alvo = [...linhas.values()].filter(l => filtros.every(f => f(l)));
      if (op === 'update') {
        for (const l of alvo) linhas.set(l.id, JSON.parse(JSON.stringify({ ...l, ...valor, id: l.id })) as LinhaMonitoramento);
        return { error: null, data: comSelect ? alvo.map(l => ({ id: l.id })) : null };
      }
      let lista = alvo;
      if (ordem) { const o = ordem; lista = [...lista].sort((a, b) => String(campo(a, o.col) ?? '').localeCompare(String(campo(b, o.col) ?? '')) * (o.asc ? 1 : -1)); }
      lista = lista.slice(0, limite).map(l => JSON.parse(JSON.stringify(l)) as LinhaMonitoramento);
      if (single) return { error: null, data: lista[0] ?? null };
      return { error: null, data: lista };
    };
    const q = {
      select: (_c?: string) => { if (op !== 'select') comSelect = true; return q; },
      insert: (v: Partial<LinhaMonitoramento>) => { op = 'insert'; valor = v; return q; },
      update: (v: Partial<LinhaMonitoramento>) => { op = 'update'; valor = v; return q; },
      upsert: (v: Partial<LinhaMonitoramento>) => { op = 'upsert'; valor = v; return q; },
      eq: (col: string, v: unknown) => { filtros.push(l => campo(l, col) === String(v)); return q; },
      like: (col: string, padrao: string) => { const p = padrao.replace(/%$/, ''); filtros.push(l => String(campo(l, col) ?? '').startsWith(p)); return q; },
      gte: (col: string, v: string) => { filtros.push(l => String(campo(l, col) ?? '') >= v); return q; },
      lt: (col: string, v: string) => { filtros.push(l => String(campo(l, col) ?? '') < v); return q; },
      order: (col: string, o?: { ascending?: boolean }) => { ordem = { col, asc: o?.ascending !== false }; return q; },
      limit: (n: number) => { limite = n; return q; },
      maybeSingle: async () => exec(true),
      single: async () => exec(true),
      then: (ok: (v: unknown) => unknown, erro?: (e: unknown) => unknown) => Promise.resolve(exec(false)).then(ok, erro),
    };
    return q;
  };
  const original = base as unknown as { from: (t: string) => unknown; rpc?: unknown };
  const db = new Proxy(base, {
    get(alvo, prop, recv) {
      if (prop === 'from') return (t: string) => (t === 'ana_monitoramento' ? consulta() : original.from.call(alvo, t));
      return Reflect.get(alvo, prop, recv);
    },
  });
  return {
    db: db as unknown as SupabaseClient<Database>,
    linhas,
    tarefa: <E = Record<string, unknown>>(prefixo: string) => [...linhas.values()].filter(l => l.id.startsWith(prefixo)).map(l => l.estado as E),
  };
}
