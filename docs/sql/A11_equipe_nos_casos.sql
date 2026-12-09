-- A11, plano de 08/12/2026: a equipe trabalhando nos mesmos casos, cada pessoa com o próprio login (decisão D01,
-- opção 1). Os casos, a área de trabalho, o checklist, os arquivos, as aprovações e a cópia do ProJuris continuam numa
-- conta só, a "conta do escritório" (a dona da entrada do WhatsApp). Cada pessoa da equipe entra com o próprio login e
-- trabalha nos dados dessa conta conforme o papel. Quem aprovou continua gravado em legal_approvals.approved_by.
--
-- Quando aplicar: depois da A10 (backup conferido), da A01 (cadastro fechado), da A03 e da A14/A15, no editor SQL do
-- Lovable Cloud, com o script inteiro numa execução só (ele roda numa transação: ou entra tudo, ou nada).
-- Antes de aplicar:
--   1. Rode a conferência 1 do fim do arquivo (contas e papéis). Toda conta com papel passa a ver as conversas do
--      escritório. Tire o papel de qualquer conta que não seja da equipe e dê a cada pessoa o papel certo
--      (o Fernando como advogado_junior). Conta só com "atendente" vê só o Atendimento.
--   2. A entrada do WhatsApp precisa estar aberta em exatamente uma conta (Canal e Agente). Essa conta vira a conta do
--      escritório; sem isso o script para e nada muda.
-- Depois de aplicar, rode as conferências 2 e 3.
--
-- O que muda:
--   1. Tabela escritorio_conta (uma linha), com a conta do escritório; só o servidor lê e grava.
--   2. Função conta_escritorio(): devolve a conta do escritório para quem tem papel na equipe; para os demais, nada.
--   3. Quem tem papel na equipe lê e grava os casos, o checklist, a área de trabalho e os arquivos da conta do
--      escritório. Apagar caso continua só para a advogada sênior e a administração.
--   4. Aprovações, fila de minutas e cópia do ProJuris: advogada sênior, advogado júnior e administração leem as da
--      conta do escritório (antes, só a dona da conta); operações lê as aprovações e a fila. A atendente não lê nenhuma
--      das três. O júnior passa a aprovar checklist e minuta dos casos do escritório (antes, só os da própria conta).
--   5. A equipe lê o nome e o cargo das outras pessoas da equipe (antes, só o próprio) e o contato do WhatsApp
--      liberado das conversas do escritório, para enviar pelo Atendimento (antes, só a sênior/admin lia).
-- O que não muda: quem pode aprovar cada coisa, as regras de etapa da A14, a Anne, as rotinas e o webhook (acesso do
-- servidor) e o acesso de cada conta aos próprios dados.
-- Para desfazer: docs/sql/A11_equipe_nos_casos_desfazer.sql.

BEGIN;

DO $$
BEGIN
  IF to_regclass('public.acesso_liberado') IS NULL THEN
    RAISE EXCEPTION 'A11: aplique antes a A01 (cadastro fechado). Sem ela, qualquer conta nova ganha papel de atendente e passaria a ver as conversas do escritório. Nada foi alterado.';
  END IF;
END $$;

-- 1. Conta do escritório.
CREATE TABLE IF NOT EXISTS public.escritorio_conta (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  owner_id uuid NOT NULL,
  definida_em timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.escritorio_conta ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.escritorio_conta FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.escritorio_conta TO service_role;

DO $$
DECLARE v_donos uuid[];
BEGIN
  IF EXISTS (SELECT 1 FROM public.escritorio_conta) THEN RETURN; END IF;
  SELECT array_agg(DISTINCT w.owner_id) INTO v_donos
  FROM public.office_workspace w
  WHERE w.dados->'entradaWhatsApp'->>'ativa' = 'true'
    AND EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = w.owner_id AND r.role IN ('advogada_senior', 'admin'));
  IF coalesce(array_length(v_donos, 1), 0) <> 1 THEN
    RAISE EXCEPTION 'A11: a entrada do WhatsApp precisa estar aberta em exatamente uma conta de advogada sênior ou admin (encontradas: %). Nada foi alterado.', coalesce(array_length(v_donos, 1), 0);
  END IF;
  INSERT INTO public.escritorio_conta (owner_id) VALUES (v_donos[1]);
END $$;

-- 2. Papéis da equipe e conta do escritório.
CREATE OR REPLACE FUNCTION public.equipe_do_escritorio(p_uid uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = p_uid
                 AND r.role IN ('advogada_senior', 'advogado_junior', 'admin', 'operacoes', 'atendente'));
