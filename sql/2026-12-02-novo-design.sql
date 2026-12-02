-- ============================================================
-- NOVO DESIGN (opcional, por pessoa)
--
-- O painel ganhou uma segunda "roupa". Quem escolhe e cada
-- usuario, e a escolha fica guardada na linha dele mesmo.
-- Nenhuma tabela nova, nenhum dado copiado: sao so tres
-- colunas a mais em panel_users.
--
--   design               "novo" | "classico" | vazio (nunca escolheu)
--   design_escolhido_em  quando a pessoa escolheu pela ultima vez
--   design_tour_em       quando ela terminou (ou pulou) o tour
--
-- Pode rodar mais de uma vez sem estragar nada.
-- ============================================================
alter table public.panel_users
  add column if not exists design text,
  add column if not exists design_escolhido_em timestamptz,
  add column if not exists design_tour_em timestamptz;

alter table public.panel_users drop constraint if exists panel_users_design_chk;
alter table public.panel_users
  add constraint panel_users_design_chk
  check (design is null or design in ('novo', 'classico'));

comment on column public.panel_users.design is
  'Aparencia escolhida pela pessoa: novo | classico. Vazio = nunca escolheu (ve o convite).';
