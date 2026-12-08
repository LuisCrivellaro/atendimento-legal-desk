-- A03, plano de 08/12/2026: o registro de auditoria grava quem está de fato logado, e as funções com acesso
-- privilegiado deixam de aceitar chamada de visitante sem login (anon). As internas deixam de aceitar chamada direta.
--
-- Quando aplicar: depois da A10 (backup conferido), no editor SQL do Lovable Cloud. Antes, rode a consulta de
-- permissões da A03 em docs/PLANO_IMPLEMENTACAO_2026-12-08.md e guarde o resultado; rode de novo depois.
-- O que não muda: a Anne, as rotinas e o webhook usam o acesso do servidor (service_role), que continua com tudo.
-- As telas continuam chamando material_status, approve_material, draft_approval_queue, schedule_draft_review,
-- has_role e registrar_audit_log com o login da pessoa.
-- Para desfazer: docs/sql/A03_permissoes_auditoria_desfazer.sql.

-- 1. Autoria. Chamada com o login de uma pessoa: o nome vem do cadastro (profiles) e o perfil, dos papéis
--    (user_roles), e o id dela fica em usuario_id. O que o navegador manda como autor é ignorado. Chamada do servidor
--    (Anne, rotinas, webhook, sem login de pessoa) continua gravando o autor informado, como antes.
ALTER TABLE public.audit_log ADD COLUMN IF NOT EXISTS usuario_id uuid;

CREATE OR REPLACE FUNCTION public.registrar_audit_log(p_ator text, p_perfil text, p_acao text, p_resumo text, p_status text, p_erro text DEFAULT NULL)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  INSERT INTO public.audit_log (ator, perfil, acao, resumo, status, erro, usuario_id)
  SELECT
    CASE WHEN u.id IS NULL THEN left(coalesce(p_ator, ''), 60) ELSE left(coalesce(nullif(btrim(p.nome), ''), 'usuário'), 60) END,
    CASE WHEN u.id IS NULL THEN left(coalesce(p_perfil, ''), 60)
         ELSE left(coalesce((SELECT string_agg(r.role::text, ', ' ORDER BY r.role::text) FROM public.user_roles r WHERE r.user_id = u.id), ''), 60) END,
    left(coalesce(p_acao, ''), 120), left(coalesce(p_resumo, ''), 300), left(coalesce(p_status, ''), 20), left(p_erro, 300), u.id
  FROM (SELECT auth.uid() AS id) u
  LEFT JOIN public.profiles p ON p.id = u.id;
$$;

-- 2. Visitante sem login não chama nenhuma função com acesso privilegiado.
REVOKE EXECUTE ON FUNCTION public.registrar_audit_log(text, text, text, text, text, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.material_status(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.approve_material(uuid, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.draft_approval_queue() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.schedule_draft_review(uuid, uuid, date) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) FROM PUBLIC, anon;

-- 3. Funções internas, que nenhuma tela chama: só o servidor e as outras funções do banco.
--    material_revision e material_approved são usadas dentro de approve_material e material_status, que rodam com o
--    acesso do dono das funções; destino_canal não é chamada pelo sistema e devolvia contato e telefone de qualquer
--    conversa.
REVOKE EXECUTE ON FUNCTION public.material_revision(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.material_approved(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.destino_canal(uuid) FROM PUBLIC, anon, authenticated;

-- 4. Quem continua podendo chamar.
GRANT EXECUTE ON FUNCTION public.registrar_audit_log(text, text, text, text, text, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.material_status(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.approve_material(uuid, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.draft_approval_queue() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.schedule_draft_review(uuid, uuid, date) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.material_revision(uuid, uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.material_approved(uuid, uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.destino_canal(uuid) TO service_role;

-- As funções de gatilho (handle_new_user, guard_legal_advance) não podem ser chamadas pela API e ficam como estão.
