-- 卡坦岛联机：复用 board_rooms 存对局状态，新增一张动作队列表。
-- 房主浏览器跑权威规则引擎，把状态写进 board_rooms.state；
-- 其他玩家的操作以 INSERT 形式进 board_room_actions，由房主订阅消费。

-- 1. 放开 kind 约束
alter table public.board_rooms drop constraint if exists board_rooms_kind_check;
alter table public.board_rooms add constraint board_rooms_kind_check
  check (kind in ('chess','xiangqi','gomoku','go','connect4','catan'));

-- 2. 动作队列：append-only，天然有序，刷新可回放
create table if not exists public.board_room_actions (
  id         bigint generated always as identity primary key,
  room_code  text not null,
  seat_id    text not null,
  payload    jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists board_room_actions_room_idx
  on public.board_room_actions (room_code, id);

alter table public.board_room_actions enable row level security;

-- 朋友间开黑：匿名可读可写（与 board_rooms 的既有策略一致）
drop policy if exists "catan actions readable" on public.board_room_actions;
create policy "catan actions readable" on public.board_room_actions
  for select to anon, authenticated using (true);

drop policy if exists "catan actions insertable" on public.board_room_actions;
create policy "catan actions insertable" on public.board_room_actions
  for insert to anon, authenticated with check (true);

-- 3. 加入 Realtime 发布
do $$
begin
  alter publication supabase_realtime add table public.board_room_actions;
exception when duplicate_object then null;
end $$;
