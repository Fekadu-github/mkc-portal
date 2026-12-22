-- MKC Portal v29: Pastoral care (private visit and counselling notes).
-- Safe to run more than once.
--
-- Who can do what
--   pastor ......... reads, edits and deletes every pastoral note
--   super_admin .... can add notes and sees ONLY the notes they wrote themselves
--   everyone else .. no access at all (secretary, department users, viewers, treasurer, elders)
-- The audit log records only who did what and when, never the note text.

create or replace function public.pc_role() returns text language sql stable security definer set search_path=public as $$ select coalesce(public.current_role()::text,'') $$;
create or replace function public.pc_staff() returns boolean language sql stable security definer set search_path=public as $$ select public.pc_role() in ('pastor','super_admin') $$;

create table if not exists public.pastoral_notes (
  id uuid primary key default gen_random_uuid(),
  person_id uuid references public.people(id) on delete set null,
  person_name text not null,
  kind text not null default 'visit' check (kind in ('visit','counselling','hospital','phone','prayer','other')),
  note_date date not null default current_date,
  summary text not null,
  details text,
  follow_up_date date,
  follow_up_done boolean not null default false,
  created_by uuid default auth.uid(), created_by_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists pastoral_notes_person_idx on public.pastoral_notes (person_id);
create index if not exists pastoral_notes_follow_idx on public.pastoral_notes (follow_up_date) where follow_up_done = false;

create or replace function public.pastoral_stamp() returns trigger language plpgsql security definer set search_path=public as $$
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
drop trigger if exists pastoral_stamp on public.pastoral_notes;
create trigger pastoral_stamp before insert or update on public.pastoral_notes for each row execute function public.pastoral_stamp();

alter table public.pastoral_notes enable row level security;
drop policy if exists pc_read on public.pastoral_notes;
drop policy if exists pc_insert on public.pastoral_notes;
drop policy if exists pc_update on public.pastoral_notes;
drop policy if exists pc_delete on public.pastoral_notes;
create policy pc_read on public.pastoral_notes for select to authenticated using (public.pc_role()='pastor' or (public.pc_staff() and created_by=auth.uid()));
create policy pc_insert on public.pastoral_notes for insert to authenticated with check (public.pc_staff());
create policy pc_update on public.pastoral_notes for update to authenticated using (public.pc_role()='pastor' or (public.pc_staff() and created_by=auth.uid()))
  with check (public.pc_role()='pastor' or (public.pc_staff() and created_by=auth.uid()));
create policy pc_delete on public.pastoral_notes for delete to authenticated using (public.pc_role()='pastor' or (public.pc_staff() and created_by=auth.uid()));

revoke all on public.pastoral_notes from anon;
grant select, insert, update, delete on public.pastoral_notes to authenticated;

drop trigger if exists audit_pastoral_notes on public.pastoral_notes;
create trigger audit_pastoral_notes after insert or update or delete on public.pastoral_notes for each row execute function public.write_audit_log();
