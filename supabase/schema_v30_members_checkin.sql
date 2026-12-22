-- MKC Portal v30: member self-service, QR member cards and check-in, children's check-in with safe pickup.
-- Run AFTER schema_v30a_member_role.sql has been run on its own. Safe to run more than once.
--
-- Members (role 'member') are locked out of every church table. They can only call the small set of
-- functions below, and each one is limited to the member's own linked record.

create or replace function public.mp_role() returns text language sql stable security definer set search_path=public as $$ select coalesce(public.current_role()::text,'') $$;
create or replace function public.mp_staff() returns boolean language sql stable security definer set search_path=public as $$ select public.mp_role() in ('super_admin','secretary','pastor','department_user') $$;

alter table public.profiles add column if not exists person_id uuid references public.people(id) on delete set null;
create unique index if not exists profiles_person_unique on public.profiles(person_id) where person_id is not null;

create or replace function public.mp_person() returns uuid language plpgsql stable security definer set search_path=public as $$
declare pid uuid;
begin
  select person_id into pid from public.profiles where id=auth.uid() and active=true and role::text='member';
  if pid is null then raise exception 'This account is not linked to a member record.'; end if;
  return pid;
end $$;

create or replace function public.mp_can_see_person(pid uuid) returns boolean language sql stable security definer set search_path=public as $$
  select public.is_admin() or (
    public.mp_role()='department_user' and exists (
      select 1 from public.people p where p.id=pid and (
        p.department_id=public.current_department_id()
        or exists (select 1 from public.person_departments pd where pd.person_id=p.id and pd.department_id=public.current_department_id()))))
$$;

-- ---------- lock members out of every church table (defence in depth) ----------
do $$ declare t text; begin
  foreach t in array array['people','families','family_members','person_departments','attendance','events','event_registrations',
    'follow_up_cases','department_deletion_requests','member_deletion_requests','audit_logs','small_groups','small_group_members',
    'small_group_attendance_sessions','small_group_attendance_records','department_subgroups','person_subgroups',
    'announcements','prayer_requests','pastoral_notes','duties','service_roles',
    'finance_funds','finance_categories','finance_pledges','finance_income','finance_expense_requests','finance_budgets'] loop
    if to_regclass('public.'||t) is not null then
      execute format('drop policy if exists no_members on public.%I',t);
      execute format('create policy no_members on public.%I as restrictive for all to authenticated using (coalesce(public.current_role()::text,'''')<>''member'') with check (coalesce(public.current_role()::text,'''')<>''member'')',t);
    end if;
  end loop;
end $$;

-- ---------- QR member cards ----------
create table if not exists public.member_cards (
  person_id uuid primary key references public.people(id) on delete cascade,
  token text not null unique default replace(gen_random_uuid()::text,'-',''),
  created_at timestamptz not null default now()
);
alter table public.member_cards enable row level security;
revoke all on public.member_cards from anon, authenticated;

create or replace function public.my_card_token() returns text language plpgsql security definer set search_path=public as $$
declare pid uuid:=public.mp_person(); t text;
begin
  insert into public.member_cards(person_id) values (pid) on conflict do nothing;
  select token into t from public.member_cards where person_id=pid;
  return t;
end $$;

create or replace function public.staff_card_tokens(p_ids uuid[]) returns table(person_id uuid, member_no text, first_name text, last_name text, department text, token text)
language plpgsql security definer set search_path=public as $$
begin
  if not public.mp_staff() then raise exception 'Not allowed'; end if;
  if coalesce(array_length(p_ids,1),0)>400 then raise exception 'Too many cards at once (maximum 400).'; end if;
  insert into public.member_cards(person_id) select p.id from public.people p where p.id=any(p_ids) and public.mp_can_see_person(p.id) on conflict do nothing;
  return query select p.id,p.member_no,p.first_name,p.last_name,coalesce(d.name,''),c.token
    from public.people p join public.member_cards c on c.person_id=p.id left join public.departments d on d.id=p.department_id
    where p.id=any(p_ids) and public.mp_can_see_person(p.id) order by p.first_name,p.last_name;
end $$;

-- ---------- check-in (writes a normal attendance record) ----------
create or replace function public.mp_checkin(p_person uuid, p_service text, p_date date) returns jsonb language plpgsql security definer set search_path=public as $$
declare p record; nm text; svc text:=trim(coalesce(p_service,''));
begin
  if not public.mp_staff() then raise exception 'Not allowed'; end if;
  if svc='' then raise exception 'Enter the service name.'; end if;
  if p_date is null or abs(p_date-current_date)>7 then raise exception 'The date must be within 7 days of today.'; end if;
  select * into p from public.people where id=p_person;
  if not found then return jsonb_build_object('result','unknown'); end if;
  nm:=trim(p.first_name||' '||p.last_name);
  if exists (select 1 from public.attendance a where a.attendance_date=p_date and lower(trim(a.service_name))=lower(svc) and lower(trim(coalesce(a.attendee_name,'')))=lower(nm)) then
    return jsonb_build_object('result','already','name',nm,'member_no',p.member_no);
  end if;
  insert into public.attendance(attendance_date,service_name,department_id,present_count,absent_count,attendee_name,father_name,recorded_by)
    values (p_date,svc,p.department_id,1,0,nm,null,auth.uid());
  return jsonb_build_object('result','ok','name',nm,'member_no',p.member_no,'department',(select d.name from public.departments d where d.id=p.department_id));
