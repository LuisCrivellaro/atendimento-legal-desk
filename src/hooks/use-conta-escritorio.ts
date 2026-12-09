import { queryOptions, useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { contaDoEscritorio } from '@/lib/escritorio';

/**
 * A11: conta do escritório de quem está conectado. É nela que ficam a área de trabalho, os casos e os arquivos que a
 * equipe divide. Antes do SQL da A11 ser aplicado, é a própria conta (o sistema funciona como antes).
 */
export const consultaContaEscritorio = (userId: string) => queryOptions({
  queryKey: ['conta-escritorio', userId],
  queryFn: () => contaDoEscritorio(supabase, userId),
  staleTime: 30 * 60_000,
});

export function useContaEscritorio(userId: string) {
  return useQuery(consultaContaEscritorio(userId));
}
