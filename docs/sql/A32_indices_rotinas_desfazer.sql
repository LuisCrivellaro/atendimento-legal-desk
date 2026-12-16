-- Desfaz A32_indices_rotinas.sql. As rotinas voltam a funcionar como antes, só mais lentas.
drop index if exists public.casos_consulta_agendada_idx;
drop index if exists public.casos_updated_at_idx;
