-- ============================================================
-- PROSPECÇÃO — AGENDA INTELIGENTE
--
-- A reunião em si continua morando na Agenda Comercial que já
-- existe (cm_reunioes): não há agenda paralela. Aqui fica só o
-- que é da Prospecção: de qual lead ela veio, quem agendou
-- (pessoa ou IA), por que aquele closer foi escolhido, o
-- compromisso no Google e os lembretes já enviados.
--
-- Só ACRESCENTA: nenhuma tabela ou linha existente é alterada.
-- Pode rodar mais de uma vez.
-- ============================================================
create table if not exists public.pr_agendamentos (
  id uuid primary key default gen_random_uuid(),
  contato_id uuid not null references public.pr_contatos (id) on delete cascade,
  reuniao_id uuid references public.cm_reunioes (id) on delete set null,      -- a reunião na Agenda Comercial
  closer_id uuid not null references public.gm_time (id) on delete restrict,
  sdr_id uuid references public.gm_time (id) on delete set null,
  inicio timestamptz not null,
  duracao_min integer not null default 60,
  status text not null default 'agendada' check (status in ('agendada', 'cancelada')),
  desfecho text check (desfecho in ('realizada', 'nao_compareceu', 'vendida')),  -- o que a Agenda Comercial registrou depois
  origem text not null default 'sdr_humano' check (origem in ('sdr_humano', 'sdr_ia')),
  escolha text not null default 'manual' check (escolha in ('manual', 'automatica')),
  distribuicao jsonb,                             -- o porquê da escolha automática (ranking, pesos, sorteio): fica para auditoria
  google_evento text,
  meet_link text,
  google_erro text,
  confirmacao jsonb,                              -- o que foi enviado ao lead e ao closer
  agendado_por uuid references public.panel_users (id) on delete set null,
  agendado_por_nome text,
  cancelado_em timestamptz,
  cancelado_por text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists pr_agendamentos_inicio_idx on public.pr_agendamentos (inicio);
create index if not exists pr_agendamentos_closer_idx on public.pr_agendamentos (closer_id, inicio);
create index if not exists pr_agendamentos_contato_idx on public.pr_agendamentos (contato_id);
create index if not exists pr_agendamentos_reuniao_idx on public.pr_agendamentos (reuniao_id);

-- A TRAVA: cada pedaço de 15 minutos da agenda de um closer só pode ter um dono.
-- Dois SDRs (ou duas IAs) clicando no mesmo instante: o banco aceita um e recusa o outro.
create table if not exists public.pr_agenda_travas (
  closer_id uuid not null references public.gm_time (id) on delete cascade,
  bloco timestamptz not null,
  agendamento_id uuid,
  created_at timestamptz not null default now(),
  primary key (closer_id, bloco)
);
create index if not exists pr_agenda_travas_ag_idx on public.pr_agenda_travas (agendamento_id);

-- A conta Google de cada closer (as chaves ficam cifradas; só o servidor lê)
create table if not exists public.pr_google_contas (
  closer_id uuid primary key references public.gm_time (id) on delete cascade,
  email text,
  acesso text,
  renovacao text,
  expira_em timestamptz,
  escopo text,
  erro text,
  conectado_em timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Lembretes: uma ficha por lembrete enviado. A chave única impede mandar duas vezes.
create table if not exists public.pr_agenda_envios (
  chave text primary key,
  agendamento_id uuid,
  created_at timestamptz not null default now()
);

alter table public.pr_agendamentos   enable row level security;
alter table public.pr_agenda_travas  enable row level security;
alter table public.pr_google_contas  enable row level security;
alter table public.pr_agenda_envios  enable row level security;
