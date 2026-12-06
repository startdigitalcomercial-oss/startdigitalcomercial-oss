-- ============================================================
-- CONTRATOS E ASSINATURA ELETRONICA PROPRIA
--
--   ct_modelos       o texto aprovado do contrato, com {{campos}}
--   ct_signatarios   quem assina pela Start (configuravel, sem nome
--                    escrito no codigo)
--   ct_autorizacoes  a autorizacao unica de cada signatario interno,
--                    com o texto do termo, data, IP e navegador
--   ct_contratos     o contrato: dados + o TEXTO CONGELADO + o hash
--   ct_assinaturas   uma linha por pessoa em cada contrato (a prova)
--   ct_eventos       a trilha de auditoria
--
-- Nada aqui mexe em tabela que ja existia. Pode rodar de novo.
-- ============================================================
create table if not exists public.ct_modelos (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  corpo text not null,
  padrao boolean not null default true,
  ativo boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.ct_signatarios (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.panel_users (id) on delete cascade,
  cargo text,
  ordem integer not null default 0,
  ativo boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index if not exists ct_signatarios_user_idx on public.ct_signatarios (user_id);

create table if not exists public.ct_autorizacoes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.panel_users (id) on delete cascade,
  collaborator_id uuid references public.collaborators (id) on delete set null,
  termo_versao text not null,
  termo_texto text not null,
  metodo text not null,
  nome_assinatura text,
  ip text,
  user_agent text,
  criado_em timestamptz not null default now(),
  revogado_em timestamptz
);
create index if not exists ct_autorizacoes_user_idx on public.ct_autorizacoes (user_id, criado_em desc);

create table if not exists public.ct_contratos (
  id uuid primary key default gen_random_uuid(),
  codigo text not null,
  versao integer not null default 1,
  substitui_id uuid references public.ct_contratos (id) on delete set null,
  status text not null default 'aguardando'
         check (status in ('aguardando', 'concluido', 'cancelado', 'substituido')),
  tipo text not null default 'padrao' check (tipo in ('padrao', 'personalizado')),
  modelo_id uuid references public.ct_modelos (id) on delete set null,
  modelo_nome text,
  cliente_nome text not null,
  razao_social text,
  documento text,
  responsavel text not null,
  email text,
  whatsapp text,
  servico text not null,
  valor_centavos bigint not null check (valor_centavos > 0),
  condicoes text,
  data_inicio date,
  observacoes text,
  -- o texto definitivo e a impressao digital dele. Nunca sao editados.
  corpo text not null,
  hash text not null,
  pdf_hash text,
  closer_id uuid references public.gm_time (id) on delete set null,
  closer_nome text,
  criado_por uuid references public.panel_users (id) on delete set null,
  criado_por_nome text,
  venda_id uuid references public.meta_lancamentos (id) on delete set null,
  lead_id uuid references public.cm_leads (id) on delete set null,
  -- do link so fica guardado o hash: quem ler o banco nao abre contrato
  token_hash text,
  expira_em timestamptz,
  idem text not null,
  envio jsonb not null default '{}'::jsonb,
  concluido_em timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists ct_contratos_codigo_idx on public.ct_contratos (codigo);
create unique index if not exists ct_contratos_idem_idx on public.ct_contratos (idem);
create unique index if not exists ct_contratos_token_idx on public.ct_contratos (token_hash) where token_hash is not null;
create index if not exists ct_contratos_closer_idx on public.ct_contratos (closer_id, created_at desc);

create table if not exists public.ct_assinaturas (
  id uuid primary key default gen_random_uuid(),
  contrato_id uuid not null references public.ct_contratos (id) on delete cascade,
  tipo text not null check (tipo in ('interno', 'cliente')),
  user_id uuid references public.panel_users (id) on delete set null,
  nome text not null,
  papel text,
  ordem integer not null default 0,
  status text not null default 'pendente' check (status in ('pendente', 'assinado')),
  metodo text,
  autorizacao_id uuid references public.ct_autorizacoes (id) on delete set null,
  assinado_em timestamptz,
  ip text,
  user_agent text,
  hash_documento text,
  nome_digitado text,
  consentimento_versao text,
  consentimento_texto text,
  sessao text,
  -- codigo de verificacao: so o hash, com prazo e limite de tentativas
  otp_hash text,
  otp_expira timestamptz,
  otp_tentativas integer not null default 0,
  otp_envios integer not null default 0,
  otp_ultimo timestamptz,
  otp_canal text,
  otp_validado_em timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists ct_assinaturas_contrato_idx on public.ct_assinaturas (contrato_id, ordem);

create table if not exists public.ct_eventos (
  id uuid primary key default gen_random_uuid(),
  contrato_id uuid not null references public.ct_contratos (id) on delete cascade,
  tipo text not null,
  texto text not null,
  autor text,
  ip text,
  created_at timestamptz not null default now()
);
create index if not exists ct_eventos_contrato_idx on public.ct_eventos (contrato_id, created_at);

alter table public.ct_modelos      enable row level security;
alter table public.ct_signatarios  enable row level security;
alter table public.ct_autorizacoes enable row level security;
alter table public.ct_contratos    enable row level security;
alter table public.ct_assinaturas  enable row level security;
alter table public.ct_eventos      enable row level security;
