-- Desfaz a A11 (docs/sql/A11_equipe_nos_casos.sql): cada conta volta a ver só os próprios dados, e a sênior/admin
-- volta a ver o escritório inteiro só no Painel, em Clientes e na fila de minutas. Nada que a equipe gravou se perde:
-- tudo está na conta do escritório. O sistema volta sozinho ao comportamento de antes (sem conta_escritorio, cada
-- login usa a própria conta).

BEGIN;

DROP POLICY IF EXISTS "equipe casos select" ON public.casos;
DROP POLICY IF EXISTS "equipe casos insert" ON public.casos;
DROP POLICY IF EXISTS "equipe casos update" ON public.casos;
DROP POLICY IF EXISTS "equipe casos delete" ON public.casos;
DROP POLICY IF EXISTS "equipe itens select" ON public.checklist_itens;
DROP POLICY IF EXISTS "equipe itens insert" ON public.checklist_itens;
DROP POLICY IF EXISTS "equipe itens update" ON public.checklist_itens;
DROP POLICY IF EXISTS "equipe itens delete" ON public.checklist_itens;
DROP POLICY IF EXISTS equipe_workspace_read ON public.office_workspace;
DROP POLICY IF EXISTS equipe_workspace_update ON public.office_workspace;
DROP POLICY IF EXISTS equipe_case_documents_read ON storage.objects;
DROP POLICY IF EXISTS equipe_case_documents_insert ON storage.objects;
DROP POLICY IF EXISTS equipe_approval_read ON public.legal_approvals;
DROP POLICY IF EXISTS "equipe review assignments" ON public.draft_review_assignments;
DROP POLICY IF EXISTS "equipe profiles read" ON public.profiles;
DROP POLICY IF EXISTS "equipe contatos read" ON public.atendimento_contatos_teste;
DROP POLICY IF EXISTS equipe_base_read ON public.projuris_base;
DROP POLICY IF EXISTS equipe_sync_read ON public.projuris_sync_processos;
DROP POLICY IF EXISTS equipe_versoes_read ON public.projuris_movimento_versoes;

-- Funções de aprovação como na migração 0006 e na 0005.
CREATE OR REPLACE FUNCTION public.approve_material(p_case uuid, p_kind text)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$ DECLARE work jsonb; v_owner uuid; v_super boolean; BEGIN
 v_super := public.has_role(auth.uid(),'advogada_senior') OR public.has_role(auth.uid(),'admin');
 IF NOT (v_super OR public.has_role(auth.uid(),'advogado_junior')) THEN RAISE EXCEPTION 'Aprovação reservada ao advogado sênior ou júnior'; END IF;
 IF p_kind NOT IN ('checklist','draft') THEN RAISE EXCEPTION 'Tipo inválido'; END IF;
 SELECT owner_id INTO v_owner FROM public.casos WHERE id=p_case AND (owner_id=auth.uid() OR v_super) FOR UPDATE;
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
 SELECT owner_id INTO v_owner FROM public.casos WHERE id=p_case AND (owner_id=auth.uid() OR v_super);
 IF NOT FOUND THEN RAISE EXCEPTION 'Caso indisponível'; END IF;
 RETURN jsonb_build_object('checklist',public.material_approved(v_owner,p_case,'checklist'),'draft',public.material_approved(v_owner,p_case,'draft'),'canApprove',v_super OR public.has_role(auth.uid(),'advogado_junior')); END; $function$;

CREATE OR REPLACE FUNCTION public.draft_approval_queue() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
DECLARE wide boolean; rows jsonb; lawyers jsonb;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Autenticação obrigatória'; END IF;
 wide := public.has_role(auth.uid(),'advogada_senior') OR public.has_role(auth.uid(),'admin');
 SELECT coalesce(jsonb_agg(jsonb_build_object(
 'id',c.id,'name',c.nome,'ownerId',c.owner_id,'ownerName',coalesce(nullif(p.nome,''),'Equipe'),
 'lawyerId',a.lawyer_id,'dueDate',a.due_date,'draft',w.dados->'casos'->c.id::text->>'peticao',
 'checklistApproved',public.material_approved(c.owner_id,c.id,'checklist'),
 'draftApproved',public.material_approved(c.owner_id,c.id,'draft'),
 'previousApproval',EXISTS(SELECT 1 FROM public.legal_approvals ap WHERE ap.caso_id=c.id AND ap.kind='draft'),
 'updatedAt',greatest(c.updated_at,w.updated_at), 'mine',c.owner_id=auth.uid()
 ) ORDER BY c.nome),'[]'::jsonb) INTO rows
 FROM public.casos c JOIN public.office_workspace w ON w.owner_id=c.owner_id
 LEFT JOIN public.profiles p ON p.id=c.owner_id LEFT JOIN public.draft_review_assignments a ON a.caso_id=c.id
 WHERE (wide OR c.owner_id=auth.uid()) AND coalesce(trim(w.dados->'casos'->c.id::text->>'peticao'),'')<>'';
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',p.id,'name',coalesce(nullif(p.nome,''),'Advogado')) ORDER BY p.nome),'[]'::jsonb) INTO lawyers
 FROM public.profiles p WHERE EXISTS(SELECT 1 FROM public.user_roles r WHERE r.user_id=p.id AND r.role IN ('advogada_senior','advogado_junior'));
 RETURN jsonb_build_object('entireOffice',wide,'rows',rows,'lawyers',lawyers,'updatedAt',now());
END; $$;

CREATE OR REPLACE FUNCTION public.schedule_draft_review(p_case uuid,p_lawyer uuid DEFAULT NULL,p_due date DEFAULT NULL) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF auth.uid() IS NULL OR NOT EXISTS(SELECT 1 FROM public.casos c WHERE c.id=p_case AND (c.owner_id=auth.uid() OR public.has_role(auth.uid(),'advogada_senior') OR public.has_role(auth.uid(),'admin'))) THEN RAISE EXCEPTION 'Caso indisponível'; END IF;
 IF p_lawyer IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=p_lawyer AND role IN ('advogada_senior','advogado_junior')) THEN RAISE EXCEPTION 'Responsável deve ser advogado sênior ou júnior'; END IF;
 INSERT INTO public.draft_review_assignments(caso_id,lawyer_id,due_date) VALUES(p_case,p_lawyer,p_due)
 ON CONFLICT(caso_id) DO UPDATE SET lawyer_id=EXCLUDED.lawyer_id,due_date=EXCLUDED.due_date,updated_at=now();
END; $$;

DROP FUNCTION IF EXISTS public.conta_escritorio();
DROP FUNCTION IF EXISTS public.equipe_dos_casos(uuid);
DROP FUNCTION IF EXISTS public.equipe_do_escritorio(uuid);
DROP TABLE IF EXISTS public.escritorio_conta;

COMMIT;
