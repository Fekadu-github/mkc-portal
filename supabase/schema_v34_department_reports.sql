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
