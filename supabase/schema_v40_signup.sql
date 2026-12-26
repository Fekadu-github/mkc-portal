-- Run after v38 and BEFORE allowing sign-ups.
-- 1. Switch off the old shared self-lookup login.
update public.profiles set active=false
where id in (select id from auth.users where lower(email) in ('ammkc07@gmial.com','ammkc07@gmail.com'));
-- 2. Accounts waiting for approval must not read or write these.
drop policy if exists department_subgroups_read on public.department_subgroups;
create policy department_subgroups_read on public.department_subgroups for select to authenticated using (public.current_role() is not null);
drop policy if exists small_group_attendance_sessions_read on public.small_group_attendance_sessions;
create policy small_group_attendance_sessions_read on public.small_group_attendance_sessions for select to authenticated using (public.current_role() is not null);
drop policy if exists audit_insert on public.audit_logs;
create policy audit_insert on public.audit_logs for insert to authenticated with check (actor_id=auth.uid() and public.current_role() is not null);
