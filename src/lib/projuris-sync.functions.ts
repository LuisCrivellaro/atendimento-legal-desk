import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { contaDoEscritorio } from '@/lib/escritorio';

export const monitorarProjuris = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
    // A11: a cópia do ProJuris fica na conta do escritório (a mesma que a Anne e o monitor usam).
    const conta = await contaDoEscritorio(context.supabase, context.userId);
  const roles = await context.supabase.from('user_roles').select('role').eq('user_id', context.userId);
  if (roles.error || !roles.data.some(r => r.role === 'admin' || r.role === 'advogada_senior')) return { autorizado: false as const };
  const { lerBase } = await import('./projuris/base.server');
  const { processosDaBase } = await import('./projuris/base');
  const { numeroIdentificadorProcesso } = await import('./projuris/diretorio');
  const { base, estado } = await lerBase(context.supabase, conta);
  const [sync, versoes] = await Promise.all([
    context.supabase.from('projuris_sync_processos').select('*').eq('owner_id', conta),
    context.supabase.from('projuris_movimento_versoes').select('id', { count: 'exact', head: true }).eq('owner_id', conta),
  ]);
  if (sync.error || versoes.error) throw new Error('Monitoramento indisponível.');
  return { autorizado: true as const, ultima: estado?.sincronizado_em ?? null, erro: estado?.erro ?? null, sincronizando: !!estado?.lease_ate && Date.parse(estado.lease_ate) > Date.now(), clientes: base?.lista.length ?? 0, versoes: versoes.count ?? 0,
    processos: base ? processosDaBase(base).map(p => ({ codigo: Number(p['codigoProcesso']), numero: numeroIdentificadorProcesso(p) ?? 'Identificador pendente', cliente: base.lista.filter(c => base.processos[String(c.codigo)]?.some(x => x['codigoProcesso'] === p['codigoProcesso'])).map(c => c.nomeExibicao ?? c.nome).join(' / '), estado: sync.data.find(s => s.codigo_processo === p['codigoProcesso']) ?? null })) : [] };
});
export const sincronizarProjurisManual = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator(z.object({ codigo: z.number().int().positive().optional() })).handler(async ({ context, data }) => {
    // A11: a cópia do ProJuris fica na conta do escritório (a mesma que a Anne e o monitor usam).
    const conta = await contaDoEscritorio(context.supabase, context.userId);
    const roles = await context.supabase.from('user_roles').select('role').eq('user_id', context.userId);
    if (roles.error || !roles.data.some(r => r.role === 'admin' || r.role === 'advogada_senior')) throw new Error('Sincronização reservada à advogada sênior ou administração.');
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const { sincronizarBase, sincronizarProcesso } = await import('./projuris/base.server');
    if (data.codigo) return sincronizarProcesso(supabaseAdmin, conta, data.codigo);
    const b = await sincronizarBase(supabaseAdmin, conta);
    return { ok: true as const, novas: b.lista.length, total: b.lista.length };
  });

export const historicoAndamentosProjuris = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator(z.object({ codigo: z.number().int().positive() })).handler(async ({ context, data }) => {
    // A11: a cópia do ProJuris fica na conta do escritório (a mesma que a Anne e o monitor usam).
    const conta = await contaDoEscritorio(context.supabase, context.userId);
    const roles = await context.supabase.from('user_roles').select('role').eq('user_id', context.userId);
    if (roles.error || !roles.data.some(r => r.role === 'admin' || r.role === 'advogada_senior')) throw new Error('Histórico restrito.');
    const r = await context.supabase.from('projuris_movimento_versoes').select('id,dados,identificado_em,origem').eq('owner_id', conta).eq('codigo_processo', data.codigo).order('identificado_em', { ascending: false }).limit(500);
    if (r.error) throw new Error('Histórico indisponível.');
    return r.data;
  });