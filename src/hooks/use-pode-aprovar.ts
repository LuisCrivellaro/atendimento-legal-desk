import { useQuery } from '@tanstack/react-query';
import { Route as AuthRoute } from '@/routes/_authenticated/route';
import { supabase } from '@/integrations/supabase/client';

/**
 * Advogada sênior ou administração (quem aprova versões do Treinamento e da base jurídica e exporta dados de cliente).
 * Só esconde ou mostra botões: quem decide é o servidor, que confere o papel de novo.
 */
export function usePodeAprovar() {
  const { user } = AuthRoute.useRouteContext();
  const roles = useQuery({
    queryKey: ['attendance-roles', user.id],
    queryFn: async () => {
      const r = await supabase.from('user_roles').select('role').eq('user_id', user.id);
      if (r.error) throw r.error;
      return r.data.map((x) => x.role);
    },
  });
  return roles.data?.some((x) => x === 'admin' || x === 'advogada_senior') ?? false;
}
