import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { z } from 'zod';

/** O caso precisa ser visível para quem pede (regras de acesso do banco); a cópia usa o acesso do servidor. */
async function casoVisivel(context: { supabase: { from: (t: 'casos') => any } }, casoId: string) {
  const row = await context.supabase.from('casos').select('id').eq('id', casoId).maybeSingle();
  if (row.error || !row.data) throw new Error('Caso indisponível para esta conta.');
}

/**
 * Cria (ou reaproveita) a pasta real do cliente no Google Drive (Raiz / AC ou RT / Cliente) e já copia para "1- Start"
 * os arquivos recebidos antes dela existir. Pasta gravada que foi para a lixeira é trocada por uma nova. O que não couber
 * no prazo fica marcado e o monitor de 5 min termina (07/12/2026).
 */
export const criarPastaDrive = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ casoId: z.string().uuid() }))
  .handler(async ({ data, context }) => {
    await casoVisivel(context, data.casoId);
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const { sincronizarArquivosDrive } = await import('@/lib/atendimento/arquivos-drive.server');
    const r = await sincronizarArquivosDrive(supabaseAdmin, data.casoId, { criarPasta: true, prazoMs: 8000 });
    if (r.situacao !== 'ok') throw new Error(r.situacao === 'drive_indisponivel' ? r.erro : 'Pasta do Google Drive não criada.');
    return { ...r.pasta, copiados: r.copiados, restantes: r.restantes, recriada: r.recriada };
  });

/**
 * Botão da ficha: copia agora os arquivos do caso que ainda não estão no Drive. Com a pasta na lixeira, cria outra
 * (a equipe pediu). Sem pasta nenhuma, nada é criado: a pasta nasce no Trato feito ou no contrato assinado.
 */
export const sincronizarDriveCaso = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ casoId: z.string().uuid() }))
  .handler(async ({ data, context }) => {
    await casoVisivel(context, data.casoId);
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const { sincronizarArquivosDrive } = await import('@/lib/atendimento/arquivos-drive.server');
    const r = await sincronizarArquivosDrive(supabaseAdmin, data.casoId, { prazoMs: 20000, incluirEsgotados: true });
    if (r.situacao === 'drive_indisponivel') throw new Error(`Google Drive indisponível agora (${String(r.erro ?? '').replace(/[.\s]+$/, '')}). Nova tentativa automática em alguns minutos.`);
    if (r.situacao !== 'ok') throw new Error('A pasta do Google Drive ainda não foi criada: ela nasce no Trato feito.');
    return { copiados: r.copiados, falharam: r.falharam, restantes: r.restantes, recriada: r.recriada, pdfs: r.pdfs, url: r.pasta.url };
  });
