-- ============================================================
-- START INTELLIGENCE — a nova OPERAÇÃO
--
-- Reaproveita o que já existia (op_gestores, op_clientes, op_eventos,
-- op_onboardings, op_reunioes) e acrescenta o que faltava para
-- administrar a operação por indicadores:
--
--   op_equipe           a hierarquia configurável (Head e Líderes)
--   op_gestores         + líder responsável e capacidade (20 de fábrica)
--   op_gestor_lideres   o histórico de "quem liderava este gestor"
--   op_clientes         + saúde/risco, produtos, nicho, contrato e renovação
--   op_eventos          + gestor e líder NA DATA do evento, valor e detalhes
--   op_renovacoes       a central de renovações
--   op_cancelamentos    pedidos e cancelamentos (total, parcial, suspensão)
--   op_planos           planos de ação
--   op_fechamentos      o fechamento semanal, com a fotografia dos números
--
-- Nada aqui apaga dado. Pode rodar de novo.
-- ============================================================

-- ---------- hierarquia ----------
create table if not exists public.op_equipe (
  id uuid primary key default gen_random_uuid(),
  papel text not null check (papel in ('head', 'lider')),
  nome text not null,
  collaborator_id uuid references public.collaborators (id) on delete set null,
  ativo boolean not null default true,
  position integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists op_equipe_nome on public.op_equipe (papel, lower(nome));
alter table public.op_equipe enable row level security;

alter table public.op_gestores add column if not exists lider_id uuid references public.op_equipe (id) on delete set null;
alter table public.op_gestores add column if not exists capacidade integer not null default 20;

-- Quem liderava o gestor em cada época. Trocar o líder NÃO reescreve o passado.
create table if not exists public.op_gestor_lideres (
  id uuid primary key default gen_random_uuid(),
  gestor_id uuid not null references public.op_gestores (id) on delete cascade,
  lider_id uuid references public.op_equipe (id) on delete set null,
  desde timestamptz not null default now(),
  quem text
);
create index if not exists op_gestor_lideres_gestor on public.op_gestor_lideres (gestor_id, desde);
alter table public.op_gestor_lideres enable row level security;

-- ---------- o cliente na operação ----------
-- "onboarding" = vendido e em implantação (ainda não conta na base ativa)
alter table public.op_clientes drop constraint if exists op_clientes_status_check;
alter table public.op_clientes add constraint op_clientes_status_check
  check (status in ('onboarding', 'ativo', 'suspenso', 'flopado', 'cancelado'));

alter table public.op_clientes add column if not exists saude text not null default 'saudavel';
alter table public.op_clientes drop constraint if exists op_clientes_saude_check;
alter table public.op_clientes add constraint op_clientes_saude_check
  check (saude in ('saudavel', 'atencao', 'critico', 'cancelamento'));
alter table public.op_clientes add column if not exists risco jsonb;
alter table public.op_clientes add column if not exists produtos jsonb not null default '[]'::jsonb;
alter table public.op_clientes add column if not exists nicho text;
alter table public.op_clientes add column if not exists origem text;
alter table public.op_clientes add column if not exists closer text;
alter table public.op_clientes add column if not exists sdr text;
alter table public.op_clientes add column if not exists contrato_inicio date;
alter table public.op_clientes add column if not exists contrato_meses integer;
alter table public.op_clientes add column if not exists renovacao_em date;
alter table public.op_clientes add column if not exists renovacao_auto boolean not null default false;
alter table public.op_clientes add column if not exists ativado_em date;
alter table public.op_clientes add column if not exists cancelado_em date;

-- ---------- o histórico ----------
alter table public.op_eventos add column if not exists gestor_id uuid;
alter table public.op_eventos add column if not exists lider_id uuid;
alter table public.op_eventos add column if not exists valor_centavos bigint;
alter table public.op_eventos add column if not exists dados jsonb;
alter table public.op_eventos add column if not exists criado_em timestamptz not null default now();
create index if not exists op_eventos_cliente on public.op_eventos (cliente_id, quando);
create index if not exists op_eventos_quando on public.op_eventos (quando);

-- ---------- renovações ----------
create table if not exists public.op_renovacoes (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid not null references public.op_clientes (id) on delete cascade,
  vence_em date not null,
  status text not null default 'aguardando'
         check (status in ('aguardando', 'contatado', 'negociacao', 'proposta', 'assinatura', 'pagamento', 'renovado', 'nao_renovado')),
  valor_atual_centavos bigint,
  valor_novo_centavos bigint,
  meses integer,
  probabilidade integer check (probabilidade is null or (probabilidade >= 0 and probabilidade <= 100)),
  responsavel text,
  proxima_acao text,
  observacoes text,
  gestor_id uuid,
  lider_id uuid,
  concluida_em date,
  atualizado_por text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- uma renovação por vencimento: abrir a tela duas vezes não cria duas
create unique index if not exists op_renovacoes_uma on public.op_renovacoes (cliente_id, vence_em);
create index if not exists op_renovacoes_vence on public.op_renovacoes (vence_em);
alter table public.op_renovacoes enable row level security;

-- ---------- cancelamentos ----------
create table if not exists public.op_cancelamentos (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid not null references public.op_clientes (id) on delete cascade,
  tipo text not null default 'total' check (tipo in ('total', 'parcial', 'suspensao')),
  status text not null default 'solicitado' check (status in ('solicitado', 'efetivado', 'revertido')),
  solicitado_em date not null,
  efetivo_em date,
  motivo text not null,
  motivo2 text,
  retencao text,
  recuperavel text check (recuperavel is null or recuperavel in ('sim', 'talvez', 'nao')),
  classificacao text not null default 'em_analise' check (classificacao in ('evitavel', 'nao_evitavel', 'em_analise')),
  classificado_por text,
  produtos jsonb not null default '[]'::jsonb,
  valor_centavos bigint,
  permanencia_dias integer,
  gestor_id uuid,
  lider_id uuid,
  closer text,
  sdr text,
  observacao text,
  criado_por text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- um pedido de cancelamento TOTAL em aberto por cliente (duplo clique não duplica)
create unique index if not exists op_cancelamentos_um_aberto on public.op_cancelamentos (cliente_id) where tipo = 'total' and status = 'solicitado';
create index if not exists op_cancelamentos_cliente on public.op_cancelamentos (cliente_id);
alter table public.op_cancelamentos enable row level security;

-- ---------- planos de ação ----------
create table if not exists public.op_planos (
  id uuid primary key default gen_random_uuid(),
  origem text not null default 'head' check (origem in ('head', 'risco', 'fechamento')),
  cliente_id uuid references public.op_clientes (id) on delete set null,
  fechamento_id uuid,
  problema text not null,
  acao text,
  responsavel text,
  prioridade text not null default 'media' check (prioridade in ('alta', 'media', 'baixa')),
  prazo date,
  status text not null default 'aberto' check (status in ('aberto', 'andamento', 'concluido', 'cancelado')),
  resultado_esperado text,
  resultado text,
  historico jsonb not null default '[]'::jsonb,
  criado_por text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.op_planos enable row level security;

-- ---------- fechamento semanal ----------
create table if not exists public.op_fechamentos (
  id uuid primary key default gen_random_uuid(),
  semana date not null,                       -- a segunda-feira da semana
  nivel text not null check (nivel in ('gestor', 'lider', 'head')),
  dono_id uuid not null default '00000000-0000-0000-0000-000000000000',   -- o gestor ou o líder (zeros no da Head)
  dono_nome text,
  lider_id uuid,                              -- o líder do gestor NAQUELA semana
  status text not null default 'preenchendo'
         check (status in ('preenchendo', 'enviado', 'correcao', 'aprovado', 'finalizado')),
  numeros jsonb,                              -- a fotografia dos indicadores no envio
  texto jsonb not null default '{}'::jsonb,   -- o que a pessoa escreveu
  parecer jsonb not null default '{}'::jsonb, -- observações de quem validou
  versao integer not null default 1,
  historico jsonb not null default '[]'::jsonb,
  enviado_em timestamptz,
  enviado_por text,
  validado_em timestamptz,
  validado_por text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists op_fechamentos_um on public.op_fechamentos (semana, nivel, dono_id);
alter table public.op_fechamentos enable row level security;
