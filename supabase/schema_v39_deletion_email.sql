-- Member-deletion permission now belongs to the official church email.
create or replace function public.delete_member_without_approval(target_person_id uuid)
returns void language plpgsql security definer set search_path=public as $$
begin
  if lower(coalesce(auth.jwt()->>'email', '')) <> 'ammkc01@gmail.com'
     or not exists(select 1 from public.profiles where id=auth.uid() and active=true) then
    raise exception 'You are not authorized to delete members without approval';
  end if;
  delete from public.people where id=target_person_id;
  if not found then raise exception 'Member not found'; end if;
end;
$$;
