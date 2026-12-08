-- Desfaz docs/sql/A14_A15_aprovacoes_e_etapas.sql: volta a versão do material, a contagem das aprovações e a trava das
-- etapas das migrações 0003 e 0004, e apaga as cópias de aprovação feitas na aplicação.
-- Atenção: aprovação de checklist ou minuta feita depois da aplicação foi gravada com a versão nova e deixa de valer
-- com a regra antiga; o advogado aprova de novo. As permissões das funções continuam as da A03.

BEGIN;

CREATE OR REPLACE FUNCTION public.material_revision(p_owner uuid,p_case uuid,p_kind text) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
 SELECT md5(CASE WHEN p_kind='checklist' THEN jsonb_build_object('items',(SELECT jsonb_agg(jsonb_build_object('id',id,'nome',nome,'recebido',recebido) ORDER BY ordem,id) FROM public.checklist_itens WHERE caso_id=p_case AND owner_id=p_owner),'files',coalesce(w.dados->'casos'->p_case::text->'arquivos','[]'::jsonb))::text ELSE jsonb_build_object('checklist',public.material_revision(p_owner,p_case,'checklist'),'case',c.dados - 'etapaPipeline' - 'syncs' - 'timeline' - 'mensagens','work',(coalesce(w.dados->'casos'->p_case::text,'{}'::jsonb) - 'fase' - 'historico' - 'movements' - 'versoes' - 'cnj' - 'recibo' - 'protocoloData' - 'tribunal' - 'vara' - 'classe' - 'revisao' - 'relatorio' - 'novosFatos'))::text END) FROM public.casos c LEFT JOIN public.office_workspace w ON w.owner_id=c.owner_id WHERE c.id=p_case AND c.owner_id=p_owner;
$$;

CREATE OR REPLACE FUNCTION public.material_approved(p_owner uuid,p_case uuid,p_kind text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$ SELECT EXISTS(SELECT 1 FROM public.legal_approvals a WHERE a.owner_id=p_owner AND a.caso_id=p_case AND a.kind=p_kind AND a.revision=public.material_revision(p_owner,p_case,p_kind) AND EXISTS(SELECT 1 FROM public.user_roles r WHERE r.user_id=a.approved_by AND r.role IN ('advogada_senior','advogado_junior'))); $$;

CREATE OR REPLACE FUNCTION public.guard_legal_advance() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ DECLARE cid uuid; phase text; stage integer; previous integer; prior_phase text; BEGIN
 IF TG_TABLE_NAME='casos' THEN
 stage=coalesce((NEW.dados->>'etapaPipeline')::integer,0); IF stage<0 OR stage>9 THEN RAISE EXCEPTION 'Etapa inválida'; END IF;
 previous=CASE WHEN TG_OP='INSERT' THEN 0 ELSE coalesce((OLD.dados->>'etapaPipeline')::integer,0) END;
 IF stage>previous THEN
 IF stage>=3 AND NOT public.material_approved(NEW.owner_id,NEW.id,'checklist') THEN RAISE EXCEPTION 'Avanço bloqueado: checklist sem aprovação jurídica'; END IF;
 IF stage>=4 THEN
 IF NOT public.material_approved(NEW.owner_id,NEW.id,'draft') THEN RAISE EXCEPTION 'Avanço bloqueado: minuta sem aprovação jurídica'; END IF;
 IF TG_OP='UPDATE' AND (NEW.dados - 'etapaPipeline' - 'syncs' - 'timeline' - 'mensagens') IS DISTINCT FROM (OLD.dados - 'etapaPipeline' - 'syncs' - 'timeline' - 'mensagens') THEN RAISE EXCEPTION 'Salve as alterações e obtenha nova aprovação antes de avançar'; END IF;
 END IF; END IF;
 ELSE
 FOR cid,phase IN SELECT key::uuid,value->>'fase' FROM jsonb_each(coalesce(NEW.dados->'casos','{}'::jsonb)) LOOP
 prior_phase=CASE WHEN TG_OP='INSERT' THEN NULL ELSE OLD.dados->'casos'->cid::text->>'fase' END;
 IF phase IN ('Em auditoria','Revisão concluída') AND phase IS DISTINCT FROM prior_phase THEN
 IF NOT public.material_approved(NEW.owner_id,cid,'checklist') OR NOT public.material_approved(NEW.owner_id,cid,'draft') THEN RAISE EXCEPTION 'Avanço bloqueado: checklist e minuta exigem aprovação jurídica'; END IF;
 IF TG_OP='INSERT' OR (NEW.dados->'casos'->cid::text - 'fase' - 'historico' - 'movements') IS DISTINCT FROM (OLD.dados->'casos'->cid::text - 'fase' - 'historico' - 'movements') THEN RAISE EXCEPTION 'Salve as alterações e obtenha nova aprovação antes de avançar'; END IF;
 END IF; END LOOP; END IF; RETURN NEW; END; $$;

DROP FUNCTION IF EXISTS public.validacao_juridica_vigente(uuid, uuid, text);

DELETE FROM public.legal_approvals a USING public.a14_aprovacoes_migradas m WHERE a.id = m.nova_id;
DROP TABLE IF EXISTS public.a14_aprovacoes_migradas;

COMMIT;
