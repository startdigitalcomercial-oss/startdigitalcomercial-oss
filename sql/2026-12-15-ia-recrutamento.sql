-- ============================================================
-- IA DE RECRUTAMENTO — duplicidade, áudio e registros técnicos
--
--   wa_recebidas        cada mensagem que chega do WhatsApp entra aqui
--                       UMA vez (a chave é o identificador da própria
--                       mensagem). Se o WhatsApp entregar de novo, o banco
--                       recusa e nada é processado duas vezes.
--   prequal_messages    + tipo (texto | audio) e detalhes do áudio
--                       (duração, se a transcrição deu certo)
--   pq_log              diário técnico: duplicadas barradas, respostas
--                       canceladas, áudios, tentativas de agendamento…
--
-- Nada aqui apaga dado. Pode rodar de novo.
-- ============================================================
create table if not exists public.wa_recebidas (
  id text primary key,
  tipo text,
  em timestamptz not null default now()
);
create index if not exists wa_recebidas_em on public.wa_recebidas (em);
alter table public.wa_recebidas enable row level security;

alter table public.prequal_messages add column if not exists tipo text not null default 'texto';
alter table public.prequal_messages add column if not exists meta jsonb;

create table if not exists public.pq_log (
  id bigint generated always as identity primary key,
  em timestamptz not null default now(),
  tipo text not null,
  session_id uuid,
  candidate_id uuid,
  detalhe jsonb
);
create index if not exists pq_log_em on public.pq_log (em desc);
alter table public.pq_log enable row level security;
