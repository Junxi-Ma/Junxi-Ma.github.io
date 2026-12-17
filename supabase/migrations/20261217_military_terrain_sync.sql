-- Per-account cloud progress for /tools/military-terrain/.
-- The payload is the complete sanitized learning state; merge decisions are
-- made on the client, and the primary frontend read/write key is user_id.
create table if not exists public.military_terrain_progress (
  user_id uuid primary key references auth.users(id) on delete cascade,
  payload jsonb not null default '{}'::jsonb
    check (jsonb_typeof(payload) = 'object'),
  schema_version smallint not null default 2
    check (schema_version >= 1),
  seen_count int not null default 0
    check (seen_count >= 0),
  attempts int not null default 0
    check (attempts >= 0),
  updated_at timestamptz not null default now()
);

alter table public.military_terrain_progress enable row level security;
revoke all on table public.military_terrain_progress from public, anon, authenticated;
grant select, insert, update, delete on table public.military_terrain_progress to authenticated;

drop policy if exists "military terrain progress owner select" on public.military_terrain_progress;
create policy "military terrain progress owner select"
  on public.military_terrain_progress
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "military terrain progress owner insert" on public.military_terrain_progress;
create policy "military terrain progress owner insert"
  on public.military_terrain_progress
  for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "military terrain progress owner update" on public.military_terrain_progress;
create policy "military terrain progress owner update"
  on public.military_terrain_progress
  for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "military terrain progress owner delete" on public.military_terrain_progress;
create policy "military terrain progress owner delete"
  on public.military_terrain_progress
  for delete
  to authenticated
  using ((select auth.uid()) = user_id);

comment on table public.military_terrain_progress is
  '军事地形学题库：每个登录用户一行，payload 保存合并后的本地学习状态。';

notify pgrst, 'reload schema';
