-- v41: members report a transfer; Treasurer/Super Admin confirms it into finance_income.
begin;
insert into public.finance_categories(kind,name) values ('income','Tithe'),('income','Offering'),('income','Love Gift'),('income','Building & Construction') on conflict (kind,name) do nothing;
create table if not exists public.finance_gift_reports(
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null, person_id uuid references public.people(id) on delete set null, giver_name text,
  gift_type text not null check (gift_type in ('Tithe','Offering','Love Gift','Building & Construction')),
  amount numeric(14,2) not null check (amount>0),
  method text not null check (method in ('bank','telebirr','cbe_birr')),
  reference text not null, paid_on date not null,
  status text not null default 'pending' check (status in ('pending','confirmed','rejected')),
  reason text, income_id uuid references public.finance_income(id), decided_by uuid,
  created_at timestamptz not null default now());
create unique index if not exists gift_reference_once on public.finance_gift_reports(method,upper(reference)) where status<>'rejected';
alter table public.finance_gift_reports enable row level security;
revoke insert,update,delete on public.finance_gift_reports from anon,authenticated;
drop policy if exists gift_read on public.finance_gift_reports;
create policy gift_read on public.finance_gift_reports for select to authenticated
  using (public.current_role() is not null and (user_id=auth.uid() or public.fin_can_read()));

create or replace function public.submit_gift(p_type text,p_amount numeric,p_method text,p_reference text,p_date date)
returns void language plpgsql security definer set search_path=public as $$
declare pf public.profiles;
begin
  select * into pf from public.profiles where id=auth.uid() and active=true;
  if not found then raise exception 'Please sign in with an active account'; end if;
  if length(trim(coalesce(p_reference,'')))<6 then raise exception 'Enter the full transaction number'; end if;
  if p_date>current_date+1 then raise exception 'The payment date is in the future'; end if;
  insert into public.finance_gift_reports(user_id,person_id,giver_name,gift_type,amount,method,reference,paid_on)
  values(auth.uid(),pf.person_id,pf.full_name,p_type,p_amount,p_method,upper(trim(p_reference)),p_date);
exception when unique_violation then raise exception 'This transaction number was already reported';
end $$;

create or replace function public.decide_gift(p_id uuid,p_ok boolean,p_reason text default null)
returns text language plpgsql security definer set search_path=public as $$
declare g public.finance_gift_reports; inc uuid; rc text;
begin
  if not coalesce(public.fin_can_manage(),false) then raise exception 'Only the Treasurer or Super Admin can do this'; end if;
  select * into g from public.finance_gift_reports where id=p_id and status='pending' for update;
  if not found then raise exception 'Already decided'; end if;
  if p_ok then
    insert into public.finance_income(income_date,category_id,fund_id,person_id,giver_name,amount,method,reference)
    values(g.paid_on,
      (select id from public.finance_categories where kind='income' and name=g.gift_type),
      (select id from public.finance_funds where name=case when g.gift_type='Building & Construction' then 'Building Fund' else 'General Fund' end),
      g.person_id,g.giver_name,g.amount,g.method,g.reference)
    returning id,receipt_no into inc,rc;
  end if;
  update public.finance_gift_reports set status=case when p_ok then 'confirmed' else 'rejected' end,
    reason=p_reason, income_id=inc, decided_by=auth.uid() where id=p_id;
  return rc;
end $$;
revoke execute on function public.submit_gift(text,numeric,text,text,date), public.decide_gift(uuid,boolean,text) from public,anon;
grant execute on function public.submit_gift(text,numeric,text,text,date), public.decide_gift(uuid,boolean,text) to authenticated;
commit;
