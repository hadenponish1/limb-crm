-- Limb CRM — job costing: PO numbers + linking expenses to jobs/projects.
-- Run in Supabase: SQL Editor → paste → Run. Safe to run again (also if you ran an
-- earlier version of this file). It adds columns and fills in PO numbers; it
-- doesn't delete anything.
--
-- PO numbers (shown as PO-1001, PO-1002, …):
--   * every project and every recurring service gets ONE PO, shared by all its days/visits
--   * jobs with no service behind them keep their own PO
--   * PO-1000 is reserved as the "house" PO for overhead (gas, trimmer string, equipment)

create sequence if not exists job_po_seq start 1001;
alter table jobs add column if not exists po_number integer;

-- Highest PO already handed out anywhere (jobs or services), never below 1000.
create or replace function max_po_in_use() returns integer
language sql stable as $$
  select greatest(
    1000,
    coalesce((select max(po_number) from jobs), 0),
    coalesce((select max((e->>'poNumber')::int)
                from clients, jsonb_array_elements(services) e
               where e ? 'poNumber'), 0),
    (select case when is_called then last_value else last_value - 1 end from job_po_seq)::int
  )
$$;

-- 1. Jobs: fill PO numbers for existing jobs (oldest first)
with ordered as (
  select id, row_number() over (order by date, created_at, id) as rn
  from jobs where po_number is null
)
update jobs j set po_number = max_po_in_use() + ordered.rn
from ordered
where j.id = ordered.id;

select setval('job_po_seq', max_po_in_use());
alter table jobs alter column po_number set default nextval('job_po_seq');
create unique index if not exists jobs_po_number_key on jobs (po_number);

-- 2. Services (projects + recurring services, stored on each client): one PO each
update clients c
set services = sub.new_services
from (
  select c2.id,
         jsonb_agg(case when t.s ? 'poNumber' then t.s
                        else t.s || jsonb_build_object('poNumber', nextval('job_po_seq')) end
                   order by t.ord) as new_services
  from clients c2, jsonb_array_elements(c2.services) with ordinality as t(s, ord)
  where exists (select 1 from jsonb_array_elements(c2.services) e where not (e ? 'poNumber'))
  group by c2.id
) sub
where c.id = sub.id;

-- The app calls this to give a new project/service its PO
create or replace function next_po() returns integer
language sql volatile as $$ select nextval('job_po_seq')::int $$;
grant execute on function next_po() to authenticated;

-- 3. Expenses: quantity (e.g. dump trips) and a link to a project/service
alter table expenses add column if not exists quantity numeric;
alter table expenses add column if not exists service_id text;