end $$;

create or replace function public.checkin_by_token(p_token text, p_service text, p_date date) returns jsonb language plpgsql security definer set search_path=public as $$
declare pid uuid;
begin
  if not public.mp_staff() then raise exception 'Not allowed'; end if;
  select person_id into pid from public.member_cards where token=trim(coalesce(p_token,''));
  if pid is null then return jsonb_build_object('result','unknown'); end if;
  return public.mp_checkin(pid,p_service,p_date);
end $$;

create or replace function public.checkin_by_member_no(p_no text, p_service text, p_date date) returns jsonb language plpgsql security definer set search_path=public as $$
declare pid uuid;
begin
  if not public.mp_staff() then raise exception 'Not allowed'; end if;
  select id into pid from public.people where lower(member_no)=lower(trim(coalesce(p_no,'')));
  if pid is null then return jsonb_build_object('result','unknown'); end if;
  return public.mp_checkin(pid,p_service,p_date);
end $$;

-- ---------- member self-service ----------
create or replace function public.member_portal() returns jsonb language plpgsql security definer set search_path=public as $$
declare pid uuid:=public.mp_person(); r jsonb; deps jsonb; grp jsonb; duties jsonb:='[]'::jsonb; ann jsonb:='[]'::jsonb; ev jsonb:='[]'::jsonb; yrs jsonb:='[]'::jsonb;
begin
  select coalesce(jsonb_agg(distinct d.name),'[]'::jsonb) into deps from public.departments d
    where d.id=(select department_id from public.people where id=pid) or d.id in (select department_id from public.person_departments where person_id=pid);
  begin
    select coalesce(jsonb_agg(jsonb_build_object('name',g.name,'leader',g.leader_name)),'[]'::jsonb) into grp
      from public.small_groups g join public.small_group_members m on m.small_group_id=g.id where m.person_id=pid;
  exception when undefined_table or undefined_column then grp:='[]'::jsonb; end;
  begin
    select coalesce(jsonb_agg(jsonb_build_object('duty_date',x.duty_date,'service_name',x.service_name,'role_name',x.role_name,'status',x.status) order by x.duty_date),'[]'::jsonb) into duties
      from public.duties x where x.person_id=pid and x.duty_date>=current_date and x.status in ('assigned','confirmed');
  exception when undefined_table then duties:='[]'::jsonb; end;
  begin
    select coalesce(jsonb_agg(jsonb_build_object('title',a.title,'body',a.body,'created_at',a.created_at,'pinned',a.pinned) order by a.pinned desc, a.created_at desc),'[]'::jsonb) into ann
      from (select * from public.announcements where audience='all' and (expires_date is null or expires_date>=current_date) order by pinned desc, created_at desc limit 10) a;
  exception when undefined_table then ann:='[]'::jsonb; end;
  select coalesce(jsonb_agg(jsonb_build_object('id',e.id,'title',e.title,'event_date',e.event_date,'start_time',e.start_time,'location',e.location,'description',e.description,
      'registered',exists(select 1 from public.event_registrations r where r.event_id=e.id and r.person_id=pid)) order by e.event_date),'[]'::jsonb) into ev
    from (select * from public.events where department_id is null and event_date>=current_date order by event_date limit 20) e;
  begin
    select coalesce(jsonb_agg(y order by y desc),'[]'::jsonb) into yrs from (select distinct extract(year from income_date)::int as y from public.finance_income where person_id=pid and status='posted') s;
  exception when undefined_table then yrs:='[]'::jsonb; end;
  select jsonb_build_object(
    'person',(select jsonb_build_object('member_no',p.member_no,'first_name',p.first_name,'middle_name',p.middle_name,'last_name',p.last_name,'date_of_birth',p.date_of_birth,'gender',p.gender,
       'phone',p.phone,'email',p.email,'address',p.address,'status',p.status,'membership_date',p.membership_date,'baptism_date',p.baptism_date) from public.people p where p.id=pid),
    'departments',deps,'groups',grp,'duties',duties,'announcements',ann,'events',ev,'giving_years',yrs) into r;
  return r;
end $$;

