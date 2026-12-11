-- Limb CRM — invoicing (Stripe). Run once in Supabase: SQL Editor → paste → Run.
-- Safe to re-run. Nothing here deletes or rewrites existing data; it only adds.

-- When a job was marked complete (null = not yet)
alter table jobs add column if not exists completed_at timestamptz;

-- The Stripe customer this client maps to (set by the stripe-invoice function)
alter table clients add column if not exists stripe_customer_id text;

-- One row per invoice sent through Stripe, or per payment recorded by hand (cash/check…)
create table if not exists invoices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  client_id uuid references clients (id) on delete set null,
  job_id uuid references jobs (id) on delete set null,
  stripe_invoice_id text unique,      -- null for manual payment records
  number text,                        -- Stripe invoice number
  amount numeric not null default 0,
  status text not null default 'open', -- open | paid | void | uncollectible
  method text,                        -- stripe | cash | check | venmo | taskrabbit | other
  hosted_url text,                    -- Stripe's hosted invoice / receipt page
  due_date date,
  paid_at timestamptz,
  livemode boolean,                   -- false = created with Stripe test keys
  created_at timestamptz not null default now()
);

create index if not exists invoices_user_id_idx on invoices (user_id);
create index if not exists invoices_job_id_idx on invoices (job_id);

alter table invoices enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where tablename = 'invoices' and policyname = 'own invoices') then
    create policy "own invoices" on invoices
      for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
  end if;
end $$;
