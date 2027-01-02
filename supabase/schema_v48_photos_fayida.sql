-- v48: private member photos and Fayida (national ID) numbers. Run after v47.
begin;
-- kept apart from public.people so the number never appears in lists or exports
create table if not exists public.person_identity(
  person_id uuid primary key references public.people(id) on delete cascade,
  fayida_id text not null unique check (fayida_id ~ '^([0-9]{12}|[0-9]{16})$'),
  updated_by uuid default auth.uid(), updated_at timestamptz not null default now());
alter table public.person_identity enable row level security;
revoke all on public.person_identity from anon;
grant select, insert, update, delete on public.person_identity to authenticated;
drop policy if exists identity_admin on public.person_identity;
create policy identity_admin on public.person_identity for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('member-photos','member-photos',false,2097152,array['image/jpeg'])
on conflict (id) do update set public=false,file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;

-- a photo is visible only to someone who can already see that person's record
drop policy if exists member_photo_read on storage.objects;
create policy member_photo_read on storage.objects for select to authenticated
  using (bucket_id='member-photos' and public.current_role() is not null
    and exists(select 1 from public.people p where p.id::text=(storage.foldername(objects.name))[1]));
drop policy if exists member_photo_add on storage.objects;
create policy member_photo_add on storage.objects for insert to authenticated
  with check (bucket_id='member-photos' and (public.is_admin() or public.current_role()::text='department_user')
    and exists(select 1 from public.people p where p.id::text=(storage.foldername(objects.name))[1]));
drop policy if exists member_photo_change on storage.objects;
create policy member_photo_change on storage.objects for update to authenticated
  using (bucket_id='member-photos' and (public.is_admin() or public.current_role()::text='department_user')
    and exists(select 1 from public.people p where p.id::text=(storage.foldername(objects.name))[1]));
commit;
