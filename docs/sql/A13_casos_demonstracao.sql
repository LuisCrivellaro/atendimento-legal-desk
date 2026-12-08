-- A13 (parte 2), plano de 08/12/2026: casos de demonstração que já existem.
-- Cada conta criada até a A01 recebeu 5 casos fictícios (tabela casos_modelo), e o Painel e a lista de Clientes da
-- advogada sênior juntam os de todas as contas. Nada aqui apaga sem a lista aprovada pela Dra.
-- Ordem: A10 (backup conferido) → passo 1 → aprovação da lista → passo 2 (guardar o resultado) → passo 3.

-- 1. Listar (só leitura). Um caso entra na lista só se o nome E o CPF forem os de um caso de demonstração.
--    As colunas de contagem mostram se alguém trabalhou no caso; qualquer número acima de zero merece conferência
--    antes de aprovar.
select c.id, p.nome as conta, c.nome, c.etapa, c.created_at, c.updated_at,
       jsonb_array_length(coalesce(c.dados->'mensagens', '[]'::jsonb)) as mensagens,
       (select count(*) from public.legal_approvals a where a.caso_id = c.id) as aprovacoes,
       jsonb_array_length(coalesce(w.dados->'casos'->(c.id::text)->'arquivos', '[]'::jsonb)) as arquivos
from public.casos c
join public.casos_modelo m on m.dados->>'nome' = c.nome and m.dados->>'cpf' = c.dados->>'cpf'
left join public.profiles p on p.id = c.owner_id
left join public.office_workspace w on w.owner_id = c.owner_id
order by p.nome, c.nome;

-- 2. Antes de apagar, guarde uma cópia dos casos aprovados (cole os ids aprovados no lugar do exemplo):
-- select row_to_json(c) from public.casos c where c.id in ('00000000-0000-0000-0000-000000000000');

-- 3. Apagar só os ids aprovados. A conferência do nome e do CPF de demonstração se repete aqui: um id colado por
--    engano que não seja de demonstração não é apagado. Os itens de checklist saem junto (ON DELETE CASCADE).
--    Se o banco recusar por causa de uma aprovação jurídica ligada ao caso, pare e confira o caso com a Dra.
-- begin;
-- delete from public.casos c
-- where c.id in ('00000000-0000-0000-0000-000000000000')
--   and exists (select 1 from public.casos_modelo m where m.dados->>'nome' = c.nome and m.dados->>'cpf' = c.dados->>'cpf')
-- returning c.id, c.nome;
-- commit;
