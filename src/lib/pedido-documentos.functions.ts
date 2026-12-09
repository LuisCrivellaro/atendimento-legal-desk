import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { exigirEquipeDosCasos } from '@/lib/escritorio';
import { campoSemDado, registrarPedidoDocumentos } from '@/lib/pedido-documentos';

/**
 * Pedido de documentos ao cliente pela Produção e pela Auditoria (A17, 09/12/2026). O texto sai pelo mesmo envio da
 * equipe do Atendimento (`enviarTextoEquipe`: reserva com o id do navegador, regras do canal, "enviada" só com o aceite
 * do UltraMsg, a conversa passa para a equipe). Só com o envio aceito os itens ficam com a data do pedido; com o canal
 * desligado a mensagem fica registrada como simulada e nada é marcado.
 */
export const pedirDocumentosCliente = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      casoId: z.string().uuid(),
      mensagemId: z.string().uuid(),
      texto: z.string().min(1).max(4096),
      itens: z.array(z.object({ chave: z.string().min(1).max(260), nome: z.string().min(1).max(240) })).min(1).max(60),
    }),
  )
  .handler(async ({ data, context }) => {
    await exigirEquipeDosCasos(context.supabase, context.userId);
    if (campoSemDado(data.texto)) return { ok: false as const, erro: 'O texto tem um campo entre chaves sem dado. Ajuste antes de enviar.', ambiguo: false, registrado: false };
    const { enviarTextoEquipe } = await import('@/lib/atendimento/envio.functions');
    const r = await enviarTextoEquipe(context, { conversaId: data.casoId, mensagemId: data.mensagemId, texto: data.texto });
    if (!r.ok) return { ...r, registrado: false };
    const m = r.mensagem;
    if (!m?.status || m.status === 'simulada') return { ...r, registrado: false };
    // A data do pedido é a da mensagem: repetir o mesmo pedido (mesmo id) regrava os mesmos valores, sem duplicar.
    const em = m.dataHora ?? new Date().toISOString();
    const autor = m.autor ?? 'Equipe';
    try {
      const { atualizarConversa } = await import('@/lib/atendimento/ana.server');
      await atualizarConversa(context.supabase, data.casoId, (c) => registrarPedidoDocumentos(c, { itens: data.itens, em, autor }));
    } catch {
      return { ...r, registrado: false };
    }
    await context.supabase
      .rpc('registrar_audit_log', { p_ator: autor, p_perfil: 'equipe', p_acao: 'pedirDocumentosCliente', p_resumo: `${data.itens.length} item(ns) pedidos ao cliente · caso ${data.casoId}`, p_status: 'sucesso' })
      .then(
        () => undefined,
        () => undefined,
      );
    return { ...r, registrado: true };
  });
