-- A01 + A13 (parte 1), plano de 08/12/2026: só é criada a conta cujo e-mail o escritório liberou, e a conta nova
-- começa sem os 5 casos de demonstração.
--
-- Quando aplicar: depois da A10 (backup conferido), no editor SQL do Lovable Cloud. Não é aplicado sozinho.
-- O que muda: só a criação de conta nova (cadastro por e-mail, primeiro login com Google ou com Lovable, criação
-- pelo painel). Quem já tem conta entra como antes, porque o gatilho só roda quando uma conta é criada.
-- Para desfazer: docs/sql/A01_cadastro_fechado_desfazer.sql.

-- 1. Lista de e-mails liberados. Só o painel (service_role) lê e grava; o navegador não chega a ela.
CREATE TABLE IF NOT EXISTS public.acesso_liberado (
  email text PRIMARY KEY CHECK (email = lower(btrim(email)) AND position('@' IN email) > 1),
  papel public.app_role NOT NULL DEFAULT 'atendente',
  observacao text NOT NULL DEFAULT '',
  liberado_em timestamptz NOT NULL DEFAULT now(),
  usado_em timestamptz
);
REVOKE ALL ON public.acesso_liberado FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.acesso_liberado TO service_role;
ALTER TABLE public.acesso_liberado ENABLE ROW LEVEL SECURITY;

-- 2. Conta nova. Sem liberação, o banco recusa e a conta não é criada. Com liberação, a pessoa recebe o papel
--    liberado, e a liberação é marcada como usada: uma conta removida não volta sozinha pelo login com Google.
--    Os casos de demonstração (tabela casos_modelo) não são mais copiados.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_email text := lower(btrim(coalesce(NEW.email, ''))); v_papel public.app_role;
BEGIN
  SELECT papel INTO v_papel FROM public.acesso_liberado WHERE email = v_email AND usado_em IS NULL;
  IF v_papel IS NULL THEN
    RAISE EXCEPTION 'MANAGER ADV: acesso não liberado pelo escritório' USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.profiles (id, nome) VALUES (NEW.id, COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name', split_part(NEW.email,'@',1)));
  INSERT INTO public.user_roles (user_id, role) VALUES (NEW.id, v_papel);
  UPDATE public.acesso_liberado SET usado_em = now() WHERE email = v_email;
  RETURN NEW;
END $$;
-- O gatilho on_auth_user_created (migração 0000) continua o mesmo e passa a usar a função acima.

-- Para liberar uma pessoa nova (antes do primeiro login dela):
--   insert into public.acesso_liberado (email, papel, observacao) values ('pessoa@exemplo.com', 'atendente', 'Nome');
-- Papéis: advogada_senior, advogado_junior, atendente, operacoes, admin.
-- Para liberar de novo um e-mail já usado (conta removida por engano):
--   update public.acesso_liberado set usado_em = null where email = 'pessoa@exemplo.com';
