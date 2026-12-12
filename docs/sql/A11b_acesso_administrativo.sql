-- A11b, 11/12/2026: conta própria do Luis com acesso administrativo ao escritório, sem os atos de advogado.
--
-- Pedido: deixar de usar a conta da Dra. Carolina e entrar com a própria conta (login com Google,
-- lipecrivellaro468@gmail.com, e-mail informado pelo próprio Luis), com o mesmo acesso administrativo e operacional,
-- nos mesmos dados do escritório, sem cópia, sem banco novo e sem a identidade profissional da Dra.
-- Registro completo: docs/ACESSO_ADMINISTRATIVO_2026-12-11.md.
--
-- Por que a conta dele não via nada: todo dado do escritório (conversas, casos, área de trabalho, arquivos, aprovações,
-- cópia do ProJuris) tem owner_id = conta da Dra., e as regras do banco só deixavam cada login ler as próprias linhas.
-- A A11 (docs/sql/A11_equipe_nos_casos.sql) abre os dados da conta do escritório para quem tem papel na equipe. Faltava
-- dar à conta dele o papel certo: "admin" (administração), que no sistema tem o mesmo acesso da advogada sênior em
-- tudo que é administrativo e operacional.
--
-- Quando aplicar: depois de A10 (backup conferido), A01, A03, A14/A15 e A11, no editor SQL do Lovable Cloud, com o
-- script inteiro numa execução só (ele roda numa transação: ou entra tudo, ou nada). Só com autorização da Dra.
-- Antes de aplicar: rode a conferência 1 do fim do arquivo e guarde o resultado.
-- Depois de aplicar: rode as conferências 2 e 3.
--
-- O que muda:
--   1. Aprovação jurídica de checklist e de minuta passa a ser só de advogado (advogada sênior ou advogado júnior).
--      Antes o papel "admin" também aprovava. A validação da auditoria e a confirmação do protocolo já eram só de
--      advogado e não mudam. Quem perde a aprovação: só conta com "admin" e sem papel de advogado (a conferência 1
--      mostra quais). A Dra. (advogada sênior) e o Fernando (advogado júnior) não mudam.
--   2. A conta do Luis recebe o papel "admin" (e só ele: nenhum papel de advogado). Se a conta ainda não existe, o
--      e-mail entra na lista de acesso liberado (A01) com o papel "admin", e a conta nasce com ele no primeiro login
--      com Google. Se a conta já existe, o papel é acrescentado a ela.
-- O que não muda: dono dos dados (continua a conta da Dra., que é a conta do escritório da A11), quem aprovou cada
-- coisa, o WhatsApp, o ProJuris, o Google, a Anne, as rotinas, o webhook e todos os outros papéis.
-- Para desfazer: docs/sql/A11b_acesso_administrativo_desfazer.sql.

BEGIN;