$$;

-- Papéis que trabalham no caso inteiro (Produção, Auditoria, Protocolo, Andamentos); a atendente fica no Atendimento.
CREATE OR REPLACE FUNCTION public.equipe_dos_casos(p_uid uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = p_uid
                 AND r.role IN ('advogada_senior', 'advogado_junior', 'admin', 'operacoes'));
$$;

CREATE OR REPLACE FUNCTION public.conta_escritorio()
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT e.owner_id FROM public.escritorio_conta e WHERE e.id AND public.equipe_do_escritorio(auth.uid());
$$;

REVOKE ALL ON FUNCTION public.equipe_do_escritorio(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.equipe_dos_casos(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.conta_escritorio() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.equipe_do_escritorio(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.equipe_dos_casos(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.conta_escritorio() TO authenticated, service_role;

-- 3. Casos, checklist, área de trabalho e arquivos da conta do escritório. As regras de antes (cada conta com os
--    próprios dados) continuam; estas somam.
CREATE POLICY "equipe casos select" ON public.casos FOR SELECT TO authenticated
  USING (owner_id = (SELECT public.conta_escritorio()));
CREATE POLICY "equipe casos insert" ON public.casos FOR INSERT TO authenticated
  WITH CHECK (owner_id = (SELECT public.conta_escritorio()));
CREATE POLICY "equipe casos update" ON public.casos FOR UPDATE TO authenticated
  USING (owner_id = (SELECT public.conta_escritorio())) WITH CHECK (owner_id = (SELECT public.conta_escritorio()));
CREATE POLICY "equipe casos delete" ON public.casos FOR DELETE TO authenticated
  USING (owner_id = (SELECT public.conta_escritorio())
         AND (public.has_role(auth.uid(), 'advogada_senior') OR public.has_role(auth.uid(), 'admin')));

CREATE POLICY "equipe itens select" ON public.checklist_itens FOR SELECT TO authenticated
  USING (owner_id = (SELECT public.conta_escritorio()));
CREATE POLICY "equipe itens insert" ON public.checklist_itens FOR INSERT TO authenticated
  WITH CHECK (owner_id = (SELECT public.conta_escritorio())
              AND EXISTS (SELECT 1 FROM public.casos c WHERE c.id = caso_id AND c.owner_id = (SELECT public.conta_escritorio())));
CREATE POLICY "equipe itens update" ON public.checklist_itens FOR UPDATE TO authenticated
  USING (owner_id = (SELECT public.conta_escritorio())) WITH CHECK (owner_id = (SELECT public.conta_escritorio()));
CREATE POLICY "equipe itens delete" ON public.checklist_itens FOR DELETE TO authenticated
  USING (owner_id = (SELECT public.conta_escritorio()));

CREATE POLICY equipe_workspace_read ON public.office_workspace FOR SELECT TO authenticated
  USING (owner_id = (SELECT public.conta_escritorio()));
CREATE POLICY equipe_workspace_update ON public.office_workspace FOR UPDATE TO authenticated
  USING (owner_id = (SELECT public.conta_escritorio())) WITH CHECK (owner_id = (SELECT public.conta_escritorio()));

CREATE POLICY equipe_case_documents_read ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'case-documents' AND (storage.foldername(name))[1] = (SELECT public.conta_escritorio())::text);
CREATE POLICY equipe_case_documents_insert ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'case-documents' AND (storage.foldername(name))[1] = (SELECT public.conta_escritorio())::text);

-- 4. Aprovações, fila de minutas, nomes da equipe e cópia do ProJuris.
CREATE POLICY equipe_approval_read ON public.legal_approvals FOR SELECT TO authenticated
  USING (owner_id = (SELECT public.conta_escritorio()) AND public.equipe_dos_casos(auth.uid()));

CREATE POLICY "equipe review assignments" ON public.draft_review_assignments FOR SELECT TO authenticated
  USING (public.equipe_dos_casos(auth.uid())
         AND EXISTS (SELECT 1 FROM public.casos c WHERE c.id = caso_id AND c.owner_id = (SELECT public.conta_escritorio())));

-- Contato do WhatsApp liberado de cada conversa do escritório: a equipe lê para enviar pelo Atendimento (antes, só a
-- sênior/admin lia, e o envio de qualquer outra conta parava em "Contato de WhatsApp não liberado"). Liberar e
-- bloquear contato continua só para a sênior/admin.
CREATE POLICY "equipe contatos read" ON public.atendimento_contatos_teste FOR SELECT TO authenticated
  USING (public.equipe_do_escritorio(auth.uid())
         AND EXISTS (SELECT 1 FROM public.casos c WHERE c.id = conversa_id AND c.owner_id = (SELECT public.conta_escritorio())));

CREATE POLICY "equipe profiles read" ON public.profiles FOR SELECT TO authenticated
  USING (public.equipe_do_escritorio(auth.uid()) AND public.equipe_do_escritorio(id));

CREATE POLICY equipe_base_read ON public.projuris_base FOR SELECT TO authenticated
  USING (owner_id = (SELECT public.conta_escritorio())
         AND (public.has_role(auth.uid(), 'advogada_senior') OR public.has_role(auth.uid(), 'advogado_junior') OR public.has_role(auth.uid(), 'admin')));
CREATE POLICY equipe_sync_read ON public.projuris_sync_processos FOR SELECT TO authenticated
  USING (owner_id = (SELECT public.conta_escritorio())
         AND (public.has_role(auth.uid(), 'advogada_senior') OR public.has_role(auth.uid(), 'advogado_junior') OR public.has_role(auth.uid(), 'admin')));
CREATE POLICY equipe_versoes_read ON public.projuris_movimento_versoes FOR SELECT TO authenticated
  USING (owner_id = (SELECT public.conta_escritorio())
         AND (public.has_role(auth.uid(), 'advogada_senior') OR public.has_role(auth.uid(), 'advogado_junior') OR public.has_role(auth.uid(), 'admin')));

-- 5. Funções de aprovação: além da dona do caso e da sênior/admin, o caso da conta do escritório.
CREATE OR REPLACE FUNCTION public.approve_material(p_case uuid, p_kind text)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$ DECLARE work jsonb; v_owner uuid; v_super boolean; BEGIN
 v_super := public.has_role(auth.uid(),'advogada_senior') OR public.has_role(auth.uid(),'admin');
 IF NOT (v_super OR public.has_role(auth.uid(),'advogado_junior')) THEN RAISE EXCEPTION 'Aprovação reservada ao advogado sênior ou júnior'; END IF;
 IF p_kind NOT IN ('checklist','draft') THEN RAISE EXCEPTION 'Tipo inválido'; END IF;
 SELECT owner_id INTO v_owner FROM public.casos WHERE id=p_case AND (owner_id=auth.uid() OR v_super OR owner_id=public.conta_escritorio()) FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Caso indisponível'; END IF;
 SELECT dados->'casos'->p_case::text INTO work FROM public.office_workspace WHERE owner_id=v_owner FOR UPDATE;
 PERFORM 1 FROM public.checklist_itens WHERE caso_id=p_case AND owner_id=v_owner FOR UPDATE;
 IF p_kind='checklist' AND (NOT EXISTS(SELECT 1 FROM public.checklist_itens WHERE caso_id=p_case) OR EXISTS(SELECT 1 FROM public.checklist_itens WHERE caso_id=p_case AND NOT recebido)) THEN RAISE EXCEPTION 'Checklist incompleto'; END IF;
 IF p_kind='draft' AND (NOT public.material_approved(v_owner,p_case,'checklist') OR coalesce(trim(work->>'peticao'),'')='') THEN RAISE EXCEPTION 'A minuta exige checklist aprovado e texto salvo'; END IF;
 INSERT INTO public.legal_approvals(owner_id,caso_id,kind,revision,approved_by) VALUES(v_owner,p_case,p_kind,public.material_revision(v_owner,p_case,p_kind),auth.uid()); END; $function$;

CREATE OR REPLACE FUNCTION public.material_status(p_case uuid)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$ DECLARE v_owner uuid; v_super boolean; BEGIN
 v_super := public.has_role(auth.uid(),'advogada_senior') OR public.has_role(auth.uid(),'admin');
 SELECT owner_id INTO v_owner FROM public.casos WHERE id=p_case AND (owner_id=auth.uid() OR v_super OR owner_id=public.conta_escritorio());
 IF NOT FOUND THEN RAISE EXCEPTION 'Caso indisponível'; END IF;
 RETURN jsonb_build_object('checklist',public.material_approved(v_owner,p_case,'checklist'),'draft',public.material_approved(v_owner,p_case,'draft'),'canApprove',v_super OR public.has_role(auth.uid(),'advogado_junior')); END; $function$;

CREATE OR REPLACE FUNCTION public.draft_approval_queue() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
DECLARE wide boolean; casos_equipe boolean; v_conta uuid; rows jsonb; lawyers jsonb;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Autenticação obrigatória'; END IF;
 wide := public.has_role(auth.uid(),'advogada_senior') OR public.has_role(auth.uid(),'admin');
 casos_equipe := public.equipe_dos_casos(auth.uid());
 v_conta := public.conta_escritorio();
 SELECT coalesce(jsonb_agg(jsonb_build_object(
 'id',c.id,'name',c.nome,'ownerId',c.owner_id,'ownerName',coalesce(nullif(p.nome,''),'Equipe'),
 'lawyerId',a.lawyer_id,'dueDate',a.due_date,'draft',w.dados->'casos'->c.id::text->>'peticao',
 'checklistApproved',public.material_approved(c.owner_id,c.id,'checklist'),
 'draftApproved',public.material_approved(c.owner_id,c.id,'draft'),
 'previousApproval',EXISTS(SELECT 1 FROM public.legal_approvals ap WHERE ap.caso_id=c.id AND ap.kind='draft'),
 'updatedAt',greatest(c.updated_at,w.updated_at), 'mine',c.owner_id=auth.uid() OR (casos_equipe AND c.owner_id=v_conta)
 ) ORDER BY c.nome),'[]'::jsonb) INTO rows
 FROM public.casos c JOIN public.office_workspace w ON w.owner_id=c.owner_id
 LEFT JOIN public.profiles p ON p.id=c.owner_id LEFT JOIN public.draft_review_assignments a ON a.caso_id=c.id
 WHERE (wide OR c.owner_id=auth.uid() OR (casos_equipe AND c.owner_id=v_conta)) AND coalesce(trim(w.dados->'casos'->c.id::text->>'peticao'),'')<>'';
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',p.id,'name',coalesce(nullif(p.nome,''),'Advogado')) ORDER BY p.nome),'[]'::jsonb) INTO lawyers
 FROM public.profiles p WHERE EXISTS(SELECT 1 FROM public.user_roles r WHERE r.user_id=p.id AND r.role IN ('advogada_senior','advogado_junior'));
 RETURN jsonb_build_object('entireOffice',wide,'rows',rows,'lawyers',lawyers,'updatedAt',now());
END; $$;

CREATE OR REPLACE FUNCTION public.schedule_draft_review(p_case uuid,p_lawyer uuid DEFAULT NULL,p_due date DEFAULT NULL) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF auth.uid() IS NULL OR NOT EXISTS(SELECT 1 FROM public.casos c WHERE c.id=p_case AND (c.owner_id=auth.uid() OR public.has_role(auth.uid(),'advogada_senior') OR public.has_role(auth.uid(),'admin') OR (public.equipe_dos_casos(auth.uid()) AND c.owner_id=public.conta_escritorio()))) THEN RAISE EXCEPTION 'Caso indisponível'; END IF;
 IF p_lawyer IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=p_lawyer AND role IN ('advogada_senior','advogado_junior')) THEN RAISE EXCEPTION 'Responsável deve ser advogado sênior ou júnior'; END IF;
 INSERT INTO public.draft_review_assignments(caso_id,lawyer_id,due_date) VALUES(p_case,p_lawyer,p_due)
 ON CONFLICT(caso_id) DO UPDATE SET lawyer_id=EXCLUDED.lawyer_id,due_date=EXCLUDED.due_date,updated_at=now();
END; $$;

COMMIT;

-- Conferências (só leitura).
-- 1. Antes de aplicar: contas e papéis. Toda conta com papel passa a ver as conversas do escritório.
-- select u.email, p.nome, coalesce(string_agg(r.role::text, ', ' order by r.role::text), '(sem papel)') as papeis, u.last_sign_in_at
-- from auth.users u left join public.profiles p on p.id = u.id left join public.user_roles r on r.user_id = u.id
-- group by u.email, p.nome, u.last_sign_in_at order by p.nome;
--
-- 2. Depois: a conta do escritório escolhida.
-- select e.owner_id, u.email, p.nome, e.definida_em
-- from public.escritorio_conta e join auth.users u on u.id = e.owner_id left join public.profiles p on p.id = e.owner_id;
--
-- 3. Depois: casos que ficaram em outras contas (a equipe não os vê pelo login próprio; nada é movido sozinho).
--    Casos de demonstração ficam para a A13; caso real numa conta pessoal é conferido com a Dra. antes de qualquer mudança.
-- select p.nome as conta, count(*) as casos, max(c.updated_at) as ultimo
-- from public.casos c left join public.profiles p on p.id = c.owner_id
-- where c.owner_id <> (select owner_id from public.escritorio_conta)
-- group by p.nome order by casos desc;