create or replace function public.member_giving(p_year int) returns table(receipt_no text, income_date date, category text, fund text, amount numeric, method text)
language plpgsql security definer set search_path=public as $$
declare pid uuid:=public.mp_person();
begin
  return query select i.receipt_no,i.income_date,coalesce(c.name,''),coalesce(f.name,''),i.amount,i.method
    from public.finance_income i left join public.finance_categories c on c.id=i.category_id left join public.finance_funds f on f.id=i.fund_id
    where i.person_id=pid and i.status='posted' and extract(year from i.income_date)=p_year order by i.income_date, i.receipt_no;
end $$;

create or replace function public.member_update_contact(p_phone text, p_email text, p_address text) returns void language plpgsql security definer set search_path=public as $$
declare pid uuid:=public.mp_person();
begin
  if length(coalesce(p_phone,''))>30 or length(coalesce(p_email,''))>120 or length(coalesce(p_address,''))>200 then raise exception 'One of the details is too long.'; end if;
  if nullif(trim(p_email),'') is not null and trim(p_email) !~ '^\S+@\S+\.\S+$' then raise exception 'Enter a valid email address.'; end if;
  update public.people set phone=nullif(trim(p_phone),''), email=nullif(trim(p_email),''), address=nullif(trim(p_address),''), updated_by=auth.uid(), updated_at=now() where id=pid;
end $$;

create or replace function public.member_set_event(p_event uuid, p_join boolean) returns void language plpgsql security definer set search_path=public as $$
declare pid uuid:=public.mp_person();
begin
  if p_join then
    if not exists (select 1 from public.events where id=p_event and department_id is null and event_date>=current_date) then raise exception 'This event is not open for registration.'; end if;
    insert into public.event_registrations(event_id,person_id) values (p_event,pid) on conflict (event_id,person_id) do nothing;
  else
    delete from public.event_registrations where event_id=p_event and person_id=pid;
  end if;
end $$;

-- ---------- children's check-in and safe pickup ----------
create table if not exists public.child_checkins (
  id uuid primary key default gen_random_uuid(),
  person_id uuid references public.people(id) on delete set null,
  child_name text not null,
  service_date date not null default current_date,
  service_name text not null,
  room text,
  guardian_name text, guardian_phone text, notes text,
  pickup_code text not null,
  status text not null default 'in' check (status in ('in','out')),
  checked_in_at timestamptz not null default now(), checked_in_by uuid, checked_in_by_name text,
  checked_out_at timestamptz, checked_out_by uuid, checked_out_by_name text, picked_up_by text, release_note text
);
create unique index if not exists child_code_per_day on public.child_checkins(service_date, pickup_code);
create index if not exists child_status_idx on public.child_checkins(service_date, status);
alter table public.child_checkins enable row level security;
drop policy if exists child_read on public.child_checkins;
create policy child_read on public.child_checkins for select to authenticated using (public.mp_staff());
revoke all on public.child_checkins from anon;
revoke insert, update, delete on public.child_checkins from authenticated;
grant select on public.child_checkins to authenticated;

create or replace function public.child_lookup(p_q text) returns table(id uuid, member_no text, first_name text, last_name text, date_of_birth date, age_years int, guardian_name text, family_phone text, emergency_name text, emergency_phone text, contacts jsonb)
language plpgsql stable security definer set search_path=public as $$
begin
  if not public.mp_staff() then raise exception 'Not allowed'; end if;
  if length(trim(coalesce(p_q,'')))<2 then return; end if;
  return query select p.id,p.member_no,p.first_name,p.last_name,p.date_of_birth,
      case when p.date_of_birth is null then null else date_part('year',age(p.date_of_birth))::int end,
      p.guardian_name,f.primary_phone,p.emergency_contact_name,p.emergency_contact_phone,
      coalesce((select jsonb_agg(jsonb_build_object('name',trim(x.first_name||' '||x.last_name),'phone',x.phone))
        from (select * from public.people x where x.family_id is not null and x.family_id=p.family_id and x.id<>p.id and x.phone is not null
              and (x.date_of_birth is null or age(x.date_of_birth)>=interval '16 years') limit 3) x),'[]'::jsonb)
    from public.people p left join public.families f on f.id=p.family_id
    where (p.first_name||' '||p.last_name||' '||coalesce(p.middle_name,'')||' '||p.member_no) ilike '%'||trim(p_q)||'%'
    order by (p.date_of_birth is null), p.date_of_birth desc, p.first_name limit 15;
end $$;

