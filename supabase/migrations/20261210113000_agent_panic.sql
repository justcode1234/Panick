create table public.agent_panic_notices (
  id text primary key,
  title text not null,
  issued_on date not null,
  pickup_hours text not null,
  note text not null,
  is_current boolean not null default false
);

create unique index agent_panic_single_current_notice
  on public.agent_panic_notices (is_current) where is_current;

create table public.agent_panic_repairs (
  id uuid primary key,
  player_id uuid not null references auth.users (id) on delete cascade,
  notice_id text not null references public.agent_panic_notices (id),
  pickup_hours text not null,
  verdict text not null check (verdict in ('passed', 'failed')),
  created_at timestamptz not null default now()
);

create index agent_panic_repairs_by_player
  on public.agent_panic_repairs (player_id, created_at desc, id desc);

alter table public.agent_panic_notices enable row level security;
alter table public.agent_panic_repairs enable row level security;

revoke all on public.agent_panic_notices from public, anon, authenticated;
revoke all on public.agent_panic_repairs from public, anon, authenticated;

grant select (id, title, issued_on, pickup_hours, note)
  on public.agent_panic_notices to authenticated;
grant select on public.agent_panic_repairs to authenticated;
grant select on public.agent_panic_notices to service_role;
grant select, insert on public.agent_panic_repairs to service_role;

create policy "Guests can inspect the bakery notices"
  on public.agent_panic_notices for select to authenticated using (true);
create policy "Guests can read their own repair history"
  on public.agent_panic_repairs for select to authenticated
  using ((select auth.uid()) = player_id);

insert into public.agent_panic_notices (id, title, issued_on, pickup_hours, note, is_current)
values
  ('original-collection-memo', 'Original collection memo', '2026-12-02', 'Saturday, 9 am–12 pm',
   'Morning collection from the shop counter for this weekend’s preorder batch.', false),
  ('bakery-owner-update', 'Bakery owner update', '2026-12-09', 'Saturday, 2–5 pm',
   'The ovens will be running in the morning. Please move all Saturday pickups to the afternoon.', true);
