-- CAPITAL — schema inicial
-- Regras: todo dado pertence a um usuário (user_id) e é protegido por RLS.
-- Valores sempre positivos em transactions.amount; o sentido vem de `kind`.

create extension if not exists unaccent;

create type public.entity_kind   as enum ('personal', 'business');
create type public.account_type  as enum ('checking', 'savings', 'cash', 'wallet', 'credit_card', 'investment');
create type public.category_kind as enum ('expense', 'income', 'asset', 'liability');
create type public.tx_kind       as enum ('income', 'expense', 'transfer', 'investment', 'card_payment', 'asset_purchase');
create type public.tx_status     as enum ('confirmed', 'pending');
create type public.goal_status   as enum ('active', 'paused', 'done');

-- Perfil -------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text,
  emergency_months smallint not null default 6 check (emergency_months between 1 and 24),
  -- Estimativas declaradas pelo usuário, usadas só quando ainda não há histórico real.
  monthly_income_estimate numeric(14,2),
  monthly_expense_estimate numeric(14,2),
  confirm_threshold numeric(14,2) not null default 1000,
  created_at timestamptz not null default now()
);
comment on table public.profiles is 'Preferências do usuário. Estimativas declaradas são sempre rotuladas como estimativas.';

-- Ambientes (Pessoal / MAUV) ------------------------------------------------
create table public.entities (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind public.entity_kind not null,
  name text not null check (char_length(name) between 1 and 60),
  created_at timestamptz not null default now(),
  unique (user_id, name)
);

-- Contas e cartões ----------------------------------------------------------
create table public.accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  entity_id uuid not null references public.entities (id) on delete restrict,
  name text not null check (char_length(name) between 1 and 60),
  type public.account_type not null,
  opening_balance numeric(14,2) not null default 0,
  opening_date date not null default current_date,
  credit_limit numeric(14,2),
  closing_day smallint check (closing_day between 1 and 31),
  due_day smallint check (due_day between 1 and 31),
  archived boolean not null default false,
  -- Preparado para Open Finance (não implementado): id externo + consentimento.
  external_provider text,
  external_id text,
  created_at timestamptz not null default now(),
  unique (user_id, name)
);
comment on column public.accounts.opening_balance is 'Para cartão de crédito, informe a fatura em aberto como valor NEGATIVO.';

-- Categorias (árvore de 2 níveis, editável) ----------------------------------
create table public.categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  parent_id uuid references public.categories (id) on delete cascade,
  kind public.category_kind not null,
  name text not null check (char_length(name) between 1 and 60),
  is_essential boolean not null default false,
  archived boolean not null default false,
  created_at timestamptz not null default now()
);
create unique index categories_unique_name on public.categories (user_id, kind, coalesce(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), name);

-- Bens e dívidas fora das contas -------------------------------------------
create table public.assets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  entity_id uuid not null references public.entities (id) on delete restrict,
  name text not null check (char_length(name) between 1 and 80),
  type text not null default 'other' check (type in ('real_estate','vehicle','equipment','business','other')),
  value numeric(14,2) not null check (value >= 0),
  acquired_on date,
  is_liquid boolean not null default false,
  notes text,
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.liabilities (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  entity_id uuid not null references public.entities (id) on delete restrict,
  name text not null check (char_length(name) between 1 and 80),
  type text not null default 'loan' check (type in ('loan','financing','tax','other')),
  balance numeric(14,2) not null check (balance >= 0),
  monthly_payment numeric(14,2),
  interest_rate_monthly numeric(6,4),
  notes text,
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Metas ----------------------------------------------------------------------
create table public.goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  entity_id uuid not null references public.entities (id) on delete restrict,
  name text not null check (char_length(name) between 1 and 80),
  description text,
  category text not null default 'Outros',
  target_amount numeric(14,2) not null check (target_amount > 0),
  initial_amount numeric(14,2) not null default 0 check (initial_amount >= 0),
  start_date date not null default current_date,
  target_date date,
  priority smallint not null default 3 check (priority between 1 and 5),
  importance smallint not null default 3 check (importance between 1 and 5),
  monthly_plan numeric(14,2) check (monthly_plan >= 0),
  linked_account_id uuid references public.accounts (id) on delete set null,
  -- Metas que representam o mesmo dinheiro (ex.: "Reserva" e "Patrimônio 100k")
  overlaps_goal_id uuid references public.goals (id) on delete set null,
  image_url text,
  status public.goal_status not null default 'active',
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Movimentações ------------------------------------------------------------
create table public.transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  entity_id uuid not null references public.entities (id) on delete restrict,
  kind public.tx_kind not null,
  status public.tx_status not null default 'confirmed',
  amount numeric(14,2) not null check (amount > 0 and amount < 100000000),
  occurred_on date not null default current_date,
  description text not null check (char_length(description) between 1 and 200),
  category_id uuid references public.categories (id) on delete set null,
  account_id uuid not null references public.accounts (id) on delete restrict,
  to_account_id uuid references public.accounts (id) on delete restrict,
  asset_id uuid references public.assets (id) on delete set null,
  goal_id uuid references public.goals (id) on delete set null,
  payment_method text check (payment_method in ('pix','debit','credit','cash','boleto','transfer','other')),
  installments smallint check (installments between 1 and 72),
  is_recurring boolean not null default false,
  recurrence text check (recurrence in ('weekly','monthly','yearly')),
  merchant_key text,
  source text not null default 'manual' check (source in ('chat','manual','import')),
  raw_text text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  -- Movimentos entre contas exigem destino diferente da origem
  constraint tx_transfer_needs_destination check (
    (kind in ('transfer','investment','card_payment') and to_account_id is not null and to_account_id <> account_id)
    or (kind not in ('transfer','investment','card_payment') and to_account_id is null)
  )
);
create index transactions_user_date on public.transactions (user_id, occurred_on desc) where deleted_at is null;
create index transactions_user_cat on public.transactions (user_id, category_id) where deleted_at is null;

