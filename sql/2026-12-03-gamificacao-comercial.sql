-- ============================================================
-- GAMIFICACAO COMERCIAL
--
-- O placar nao guarda numero nenhum: ele CONTA o que aconteceu.
-- Por isso aqui so existem os fatos:
--
--   gm_time        quem e Closer e quem e SDR (aponta para o
--                  colaborador que ja existe — nao copia cadastro),
--                  a meta do mes e a foto
--   cm_leads       o lead de verdade que o SDR cadastrou
--   cm_reunioes    a Agenda Comercial: SDR + closer + dia e hora
--                  + o que aconteceu (agendada, realizada,
--                  nao compareceu, cancelada)
--
-- A VENDA nao ganha tabela: ela e o mesmo lancamento da Meta
-- (meta_lancamentos, tipo comercial), agora sabendo qual closer
-- fechou, qual SDR trouxe e de qual reuniao veio.
--
-- As Simulacoes (sim_*) continuam sendo treino e nao sao tocadas.
-- Pode rodar mais de uma vez sem estragar nada.
-- ============================================================

create table if not exists public.gm_time (
  id              uuid primary key default gen_random_uuid(),
  collaborator_id uuid not null references public.collaborators (id) on delete cascade,
  funcao          text not null check (funcao in ('closer', 'sdr')),
  ativo           boolean not null default true,
  -- closer: meta do mes em centavos. sdr: meta do mes em quantidade.
  meta_centavos   bigint check (meta_centavos is null or meta_centavos >= 0),
  meta_qtd        integer check (meta_qtd is null or meta_qtd >= 0),
  -- foto pequena (ja reduzida na tela antes de subir) e um numero
  -- que muda quando ela muda, para a TV saber quando buscar de novo
  foto            text,
  foto_v          bigint not null default 0,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
-- uma pessoa aparece uma vez so na equipe
create unique index if not exists gm_time_colaborador_idx on public.gm_time (collaborator_id);

create table if not exists public.cm_leads (
  id          uuid primary key default gen_random_uuid(),
  nome        text not null,
  telefone    text not null,
  instagram   text,
  cnpj        text,
  observacao  text,
  sdr_id      uuid references public.gm_time (id) on delete set null,
  criado_por  uuid references public.panel_users (id) on delete set null,
  excluido_em timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists cm_leads_sdr_idx on public.cm_leads (sdr_id, created_at desc);

create table if not exists public.cm_reunioes (
  id           uuid primary key default gen_random_uuid(),
  lead_id      uuid not null references public.cm_leads (id) on delete cascade,
  sdr_id       uuid references public.gm_time (id) on delete set null,
  closer_id    uuid not null references public.gm_time (id) on delete restrict,
  inicio       timestamptz not null,
  duracao_min  integer not null default 60 check (duracao_min between 15 and 240),
  status       text not null default 'agendada'
               check (status in ('agendada', 'realizada', 'nao_compareceu', 'cancelada')),
  status_em    timestamptz,
  reagendada   integer not null default 0,
  criado_por   uuid references public.panel_users (id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists cm_reunioes_inicio_idx on public.cm_reunioes (inicio);
create index if not exists cm_reunioes_closer_idx on public.cm_reunioes (closer_id, inicio);
create index if not exists cm_reunioes_sdr_idx on public.cm_reunioes (sdr_id, inicio);

-- A venda (lancamento da Meta) passa a saber de onde veio.
-- Tudo opcional: os lancamentos antigos continuam valendo iguais.
alter table public.meta_lancamentos
  add column if not exists closer_id  uuid references public.gm_time (id) on delete set null,
  add column if not exists sdr_id     uuid references public.gm_time (id) on delete set null,
  add column if not exists reuniao_id uuid references public.cm_reunioes (id) on delete set null,
  add column if not exists lead_id    uuid references public.cm_leads (id) on delete set null;
create index if not exists meta_lancamentos_closer_idx
  on public.meta_lancamentos (closer_id, created_at desc) where excluido_em is null;

-- Lidas e escritas so pela API, com a chave de servico. RLS ligado
-- e sem politica = ninguem entra pela porta do navegador.
alter table public.gm_time     enable row level security;
alter table public.cm_leads    enable row level security;
alter table public.cm_reunioes enable row level security;
