-- ============================================================
-- OPERAÇÃO — excluir gestor de tráfego
--
-- "Excluir" aqui NÃO apaga a linha: o gestor ganha uma data de
-- exclusão e some das telas, das listas de escolha e da conta de
-- capacidade. O histórico (clientes que ele atendeu, cancelamentos,
-- fechamentos) continua com o nome dele.
--
-- Só acrescenta. Pode rodar de novo.
-- ============================================================
alter table public.op_gestores add column if not exists excluido_em timestamptz;
alter table public.op_gestores add column if not exists excluido_por text;
