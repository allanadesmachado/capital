-- CAPITAL — importação de extrato (CSV/OFX) e base para Open Finance
-- Mudanças só aditivas: nenhuma coluna existente muda de significado.

-- Identificador da linha no banco (FITID do OFX, id do agregador ou hash data+valor+texto).
-- Reimportar o mesmo extrato não duplica: a combinação conta + identificador é única.
alter table public.transactions add column if not exists external_id text;
create unique index if not exists transactions_account_external
  on public.transactions (user_id, account_id, external_id)
  where external_id is not null and deleted_at is null;

-- Nova origem 'open_finance' para quando um agregador (Pluggy/Belvo) for conectado.
alter table public.transactions drop constraint if exists transactions_source_check;
alter table public.transactions add constraint transactions_source_check
  check (source in ('chat','manual','import','open_finance'));

-- Conexões com agregador Open Finance (não usado ainda; preparado para o futuro).
-- O token do agregador NUNCA fica aqui: fica só no servidor (variável de ambiente).
create table if not exists public.bank_connections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  provider text not null check (provider in ('pluggy','belvo')),
  external_item_id text not null,          -- id da conexão no agregador (item/link)
  institution text,
  status text not null default 'active' check (status in ('active','expired','error','revoked')),
  consent_expires_at timestamptz,
  last_synced_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, provider, external_item_id)
);
alter table public.bank_connections enable row level security;
create policy "own rows" on public.bank_connections for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
