-- Desfaz docs/sql/A01_cadastro_fechado.sql: volta a função de conta nova da migração 0000 (cadastro aberto, papel
-- atendente e cópia dos casos de demonstração) e apaga a lista de e-mails liberados.

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE m record; novo uuid; d jsonb; i int;
BEGIN
  INSERT INTO public.profiles (id, nome) VALUES (NEW.id, COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name', split_part(NEW.email,'@',1)));
  INSERT INTO public.user_roles (user_id, role) VALUES (NEW.id, 'atendente');
  FOR m IN SELECT * FROM public.casos_modelo ORDER BY ordem LOOP
    INSERT INTO public.casos (owner_id, nome, etapa, dados, ordem)
      VALUES (NEW.id, m.dados->>'nome', m.dados->>'etapa', m.dados - 'documentos', m.ordem) RETURNING id INTO novo;
    i := 0;
    FOR d IN SELECT * FROM jsonb_array_elements(m.dados->'documentos') LOOP
      INSERT INTO public.checklist_itens (caso_id, owner_id, nome, recebido, ordem) VALUES (novo, NEW.id, d->>'nome', (d->>'recebido')::boolean, i);
      i := i + 1;
    END LOOP;
  END LOOP;
  RETURN NEW;
END $$;
DROP TABLE IF EXISTS public.acesso_liberado;
