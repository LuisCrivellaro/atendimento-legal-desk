import { useQuery } from '@tanstack/react-query';
import { Route as AuthRoute } from '@/routes/_authenticated/route';
import { supabase } from '@/integrations/supabase/client';
import { podeDecidirBaseJuridica } from '@/lib/approval-rules';

/** Papéis de quem está conectado (uma leitura só, dividida pelos dois ganchos abaixo). */
function usePapeisConectados() {
  const { user } = AuthRoute.useRouteContext();
  return useQuery({
    queryKey: ['attendance-roles', user.id],
    queryFn: async () => {
      const r = await supabase.from('user_roles').select('role').eq('user_id', user.id);
      if (r.error) throw r.error;
      return r.data.map((x) => x.role);
    },
  });
}

/**
 * Advogada sênior ou administração (quem aprova versões do Treinamento e exporta dados de cliente).
 * Só esconde ou mostra botões: quem decide é o servidor, que confere o papel de novo.
 */
export function usePodeAprovar() {
  return usePapeisConectados().data?.some((x) => x === 'admin' || x === 'advogada_senior') ?? false;
}

/** Quem aprova a base jurídica (conteúdo jurídico): só a advogada sênior (A11b, 11/12/2026). */
export function usePodeDecidirBaseJuridica() {
  return podeDecidirBaseJuridica(usePapeisConectados().data ?? []);
}
