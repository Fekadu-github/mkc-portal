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
