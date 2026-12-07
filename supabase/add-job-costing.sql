-- Limb CRM — job costing: PO numbers on jobs + quantity on expenses (e.g. dump trips).
-- Run once in Supabase: SQL Editor → paste → Run. Safe to re-run.
-- It adds columns and fills in PO numbers for existing jobs; it doesn't delete anything.

-- 1. PO numbers: every job gets a short, unique number (shown as PO-1001, PO-1002, …)
create sequence if not exists job_po_seq start 1001;
alter table jobs add column if not exists po_number integer;

-- Number the jobs you already have, oldest first, continuing after any existing PO
with ordered as (
  select id, row_number() over (order by date, created_at, id) as rn
  from jobs where po_number is null
), base as (
  select coalesce(max(po_number), 1000) as b from jobs
)
update jobs j set po_number = base.b + ordered.rn
from ordered, base
where j.id = ordered.id;

-- New jobs pick up the next number automatically
select setval('job_po_seq', greatest((select max(po_number) from jobs), 1000));
alter table jobs alter column po_number set default nextval('job_po_seq');
create unique index if not exists jobs_po_number_key on jobs (po_number);

-- 2. Quantity on expenses (number of dump trips, bags of mulch, …). Optional.
alter table expenses add column if not exists quantity numeric;
