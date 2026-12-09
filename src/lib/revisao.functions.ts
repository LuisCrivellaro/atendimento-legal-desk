import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { exigirEquipeDosCasos } from '@/lib/escritorio';
import { documentosParaChecklist, ROTULO_ACAO } from '@/lib/revisao-caso';
import type { OfficeState } from '@/lib/office';

/**
 * Revisão do advogado júnior (A16, 09/12/2026): devolver à Produção com instruções, pedir documentos e reenviar à
 * auditoria. A validação (aprovar) continua em `approveLegal`, que agora também grava o passo no histórico.
 *
 * - Devolver e pedir documentos: só Advogado Júnior ou Advogada Sênior (os mesmos da validação), e só com o caso
 *   "Em auditoria". Pedir documentos acrescenta os itens ao checklist do caso, como pendentes.
 * - Reenviar (Produção → Auditoria): qualquer pessoa da equipe dos casos, com checklist e minuta aprovados na versão
 *   atual (a mesma trava do botão "Enviar à auditoria").
 */
export const registrarRevisaoCaso = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      casoId: z.string().uuid(),
      acao: z.enum(['enviada', 'devolvida', 'documentos']),
      instrucoes: z.string().max(4000).optional(),
      documentos: z.array(z.string().max(200)).max(30).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const papeis = await exigirEquipeDosCasos(context.supabase, context.userId);
    const revisora = data.acao !== 'enviada';
    if (revisora && !papeis.some((p) => p === 'advogado_junior' || p === 'advogada_senior'))
      throw new Error('Devolver e pedir documentos são do Advogado Júnior ou da Advogada Sênior.');
    const instrucoes = data.instrucoes?.trim() ?? '';
    const pedidos = (data.documentos ?? []).map((d) => d.replace(/\s+/g, ' ').trim()).filter((d) => d.length >= 2);
    if (data.acao === 'devolvida' && instrucoes.length < 3) throw new Error('Escreva as instruções para a Produção.');
    if (data.acao === 'documentos' && !pedidos.length) throw new Error('Informe ao menos um documento.');

    const caso = await context.supabase.from('casos').select('id,owner_id').eq('id', data.casoId).single();
    if (caso.error) throw new Error('Caso indisponível.');
    const dono = caso.data.owner_id;
    const w = await context.supabase.from('office_workspace').select('dados').eq('owner_id', dono).maybeSingle();
    const atual = (w.data?.dados as unknown as OfficeState | undefined)?.casos?.[data.casoId];
    if (w.error || !atual) throw new Error('Caso indisponível.');
    if (revisora && atual.fase !== 'Em auditoria') throw new Error('O caso não está aguardando auditoria.');
    if (data.acao === 'enviada') {
      if (!atual.peticao?.trim()) throw new Error('Escreva a minuta antes de enviar à auditoria.');
      const gate = await context.supabase.rpc('material_status', { p_case: data.casoId });
      const s = gate.data as { checklist?: boolean; draft?: boolean } | null;
      if (gate.error || !s?.checklist || !s.draft) throw new Error('Checklist e minuta precisam estar aprovados na versão atual.');
    }

    // Documentos pedidos entram no checklist antes do registro: se o registro falhar, o pedido de novo não duplica os
    // itens (o mesmo documento pendente não entra duas vezes).
    let novos: string[] = [];
    if (data.acao === 'documentos') {
      const itens = await context.supabase.from('checklist_itens').select('nome,recebido,ordem').eq('caso_id', data.casoId);
      if (itens.error) throw new Error('Não foi possível ler o checklist do caso.');
      novos = documentosParaChecklist(itens.data ?? [], pedidos);
      const ordem = Math.max(0, ...(itens.data ?? []).map((i) => i.ordem ?? 0)) + 1;
      if (novos.length) {
        const ins = await context.supabase
          .from('checklist_itens')
          .insert(novos.map((nome, i) => ({ caso_id: data.casoId, owner_id: dono, nome, recebido: false, ordem: ordem + i })));
        if (ins.error) throw new Error('Não foi possível acrescentar os documentos ao checklist do caso.');
      }
    }

    const { gravarPassoRevisao, nomeDaPessoa } = await import('@/lib/revisao.server');
    const porNome = await nomeDaPessoa(context.supabase, context.userId);
    const { revisao, caso: gravado } = await gravarPassoRevisao(context.supabase, dono, data.casoId, {
      acao: data.acao,
      porId: context.userId,
      porNome,
      instrucoes: instrucoes || undefined,
      documentos: pedidos.length ? pedidos : undefined,
      conferir: (c) => {
        if (revisora && c.fase !== 'Em auditoria') throw new Error('O caso não está mais aguardando auditoria.');
      },
    });
    await context.supabase
      .rpc('registrar_audit_log', {
        p_ator: porNome,
        p_perfil: 'equipe',
        p_acao: `revisao_${data.acao}`,
        p_resumo: `${ROTULO_ACAO[data.acao]} · caso ${data.casoId}${novos.length ? ` · ${novos.length} documento(s) no checklist` : ''}`.slice(0, 300),
        p_status: 'sucesso',
      })
      .then(
        () => undefined,
        () => undefined,
      );
    return { revisao, fase: gravado.fase, documentosNoChecklist: novos };
  });
