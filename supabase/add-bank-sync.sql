-- Limb CRM — credit card charges from Plaid (shown in the Expenses tab).
-- Run once in Supabase: SQL Editor → paste → Run. Safe to run again. It only adds things;
-- Supabase may warn about "destructive" lines because of the two `drop policy if exists`,
-- which are put straight back on the next line.

-- One row per connected bank login. The app can read this; only the plaid function changes it.
create table if not exists bank_connections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  institution text,
  accounts jsonb not null default '[]',   -- [{ id, name, mask }]
  import_from date not null,              -- charges before this day are ignored
  status text not null default 'ok',      -- ok | login_required
  history_done boolean not null default false,
  last_synced_at timestamptz,
  created_at timestamptz not null default now()
);
alter table bank_connections enable row level security;
drop policy if exists "read own bank connections" on bank_connections;
create policy "read own bank connections" on bank_connections for select using (auth.uid() = user_id);
revoke all on bank_connections from anon, authenticated;
grant select on bank_connections to authenticated;
grant all on bank_connections to service_role;

-- The key to the bank connection. No policies and no grants: the browser can never read it,
-- even signed in. Only the plaid function can.
create table if not exists plaid_tokens (
  connection_id uuid primary key references bank_connections (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  access_token text not null,
  cursor text
);
alter table plaid_tokens enable row level security;
revoke all on plaid_tokens from anon, authenticated;
grant all on plaid_tokens to service_role;

-- Every posted charge we've seen, so nothing is imported twice (or comes back after you delete it).
create table if not exists bank_transactions (
  id text primary key,                    -- Plaid's transaction id
  user_id uuid not null references auth.users (id) on delete cascade,
  connection_id uuid references bank_connections (id) on delete set null,
  account_id text,
  date date not null,
  amount numeric not null,                -- positive = spent, negative = refund or payment
  merchant text,
  plaid_category text,
  category text,                          -- the expense category we picked
  status text not null,                   -- added | matched (already logged) | payment
  matched_expense_id uuid references expenses (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists bank_transactions_user_idx on bank_transactions (user_id, date desc);
alter table bank_transactions enable row level security;
drop policy if exists "own bank transactions" on bank_transactions;
create policy "own bank transactions" on bank_transactions
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
revoke all on bank_transactions from anon, authenticated;
grant select on bank_transactions to authenticated;
grant update (status) on bank_transactions to authenticated;  -- "Add anyway"
grant all on bank_transactions to service_role;

-- Which charge an expense came from (empty for ones you typed in).
alter table expenses add column if not exists bank_tx_id text;
create unique index if not exists expenses_bank_tx_id_key on expenses (bank_tx_id);
