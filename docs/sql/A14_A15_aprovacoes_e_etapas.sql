-- A14 + A15, plano de 08/12/2026: aprovação jurídica que só cai quando o conteúdo jurídico muda, aprovação do admin
-- contada e trava do banco também nas etapas 6 a 9.
--
-- Quando aplicar: depois da A10 (backup conferido) e da A03, no editor SQL do Lovable Cloud, com o script inteiro numa
-- execução só (ele roda numa transação: ou entra tudo, ou nada). Antes, rode a conferência 1 do fim do arquivo e
-- guarde o resultado; depois, rode as conferências 1 e 2 de novo.
--
-- O que muda:
--   1. A versão aprovada do checklist passa a ser os itens do checklist e os arquivos marcados como conferidos (id e
--      conteúdo). Arquivo recebido e ainda não conferido não derruba mais a aprovação.
--   2. A versão aprovada da minuta passa a ser o checklist, os dados de identificação do cliente (nome, CPF, RG,
--      endereço, e-mail, área e título do caso) e o texto do trabalho (área, fatos, fontes, minuta e memorial).
--      Mensagem da Anne, aviso, agenda, pendência da Auditoria IA e arquivo novo não derrubam mais a aprovação. Mudar
--      a minuta, os fatos, o checklist ou a identificação do cliente continua derrubando.
--   3. Quem tinha aprovação válida antes continua com ela: as aprovações que valem pela regra antiga ganham uma cópia
--      com a versão nova (mesmo autor e mesma data), registrada em a14_aprovacoes_migradas para poder desfazer.
--   4. A aprovação feita pelo admin passa a contar, como as do advogado sênior e do júnior (o banco já deixava o admin
--      aprovar desde a migração 0006, mas a aprovação dele não valia).
--   5. A etapa do caso só avança para 6 ou 7 (Autuação, Protocolo) com a auditoria humana validada depois da minuta
--      aprovada, e para 8 ou 9 (Cadastro ProJuris, Andamentos) com a confirmação da sênior. As etapas 3, 4 e 5 seguem
--      como antes (checklist; checklist e minuta).
-- O que não muda: quem pode aprovar, a tabela legal_approvals, as telas que chamam material_status e approve_material,
-- e o acesso do servidor (service_role).
-- Para desfazer: docs/sql/A14_A15_aprovacoes_e_etapas_desfazer.sql.

BEGIN;

-- 0. Registro das aprovações copiadas para a versão nova (só o servidor lê).
CREATE TABLE IF NOT EXISTS public.a14_aprovacoes_migradas (
  original_id uuid PRIMARY KEY,
  nova_id uuid NOT NULL,
  migrado_em timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.a14_aprovacoes_migradas ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.a14_aprovacoes_migradas FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.a14_aprovacoes_migradas TO service_role;

-- 1. Aprovações de checklist e minuta que valem agora, pela regra antiga. Se o script já rodou (o registro tem
--    linhas), nada é copiado de novo.
CREATE TEMP TABLE a14_validas ON COMMIT DROP AS
SELECT a.id, a.owner_id, a.caso_id, a.kind, a.approved_by, a.created_at
FROM public.legal_approvals a
WHERE a.kind IN ('checklist', 'draft')
  AND a.revision = public.material_revision(a.owner_id, a.caso_id, a.kind)
  AND NOT EXISTS (SELECT 1 FROM public.a14_aprovacoes_migradas);

-- 2. Versão do material: só o conteúdo jurídico.
CREATE OR REPLACE FUNCTION public.material_revision(p_owner uuid, p_case uuid, p_kind text)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT md5(CASE WHEN p_kind = 'checklist' THEN jsonb_build_object(
    'items', (SELECT jsonb_agg(jsonb_build_object('id', i.id, 'nome', i.nome, 'recebido', i.recebido) ORDER BY i.ordem, i.id)
              FROM public.checklist_itens i WHERE i.caso_id = p_case AND i.owner_id = p_owner),
    'files', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', f->'id', 'hash', f->'hash') ORDER BY f->>'id'), '[]'::jsonb)
              FROM jsonb_array_elements(CASE WHEN jsonb_typeof(w.dados->'casos'->p_case::text->'arquivos') = 'array'
                                             THEN w.dados->'casos'->p_case::text->'arquivos' ELSE '[]'::jsonb END) f
              WHERE f->>'revisado' = 'true')
  )::text ELSE jsonb_build_object(
    'checklist', public.material_revision(p_owner, p_case, 'checklist'),
    'case', jsonb_build_object('nome', c.dados->'nome', 'cpf', c.dados->'cpf', 'rg', c.dados->'rg', 'endereco', c.dados->'endereco',
                               'email', c.dados->'email', 'etiquetaAcao', c.dados->'etiquetaAcao', 'tituloCaso', c.dados->'tituloCaso'),
    'work', jsonb_build_object('area', w.dados->'casos'->p_case::text->'area', 'fatos', w.dados->'casos'->p_case::text->'fatos',
                               'fontes', w.dados->'casos'->p_case::text->'fontes', 'peticao', w.dados->'casos'->p_case::text->'peticao',
                               'memorial', w.dados->'casos'->p_case::text->'memorial')
  )::text END)
  FROM public.casos c
  LEFT JOIN public.office_workspace w ON w.owner_id = c.owner_id
  WHERE c.id = p_case AND c.owner_id = p_owner;
