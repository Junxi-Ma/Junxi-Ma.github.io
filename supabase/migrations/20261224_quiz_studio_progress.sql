-- Per-account, per-subject learning progress for /branches/zhiwen-quiz/.
-- Each row stores one subject's merged progress payload. Question banks stay on
-- the device, while progress, wrong answers, favorites, notes and exam history
-- sync across devices.
create table if not exists public.quiz_studio_progress (
  user_id uuid not null references auth.users(id) on delete cascade,
  bank_id text not null
    check (
      char_length(bank_id) between 1 and 160
      and btrim(bank_id) = bank_id
      and bank_id !~ '[[:space:]]'
    ),
  payload jsonb not null default
    '{"schemaVersion":1,"resetAt":"","historyResetAt":"","progress":{},"daily":{},"history":[]}'::jsonb
    check (
      jsonb_typeof(payload) = 'object'
      and octet_length(payload::text) <= 4194304
    ),
  schema_version smallint not null default 1
    check (schema_version between 1 and 16),
  progress_count integer not null default 0
    check (progress_count between 0 and 100000),
  updated_at timestamptz not null default now(),
  primary key (user_id, bank_id)
);

-- The composite primary key already indexes user_id (the RLS predicate).
-- Add an explicit user/time index for account summaries and future cleanup.
create index if not exists quiz_studio_progress_user_updated_idx
  on public.quiz_studio_progress (user_id, updated_at desc);

alter table public.quiz_studio_progress enable row level security;
revoke all on table public.quiz_studio_progress from public, anon, authenticated;
grant select, insert, update, delete on table public.quiz_studio_progress to authenticated;

drop policy if exists "quiz studio progress owner select" on public.quiz_studio_progress;
create policy "quiz studio progress owner select"
  on public.quiz_studio_progress
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "quiz studio progress owner insert" on public.quiz_studio_progress;
create policy "quiz studio progress owner insert"
  on public.quiz_studio_progress
  for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "quiz studio progress owner update" on public.quiz_studio_progress;
create policy "quiz studio progress owner update"
  on public.quiz_studio_progress
  for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "quiz studio progress owner delete" on public.quiz_studio_progress;
create policy "quiz studio progress owner delete"
  on public.quiz_studio_progress
  for delete
  to authenticated
  using ((select auth.uid()) = user_id);

comment on table public.quiz_studio_progress is
  '知问题库：每位登录用户每个科目一行，payload 保存该科合并后的学习进度，不保存题库正文。';

notify pgrst, 'reload schema';
