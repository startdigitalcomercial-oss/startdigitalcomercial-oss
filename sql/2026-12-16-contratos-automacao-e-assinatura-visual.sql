-- ============================================================
-- CONTRATOS — conferência final, envio automático, régua de
-- lembretes, assinatura visual (cursiva/rubrica) e posições
--
-- Só ACRESCENTA: nenhuma coluna ou linha existente é alterada.
-- Pode rodar mais de uma vez.
-- ============================================================

-- o contrato: setup, mensalidade, vencimento, quem conferiu, a régua e onde cada um assina
alter table public.ct_contratos add column if not exists setup_centavos bigint;
alter table public.ct_contratos add column if not exists mensalidade_centavos bigint;
alter table public.ct_contratos add column if not exists vencimento_dia integer;
alter table public.ct_contratos add column if not exists conferencia jsonb;
alter table public.ct_contratos add column if not exists regua jsonb;
alter table public.ct_contratos add column if not exists campos jsonb;

-- o modelo guarda as posições padrão das assinaturas
alter table public.ct_modelos add column if not exists campos jsonb;

-- cada assinatura guarda a SUA imagem (cursiva ou desenhada) e a rubrica,
-- como estavam no momento em que a pessoa assinou
alter table public.ct_assinaturas add column if not exists visual jsonb;

-- a assinatura visual que cada signatário interno escolheu (usada nos próximos contratos)
create table if not exists public.ct_visuais (
  user_id uuid primary key references public.panel_users (id) on delete cascade,
  dados jsonb not null,
  updated_at timestamptz not null default now()
);

-- UMA ficha por contrato + signatário + canal + etapa: é ela que impede
-- a mesma mensagem de sair duas vezes (o banco recusa a segunda ficha)
create table if not exists public.ct_envios (
  id uuid primary key default gen_random_uuid(),
  contrato_id uuid not null references public.ct_contratos (id) on delete cascade,
  assinatura_id uuid not null references public.ct_assinaturas (id) on delete cascade,
  canal text not null check (canal in ('whatsapp', 'email')),
  etapa integer not null,
  dia date not null,
  status text not null default 'enviando' check (status in ('enviando', 'enviado', 'falhou', 'sem_destino')),
  tentativas integer not null default 1,
  erro text,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create unique index if not exists ct_envios_unico on public.ct_envios (contrato_id, assinatura_id, canal, etapa);
create index if not exists ct_envios_contrato_idx on public.ct_envios (contrato_id, atualizado_em desc);

alter table public.ct_visuais enable row level security;
alter table public.ct_envios  enable row level security;

-- O AGENDADOR: o próprio banco chama o sistema a cada 15 minutos para a
-- régua de lembretes andar sozinha. O endereço e a chave ficam na tabela
-- settings (linha "contratos_cron"), gravados pelo sistema. Sem essa linha,
-- o agendador não faz nada. Chamar de novo nunca repete mensagem.
create extension if not exists pg_net;
create extension if not exists pg_cron;
select cron.unschedule(jobid) from cron.job where jobname = 'contratos-regua';
select cron.schedule('contratos-regua', '*/15 * * * *', $$
  select net.http_get(url := (value->>'url') || '/api/comercial?action=ct_tique&k=' || (value->>'k'), timeout_milliseconds := 55000)
  from public.settings
  where key = 'contratos_cron' and coalesce(value->>'url', '') like 'https://%' and coalesce(value->>'k', '') <> ''
$$);
