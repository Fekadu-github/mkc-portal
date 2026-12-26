-- v44: a member sees and answers only their own duties.
begin;
create or replace function public.my_serving() returns json language plpgsql security definer set search_path=public as $$
declare pid uuid;
begin
  select person_id into pid from public.profiles where id=auth.uid() and active=true;
  return json_build_object('linked',pid is not null,
    'telegram',exists(select 1 from public.telegram_links where person_id=pid and chat_id is not null),
    'duties',coalesce((select json_agg(x) from (select id,duty_date,service_name,role_name,status from public.duties
      where person_id=pid and duty_date>=(now() at time zone 'Africa/Addis_Ababa')::date order by duty_date limit 50) x),'[]'::json));
end $$;
create or replace function public.my_duty_answer(p_id uuid,p_yes boolean) returns void language plpgsql security definer set search_path=public as $$
begin
  update public.duties set status=case when p_yes then 'confirmed' else 'declined' end
  where id=p_id and status in ('assigned','confirmed')
    and duty_date>=(now() at time zone 'Africa/Addis_Ababa')::date
    and person_id=(select person_id from public.profiles where id=auth.uid() and active=true);
  if not found then raise exception 'This duty can no longer be changed. Contact your leader.'; end if;
end $$;
revoke execute on function public.my_serving(), public.my_duty_answer(uuid,boolean) from public,anon;
grant execute on function public.my_serving(), public.my_duty_answer(uuid,boolean) to authenticated;
commit;