$$;

-- 3. Cópia, com a versão nova, das aprovações que valiam (mesmo autor e mesma data).
WITH novas AS (
  INSERT INTO public.legal_approvals (owner_id, caso_id, kind, revision, approved_by, created_at)
  SELECT v.owner_id, v.caso_id, v.kind, public.material_revision(v.owner_id, v.caso_id, v.kind), v.approved_by, v.created_at
  FROM a14_validas v
  ORDER BY v.created_at
  RETURNING id, owner_id, caso_id, kind, approved_by, created_at
)
INSERT INTO public.a14_aprovacoes_migradas (original_id, nova_id)
SELECT DISTINCT ON (v.id) v.id, n.id
FROM novas n
JOIN a14_validas v ON v.owner_id = n.owner_id AND v.caso_id = n.caso_id AND v.kind = n.kind
                  AND v.approved_by IS NOT DISTINCT FROM n.approved_by AND v.created_at = n.created_at;

-- 4. Aprovação válida: autor com papel de advogado sênior, júnior ou admin.
CREATE OR REPLACE FUNCTION public.material_approved(p_owner uuid, p_case uuid, p_kind text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.legal_approvals a
    WHERE a.owner_id = p_owner AND a.caso_id = p_case AND a.kind = p_kind
      AND a.revision = public.material_revision(p_owner, p_case, p_kind)
      AND EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = a.approved_by AND r.role IN ('advogada_senior', 'advogado_junior', 'admin'))
  );
$$;

-- 5. Auditoria humana ou confirmação do protocolo feita depois que a versão atual da minuta foi aprovada.
--    Auditoria: advogado júnior, sênior ou admin. Confirmação do protocolo: sênior ou admin.
CREATE OR REPLACE FUNCTION public.validacao_juridica_vigente(p_owner uuid, p_case uuid, p_kind text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.legal_approvals a
    WHERE a.owner_id = p_owner AND a.caso_id = p_case AND a.kind = p_kind AND p_kind IN ('audit', 'protocol')
      AND EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = a.approved_by
                  AND (r.role IN ('advogada_senior', 'admin') OR (p_kind = 'audit' AND r.role = 'advogado_junior')))
      AND a.created_at >= (SELECT min(d.created_at) FROM public.legal_approvals d
                           WHERE d.owner_id = p_owner AND d.caso_id = p_case AND d.kind = 'draft'
                             AND d.revision = public.material_revision(p_owner, p_case, 'draft'))
  );
