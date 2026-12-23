begin;
create or replace function public.is_asset_registrar() returns boolean language sql stable security definer set search_path=public as $$
  select public.fac_role() in ('super_admin','secretary','pastor','elder','treasurer')
    or (public.fac_role()='department_user' and exists(select 1 from public.departments d
        where d.id=public.current_department_id() and d.name ~* '(deacon|diakon|diyakon|ዲያቆን)')) $$;

drop policy if exists rooms_add on public.rooms;
create policy rooms_add on public.rooms for insert to authenticated with check (public.is_asset_registrar());
drop policy if exists as_read on public.assets;
create policy as_read on public.assets for select to authenticated using (public.fac_role() not in ('','member','viewer'));
drop policy if exists as_manage on public.assets;
create policy as_manage on public.assets for all to authenticated
  using (public.is_asset_registrar()) with check (public.is_asset_registrar());

create table if not exists public.asset_requests(
  id uuid primary key default gen_random_uuid(),
  asset_id uuid not null references public.assets(id) on delete cascade,
  quantity int not null check (quantity>0), purpose text not null, needed_on date not null,
  status text not null default 'pending' check (status in ('pending','approved','rejected','cancelled','returned')),
  requested_by uuid not null default auth.uid(), created_at timestamptz not null default now());
alter table public.asset_requests enable row level security;
grant select,insert,update on public.asset_requests to authenticated;
drop policy if exists ar_read on public.asset_requests;
create policy ar_read on public.asset_requests for select to authenticated
  using (requested_by=auth.uid() or public.is_asset_registrar());
drop policy if exists ar_add on public.asset_requests;
create policy ar_add on public.asset_requests for insert to authenticated
  with check (public.fac_role() not in ('','member','viewer') and status='pending' and requested_by=auth.uid());
drop policy if exists ar_change on public.asset_requests;
create policy ar_change on public.asset_requests for update to authenticated
  using (public.is_asset_registrar() or requested_by=auth.uid())
  with check (public.is_asset_registrar() or (requested_by=auth.uid() and status='cancelled'));
commit;
