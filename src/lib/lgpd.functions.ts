import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { contaDoEscritorio, exigirEquipeDosCasos } from '@/lib/escritorio';
import { auditar, ehGestor, nomeDe } from '@/lib/treinamento.functions';
import { FORMATO_EXPORTACAO } from '@/lib/lgpd';

/**
 * A07 (09/12/2026): exportação dos dados de um cliente (todos os casos dele), só para a advogada sênior ou a
 * administração. Devolve o que o MANAGER ADV guarda: conversa e dados do caso, estado do atendimento da Anne, checklist,
 * aprovações jurídicas e o trabalho jurídico (minuta, revisão, teses). Arquivos entram pela lista (nome, tipo, tamanho,
 * caminho); o conteúdo deles continua no armazenamento do caso. Cada exportação vai para o registro de auditoria.
 * Nada é apagado: a exclusão a pedido do cliente espera a regra da Dra.
 */
export const exportarDadosCliente = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ casoIds: z.array(z.string().uuid()).min(1).max(30) }))
  .handler(async ({ data, context }) => {
    const db = context.supabase;
    const papeis = await exigirEquipeDosCasos(db, context.userId);
    if (!ehGestor(papeis)) throw new Error('Somente a advogada sênior ou a administração exporta os dados de um cliente.');
    const ids = [...new Set(data.casoIds)];
    const [conta, porNome] = await Promise.all([contaDoEscritorio(db, context.userId), nomeDe(db, context.userId)]);
    const casos = await db.from('casos').select('id,owner_id,nome,etapa,dados,ana_estado,created_at,updated_at').in('id', ids);
    if (casos.error) throw new Error('Dados do cliente indisponíveis agora.');
    const linhas = casos.data ?? [];
    // Só casos do escritório (ou da própria pessoa); id que não volta ou é de outra conta derruba a exportação inteira.
    if (linhas.length !== ids.length || linhas.some((c) => c.owner_id !== conta && c.owner_id !== context.userId)) throw new Error('Caso indisponível.');
    const donos = [...new Set(linhas.map((c) => c.owner_id))];
    const [checklist, aprovacoes, areas] = await Promise.all([
      db.from('checklist_itens').select('caso_id,nome,recebido,ordem,updated_at').in('caso_id', ids),
      db.from('legal_approvals').select('caso_id,kind,revision,approved_by,created_at').in('caso_id', ids),
      db.from('office_workspace').select('owner_id,dados').in('owner_id', donos),
    ]);
    if (checklist.error || aprovacoes.error || areas.error) throw new Error('Dados do cliente indisponíveis agora.');
    const trabalho = (ownerId: string, casoId: string) => {
      const dados = areas.data?.find((a) => a.owner_id === ownerId)?.dados as { casos?: Record<string, unknown> } | null | undefined;
      return dados?.casos?.[casoId] ?? null;
    };
    const geradoEm = new Date().toISOString();
    await auditar(db, porNome, 'lgpd.exportacao', `Exportou os dados de um cliente (${ids.length === 1 ? '1 caso' : `${ids.length} casos`}: ${ids.join(', ')})`);
    return {
      formato: FORMATO_EXPORTACAO,
      geradoEm,
      geradoPor: porNome,
      observacao: 'Cópia do que o MANAGER ADV guarda sobre este cliente. Arquivos (PDF, fotos, áudios) aparecem pela lista; o conteúdo deles fica no armazenamento do caso.',
      casos: linhas.map((c) => ({
        id: c.id,
        nome: c.nome,
        etapa: c.etapa,
        criadoEm: c.created_at,
        atualizadoEm: c.updated_at,
        atendimento: c.dados,
        estadoDaAnne: c.ana_estado,
        checklist: (checklist.data ?? []).filter((i) => i.caso_id === c.id).sort((a, b) => a.ordem - b.ordem).map(({ caso_id: _caso, ...i }) => i),
        aprovacoesJuridicas: (aprovacoes.data ?? []).filter((a) => a.caso_id === c.id).map(({ caso_id: _caso, ...a }) => a),
        trabalhoJuridico: trabalho(c.owner_id, c.id),
      })),
    };
  });
