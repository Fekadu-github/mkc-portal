begin;
-- 1. Only a Super Admin may create, delete or change the access of user profiles
create or replace function public.guard_profiles() returns trigger language plpgsql security definer set search_path=public as $$
declare keys text[] := array['id','role','active','status','department_id','person_id'];
begin
  if auth.uid() is null or coalesce(public.current_role()::text,'')='super_admin' then
    return case when tg_op='DELETE' then old else new end;
  end if;
  if tg_op='UPDATE' and old.id=auth.uid()
     and not exists(select 1 from unnest(keys) k where to_jsonb(old)->k is distinct from to_jsonb(new)->k) then
    return new;
  end if;
  raise exception 'Only a Super Admin can change user accounts';
end $$;
drop trigger if exists guard_profiles on public.profiles;
create trigger guard_profiles before insert or update or delete on public.profiles
  for each row execute function public.guard_profiles();

-- 2. Shared approvals
create table if not exists public.approvals(
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('finance','event','facility','asset','document','other')),
  title text not null check (length(trim(title))>0),
  details text, amount numeric(14,2),
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  requested_by uuid not null default auth.uid(),
  decided_by uuid, decided_at timestamptz, note text,
  created_at timestamptz not null default now());
alter table public.approvals enable row level security;
revoke all on public.approvals from anon, authenticated;
grant select, insert on public.approvals to authenticated;
drop policy if exists approvals_read on public.approvals;
create policy approvals_read on public.approvals for select to authenticated
  using (requested_by=auth.uid() or public.current_role()::text in ('super_admin','pastor'));
drop policy if exists approvals_add on public.approvals;
create policy approvals_add on public.approvals for insert to authenticated
  with check (requested_by=auth.uid() and status='pending' and decided_by is null
    and public.current_role()::text <> 'member');

create or replace function public.decide_approval(p_id uuid, p_approve boolean, p_note text default null)
returns void language plpgsql security definer set search_path=public as $$
begin
  if coalesce(public.current_role()::text,'') not in ('super_admin','pastor') then raise exception 'Not allowed'; end if;
  update public.approvals set status=case when p_approve then 'approved' else 'rejected' end,
    decided_by=auth.uid(), decided_at=now(), note=p_note
  where id=p_id and status='pending' and requested_by<>auth.uid();
  if not found then raise exception 'Already decided, not found, or your own request'; end if;
end $$;
revoke all on function public.decide_approval(uuid,boolean,text) from public, anon;
grant execute on function public.decide_approval(uuid,boolean,text) to authenticated;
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
create table if not exists public.documents(
  id uuid primary key default gen_random_uuid(), title text not null,
  category text not null default 'Other',
  audience text not null default 'leaders' check (audience in ('leaders','staff')),
  path text not null unique, uploaded_by uuid default auth.uid(), created_at timestamptz not null default now());
alter table public.documents enable row level security;
grant select,insert,delete on public.documents to authenticated;
create or replace function public.doc_role() returns text language sql stable security definer set search_path=public as
$$ select coalesce(public.current_role()::text,'') $$;
drop policy if exists documents_read on public.documents;
create policy documents_read on public.documents for select to authenticated using (
  public.doc_role() in ('super_admin','secretary','pastor')
  or (audience='staff' and public.doc_role() in ('department_user','treasurer','elder')));
drop policy if exists documents_manage on public.documents;
create policy documents_manage on public.documents for all to authenticated
  using (public.doc_role() in ('super_admin','secretary')) with check (public.doc_role() in ('super_admin','secretary'));

insert into storage.buckets(id,name,public,file_size_limit) values ('documents','documents',false,20971520)
  on conflict (id) do update set public=false;
drop policy if exists mkc_docs_read on storage.objects;
create policy mkc_docs_read on storage.objects for select to authenticated using (
  bucket_id='documents' and exists(select 1 from public.documents d where d.path=storage.objects.name)
  or bucket_id='documents' and public.doc_role() in ('super_admin','secretary'));
drop policy if exists mkc_docs_add on storage.objects;
create policy mkc_docs_add on storage.objects for insert to authenticated
  with check (bucket_id='documents' and public.doc_role() in ('super_admin','secretary'));
drop policy if exists mkc_docs_del on storage.objects;
create policy mkc_docs_del on storage.objects for delete to authenticated
  using (bucket_id='documents' and public.doc_role() in ('super_admin','secretary'));
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check check (role::text in
  ('super_admin','secretary','pastor','department_user','viewer','treasurer','elder','member'));

create table if not exists public.main_pastor(user_id uuid primary key);
alter table public.main_pastor enable row level security;
create or replace function public.is_main_pastor() returns boolean language sql stable security definer set search_path=public as
$$ select public.doc_role()='pastor' and exists(select 1 from public.main_pastor where user_id=auth.uid()) $$;

alter table public.documents add column if not exists department_id uuid references public.departments(id) default public.current_department_id();
alter table public.documents drop constraint if exists documents_audience_check;
alter table public.documents add constraint documents_audience_check check (audience in ('leaders','staff','department','summary'));

create or replace function public.doc_can_write(a text, d uuid) returns boolean language sql stable security definer set search_path=public as $$
  select coalesce(case
    when a in ('leaders','staff') then public.doc_role() in ('super_admin','secretary')
    when a='department' then public.doc_role()='department_user' and d=public.current_department_id()
    when a='summary' then public.is_main_pastor()
  end,false) $$;

drop policy if exists documents_manage on public.documents;
drop policy if exists documents_read on public.documents;
create policy documents_read on public.documents for select to authenticated using (case audience
  when 'department' then public.is_main_pastor() or public.doc_can_write(audience,department_id)
  when 'summary' then public.doc_role() in ('super_admin','secretary','pastor','elder')
  when 'leaders' then public.doc_role() in ('super_admin','secretary','pastor')
  else public.doc_role() in ('super_admin','secretary','pastor','department_user','treasurer','elder') end);
drop policy if exists documents_add on public.documents;
create policy documents_add on public.documents for insert to authenticated
  with check (public.doc_can_write(audience,department_id) and uploaded_by=auth.uid());
drop policy if exists documents_del on public.documents;
create policy documents_del on public.documents for delete to authenticated using (public.doc_can_write(audience,department_id));

drop policy if exists mkc_docs_read on storage.objects;
create policy mkc_docs_read on storage.objects for select to authenticated using (
  bucket_id='documents' and exists(select 1 from public.documents d where d.path=storage.objects.name));
drop policy if exists mkc_docs_add on storage.objects;
create policy mkc_docs_add on storage.objects for insert to authenticated with check (
  bucket_id='documents' and (public.doc_role() in ('super_admin','secretary','department_user') or public.is_main_pastor()));
drop policy if exists mkc_docs_del on storage.objects;
create policy mkc_docs_del on storage.objects for delete to authenticated using (
  bucket_id='documents' and exists(select 1 from public.documents d where d.path=storage.objects.name and public.doc_can_write(d.audience,d.department_id)));
commit;
