-- Limb CRM — client photos & files, plus each client's hourly rate.
-- Run in Supabase: SQL Editor → paste → Run. Safe to run again; it only adds things.

-- 1. Hourly rate you charge this client (shown on their card and when pricing a job)
alter table clients add column if not exists hourly_rate numeric;

-- 2. One row per photo, file or link saved on a client
create table if not exists client_files (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  client_id uuid not null references clients (id) on delete cascade,
  kind text not null,            -- photo | file | link
  name text not null default '',
  caption text,
  path text,                     -- where the file sits in storage (photo / file)
  thumb_path text,               -- small preview (photo)
  url text,                      -- address (link)
  mime text,
  size bigint,
  taken_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists client_files_client_id_idx on client_files (client_id);

alter table client_files enable row level security;
drop policy if exists "own client files" on client_files;
create policy "own client files" on client_files
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- 3. Private storage for the files themselves (50 MB per file). Nothing in it is public:
--    files live under <your user id>/<client id>/ and only your login can read them.
insert into storage.buckets (id, name, public, file_size_limit)
values ('client-files', 'client-files', false, 52428800)
on conflict (id) do nothing;

drop policy if exists "own client files storage" on storage.objects;
create policy "own client files storage" on storage.objects
  for all to authenticated
  using (bucket_id = 'client-files' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'client-files' and (storage.foldername(name))[1] = auth.uid()::text);
