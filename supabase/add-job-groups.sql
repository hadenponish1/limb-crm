-- Limb CRM — multi-day projects: group several jobs under one PO.
-- Run once in Supabase: SQL Editor → paste → Run. Safe to re-run; only adds a column.
--
-- A job's po_group is the PO of the multi-day project it belongs to (null = not grouped).
-- Every day in a project carries the same po_group, and that's the PO shown on each day.
alter table jobs add column if not exists po_group integer;
create index if not exists jobs_po_group_idx on jobs (po_group);
