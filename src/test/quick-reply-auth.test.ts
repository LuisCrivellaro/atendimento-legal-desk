import { describe, it, expect, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ resolve: vi.fn() }));
vi.mock('@tanstack/react-start', () => ({ createServerFn: () => {
  const builder = { middleware: () => builder, inputValidator: () => builder, handler: (fn: unknown) => fn }; return builder;
} }));
vi.mock('@/integrations/supabase/auth-middleware', () => ({ requireSupabaseAuth: {} }));
vi.mock('@/lib/atendimento/quick-reply-calendar.server', () => ({ resolveReplyCalendar: mocks.resolve }));
import { consultarDadosMensagem } from '@/lib/atendimento/quick-reply-calendar.functions';
describe('Leitura segura das mensagens', () => {
  it('recusa caso de outro proprietário antes de consultar a agenda', async () => {
    mocks.resolve.mockClear();
    // A11: caso de outra conta (nem a própria nem a do escritório) é recusado antes da agenda.
    const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ error: null, data: { owner_id: 'outra' } }), single: async () => ({ error: { message: 'denied' }, data: null }) };
    const handler = consultarDadosMensagem as unknown as (arg: unknown) => Promise<unknown>;
    await expect(handler({ data: { casoId: 'case', atalho: 'consulta' }, context: { userId: 'owner', supabase: { from: () => q, rpc: async () => ({ data: null, error: { code: 'PGRST202', message: 'Could not find the function' } }) } } })).rejects.toThrow('indisponível');
    expect(mocks.resolve).not.toHaveBeenCalled();
  });
});