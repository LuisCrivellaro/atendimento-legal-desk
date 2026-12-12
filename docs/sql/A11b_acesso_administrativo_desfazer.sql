-- Desfaz a A11b (docs/sql/A11b_acesso_administrativo.sql): a conta do Luis perde o papel "admin" (fica com o que tinha
-- antes, normalmente "atendente", que só vê o Atendimento), a liberação do e-mail que ainda não foi usada sai, e
-- approve_material e material_status voltam à versão da A11 (o "admin" volta a aprovar checklist e minuta).
-- Nada que a conta dele gravou se perde: tudo está na conta do escritório, com o autor registrado. As aprovações feitas
-- antes continuam valendo.

BEGIN;

DELETE FROM public.user_roles r
USING auth.users u
WHERE r.user_id = u.id AND lower(btrim(u.email)) = 'lipecrivellaro468@gmail.com' AND r.role = 'admin';

-- Conta sem nenhum papel não entra em tela nenhuma: devolve o papel de sempre de conta nova.
INSERT INTO public.user_roles (user_id, role)
SELECT u.id, 'atendente' FROM auth.users u
WHERE lower(btrim(u.email)) = 'lipecrivellaro468@gmail.com'
  AND NOT EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = u.id)
ON CONFLICT (user_id, role) DO NOTHING;

DELETE FROM public.acesso_liberado WHERE email = 'lipecrivellaro468@gmail.com' AND usado_em IS NULL;

-- Versões da A11.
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

COMMIT;

-- Conferência (só leitura): papéis da conta e liberação.
-- select u.email, string_agg(r.role::text, ', ') as papeis from auth.users u left join public.user_roles r on r.user_id = u.id
-- where lower(u.email) = 'lipecrivellaro468@gmail.com' group by u.email;
-- select * from public.acesso_liberado where email = 'lipecrivellaro468@gmail.com';
