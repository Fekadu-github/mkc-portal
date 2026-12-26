-- New sign-ups start INACTIVE, so they can read nothing until a Super Admin activates them.
create or replace function public.handle_new_user() returns trigger language plpgsql security definer set search_path=public as $$
begin
  insert into public.profiles(id,full_name,role,active)
  values(new.id,coalesce(new.raw_user_meta_data->>'full_name',split_part(new.email,'@',1)),'viewer',false)
  on conflict(id) do nothing;
  return new;
end $$;

-- Review these accounts and deactivate any you do not recognise:
select u.email, p.role, p.active, u.created_at
from public.profiles p join auth.users u on u.id=p.id
where p.role::text='viewer' order by u.created_at desc;
