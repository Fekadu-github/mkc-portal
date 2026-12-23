create extension if not exists btree_gist;
create table if not exists public.rooms(id uuid primary key default gen_random_uuid(), name text not null unique);
insert into public.rooms(name) values ('Main Hall') on conflict do nothing;
create table if not exists public.room_bookings(
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id),
  purpose text not null, starts_at timestamptz not null, ends_at timestamptz not null,
  status text not null default 'pending' check (status in ('pending','approved','rejected','cancelled')),
  requested_by uuid not null default auth.uid(), created_at timestamptz not null default now(),
  check (ends_at>starts_at),
  exclude using gist (room_id with =, tstzrange(starts_at,ends_at) with &&) where (status='approved'));
create table if not exists public.assets(
  id uuid primary key default gen_random_uuid(), name text not null,
  quantity int not null default 1 check (quantity>=0), location text,
  condition text not null default 'good', created_at timestamptz not null default now());
alter table public.rooms enable row level security;
alter table public.room_bookings enable row level security;
alter table public.assets enable row level security;
grant select,insert on public.rooms to authenticated;
grant select,insert,update on public.room_bookings to authenticated;
grant select,insert,delete on public.assets to authenticated;
create or replace function public.fac_role() returns text language sql stable security definer set search_path=public as
$$ select coalesce(public.current_role()::text,'') $$;
drop policy if exists rooms_read on public.rooms;
create policy rooms_read on public.rooms for select to authenticated using (public.fac_role() not in ('','member','viewer'));
drop policy if exists rooms_add on public.rooms;
create policy rooms_add on public.rooms for insert to authenticated with check (public.fac_role() in ('super_admin','secretary'));
drop policy if exists bk_read on public.room_bookings;
create policy bk_read on public.room_bookings for select to authenticated using (public.fac_role() not in ('','member','viewer'));
drop policy if exists bk_add on public.room_bookings;
create policy bk_add on public.room_bookings for insert to authenticated
  with check (public.fac_role() not in ('','member','viewer') and status='pending' and requested_by=auth.uid());
drop policy if exists bk_change on public.room_bookings;
create policy bk_change on public.room_bookings for update to authenticated
  using (public.fac_role() in ('super_admin','pastor') or requested_by=auth.uid())
  with check (public.fac_role() in ('super_admin','pastor') or (requested_by=auth.uid() and status='cancelled'));
drop policy if exists as_read on public.assets;
create policy as_read on public.assets for select to authenticated using (public.fac_role() in ('super_admin','secretary','pastor'));
drop policy if exists as_manage on public.assets;
create policy as_manage on public.assets for all to authenticated
  using (public.fac_role() in ('super_admin','secretary')) with check (public.fac_role() in ('super_admin','secretary'));
