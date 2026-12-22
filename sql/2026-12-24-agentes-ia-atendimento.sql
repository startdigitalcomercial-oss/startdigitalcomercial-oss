-- ============================================================
-- AGENTES DE IA — etapa 2 (atendimento nos grupos)
--
-- O time passa a ler os grupos e responder:
--   * ia_mensagens  o que foi dito em cada grupo (cliente, agentes, equipe);
--   * ia_demandas   cada pedido do cliente, com dono e situação;
--   * ia_conversa   a conversa INTERNA entre os agentes sobre um pedido;
--   * ia_fila       o que cada agente vai fazer e QUANDO (é aqui que moram
--                   os tempos: Suporte a partir de 30 s, os outros de 3 min);
--   * ia_envios     fichas de "já mandei" — o banco recusa a repetição.
-- Um relógio do próprio banco chama o sistema de minuto em minuto,
-- e só quando existe alguma coisa vencida na fila.
--
-- Só ACRESCENTA: nenhuma tabela ou linha existente é alterada.
-- Pode rodar mais de uma vez.
-- ============================================================
alter table public.ia_clientes add column if not exists atendimento boolean not null default false;   -- o time atende este grupo
alter table public.ia_clientes add column if not exists pausado boolean not null default false;       -- alguém da Start assumiu a conversa
alter table public.ia_clientes add column if not exists pausado_por text;
alter table public.ia_clientes add column if not exists pausado_em timestamptz;
-- como o WhatsApp chama o agente dentro dos grupos quando não mostra o telefone (aprendido sozinho)
alter table public.ia_agentes add column if not exists lid text;

create table if not exists public.ia_demandas (
  id uuid primary key default gen_random_uuid(),
  numero bigint generated always as identity,
  cliente_id uuid not null references public.ia_clientes (id) on delete cascade,
  titulo text not null,
  resumo text,
  tipo text not null default 'outro' check (tipo in ('arte', 'video', 'trafego', 'relatorio', 'duvida', 'outro')),
  status text not null default 'com_head' check (status in ('com_head', 'em_producao', 'aguardando_cliente', 'escalada', 'encerrada')),
  responsavel_id uuid references public.ia_agentes (id) on delete set null,
  delicado boolean not null default false,
  alteracoes integer not null default 0,
  falas_internas integer not null default 0,
  encerrada_por text,
  encerrada_em timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists ia_demandas_cliente_idx on public.ia_demandas (cliente_id, created_at desc);
create index if not exists ia_demandas_abertas_idx on public.ia_demandas (status) where status <> 'encerrada';

create table if not exists public.ia_mensagens (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid not null references public.ia_clientes (id) on delete cascade,
  grupo_jid text not null,
  msg_id text not null,                           -- o código que o WhatsApp dá à mensagem (o mesmo para todos do grupo)
  autor text not null default 'cliente' check (autor in ('cliente', 'agente', 'equipe')),
  agente_id uuid references public.ia_agentes (id) on delete set null,
  de text,                                        -- quem mandou, do jeito que o WhatsApp informou
  de_nome text,
  tipo text not null default 'texto',
  texto text,
  detalhe jsonb,                                  -- ex.: áudio transcrito (ou por que não deu)
  lida boolean not null default false,            -- o Suporte já tratou esta mensagem
  demanda_id uuid references public.ia_demandas (id) on delete set null,
  enviada_em timestamptz not null default now(),
  created_at timestamptz not null default now()
);
-- a mesma mensagem chega pelo WhatsApp de cada agente: o banco guarda uma só
create unique index if not exists ia_mensagens_unica_idx on public.ia_mensagens (grupo_jid, msg_id);
create index if not exists ia_mensagens_cliente_idx on public.ia_mensagens (cliente_id, enviada_em desc);
create index if not exists ia_mensagens_novas_idx on public.ia_mensagens (cliente_id) where lida = false and autor = 'cliente';

create table if not exists public.ia_conversa (
  id uuid primary key default gen_random_uuid(),
  demanda_id uuid not null references public.ia_demandas (id) on delete cascade,
  cliente_id uuid not null references public.ia_clientes (id) on delete cascade,
  de_agente_id uuid references public.ia_agentes (id) on delete set null,
  para_agente_id uuid references public.ia_agentes (id) on delete set null,
  texto text not null,
  created_at timestamptz not null default now()
);
create index if not exists ia_conversa_demanda_idx on public.ia_conversa (demanda_id, created_at);
create index if not exists ia_conversa_recente_idx on public.ia_conversa (created_at desc);

create table if not exists public.ia_fila (
  id uuid primary key default gen_random_uuid(),
  tipo text not null check (tipo in ('suporte_le', 'head_decide', 'aviso_fora')),
  cliente_id uuid not null references public.ia_clientes (id) on delete cascade,
  demanda_id uuid references public.ia_demandas (id) on delete cascade,
  agente_id uuid references public.ia_agentes (id) on delete set null,
  chave text,                                     -- enquanto estiver pendente, não nasce outra igual
  executar_em timestamptz not null,
  status text not null default 'pendente' check (status in ('pendente', 'executando', 'feito', 'falhou', 'cancelado')),
  tentativas integer not null default 0,
  erro text,
  iniciado_em timestamptz,
  feito_em timestamptz,
  created_at timestamptz not null default now()
);
create unique index if not exists ia_fila_chave_idx on public.ia_fila (chave) where chave is not null and status = 'pendente';
create index if not exists ia_fila_vencidas_idx on public.ia_fila (executar_em) where status = 'pendente';
create index if not exists ia_fila_cliente_idx on public.ia_fila (cliente_id, created_at desc);

create table if not exists public.ia_envios (
  chave text primary key,
  created_at timestamptz not null default now()
);

alter table public.ia_demandas  enable row level security;
alter table public.ia_mensagens enable row level security;
alter table public.ia_conversa  enable row level security;
alter table public.ia_fila      enable row level security;
alter table public.ia_envios    enable row level security;

-- O RELÓGIO: de minuto em minuto o banco olha a fila; se houver algo vencido, chama o sistema.
-- Usa o mesmo endereço e a mesma chave do agendador das Vagas (linha "vagas_cron" da tabela settings).
create extension if not exists pg_net;
create extension if not exists pg_cron;
select cron.unschedule(jobid) from cron.job where jobname = 'agentes-tique';
select cron.schedule('agentes-tique', '* * * * *', $$
  select net.http_get(url := (value->>'url') || '/api/webhook?ia_tique=' || (value->>'k'), timeout_milliseconds := 55000)
  from public.settings
  where key = 'vagas_cron' and coalesce(value->>'url', '') like 'https://%' and coalesce(value->>'k', '') <> ''
    and exists (select 1 from public.ia_fila where (status = 'pendente' and executar_em <= now())
                or (status = 'executando' and iniciado_em < now() - interval '3 minutes'))   -- tarefa que travou no meio também acorda o sistema
$$);
