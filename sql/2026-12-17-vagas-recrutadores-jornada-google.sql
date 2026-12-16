-- ============================================================
-- VAGAS — recrutadores por setor, Google Calendar, resumo do
-- candidato, agenda diária por WhatsApp, jornada do candidato
-- depois de agendar e lembretes.
--
-- Só ACRESCENTA: nenhuma linha existente é alterada e nada é removido.
-- Pode rodar mais de uma vez.
-- ============================================================

-- quem faz entrevista na Start (aproveita o colaborador já cadastrado, quando houver)
create table if not exists public.vg_recrutadores (
  id uuid primary key default gen_random_uuid(),
  collaborator_id uuid references public.collaborators (id) on delete set null,
  user_id uuid references public.panel_users (id) on delete set null,
  nome text not null,
  foto text,
  whatsapp text,
  email text,
  setor text,
  vagas jsonb not null default '[]'::jsonb,
  todas boolean not null default false,
  disponibilidade jsonb,
  duracao_min integer,
  prioridade integer not null default 1,
  avisos jsonb not null default '{}'::jsonb,
  ativo boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- a conta Google de cada recrutador (as chaves ficam cifradas pelo sistema antes de chegar aqui)
create table if not exists public.vg_google_contas (
  recrutador_id uuid primary key references public.vg_recrutadores (id) on delete cascade,
  email text,
  acesso text,
  renovacao text,
  expira_em timestamptz,
  escopo text,
  erro text,
  conectado_em timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- UMA ficha por mensagem automática (agenda do dia, lembrete, passo da jornada, aviso de nova
-- entrevista): é ela que impede a mesma mensagem de sair duas vezes (o banco recusa a segunda)
create table if not exists public.vg_envios (
  id uuid primary key default gen_random_uuid(),
  chave text not null,
  tipo text not null,
  entrevista_id uuid references public.vg_entrevistas (id) on delete cascade,
  recrutador_id uuid references public.vg_recrutadores (id) on delete cascade,
  status text not null default 'enviando' check (status in ('enviando', 'enviado', 'falhou', 'pulado')),
  tentativas integer not null default 1,
  erro text,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create unique index if not exists vg_envios_chave on public.vg_envios (chave);
create index if not exists vg_envios_entrevista_idx on public.vg_envios (entrevista_id);

-- a entrevista: de quem é, o resumo do candidato, a ligação com o Google e o pedido de reagendamento
alter table public.vg_entrevistas add column if not exists recrutador_id uuid references public.vg_recrutadores (id) on delete set null;
alter table public.vg_entrevistas add column if not exists resumo jsonb;
alter table public.vg_entrevistas add column if not exists google jsonb;
alter table public.vg_entrevistas add column if not exists compareceu_em timestamptz;
alter table public.vg_entrevistas add column if not exists pedido_reagendar_em timestamptz;
alter table public.prequal_sessions add column if not exists resumo jsonb;

-- Dois candidatos nunca ficam no mesmo horário COM O MESMO RECRUTADOR. Entrevista sem recrutador
-- continua como antes: uma por horário. (A trava antiga, "um candidato por horário na empresa
-- inteira", continua valendo até rodar o arquivo 2026-12-17b — só ele permite dois recrutadores
-- entrevistando na mesma hora.)
create unique index if not exists vg_entrevistas_horario_rec_idx on public.vg_entrevistas
  (coalesce(recrutador_id, '00000000-0000-0000-0000-000000000000'::uuid), inicio) where status = 'agendada';
create index if not exists vg_entrevistas_recrutador_idx on public.vg_entrevistas (recrutador_id, inicio);

alter table public.vg_recrutadores  enable row level security;
alter table public.vg_google_contas enable row level security;
alter table public.vg_envios        enable row level security;

-- onde mora o Mídia Kit (PDF institucional enviado ao candidato): um balde só de PDF, de leitura pública
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('vagas', 'vagas', true, 52428800, array['application/pdf'])
on conflict (id) do nothing;

-- O AGENDADOR: o próprio banco chama o sistema a cada 10 minutos para a agenda dos recrutadores,
-- os lembretes e a jornada do candidato andarem sozinhos. O endereço e a chave ficam na tabela
-- settings (linha "vagas_cron"), gravados pelo sistema. Chamar de novo nunca repete mensagem.
create extension if not exists pg_net;
create extension if not exists pg_cron;
select cron.unschedule(jobid) from cron.job where jobname = 'vagas-tique';
select cron.schedule('vagas-tique', '*/10 * * * *', $$
  select net.http_get(url := (value->>'url') || '/api/webhook?vg_tique=' || (value->>'k'), timeout_milliseconds := 55000)
  from public.settings
  where key = 'vagas_cron' and coalesce(value->>'url', '') like 'https://%' and coalesce(value->>'k', '') <> ''
$$);
