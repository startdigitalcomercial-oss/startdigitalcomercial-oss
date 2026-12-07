-- ============================================================
-- CONTRATOS — bonus, endereco e o rodape novo do PDF
--
--   ct_bonus                 o catalogo de bonus (so o gestor mexe)
--   ct_contratos.bonus       a COPIA dos bonus escolhidos naquele
--                            contrato (mudar o catalogo depois nao
--                            muda contrato ja gerado)
--   ct_contratos.endereco    o endereco do cliente (vem da busca do
--                            CNPJ ou e digitado)
--   ct_contratos.pdf_layout  com qual desenho o PDF final foi fechado.
--                            Contrato ja concluido continua saindo
--                            IGUAL ao que foi entregue.
--
-- Nada aqui mexe em tabela fora de Contratos. Pode rodar de novo.
-- ============================================================
create table if not exists public.ct_bonus (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  descricao text not null default '',
  ativo boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.ct_bonus enable row level security;

alter table public.ct_contratos add column if not exists endereco text;
alter table public.ct_contratos add column if not exists bonus jsonb not null default '[]'::jsonb;
alter table public.ct_contratos add column if not exists pdf_layout integer not null default 1;
