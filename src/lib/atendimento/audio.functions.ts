import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { BUCKET_AUDIO, URL_AUDIO_SEGUNDOS, audioDaMensagem, caminhoDaConversa } from './audio';
import type { Conversa } from '../mock-data';

/**
 * URL assinada de curta duração (5 minutos) para tocar um áudio da conversa no Atendimento (07/12/2026).
 * O acesso é decidido pela leitura da conversa com o login de quem pede (RLS de `casos`: hoje, só o dono da conversa)
 * e a assinatura usa o mesmo login (RLS do armazenamento: pasta do dono). O arquivo nunca fica público e o caminho
 * precisa ser da própria conversa, então o id de uma mensagem não abre arquivo de outro caso.
 */
export const urlAudioConversa = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ conversaId: z.string().uuid(), mensagemId: z.string().min(1).max(300) }))
  .handler(async ({ data, context }) => {
    const row = await context.supabase.from('casos').select('owner_id,dados').eq('id', data.conversaId).maybeSingle();
    if (row.error || !row.data) throw new Error('Conversa indisponível para seu usuário.');
    const m = audioDaMensagem(row.data.dados as unknown as Conversa, data.mensagemId);
    if (!m?.path || m.ocultaPara?.includes(context.userId)) throw new Error('Áudio não guardado nesta conversa.');
    if (!caminhoDaConversa(m.path, row.data.owner_id, data.conversaId)) throw new Error('Áudio fora desta conversa.');
    const s = await context.supabase.storage.from(BUCKET_AUDIO).createSignedUrl(m.path, URL_AUDIO_SEGUNDOS);
    if (s.error || !s.data?.signedUrl) throw new Error('Não foi possível abrir o áudio agora. Tente de novo.');
    return { url: s.data.signedUrl, expiraEm: new Date(Date.now() + URL_AUDIO_SEGUNDOS * 1000).toISOString() };
  });
