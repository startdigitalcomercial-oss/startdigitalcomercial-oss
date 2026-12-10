-- ============================================================
-- PRÉ-QUALIFICAÇÃO INTELIGENTE (Vagas → Triagem)
--
-- Reaproveita o que já existia (prequal_groups, prequal_questions,
-- prequal_sessions, prequal_messages) e acrescenta o que faltava:
--
--   prequal_groups     nota_minima e instrucoes (por vaga)
--   prequal_questions  active (pergunta ligada/desligada)
--   prequal_sessions   o fluxo novo da Triagem: origem, modo (IA ou
--                      atendimento manual), fase, a avaliacao explicada,
--                      o resultado, follow-up e quem iniciou/assumiu
--   vg_entrevistas     a AGENDA DE VAGAS (entrevistas com candidatos).
--                      Ja nasce com a coluna google_event_id, para um
--                      dia sincronizar com o Google Calendar sem criar
--                      uma segunda agenda.
--
-- Nada aqui apaga ou muda dado que ja existia. Pode rodar de novo.
-- ============================================================
alter table public.prequal_groups    add column if not exists nota_minima numeric not null default 7;
alter table public.prequal_groups    add column if not exists instrucoes text;
alter table public.prequal_questions add column if not exists active boolean not null default true;

alter table public.prequal_sessions add column if not exists origem text;
alter table public.prequal_sessions add column if not exists modo text not null default 'ia';
alter table public.prequal_sessions add column if not exists fase text;
alter table public.prequal_sessions add column if not exists avaliacao jsonb;
alter table public.prequal_sessions add column if not exists resultado text;
alter table public.prequal_sessions add column if not exists contexto jsonb;
alter table public.prequal_sessions add column if not exists followups integer not null default 0;
alter table public.prequal_sessions add column if not exists aguardando_desde timestamptz;
alter table public.prequal_sessions add column if not exists travada_ate timestamptz;
alter table public.prequal_sessions add column if not exists iniciada_por text;
alter table public.prequal_sessions add column if not exists assumida_por text;
alter table public.prequal_sessions add column if not exists assumida_em timestamptz;
alter table public.prequal_sessions add column if not exists fone text;

-- Um candidato nunca tem duas pre-qualificacoes da Triagem abertas ao
-- mesmo tempo: se duas pessoas clicarem juntas, a segunda e recusada.
create unique index if not exists prequal_sessions_triagem_ativa
  on public.prequal_sessions (candidate_id)
  where origem = 'triagem' and status in ('em_andamento', 'na_fila');
create index if not exists prequal_sessions_triagem_idx on public.prequal_sessions (origem, status);

create table if not exists public.vg_entrevistas (
  id uuid primary key default gen_random_uuid(),
  candidate_id uuid not null references public.candidates (id) on delete cascade,
  job_id uuid references public.jobs (id) on delete set null,
  session_id uuid references public.prequal_sessions (id) on delete set null,
  inicio timestamptz not null,
  duracao_min integer not null default 30,
  status text not null default 'agendada'
         check (status in ('agendada', 'realizada', 'nao_compareceu', 'cancelada', 'remarcada')),
  responsavel_id uuid references public.panel_users (id) on delete set null,
  responsavel_nome text,
  nota numeric,
  observacoes text,
  origem text not null default 'ia',
  google_event_id text,
  criado_por text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- Dois candidatos nunca ficam no mesmo horario, nem se a IA e uma
-- pessoa agendarem no mesmo segundo.
create unique index if not exists vg_entrevistas_horario_idx on public.vg_entrevistas (inicio) where status = 'agendada';
create index if not exists vg_entrevistas_candidato_idx on public.vg_entrevistas (candidate_id);
create index if not exists vg_entrevistas_inicio_idx on public.vg_entrevistas (inicio);
alter table public.vg_entrevistas enable row level security;
