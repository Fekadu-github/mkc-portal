-- MKC Portal v27: Communication (announcements and prayer requests).
-- Safe to run more than once. Independent of the Finance scripts.
-- Column names match comms.js exactly.
--
-- Who can do what
--   super_admin, secretary, pastor ... everything (announcements for the whole church or any department,
--                                       all prayer requests)
--   department_user ................... post announcements for their own department, add prayer requests,
--                                       see and update only the requests they entered themselves
--   viewer, treasurer, elder .......... no access to this section

create or replace function public.comms_role() returns text language sql stable security definer set search_path=public as $$ select coalesce(public.current_role()::text,'') $$;
create or replace function public.comms_staff() returns boolean language sql stable security definer set search_path=public as $$ select public.comms_role() in ('super_admin','secretary','pastor','department_user') $$;

create table if not exists public.announcements (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  body text not null,
  audience text not null default 'all' check (audience in ('all','department')),
  department_id uuid references public.departments(id) on delete cascade,
  pinned boolean not null default false,
  expires_date date,
  created_by uuid default auth.uid(), created_by_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((audience='all' and department_id is null) or (audience='department' and department_id is not null))
);
create table if not exists public.prayer_requests (
  id uuid primary key default gen_random_uuid(),
  person_id uuid references public.people(id) on delete set null,
  requester_name text not null,
  request text not null,
  status text not null default 'open' check (status in ('open','answered','closed')),
  answered_note text,
  created_by uuid default auth.uid(), created_by_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function public.comms_stamp() returns trigger language plpgsql security definer set search_path=public as $$
declare nm text;
begin
  select full_name into nm from public.profiles where id=auth.uid();
  if TG_OP='INSERT' then
    new.created_by:=auth.uid(); new.created_by_name:=nm;
  else
    new.created_by:=old.created_by; new.created_by_name:=old.created_by_name; new.created_at:=old.created_at; new.updated_at:=now();
  end if;
  return new;
end $$;
drop trigger if exists comms_stamp_ann on public.announcements;
create trigger comms_stamp_ann before insert or update on public.announcements for each row execute function public.comms_stamp();
drop trigger if exists comms_stamp_prayer on public.prayer_requests;
create trigger comms_stamp_prayer before insert or update on public.prayer_requests for each row execute function public.comms_stamp();

alter table public.announcements enable row level security;
alter table public.prayer_requests enable row level security;

drop policy if exists ann_read on public.announcements;
drop policy if exists ann_insert on public.announcements;
drop policy if exists ann_update on public.announcements;
drop policy if exists ann_delete on public.announcements;
create policy ann_read on public.announcements for select to authenticated using (
  public.comms_staff() and (public.is_admin() or audience='all' or department_id=public.current_department_id()));
create policy ann_insert on public.announcements for insert to authenticated with check (
  public.is_admin() or (public.comms_role()='department_user' and audience='department' and department_id=public.current_department_id()));
create policy ann_update on public.announcements for update to authenticated using (public.is_admin() or created_by=auth.uid())
  with check (public.is_admin() or (created_by=auth.uid() and audience='department' and department_id=public.current_department_id()));
create policy ann_delete on public.announcements for delete to authenticated using (public.is_admin() or created_by=auth.uid());

drop policy if exists prayer_read on public.prayer_requests;
drop policy if exists prayer_insert on public.prayer_requests;
drop policy if exists prayer_update on public.prayer_requests;
drop policy if exists prayer_delete on public.prayer_requests;
create policy prayer_read on public.prayer_requests for select to authenticated using (public.is_admin() or created_by=auth.uid());
create policy prayer_insert on public.prayer_requests for insert to authenticated with check (public.comms_staff());
create policy prayer_update on public.prayer_requests for update to authenticated using (public.is_admin() or created_by=auth.uid()) with check (public.is_admin() or created_by=auth.uid());
create policy prayer_delete on public.prayer_requests for delete to authenticated using (public.is_admin());

revoke all on public.announcements, public.prayer_requests from anon;
grant select, insert, update, delete on public.announcements, public.prayer_requests to authenticated;

do $$ declare t text; begin
  foreach t in array array['announcements','prayer_requests'] loop
    execute format('drop trigger if exists audit_%I on public.%I',t,t);
    execute format('create trigger audit_%I after insert or update or delete on public.%I for each row execute function public.write_audit_log()',t,t);
  end loop;
end $$;
