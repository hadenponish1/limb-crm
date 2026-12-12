-- Limb CRM — "needs materials" flag on jobs (shown on the dashboard until ordered).
-- Run once in Supabase: SQL Editor → paste → Run. Safe to re-run; only adds columns.
--
-- materials:      null = nothing to order | 'order' = still needs ordering | 'ordered'
-- materials_note: what to get, e.g. "3 yd brown mulch, 12 boxwoods"
alter table jobs add column if not exists materials text;
alter table jobs add column if not exists materials_note text;
