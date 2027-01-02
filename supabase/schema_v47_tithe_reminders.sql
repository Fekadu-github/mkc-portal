-- v47: members choose their monthly tithe date; the portal reminds them until the tithe is paid. Run after v46.
begin;
create table if not exists public.tithe_reminders(
  person_id uuid primary key references public.people(id) on delete cascade,
  start_date date not null, updated_at timestamptz not null default now());
alter table public.tithe_reminders enable row level security;
revoke all on public.tithe_reminders from anon, authenticated;

-- the payment date in a given month (a 31st becomes the last day of shorter months)
create or replace function public.tithe_due(p_start date, p_month date) returns date language sql immutable as $$
  select (date_trunc('month',p_month) + (least(extract(day from p_start)::int,
    extract(day from date_trunc('month',p_month) + interval '1 month - 1 day')::int) - 1) * interval '1 day')::date $$;

create or replace function public.tithe_status(p_person uuid, p_today date) returns jsonb
language plpgsql stable security definer set search_path=public as $$
declare s date; d date; paid boolean; first_day date;
begin
  select start_date into s from public.tithe_reminders where person_id=p_person;
  if s is null then return jsonb_build_object('stage','not_set'); end if;
  -- the current month's reminder period starts 3 days before the payment date
  select max(x) into d from (select public.tithe_due(s,(p_today + n * interval '1 month')::date) x
    from generate_series(-1,1) n) q where x - 3 <= p_today and x >= s;
  if d is null then return jsonb_build_object('stage','waiting','day',extract(day from s),'next_due',s); end if;
  first_day := least(date_trunc('month',d)::date, d - 3);
  paid := exists(select 1 from public.finance_income i join public.finance_categories c on c.id=i.category_id
        where i.person_id=p_person and c.name='Tithe' and i.status='posted'
          and i.income_date between first_day and (date_trunc('month',d) + interval '1 month - 1 day')::date)
    or exists(select 1 from public.finance_gift_reports g
        where g.person_id=p_person and g.gift_type='Tithe' and g.status<>'rejected'
          and g.paid_on between first_day and (date_trunc('month',d) + interval '1 month - 1 day')::date);
  return jsonb_build_object('day',extract(day from s),'due',d,
    'stage', case when paid then 'paid' when p_today < d then 'soon' when p_today < d + 2 then 'today' else 'late' end,
    'days', d - p_today,
    'next_due', case when paid then public.tithe_due(s,(d + interval '1 month')::date) else d end);
end $$;

create or replace function public.my_tithe() returns jsonb
language sql stable security definer set search_path=public as $$
  select case when p.person_id is null then jsonb_build_object('stage','not_linked')
    else public.tithe_status(p.person_id,(now() at time zone 'Africa/Addis_Ababa')::date) end
  from public.profiles p where p.id=auth.uid() and p.active $$;

create or replace function public.set_my_tithe_date(p_date date) returns void
language plpgsql security definer set search_path=public as $$
declare pid uuid; today date := (now() at time zone 'Africa/Addis_Ababa')::date;
begin
  select person_id into pid from public.profiles where id=auth.uid() and active;
  if pid is null then raise exception 'Your account is not linked to a member record yet'; end if;
  if p_date is null then delete from public.tithe_reminders where person_id=pid; return; end if;
  if p_date < today or p_date > today + 62 then raise exception 'Choose a date within the next two months'; end if;
  insert into public.tithe_reminders(person_id,start_date) values(pid,p_date)
    on conflict (person_id) do update set start_date=excluded.start_date, updated_at=now();
end $$;

revoke execute on function public.tithe_status(uuid,date), public.my_tithe(), public.set_my_tithe_date(date) from public, anon, authenticated;
grant execute on function public.my_tithe(), public.set_my_tithe_date(date) to authenticated;
commit;
