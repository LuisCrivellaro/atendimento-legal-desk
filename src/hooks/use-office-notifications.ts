import { useEffect, useRef } from 'react';
import { toast } from 'sonner';
import { useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import type { AssessorCase } from '@/lib/assessor';
import { lerNomesWhatsApp } from '@/lib/atendimento/nomes-contatos.functions';
import { exibidorDaAgenda } from '@/lib/atendimento/nomes-contatos';

/**
 * Avisos na tela quando algo novo aparece no painel (atualizado a cada minuto): retorno pendente, mensagem de cliente,
 * movimentação nova e, desde a A16 (09/12/2026), caso enviado à auditoria (para quem revisa, ou só para quem foi
 * designado na fila de minutas) e caso devolvido pela auditoria (para a equipe). Quem fez o passo não recebe o aviso.
 * Na primeira leitura nada é avisado, só guardado.
 *
 * Retorno pendente e mensagem nova dizem o nome central do contato (10/12/2026): o salvo no WhatsApp do escritório ou o
 * número, nunca o nome de perfil. A agenda só é lida quando um desses avisos vai sair (a mesma consulta do Atendimento);
 * sem leitura, o aviso sai com o número. Avisos da auditoria continuam com o nome do caso.
 */
export function useOfficeNotifications(cases: AssessorCase[] | undefined, opcoes?: { eu: string; podeRevisar: boolean }) {
  const seen = useRef<Set<string> | null>(null);
  const eu = opcoes?.eu;
  const podeRevisar = opcoes?.podeRevisar ?? false;
  const queryClient = useQueryClient();
  const lerAgenda = useServerFn(lerNomesWhatsApp);
  useEffect(() => {
    if (!cases) return;
    const ids = new Set<string>();
    const novo = (key: string) => !!seen.current && !seen.current.has(key);
    const avisosDeContato: { c: AssessorCase; aviso: (nome: string) => void }[] = [];
    for (const c of cases) {
      for (const t of c.tarefasRetorno ?? []) {
        const key = `t:${c.id}:${t.id}`;
        ids.add(key);
        if (c.mine && t.status === 'pendente' && !t.reconhecidaEm && (!seen.current || !seen.current.has(key)))
          avisosDeContato.push({ c, aviso: nome => toast.info(`Retorno pendente: ${nome}`, { description: t.assunto, duration: 6000 }) });
      }
      for (const m of c.mensagens ?? []) {
        const key = `m:${c.id}:${m.id}`;
        ids.add(key);
        if (novo(key) && m.de === 'cliente') avisosDeContato.push({ c, aviso: nome => toast.info(`Nova mensagem de ${nome}`, { duration: 4000 }) });
      }
      for (const m of c.movements ?? []) {
        const key = `e:${c.id}:${m.id}`;
        ids.add(key);
        if (novo(key) && m.nova) toast.info(`Nova movimentação no processo ${m.cnj}`, { duration: 4000 });
      }
      const r = c.revisao;
      if (r && r.situacao !== 'sem-revisao' && r.situacao !== 'validada') {
        const key = `r:${c.id}:${r.situacao}:${r.em ?? ''}`;
        ids.add(key);
        if (!novo(key) || (eu && r.porId === eu)) continue;
        if (r.situacao === 'aguardando' && podeRevisar && (!r.revisorId || r.revisorId === eu))
          toast.info(`Caso para revisão: ${c.nome}`, { description: r.porNome ? `Enviado à auditoria por ${r.porNome}` : 'Enviado à auditoria', duration: 8000 });
        if (r.situacao === 'devolvida' || r.situacao === 'documentos')
          toast.info(`${r.situacao === 'documentos' ? 'Documentos pedidos pela auditoria' : 'Devolvido pela auditoria'}: ${c.nome}`, {
            description: r.instrucoes?.slice(0, 160),
            duration: 8000,
          });
      }
    }
    seen.current = ids;
    if (!avisosDeContato.length) return;
    void queryClient
      .fetchQuery({ queryKey: ['whatsapp-nomes', eu ?? ''], queryFn: () => lerAgenda(), staleTime: 60_000 })
      .catch(() => null)
      .then(agenda => {
        const nomeDe = exibidorDaAgenda(agenda);
        for (const { c, aviso } of avisosDeContato) aviso(nomeDe(c));
      });
  }, [cases, eu, podeRevisar, queryClient, lerAgenda]);
}
