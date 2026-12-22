-- ============================================================
-- AGENTES DE IA — etapa 1 (cadastro)
--
-- O time de agentes que atende os clientes pelos grupos de
-- WhatsApp. Nesta etapa fica só o cadastro:
--   * quem é cada agente (uma cadeira por função);
--   * o "cérebro" de cada um (textos, PDFs, imagens e links);
--   * os clientes atendidos, com a ficha de briefing e o grupo.
-- O atendimento automático entra na etapa seguinte.
--
-- Só ACRESCENTA: nenhuma tabela ou linha existente é alterada.
-- Pode rodar mais de uma vez.
-- ============================================================
create table if not exists public.ia_agentes (
  id uuid primary key default gen_random_uuid(),
  funcao text not null check (funcao in ('suporte', 'head', 'designer', 'editor_video', 'gestor_trafego', 'cs', 'analista')),
  nome text not null default '',
  foto text,                                      -- imagem pequena, já reduzida pela tela
  foto_v bigint not null default 0,
  apresentacao text,                              -- como ele se apresenta ao cliente
  instrucoes text,                                -- jeito de falar e regras só dele
  ativo boolean not null default true,
  -- o número de WhatsApp do agente (conexão por QR code no servidor do WhatsApp)
  instancia text,
  numero text,
  estado text not null default 'sem_numero' check (estado in ('sem_numero', 'aguardando', 'conectado', 'desconectado', 'ausente')),
  estado_em timestamptz,
  conectado_em timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- uma cadeira por função: é isso que impede dois "Suportes" nascerem se duas telas abrirem juntas
create unique index if not exists ia_agentes_funcao_idx on public.ia_agentes (funcao);
create unique index if not exists ia_agentes_instancia_idx on public.ia_agentes (instancia) where instancia is not null;

create table if not exists public.ia_clientes (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  op_cliente_id uuid references public.op_clientes (id) on delete set null,   -- o mesmo cliente na Operação, quando existir
  grupo_jid text,                                 -- o grupo de WhatsApp deste cliente
  grupo_nome text,
  briefing jsonb not null default '{}'::jsonb,    -- a ficha do cliente
  time jsonb,                                     -- última conferência de quem do time está no grupo
  criado_por text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  excluido_em timestamptz
);
-- um grupo atende um cliente só
create unique index if not exists ia_clientes_grupo_idx on public.ia_clientes (grupo_jid) where grupo_jid is not null and excluido_em is null;
create index if not exists ia_clientes_nome_idx on public.ia_clientes (nome);

-- O CÉREBRO: cada material pertence a um agente, a um cliente, ou aos dois
-- (ex.: imagem de referência do Designer que é de um cliente específico).
create table if not exists public.ia_materiais (
  id uuid primary key default gen_random_uuid(),
  agente_id uuid references public.ia_agentes (id) on delete cascade,
  cliente_id uuid references public.ia_clientes (id) on delete cascade,
  tipo text not null check (tipo in ('texto', 'pdf', 'imagem', 'link')),
  titulo text not null,
  conteudo text,                                  -- o texto digitado, a anotação do link ou o que a IA leu do PDF
  arquivo text,                                   -- caminho no depósito de arquivos (balde "agentes")
  arquivo_nome text,
  arquivo_tipo text,
  tamanho integer,
  url text,
  leitura text not null default 'pronta' check (leitura in ('pronta', 'pendente', 'lendo', 'falhou', 'nao_se_aplica')),
  leitura_erro text,
  lido_em timestamptz,
  ativo boolean not null default true,            -- desligado = guardado, mas o agente não usa
  criado_por text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  excluido_em timestamptz,
  check (agente_id is not null or cliente_id is not null)
);
create index if not exists ia_materiais_agente_idx on public.ia_materiais (agente_id) where excluido_em is null;
create index if not exists ia_materiais_cliente_idx on public.ia_materiais (cliente_id) where excluido_em is null;

alter table public.ia_agentes   enable row level security;
alter table public.ia_clientes  enable row level security;
alter table public.ia_materiais enable row level security;

-- onde moram os arquivos do cérebro: balde PRIVADO (só o servidor lê; a tela pede um link que vale minutos)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('agentes', 'agentes', false, 26214400, array['application/pdf', 'image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do nothing;
