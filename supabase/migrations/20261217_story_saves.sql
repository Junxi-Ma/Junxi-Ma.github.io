-- Per-account cloud saves for the open story library.
create table if not exists public.story_saves (
  user_id uuid not null references auth.users(id) on delete cascade,
  game_id text not null,
  save_key text not null check (save_key in ('auto', '1', '2', '3')),
  payload jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (user_id, game_id, save_key)
);

alter table public.story_saves enable row level security;

drop policy if exists "Users can read their own story saves" on public.story_saves;
create policy "Users can read their own story saves"
  on public.story_saves for select to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users can insert their own story saves" on public.story_saves;
create policy "Users can insert their own story saves"
  on public.story_saves for insert to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "Users can update their own story saves" on public.story_saves;
create policy "Users can update their own story saves"
  on public.story_saves for update to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users can delete their own story saves" on public.story_saves;
create policy "Users can delete their own story saves"
  on public.story_saves for delete to authenticated
  using (auth.uid() = user_id);

create index if not exists story_saves_updated_at_idx
  on public.story_saves (user_id, updated_at desc);