$$;
REVOKE ALL ON FUNCTION public.validacao_juridica_vigente(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.validacao_juridica_vigente(uuid, uuid, text) TO service_role;

-- 6. Trava das etapas: a da migração 0004, mais as etapas 6 a 9.
CREATE OR REPLACE FUNCTION public.guard_legal_advance()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE cid uuid; phase text; stage integer; previous integer; prior_phase text;
BEGIN
  IF TG_TABLE_NAME = 'casos' THEN
    stage = coalesce((NEW.dados->>'etapaPipeline')::integer, 0);
    IF stage < 0 OR stage > 9 THEN RAISE EXCEPTION 'Etapa inválida'; END IF;
    previous = CASE WHEN TG_OP = 'INSERT' THEN 0 ELSE coalesce((OLD.dados->>'etapaPipeline')::integer, 0) END;
    IF stage > previous THEN
      IF stage >= 3 AND NOT public.material_approved(NEW.owner_id, NEW.id, 'checklist') THEN RAISE EXCEPTION 'Avanço bloqueado: checklist sem aprovação jurídica'; END IF;
      IF stage >= 4 THEN
        IF NOT public.material_approved(NEW.owner_id, NEW.id, 'draft') THEN RAISE EXCEPTION 'Avanço bloqueado: minuta sem aprovação jurídica'; END IF;
        IF TG_OP = 'UPDATE' AND (NEW.dados - 'etapaPipeline' - 'syncs' - 'timeline' - 'mensagens') IS DISTINCT FROM (OLD.dados - 'etapaPipeline' - 'syncs' - 'timeline' - 'mensagens') THEN RAISE EXCEPTION 'Salve as alterações e obtenha nova aprovação antes de avançar'; END IF;
      END IF;
      IF stage >= 6 AND NOT public.validacao_juridica_vigente(NEW.owner_id, NEW.id, 'audit') THEN RAISE EXCEPTION 'Avanço bloqueado: auditoria humana sem validação da versão atual'; END IF;
      IF stage >= 8 AND NOT public.validacao_juridica_vigente(NEW.owner_id, NEW.id, 'protocol') THEN RAISE EXCEPTION 'Avanço bloqueado: protocolo sem confirmação da advogada sênior'; END IF;
    END IF;
  ELSE
    FOR cid, phase IN SELECT key::uuid, value->>'fase' FROM jsonb_each(coalesce(NEW.dados->'casos', '{}'::jsonb)) LOOP
      prior_phase = CASE WHEN TG_OP = 'INSERT' THEN NULL ELSE OLD.dados->'casos'->cid::text->>'fase' END;
      IF phase IN ('Em auditoria', 'Revisão concluída') AND phase IS DISTINCT FROM prior_phase THEN
        IF NOT public.material_approved(NEW.owner_id, cid, 'checklist') OR NOT public.material_approved(NEW.owner_id, cid, 'draft') THEN RAISE EXCEPTION 'Avanço bloqueado: checklist e minuta exigem aprovação jurídica'; END IF;
        IF TG_OP = 'INSERT' OR (NEW.dados->'casos'->cid::text - 'fase' - 'historico' - 'movements') IS DISTINCT FROM (OLD.dados->'casos'->cid::text - 'fase' - 'historico' - 'movements') THEN RAISE EXCEPTION 'Salve as alterações e obtenha nova aprovação antes de avançar'; END IF;
      END IF;
    END LOOP;
  END IF;
  RETURN NEW;
END;
$$;

COMMIT;

-- Conferências (só leitura).
-- 1. Situação das aprovações de cada caso que tem alguma. Rode antes e depois: todo "true" de antes continua "true".
--    Depois, pode aparecer "true" novo onde a aprovação era do admin.
-- select c.id, c.nome,
--        public.material_approved(c.owner_id, c.id, 'checklist') as checklist,
--        public.material_approved(c.owner_id, c.id, 'draft') as minuta
-- from public.casos c
-- where exists (select 1 from public.legal_approvals a where a.caso_id = c.id)
-- order by c.nome;
--
-- 2. Quantas aprovações foram copiadas para a versão nova.
-- select count(*) from public.a14_aprovacoes_migradas;