create or replace function public.child_checkin(p_person uuid, p_name text, p_date date, p_service text, p_room text, p_guardian text, p_phone text, p_notes text) returns jsonb
language plpgsql security definer set search_path=public as $$
declare r public.child_checkins; nm text; svc text:=trim(coalesce(p_service,'')); n int:=0; code text; me text;
begin
  if not public.mp_staff() then raise exception 'Not allowed'; end if;
  if svc='' then raise exception 'Enter the service name.'; end if;
  if p_date is null or abs(p_date-current_date)>1 then raise exception 'Children can only be checked in for today.'; end if;
  nm:=trim(coalesce(p_name,''));
  if p_person is not null then select trim(first_name||' '||last_name) into nm from public.people where id=p_person; end if;
  if coalesce(nm,'')='' then raise exception 'Choose the child.'; end if;
  select * into r from public.child_checkins c where c.service_date=p_date and lower(c.service_name)=lower(svc) and c.status='in'
    and ((p_person is not null and c.person_id=p_person) or (p_person is null and lower(c.child_name)=lower(nm))) limit 1;
  if found then return to_jsonb(r)||jsonb_build_object('already',true); end if;
  select full_name into me from public.profiles where id=auth.uid();
  loop
    n:=n+1; if n>60 then raise exception 'Could not create a pickup code. Please try again.'; end if;
    code:=lpad((floor(random()*10000))::int::text,4,'0');
    begin
      insert into public.child_checkins(person_id,child_name,service_date,service_name,room,guardian_name,guardian_phone,notes,pickup_code,checked_in_by,checked_in_by_name)
        values (p_person,nm,p_date,svc,nullif(trim(p_room),''),nullif(trim(p_guardian),''),nullif(trim(p_phone),''),nullif(trim(p_notes),''),code,auth.uid(),me) returning * into r;
      exit;
    exception when unique_violation then null;
    end;
  end loop;
  if p_person is not null then perform public.mp_checkin(p_person,svc,p_date); end if;
  return to_jsonb(r)||jsonb_build_object('already',false);
end $$;

create or replace function public.child_checkout(p_id uuid, p_code text, p_picked_by text) returns jsonb language plpgsql security definer set search_path=public as $$
declare r public.child_checkins; me text;
begin
  if not public.mp_staff() then raise exception 'Not allowed'; end if;
  if length(trim(coalesce(p_picked_by,'')))<2 then raise exception 'Enter the name of the person collecting the child.'; end if;
  select * into r from public.child_checkins where id=p_id for update;
  if not found then raise exception 'Check-in record not found.'; end if;
  if r.status='out' then raise exception 'This child has already been checked out.'; end if;
  if trim(coalesce(p_code,''))<>r.pickup_code then raise exception 'Wrong pickup code. Do not release the child.'; end if;
  select full_name into me from public.profiles where id=auth.uid();
  update public.child_checkins set status='out',checked_out_at=now(),checked_out_by=auth.uid(),checked_out_by_name=me,picked_up_by=trim(p_picked_by) where id=p_id returning * into r;
  return to_jsonb(r);
end $$;

-- Lost code: only church office / pastor / super admin, and a reason is required.
create or replace function public.child_checkout_override(p_id uuid, p_picked_by text, p_reason text) returns jsonb language plpgsql security definer set search_path=public as $$
declare r public.child_checkins; me text;
begin
  if not public.is_admin() then raise exception 'Only the church office or pastor can release a child without the code.'; end if;
  if length(trim(coalesce(p_picked_by,'')))<2 or length(trim(coalesce(p_reason,'')))<3 then raise exception 'Enter who collected the child and why the code was not used.'; end if;
  select * into r from public.child_checkins where id=p_id for update;
  if not found then raise exception 'Check-in record not found.'; end if;
  if r.status='out' then raise exception 'This child has already been checked out.'; end if;
  select full_name into me from public.profiles where id=auth.uid();
  update public.child_checkins set status='out',checked_out_at=now(),checked_out_by=auth.uid(),checked_out_by_name=me,picked_up_by=trim(p_picked_by),release_note='Released without code: '||trim(p_reason) where id=p_id returning * into r;
  return to_jsonb(r);
end $$;

-- ---------- who may call what ----------
do $$ declare f text; begin
  foreach f in array array['my_card_token()','staff_card_tokens(uuid[])','checkin_by_token(text,text,date)','checkin_by_member_no(text,text,date)','member_portal()','member_giving(int)',
    'member_update_contact(text,text,text)','member_set_event(uuid,boolean)','child_lookup(text)','child_checkin(uuid,text,date,text,text,text,text,text)',
    'child_checkout(uuid,text,text)','child_checkout_override(uuid,text,text)'] loop
    execute format('revoke all on function public.%s from public, anon',f);
    execute format('grant execute on function public.%s to authenticated',f);
  end loop;
end $$;
-- internal helpers are not callable from the browser
revoke all on function public.mp_checkin(uuid,text,date) from public, anon, authenticated;

do $$ begin
  execute 'drop trigger if exists audit_child_checkins on public.child_checkins';
  execute 'create trigger audit_child_checkins after insert or update or delete on public.child_checkins for each row execute function public.write_audit_log()';
end $$;
