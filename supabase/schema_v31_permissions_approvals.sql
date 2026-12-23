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
