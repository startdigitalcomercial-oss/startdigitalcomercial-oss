-- ============================================================
-- CONTRATOS — link reaproveitavel e contrato personalizado
--
--   ct_contratos.token_semente
--       Um numero sorteado. O link do cliente e calculado a partir
--       dele + um segredo que so o servidor tem. Assim da para
--       COPIAR DE NOVO o mesmo link (sem criar outro a cada clique),
--       e quem ler o banco continua sem conseguir abrir contrato.
--   ct_contratos.modelo_atualizado_em
--       De qual "versao" do modelo este contrato nasceu.
--   ct_contratos.personalizacao
--       So quando a closer alterou clausulas: guarda o texto original
--       do modelo e o texto alterado daquele contrato. O modelo
--       mestre NUNCA e alterado por isso.
--
-- Nada aqui mexe em tabela fora de Contratos. Pode rodar de novo.
-- ============================================================
alter table public.ct_contratos add column if not exists token_semente text;
alter table public.ct_contratos add column if not exists modelo_atualizado_em timestamptz;
alter table public.ct_contratos add column if not exists personalizacao jsonb;