create table public.goal_contributions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  goal_id uuid not null references public.goals (id) on delete cascade,
  amount numeric(14,2) not null check (amount <> 0), -- negativo = resgate
  occurred_on date not null default current_date,
  transaction_id uuid references public.transactions (id) on delete set null,
  note text,
  created_at timestamptz not null default now()
);
create index goal_contributions_goal on public.goal_contributions (goal_id, occurred_on);

-- Aprendizado de categorias -------------------------------------------------
create table public.category_rules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  pattern text not null check (char_length(pattern) between 2 and 80),
  category_id uuid not null references public.categories (id) on delete cascade,
  entity_id uuid references public.entities (id) on delete cascade,
  hits integer not null default 1,
  updated_at timestamptz not null default now(),
  unique (user_id, pattern)
);

-- Conversas -----------------------------------------------------------------
create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null default 'Nova conversa',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  role text not null check (role in ('user','assistant')),
  -- texto exibido + cards (ui) + blocos crus da API (api) para continuar a conversa
  content jsonb not null,
  created_at timestamptz not null default now()
);
create index messages_conv on public.messages (conversation_id, created_at);

-- Histórico de alterações --------------------------------------------------
create table public.audit_log (
  id bigint generated always as identity primary key,
  user_id uuid not null,
  table_name text not null,
  row_id uuid not null,
  action text not null,
  old_data jsonb,
  new_data jsonb,
  at timestamptz not null default now()
);
create index audit_user on public.audit_log (user_id, at desc);

-- RLS ------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['entities','accounts','categories','assets','liabilities','goals','transactions',
                           'goal_contributions','category_rules','conversations','messages'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "own rows" on public.%I for all to authenticated
                    using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);
  end loop;
end $$;

alter table public.profiles enable row level security;
create policy "own profile" on public.profiles for all to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

alter table public.audit_log enable row level security;
create policy "read own audit" on public.audit_log for select to authenticated
  using (user_id = (select auth.uid()));

-- Integridade entre tabelas: referências devem pertencer ao mesmo usuário ----
create or replace function public.check_tx_ownership() returns trigger
language plpgsql security invoker set search_path = public as $$
begin
  if not exists (select 1 from accounts where id = new.account_id and user_id = new.user_id) then
    raise exception 'Conta de origem inválida';
  end if;
  if new.to_account_id is not null and not exists (select 1 from accounts where id = new.to_account_id and user_id = new.user_id) then
    raise exception 'Conta de destino inválida';
  end if;
  if new.category_id is not null and not exists (select 1 from categories where id = new.category_id and user_id = new.user_id) then
    raise exception 'Categoria inválida';
  end if;
  if not exists (select 1 from entities where id = new.entity_id and user_id = new.user_id) then
    raise exception 'Ambiente inválido';
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger tx_ownership before insert or update on public.transactions
  for each row execute function public.check_tx_ownership();

-- Auditoria ------------------------------------------------------------------
create or replace function public.audit_row() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into audit_log (user_id, table_name, row_id, action, old_data, new_data)
  values (coalesce(new.user_id, old.user_id), tg_table_name, coalesce(new.id, old.id), tg_op,
          case when tg_op <> 'INSERT' then to_jsonb(old) end,
          case when tg_op <> 'DELETE' then to_jsonb(new) end);
  return coalesce(new, old);
