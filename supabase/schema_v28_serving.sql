-- MKC Portal v28: Serving schedule (volunteer / ministry rotas).
-- Safe to run more than once. Independent of the Finance and Communication scripts.
--
-- Who can do what
--   super_admin, secretary, pastor ... manage serving roles and duties for every department
--   department_user ................... manage roles and duties for their own department only
--   viewer, treasurer, elder .......... no access to this section

create or replace function public.serve_role() returns text language sql stable security definer set search_path=public as $$ select coalesce(public.current_role()::text,'') $$;
create or replace function public.serve_staff() returns boolean language sql stable security definer set search_path=public as $$ select public.serve_role() in ('super_admin','secretary','pastor','department_user') $$;

create table if not exists public.service_roles (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  department_id uuid references public.departments(id) on delete cascade,   -- null = available to every department
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index if not exists service_roles_unique on public.service_roles (lower(name), coalesce(department_id,'00000000-0000-0000-0000-000000000000'::uuid));

create table if not exists public.duties (
  id uuid primary key default gen_random_uuid(),
  duty_date date not null,
  service_name text not null default 'Sunday Worship',
  department_id uuid not null references public.departments(id) on delete cascade,
  role_id uuid references public.service_roles(id) on delete set null,
  role_name text not null,
  person_id uuid references public.people(id) on delete set null,
  person_name text not null,
  status text not null default 'assigned' check (status in ('assigned','confirmed','declined','served','no_show')),
  note text,
  created_by uuid default auth.uid(), created_by_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists duties_date_idx on public.duties (duty_date);
create index if not exists duties_person_idx on public.duties (person_id);

create or replace function public.duties_stamp() returns trigger language plpgsql security definer set search_path=public as $$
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
drop trigger if exists duties_stamp on public.duties;
create trigger duties_stamp before insert or update on public.duties for each row execute function public.duties_stamp();

alter table public.service_roles enable row level security;
alter table public.duties enable row level security;

drop policy if exists roles_read on public.service_roles;
drop policy if exists roles_insert on public.service_roles;
drop policy if exists roles_update on public.service_roles;
drop policy if exists roles_delete on public.service_roles;
create policy roles_read on public.service_roles for select to authenticated using (public.serve_staff());
create policy roles_insert on public.service_roles for insert to authenticated with check (
  public.is_admin() or (public.serve_role()='department_user' and department_id is not null and department_id=public.current_department_id()));
create policy roles_update on public.service_roles for update to authenticated using (
  public.is_admin() or (public.serve_role()='department_user' and department_id=public.current_department_id()))
  with check (public.is_admin() or (public.serve_role()='department_user' and department_id=public.current_department_id()));
create policy roles_delete on public.service_roles for delete to authenticated using (public.is_admin());

drop policy if exists duties_read on public.duties;
drop policy if exists duties_insert on public.duties;
drop policy if exists duties_update on public.duties;
drop policy if exists duties_delete on public.duties;
create policy duties_read on public.duties for select to authenticated using (
  public.is_admin() or (public.serve_role()='department_user' and department_id=public.current_department_id()));
create policy duties_insert on public.duties for insert to authenticated with check (
  public.is_admin() or (public.serve_role()='department_user' and department_id=public.current_department_id()));
create policy duties_update on public.duties for update to authenticated using (
  public.is_admin() or (public.serve_role()='department_user' and department_id=public.current_department_id()))
  with check (public.is_admin() or (public.serve_role()='department_user' and department_id=public.current_department_id()));
create policy duties_delete on public.duties for delete to authenticated using (
  public.is_admin() or (public.serve_role()='department_user' and department_id=public.current_department_id()));

revoke all on public.service_roles, public.duties from anon;
grant select, insert, update, delete on public.service_roles, public.duties to authenticated;

do $$ declare t text; begin
  foreach t in array array['service_roles','duties'] loop
    execute format('drop trigger if exists audit_%I on public.%I',t,t);
    execute format('create trigger audit_%I after insert or update or delete on public.%I for each row execute function public.write_audit_log()',t,t);
  end loop;
end $$;

-- starting list of church-wide serving roles (every department can use them; add more in the portal)
insert into public.service_roles(name)
select v from unnest(array['Usher','Greeter','Sound','Projection / Media','Worship Leader','Choir','Offering Counter','Children''s Teacher','Prayer Team','Security','Cleaning','Hospitality']) as v
where not exists (select 1 from public.service_roles r where lower(r.name)=lower(v) and r.department_id is null);
