-- ============================================================
-- PROSPECÇÃO — Meus WhatsApps: os números usados para prospectar.
--
-- Cada linha é um número: uma conexão por QR code (criada no
-- servidor do WhatsApp com um nome que começa com "prosp-") ou,
-- mais adiante, um número da API Oficial da Meta.
--
-- Só ACRESCENTA: nenhuma tabela ou linha existente é alterada.
-- Pode rodar mais de uma vez.
-- ============================================================
create table if not exists public.pr_whatsapps (
  id uuid primary key default gen_random_uuid(),
  apelido text not null,                                  -- o nome que o time vê ("Prospecção 01")
  tipo text not null default 'conexao' check (tipo in ('conexao', 'oficial')),
  instancia text,                                         -- o nome da conexão no servidor do WhatsApp (só para tipo = conexao)
  numero text,                                            -- o telefone conectado (só dígitos); vem do servidor, ninguém digita
  estado text not null default 'aguardando' check (estado in ('aguardando', 'conectado', 'desconectado', 'ausente')),
  estado_em timestamptz not null default now(),
  conectado_em timestamptz,
  responsavel_id uuid references public.panel_users (id) on delete set null,
  criado_por text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  excluido_em timestamptz
);
-- o mesmo nome de conexão nunca aponta para duas linhas; e dois números ativos não têm o mesmo apelido
create unique index if not exists pr_whatsapps_instancia_idx on public.pr_whatsapps (instancia) where instancia is not null;
create unique index if not exists pr_whatsapps_apelido_idx on public.pr_whatsapps (lower(apelido)) where excluido_em is null;

alter table public.pr_whatsapps enable row level security;
