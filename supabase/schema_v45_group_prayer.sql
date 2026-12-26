-- v45: a member sees their own group and attendance, and sends prayer requests.
begin;
create or replace function public.my_group() returns json language plpgsql security definer set search_path=public as $$
declare pid uuid;
begin
  select person_id into pid from public.profiles where id=auth.uid() and active=true;
  return json_build_object('linked',pid is not null,'groups',coalesce((select json_agg(x) from (
    select g.name,g.leader_name,g.meeting_day,g.meeting_time,g.location,
      coalesce((select json_agg(a) from (select s.session_date,r.present from public.small_group_attendance_records r
        join public.small_group_attendance_sessions s on s.id=r.session_id
        where r.person_id=pid and s.small_group_id=g.id order by s.session_date desc limit 12) a),'[]'::json) as attendance
    from public.small_group_members m join public.small_groups g on g.id=m.small_group_id
    where m.person_id=pid and g.active order by g.name) x),'[]'::json));
end $$;
create or replace function public.my_prayers() returns json language sql stable security definer set search_path=public as $$
  select coalesce(json_agg(x),'[]'::json) from (select request,status,answered_note,created_at from public.prayer_requests
    where created_by=auth.uid() and public.current_role() is not null order by created_at desc limit 30) x;
$$;
create or replace function public.send_prayer(p_text text) returns void language plpgsql security definer set search_path=public as $$
declare pf public.profiles;
begin
  select * into pf from public.profiles where id=auth.uid() and active=true;
  if not found then raise exception 'Please sign in with an active account'; end if;
  if length(trim(coalesce(p_text,''))) not between 5 and 2000 then raise exception 'Write between 5 and 2000 characters'; end if;
  if (select count(*) from public.prayer_requests where created_by=auth.uid() and created_at>now()-interval '1 day')>=5 then
    raise exception 'You can send 5 requests a day'; end if;
  insert into public.prayer_requests(person_id,requester_name,request) values(pf.person_id,coalesce(pf.full_name,'Member'),trim(p_text));
end $$;
revoke execute on function public.my_group(), public.my_prayers(), public.send_prayer(text) from public,anon;
grant execute on function public.my_group(), public.my_prayers(), public.send_prayer(text) to authenticated;
commit;
