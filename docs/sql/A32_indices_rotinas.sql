-- A32 · Índices para as rotinas do monitor (15/12/2026). Só leitura mais rápida: nenhum dado, permissão ou regra muda.
--
-- Por quê: a cada 5 minutos o monitor procura as consultas do dia em quatro etapas (confirmação, lembrete, registro de
-- consultas e Agente de Confirmação). A data fica dentro do JSON da conversa, e sem índice o banco abre o JSON de todas
-- as conversas em cada busca. Com a instância Tiny, isso ocupa CPU e memória e deixa as últimas etapas sem tempo.
--
-- Como rodar: editor SQL do Lovable Cloud, fora do horário de atendimento. Trava a gravação em `casos` por poucos
-- segundos enquanto o índice é criado. Desfazer: A32_indices_rotinas_desfazer.sql.

create index if not exists casos_consulta_agendada_idx
  on public.casos ((dados->>'consultaAgendada'))
  where dados->>'consultaAgendada' is not null;

create index if not exists casos_updated_at_idx
  on public.casos (updated_at desc);

analyze public.casos;

-- Conferência 1: o plano precisa citar casos_consulta_agendada_idx (com poucas linhas o banco pode preferir ler tudo).
explain select id, dados->>'consultaAgendada' from public.casos
  where dados->>'consultaAgendada' >= to_char(now() - interval '36 hours', 'YYYY-MM-DD"T"HH24:MI:SS');

-- Conferência 2, no dia seguinte: idx_scan maior que zero mostra que as rotinas usam os índices.
select indexrelname, idx_scan, pg_size_pretty(pg_relation_size(indexrelid)) as tamanho
  from pg_stat_user_indexes where relname = 'casos' order by indexrelname;
