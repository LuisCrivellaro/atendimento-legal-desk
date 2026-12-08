-- Desfaz docs/sql/A03_permissoes_auditoria.sql: volta a função de auditoria da migração 0007 e devolve a execução
-- das funções a anon e authenticated, que é o padrão do Supabase. Se a consulta guardada antes da A03 mostrar outro
-- estado, siga a consulta. A coluna usuario_id fica (apagá-la perderia a autoria já gravada).

create or replace function public.registrar_audit_log(p_ator text, p_perfil text, p_acao text, p_resumo text, p_status text, p_erro text default null)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.audit_log (ator, perfil, acao, resumo, status, erro)
  values (left(coalesce(p_ator, ''), 60), left(coalesce(p_perfil, ''), 60), left(coalesce(p_acao, ''), 120), left(coalesce(p_resumo, ''), 300), left(coalesce(p_status, ''), 20), left(p_erro, 300));
$$;

GRANT EXECUTE ON FUNCTION public.registrar_audit_log(text, text, text, text, text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.material_status(uuid) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.approve_material(uuid, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.draft_approval_queue() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.schedule_draft_review(uuid, uuid, date) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.material_revision(uuid, uuid, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.material_approved(uuid, uuid, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.destino_canal(uuid) TO anon, authenticated;