end $$;
revoke execute on function public.audit_row() from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array['transactions','goals','goal_contributions','accounts','assets','liabilities','categories'] loop
    execute format('create trigger audit_%1$s after insert or update or delete on public.%1$I
                    for each row execute function public.audit_row()', t);
  end loop;
end $$;

-- Saldos por conta (view com RLS do chamador) -----------------------------
create or replace view public.account_balances with (security_invoker = true) as
select a.id as account_id, a.user_id, a.entity_id, a.name, a.type, a.archived, a.credit_limit,
       a.opening_balance + coalesce(sum(
         case
           when t.kind = 'income' and t.account_id = a.id then t.amount
           when t.kind in ('expense','asset_purchase') and t.account_id = a.id then -t.amount
           when t.kind in ('transfer','investment','card_payment') and t.account_id = a.id then -t.amount
           when t.kind in ('transfer','investment','card_payment') and t.to_account_id = a.id then t.amount
           else 0 end), 0)::numeric(14,2) as balance
from public.accounts a
left join public.transactions t
  on (t.account_id = a.id or t.to_account_id = a.id)
 and t.deleted_at is null and t.status = 'confirmed'
group by a.id;

-- Valor acumulado por meta --------------------------------------------------
create or replace view public.goal_progress with (security_invoker = true) as
select g.id as goal_id, g.user_id,
       (g.initial_amount + coalesce(sum(c.amount), 0))::numeric(14,2) as accumulated,
       coalesce(sum(c.amount) filter (where date_trunc('month', c.occurred_on) = date_trunc('month', current_date)), 0)::numeric(14,2) as contributed_this_month,
       max(c.occurred_on) as last_contribution_on
from public.goals g
left join public.goal_contributions c on c.goal_id = g.id
group by g.id;

-- Configuração inicial de cada usuário --------------------------------------
create or replace function public.bootstrap_user(uid uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  personal uuid; business uuid; parent uuid;
  r record;
begin
  if exists (select 1 from entities where user_id = uid) then return; end if;

  insert into profiles (id) values (uid) on conflict do nothing;
  insert into entities (user_id, kind, name) values (uid, 'personal', 'Pessoal') returning id into personal;
  insert into entities (user_id, kind, name) values (uid, 'business', 'MAUV') returning id into business;

  insert into accounts (user_id, entity_id, name, type) values
    (uid, personal, 'Conta corrente', 'checking'),
    (uid, personal, 'Carteira', 'cash'),
    (uid, personal, 'Cartão de crédito', 'credit_card'),
    (uid, personal, 'Investimentos', 'investment'),
    (uid, business, 'Conta MAUV', 'checking');

  for r in select * from (values
    ('expense','Moradia', true,  array['Aluguel','Condomínio','Energia','Água','Internet','Manutenção']),
    ('expense','Alimentação', false, array['Restaurantes','Delivery','Lanches','Café']),
    ('expense','Mercado', true,  array['Supermercado','Padaria','Feira']),
    ('expense','Transporte', true, array['Combustível','App de transporte','Transporte público','Estacionamento','Manutenção do veículo']),
    ('expense','Saúde', true, array['Farmácia','Consultas','Exames','Plano de saúde']),
    ('expense','Educação', false, array['Cursos','Livros','Faculdade']),
    ('expense','Academia e bem-estar', false, array['Academia','Terapia','Esportes']),
    ('expense','Beleza e cuidados pessoais', false, array['Cabelo','Cosméticos','Estética']),
    ('expense','Roupas e acessórios', false, array['Roupas','Calçados','Acessórios']),
    ('expense','Lazer', false, array['Cinema e shows','Bares','Hobbies','Passeios']),
    ('expense','Viagens', false, array['Passagens','Hospedagem','Passeios de viagem']),
    ('expense','Assinaturas', false, array['Streaming','Software','Apps']),
    ('expense','Compras', false, array['Eletrônicos','Casa','Diversos']),
    ('expense','Presentes', false, array['Presentes','Doações']),
    ('expense','Despesas operacionais', true, array['Software e ferramentas','Marketing','Fornecedores','Contabilidade','Equipamentos','Taxas bancárias']),
    ('expense','Outros', false, array[]::text[]),
    ('income','Salário', false, array[]::text[]),
    ('income','Pró-labore', false, array[]::text[]),
    ('income','Serviços e freelas', false, array[]::text[]),
    ('income','MAUV', false, array['Clientes MAUV']),
    ('income','Faturamento', false, array['Projetos','Recorrentes']),
    ('income','Produtos digitais', false, array[]::text[]),
    ('income','Rendimentos', false, array[]::text[]),
    ('income','Outras receitas', false, array[]::text[]),
    ('asset','Reserva de emergência', false, array[]::text[]),
    ('asset','Investimentos', false, array['Renda fixa','Renda variável','Previdência']),
    ('asset','Bens', false, array[]::text[]),
    ('asset','Patrimônio empresarial', false, array[]::text[]),
    ('asset','Outros ativos', false, array[]::text[]),
    ('liability','Cartão de crédito', true, array[]::text[]),
    ('liability','Empréstimos', true, array[]::text[]),
    ('liability','Financiamentos', true, array[]::text[]),
    ('liability','Impostos', true, array['DAS / Simples','IR','IPTU / IPVA']),
    ('liability','Outras dívidas', true, array[]::text[])
  ) as v(kind, name, essential, subs) loop
    insert into categories (user_id, kind, name, is_essential)
      values (uid, r.kind::category_kind, r.name, r.essential) returning id into parent;
    insert into categories (user_id, kind, name, parent_id, is_essential)
      select uid, r.kind::category_kind, s, parent, r.essential from unnest(r.subs) s;
  end loop;
end $$;
revoke execute on function public.bootstrap_user(uuid) from public, anon, authenticated;

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.bootstrap_user(new.id);
  return new;
end $$;
revoke execute on function public.handle_new_user() from public, anon, authenticated;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();
