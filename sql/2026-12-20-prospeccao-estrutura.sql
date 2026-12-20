-- ============================================================
-- PROSPECÇÃO — etapa 1: segmentos, contatos (leads), listas,
-- lista de bloqueio (supressão) e histórico.
--
-- Só ACRESCENTA: nenhuma tabela ou linha existente é alterada.
-- Pode rodar mais de uma vez.
-- ============================================================

-- os nichos que a Start prospecta (cada um terá o próprio roteiro)
create table if not exists public.pr_segmentos (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  nicho text,
  descricao text,
  ativo boolean not null default true,
  criado_por text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists pr_segmentos_nome_idx on public.pr_segmentos (lower(nome));

-- UM cadastro por empresa/contato no sistema inteiro. O mesmo CNPJ ou o mesmo
-- telefone nunca entram duas vezes: é isto que impede falar duas vezes com a
-- mesma empresa por listas diferentes. (cnpj e telefone: só dígitos)
create table if not exists public.pr_contatos (
  id uuid primary key default gen_random_uuid(),
  cnpj text,
  telefone text,
  nome_fantasia text,
  razao_social text,
  responsavel text,
  email text,
  site text,
  instagram text,
  cidade text,
  uf text,
  cnae text,
  cnae_descricao text,
  capital_social numeric,
  porte text,
  origem text not null default 'manual',
  origem_detalhe jsonb,
  segmento_id uuid references public.pr_segmentos (id) on delete set null,
  etapa text not null default 'novo',
  etapa_em timestamptz not null default now(),
  responsavel_id uuid references public.panel_users (id) on delete set null,
  -- a pessoa autorizou receber mensagens? telefone em base pública NÃO é autorização
  autorizacao text not null default 'nao_verificada' check (autorizacao in ('nao_verificada', 'autorizado', 'nao_autorizado')),
  autorizacao_obs text,
  whatsapp text not null default 'nao_verificado' check (whatsapp in ('nao_verificado', 'valido', 'invalido')),
  cliente_start boolean not null default false,
  observacoes text,
  busca text,                                   -- nome, documento, telefone e cidade em minúsculas e sem acento (para a pesquisa)
  ultimo_contato_em timestamptz,
  criado_por text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  excluido_em timestamptz
);
create unique index if not exists pr_contatos_cnpj_idx on public.pr_contatos (cnpj) where cnpj is not null and excluido_em is null;
create unique index if not exists pr_contatos_telefone_idx on public.pr_contatos (telefone) where telefone is not null and excluido_em is null;
create index if not exists pr_contatos_etapa_idx on public.pr_contatos (etapa, updated_at desc) where excluido_em is null;
create index if not exists pr_contatos_segmento_idx on public.pr_contatos (segmento_id) where excluido_em is null;
create index if not exists pr_contatos_responsavel_idx on public.pr_contatos (responsavel_id) where excluido_em is null;
create index if not exists pr_contatos_criado_idx on public.pr_contatos (created_at desc);

-- as listas geradas (planilha, base reaproveitada e, depois, Google Maps e base pública de CNPJ)
create table if not exists public.pr_listas (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  nicho text,
  origem text not null default 'planilha',
  segmento_id uuid references public.pr_segmentos (id) on delete set null,
  filtros jsonb,
  resumo jsonb,
  status text not null default 'pronta',
  criado_por text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  excluido_em timestamptz
);
create index if not exists pr_listas_criado_idx on public.pr_listas (created_at desc);

-- quem está em qual lista (o mesmo contato pode estar em várias; o cadastro dele continua um só)
create table if not exists public.pr_lista_contatos (
  lista_id uuid not null references public.pr_listas (id) on delete cascade,
  contato_id uuid not null references public.pr_contatos (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (lista_id, contato_id)
);
create index if not exists pr_lista_contatos_contato_idx on public.pr_lista_contatos (contato_id);

-- LISTA DE BLOQUEIO: quem pediu para não receber mensagens. Vale para todas as
-- listas, campanhas e números, para sempre — até alguém com poder retirar.
create table if not exists public.pr_supressao (
  id uuid primary key default gen_random_uuid(),
  telefone text,
  cnpj text,
  nome text,
  motivo text,
  origem text not null default 'manual',
  contato_id uuid references public.pr_contatos (id) on delete set null,
  criado_por text,
  created_at timestamptz not null default now()
);
create unique index if not exists pr_supressao_telefone_idx on public.pr_supressao (telefone) where telefone is not null;
create unique index if not exists pr_supressao_cnpj_idx on public.pr_supressao (cnpj) where cnpj is not null;

-- o que aconteceu com cada contato (entrou em lista, mudou de etapa, anotação, bloqueio)
create table if not exists public.pr_historico (
  id uuid primary key default gen_random_uuid(),
  contato_id uuid not null references public.pr_contatos (id) on delete cascade,
  tipo text not null,
  texto text,
  autor text,
  dados jsonb,
  created_at timestamptz not null default now()
);
create index if not exists pr_historico_contato_idx on public.pr_historico (contato_id, created_at desc);

-- a lista com os dados do contato ao lado: é por aqui que a tela filtra, pesquisa e pagina
-- uma lista de milhares de contatos sem trazer tudo de uma vez
create or replace view public.pr_lista_contatos_v with (security_invoker = true) as
  select l.lista_id, l.created_at as entrou_em, c.*
  from public.pr_lista_contatos l
  join public.pr_contatos c on c.id = l.contato_id
  where c.excluido_em is null;

alter table public.pr_segmentos      enable row level security;
alter table public.pr_contatos       enable row level security;
alter table public.pr_listas         enable row level security;
alter table public.pr_lista_contatos enable row level security;
alter table public.pr_supressao      enable row level security;
alter table public.pr_historico      enable row level security;