-- 0. Ordem: sem a A11 a conta dele com "admin" não veria os dados do escritório e gravaria configurações na própria
--    área de trabalho (a entrada do WhatsApp aberta em duas contas para de criar conversas novas). Sem a A01 qualquer
--    pessoa cria conta. Sem a A03, funções privilegiadas aceitam chamada sem login.
DO $$
BEGIN
  IF to_regclass('public.acesso_liberado') IS NULL THEN
    RAISE EXCEPTION 'A11b: aplique antes a A01 (cadastro fechado). Nada foi alterado.';
  END IF;
  IF to_regclass('public.escritorio_conta') IS NULL OR NOT EXISTS (SELECT 1 FROM public.escritorio_conta) THEN
    RAISE EXCEPTION 'A11b: aplique antes a A11 (equipe nos casos do escritório). Nada foi alterado.';
  END IF;
  IF has_function_privilege('anon', 'public.material_status(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'A11b: aplique antes a A03 (funções privilegiadas fechadas para quem não entrou). Nada foi alterado.';
  END IF;
END $$;

-- 1. Aprovação jurídica só de advogado. Igual à versão da A11, com uma diferença: "admin" continua alcançando qualquer
--    caso (para ver o estado), mas aprovar exige advogada sênior ou advogado júnior.
CREATE OR REPLACE FUNCTION public.approve_material(p_case uuid, p_kind text)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$ DECLARE work jsonb; v_owner uuid; v_super boolean; BEGIN
 v_super := public.has_role(auth.uid(),'advogada_senior') OR public.has_role(auth.uid(),'admin');
 IF NOT (public.has_role(auth.uid(),'advogada_senior') OR public.has_role(auth.uid(),'advogado_junior')) THEN RAISE EXCEPTION 'Aprovação jurídica reservada ao advogado sênior ou júnior'; END IF;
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
 RETURN jsonb_build_object('checklist',public.material_approved(v_owner,p_case,'checklist'),'draft',public.material_approved(v_owner,p_case,'draft'),'canApprove',public.has_role(auth.uid(),'advogada_senior') OR public.has_role(auth.uid(),'advogado_junior')); END; $function$;

-- CREATE OR REPLACE mantém as permissões da A03 (authenticated e service_role executam; anon não). Reforço:
REVOKE ALL ON FUNCTION public.approve_material(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.material_status(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.approve_material(uuid, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.material_status(uuid) TO authenticated, service_role;

-- 2. Conta do Luis: papel "admin", nunca papel de advogado.
DO $$
DECLARE
  v_email constant text := 'lipecrivellaro468@gmail.com';
  v_uid uuid;
  v_conta uuid;
BEGIN
  SELECT owner_id INTO v_conta FROM public.escritorio_conta WHERE id;
  SELECT id INTO v_uid FROM auth.users WHERE lower(btrim(email)) = v_email;
  IF v_uid IS NOT NULL THEN
    IF v_uid = v_conta THEN
      RAISE EXCEPTION 'A11b: % é a conta do escritório; nada foi alterado.', v_email;
    END IF;
    IF EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = v_uid AND role IN ('advogada_senior', 'advogado_junior')) THEN
      RAISE EXCEPTION 'A11b: a conta % tem papel de advogado. Confira com a Dra. antes (o pedido é acesso administrativo, sem os atos de advogado). Nada foi alterado.', v_email;
    END IF;
    INSERT INTO public.user_roles (user_id, role) VALUES (v_uid, 'admin') ON CONFLICT (user_id, role) DO NOTHING;
    UPDATE public.profiles SET cargo = 'Administrador' WHERE id = v_uid AND btrim(cargo) IN ('', 'Atendente/Assessora');
  ELSE
    -- Conta ainda não criada: nasce com "admin" no primeiro login com Google (gatilho da A01).
    INSERT INTO public.acesso_liberado (email, papel, observacao)
    VALUES (v_email, 'admin', 'Conta própria do Luis para a administração do escritório (11/12/2026)')
    ON CONFLICT (email) DO UPDATE SET papel = 'admin', usado_em = NULL, observacao = EXCLUDED.observacao;
  END IF;
END $$;

COMMIT;

-- Conferências (só leitura).
-- 1. Antes de aplicar: contas, papéis e quem perde a aprovação jurídica (só "admin", sem papel de advogado).
-- select u.email, p.nome, coalesce(string_agg(r.role::text, ', ' order by r.role::text), '(sem papel)') as papeis,
--        bool_or(r.role = 'admin') and not bool_or(r.role in ('advogada_senior', 'advogado_junior')) as perde_aprovacao,
--        u.last_sign_in_at
-- from auth.users u left join public.profiles p on p.id = u.id left join public.user_roles r on r.user_id = u.id
-- group by u.email, p.nome, u.last_sign_in_at order by p.nome;
--
-- 2. Depois: a conta do Luis (ou a liberação, se ele ainda não entrou) e a conta do escritório.
-- select 'conta' as tipo, u.email, string_agg(r.role::text, ', ') as papeis, (select owner_id from public.escritorio_conta) = u.id as conta_do_escritorio
-- from auth.users u left join public.user_roles r on r.user_id = u.id where lower(u.email) = 'lipecrivellaro468@gmail.com' group by u.email, u.id
-- union all
-- select 'liberação', email, papel::text, false from public.acesso_liberado where email = 'lipecrivellaro468@gmail.com';
--
-- 3. Depois: casos que estão na conta pessoal do Luis (casos de demonstração copiados antes da A01). Eles aparecem na
--    lista do Atendimento dele junto com os do escritório; a remoção é a da A13, com a lista aprovada pela Dra.
-- select c.id, c.nome, c.created_at from public.casos c join auth.users u on u.id = c.owner_id
-- where lower(u.email) = 'lipecrivellaro468@gmail.com' order by c.created_at;
