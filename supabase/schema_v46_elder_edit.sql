-- v46: Elders can view and edit every member profile (no add or delete).
begin;
drop policy if exists people_elder_read on public.people;
create policy people_elder_read on public.people for select to authenticated using (public.current_role()='elder');
drop policy if exists people_elder_update on public.people;
create policy people_elder_update on public.people for update to authenticated using (public.current_role()='elder') with check (public.current_role()='elder');
drop policy if exists person_departments_elder on public.person_departments;
create policy person_departments_elder on public.person_departments for all to authenticated using (public.current_role()='elder') with check (public.current_role()='elder');
drop policy if exists person_subgroups_elder on public.person_subgroups;
create policy person_subgroups_elder on public.person_subgroups for all to authenticated using (public.current_role()='elder') with check (public.current_role()='elder');
commit;
