-- MKC Portal v26: Finance department (income & receipts, pledges, expense approvals, budgets).
-- Run AFTER schema_v26a_finance_roles.sql has been run on its own.
--
-- Who can do what
--   super_admin, treasurer ........ record income and pledges, set budgets, pay approved requests
--   super_admin, elder, pastor .... approve or reject spending requests (never their own)
--   treasurer, elder, pastor, super_admin ... read all finance records
--   department_user ............... request money for their own department, see its requests and budget
--   secretary, viewer ............. no finance access
-- Financial rows are never deleted: income is voided with a reason, requests move through a fixed workflow.

create or replace function public.fin_role() returns text language sql stable security definer set search_path=public as $$ select coalesce(public.current_role()::text,'') $$;
create or replace function public.fin_can_manage() returns boolean language sql stable security definer set search_path=public as $$ select public.fin_role() in ('super_admin','treasurer') $$;
create or replace function public.fin_can_approve() returns boolean language sql stable security definer set search_path=public as $$ select public.fin_role() in ('super_admin','elder','pastor') $$;
create or replace function public.fin_can_read() returns boolean language sql stable security definer set search_path=public as $$ select public.fin_role() in ('super_admin','treasurer','elder','pastor') $$;

create sequence if not exists public.finance_receipt_seq;
create sequence if not exists public.finance_request_seq;

create table if not exists public.finance_funds (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create table if not exists public.finance_categories (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('income','expense')),
  name text not null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (kind, name)
);
create table if not exists public.finance_pledges (
  id uuid primary key default gen_random_uuid(),
  person_id uuid references public.people(id) on delete set null,
  giver_name text not null,
  fund_id uuid references public.finance_funds(id),
  amount numeric(14,2) not null check (amount > 0),
  start_date date not null default current_date,
  end_date date,
  note text,
  status text not null default 'active' check (status in ('active','fulfilled','cancelled')),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create table if not exists public.finance_income (
  id uuid primary key default gen_random_uuid(),
  receipt_no text unique,
  income_date date not null default current_date,
  category_id uuid references public.finance_categories(id),
  fund_id uuid references public.finance_funds(id),
  person_id uuid references public.people(id) on delete set null,
  giver_name text,
  pledge_id uuid references public.finance_pledges(id),
  amount numeric(14,2) not null check (amount > 0),
  method text not null default 'cash' check (method in ('cash','bank','telebirr','cbe_birr','cheque','other')),
  reference text,
  note text,
  status text not null default 'posted' check (status in ('posted','void')),
  void_reason text, voided_by uuid, voided_at timestamptz,
  recorded_by uuid default auth.uid(), recorded_by_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.finance_expense_requests (
  id uuid primary key default gen_random_uuid(),
  request_no text unique,
  department_id uuid references public.departments(id),
  requested_by uuid default auth.uid(), requested_by_name text,
  title text not null,
  description text,
  category_id uuid references public.finance_categories(id),
  fund_id uuid references public.finance_funds(id),
  amount numeric(14,2) not null check (amount > 0),
  needed_by date,
  status text not null default 'pending' check (status in ('pending','approved','rejected','paid','cancelled')),
  decided_by uuid, decided_by_name text, decided_at timestamptz, decision_note text,
  paid_by uuid, paid_by_name text, paid_at timestamptz, paid_amount numeric(14,2), paid_method text, paid_reference text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.finance_budgets (
  id uuid primary key default gen_random_uuid(),
  period_name text not null,
  period_start date not null,
  period_end date not null check (period_end >= period_start),
  department_id uuid references public.departments(id),
  category_id uuid references public.finance_categories(id),
  amount numeric(14,2) not null check (amount >= 0),
  note text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);

-- ---------- guards ----------
create or replace function public.finance_income_guard() returns trigger language plpgsql security definer set search_path=public as $$
begin
  if TG_OP='INSERT' then
    new.receipt_no := 'R-'||to_char(new.income_date,'YYYY')||'-'||lpad(nextval('public.finance_receipt_seq')::text,6,'0');
    new.recorded_by := auth.uid(); new.recorded_by_name := (select full_name from public.profiles where id=auth.uid());
    new.status := 'posted'; new.void_reason := null; new.voided_by := null; new.voided_at := null;
    return new;
  end if;
  if old.status='void' then raise exception 'A voided income record cannot be changed.'; end if;
  if new.amount<>old.amount or new.income_date<>old.income_date or new.method<>old.method or new.receipt_no is distinct from old.receipt_no
     or new.category_id is distinct from old.category_id or new.fund_id is distinct from old.fund_id
     or new.person_id is distinct from old.person_id or new.giver_name is distinct from old.giver_name
     or new.pledge_id is distinct from old.pledge_id then
    raise exception 'Posted income cannot be edited. Void it with a reason and enter it again.';
  end if;
  if new.status='void' then
    if coalesce(trim(new.void_reason),'')='' then raise exception 'A reason is required to void income.'; end if;
    new.voided_by := auth.uid(); new.voided_at := now();
  else
    new.void_reason := old.void_reason; new.voided_by := old.voided_by; new.voided_at := old.voided_at;
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists finance_income_guard on public.finance_income;
create trigger finance_income_guard before insert or update on public.finance_income for each row execute function public.finance_income_guard();

create or replace function public.finance_request_guard() returns trigger language plpgsql security definer set search_path=public as $$
declare
  v_note text := new.decision_note; v_pamt numeric := new.paid_amount; v_pmethod text := new.paid_method; v_pref text := new.paid_reference;
begin
  if TG_OP='INSERT' then
    new.request_no := 'E-'||to_char(now(),'YYYY')||'-'||lpad(nextval('public.finance_request_seq')::text,6,'0');
    new.requested_by := auth.uid(); new.requested_by_name := (select full_name from public.profiles where id=auth.uid()); new.status := 'pending';
    new.decided_by:=null; new.decided_by_name:=null; new.decided_at:=null; new.decision_note:=null;
    new.paid_by:=null; new.paid_by_name:=null; new.paid_at:=null; new.paid_amount:=null; new.paid_method:=null; new.paid_reference:=null;
    return new;
  end if;
  if new.request_no is distinct from old.request_no or new.requested_by is distinct from old.requested_by or new.requested_by_name is distinct from old.requested_by_name or new.department_id is distinct from old.department_id then
    raise exception 'The request number, requester and department cannot be changed.';
  end if;
  if old.status in ('rejected','paid','cancelled') then raise exception 'This request is closed and cannot be changed.'; end if;
  -- decision and payment fields are only set by the workflow below
  new.decided_by:=old.decided_by; new.decided_by_name:=old.decided_by_name; new.decided_at:=old.decided_at; new.decision_note:=old.decision_note;
  new.paid_by:=old.paid_by; new.paid_by_name:=old.paid_by_name; new.paid_at:=old.paid_at; new.paid_amount:=old.paid_amount; new.paid_method:=old.paid_method; new.paid_reference:=old.paid_reference;
  new.updated_at := now();
  if not (old.status='pending' and new.status='pending') then
    if (new.title,new.description,new.category_id,new.fund_id,new.amount,new.needed_by) is distinct from (old.title,old.description,old.category_id,old.fund_id,old.amount,old.needed_by) then
      raise exception 'Request details cannot be changed after the request leaves the pending stage.';
    end if;
  end if;
  if old.status='pending' and new.status='pending' then
    if auth.uid() is distinct from old.requested_by and not public.fin_can_manage() then raise exception 'Only the requester or the treasurer can edit a pending request.'; end if;
    return new;
  end if;
  if old.status='pending' and new.status in ('approved','rejected') then
    if not public.fin_can_approve() then raise exception 'Only an elder, pastor or super admin can approve or reject spending.'; end if;
    if auth.uid() is not distinct from old.requested_by then raise exception 'You cannot approve or reject your own request.'; end if;
    if new.status='rejected' and coalesce(trim(v_note),'')='' then raise exception 'Give a reason for rejecting the request.'; end if;
    new.decided_by:=auth.uid(); new.decided_by_name:=(select full_name from public.profiles where id=auth.uid()); new.decided_at:=now(); new.decision_note:=v_note;
    return new;
  end if;
  if old.status in ('pending','approved') and new.status='cancelled' then
    if auth.uid() is distinct from old.requested_by and not public.fin_can_manage() then raise exception 'Only the requester or the treasurer can cancel this request.'; end if;
    if old.status='approved' and not public.fin_can_manage() then raise exception 'Only the treasurer can cancel an approved request.'; end if;
    return new;
  end if;
  if old.status='approved' and new.status='paid' then
    if not public.fin_can_manage() then raise exception 'Only the treasurer can mark a request as paid.'; end if;
    if v_pamt is null or v_pamt<=0 then raise exception 'Enter the amount that was paid.'; end if;
    new.paid_by:=auth.uid(); new.paid_by_name:=(select full_name from public.profiles where id=auth.uid()); new.paid_at:=now(); new.paid_amount:=v_pamt; new.paid_method:=v_pmethod; new.paid_reference:=v_pref;
    return new;
  end if;
  raise exception 'This status change is not allowed.';
end $$;
drop trigger if exists finance_request_guard on public.finance_expense_requests;
create trigger finance_request_guard before insert or update on public.finance_expense_requests for each row execute function public.finance_request_guard();

-- ---------- member lookup for the treasurer (names and phone only; no other member data) ----------
create or replace function public.finance_member_lookup(q text) returns table(id uuid, member_no text, first_name text, last_name text, phone text)
language plpgsql stable security definer set search_path=public as $$
begin
  if not public.fin_can_manage() then raise exception 'Not allowed'; end if;
  if length(trim(coalesce(q,'')))<2 then return; end if;
  return query select p.id,p.member_no,p.first_name,p.last_name,p.phone from public.people p
    where (p.first_name||' '||p.last_name||' '||coalesce(p.phone,'')||' '||p.member_no) ilike '%'||trim(q)||'%'
    order by p.first_name,p.last_name limit 20;
end $$;
revoke all on function public.finance_member_lookup(text) from public, anon;
grant execute on function public.finance_member_lookup(text) to authenticated;

-- ---------- security ----------
alter table public.finance_funds enable row level security;
alter table public.finance_categories enable row level security;
alter table public.finance_pledges enable row level security;
alter table public.finance_income enable row level security;
alter table public.finance_expense_requests enable row level security;
alter table public.finance_budgets enable row level security;

drop policy if exists fin_funds_read on public.finance_funds;
drop policy if exists fin_funds_write on public.finance_funds;
create policy fin_funds_read on public.finance_funds for select to authenticated using (public.fin_can_read() or public.fin_role()='department_user');
create policy fin_funds_write on public.finance_funds for all to authenticated using (public.fin_can_manage()) with check (public.fin_can_manage());
drop policy if exists fin_cat_read on public.finance_categories;
drop policy if exists fin_cat_write on public.finance_categories;
create policy fin_cat_read on public.finance_categories for select to authenticated using (public.fin_can_read() or public.fin_role()='department_user');
create policy fin_cat_write on public.finance_categories for all to authenticated using (public.fin_can_manage()) with check (public.fin_can_manage());

drop policy if exists fin_pledges_read on public.finance_pledges;
drop policy if exists fin_pledges_insert on public.finance_pledges;
drop policy if exists fin_pledges_update on public.finance_pledges;
create policy fin_pledges_read on public.finance_pledges for select to authenticated using (public.fin_can_read());
create policy fin_pledges_insert on public.finance_pledges for insert to authenticated with check (public.fin_can_manage());
create policy fin_pledges_update on public.finance_pledges for update to authenticated using (public.fin_can_manage()) with check (public.fin_can_manage());

drop policy if exists fin_income_read on public.finance_income;
drop policy if exists fin_income_insert on public.finance_income;
drop policy if exists fin_income_update on public.finance_income;
create policy fin_income_read on public.finance_income for select to authenticated using (public.fin_can_read());
create policy fin_income_insert on public.finance_income for insert to authenticated with check (public.fin_can_manage());
create policy fin_income_update on public.finance_income for update to authenticated using (public.fin_can_manage()) with check (public.fin_can_manage());

drop policy if exists fin_req_read on public.finance_expense_requests;
drop policy if exists fin_req_insert on public.finance_expense_requests;
drop policy if exists fin_req_update on public.finance_expense_requests;
create policy fin_req_read on public.finance_expense_requests for select to authenticated using (
  public.fin_can_read() or requested_by=auth.uid() or (public.fin_role()='department_user' and department_id=public.current_department_id()));
create policy fin_req_insert on public.finance_expense_requests for insert to authenticated with check (
  public.fin_can_manage() or (public.fin_role()='department_user' and department_id=public.current_department_id()));
create policy fin_req_update on public.finance_expense_requests for update to authenticated using (
  public.fin_can_manage() or public.fin_can_approve() or requested_by=auth.uid())
  with check (public.fin_can_manage() or public.fin_can_approve() or requested_by=auth.uid());

drop policy if exists fin_budgets_read on public.finance_budgets;
drop policy if exists fin_budgets_write on public.finance_budgets;
create policy fin_budgets_read on public.finance_budgets for select to authenticated using (
  public.fin_can_read() or (public.fin_role()='department_user' and department_id=public.current_department_id()));
create policy fin_budgets_write on public.finance_budgets for all to authenticated using (public.fin_can_manage()) with check (public.fin_can_manage());

revoke all on public.finance_funds, public.finance_categories, public.finance_pledges, public.finance_income, public.finance_expense_requests, public.finance_budgets from anon;
grant select, insert, update on public.finance_funds, public.finance_categories, public.finance_pledges, public.finance_income, public.finance_expense_requests, public.finance_budgets to authenticated;
grant delete on public.finance_budgets to authenticated;

-- ---------- audit trail (who did what; never amounts or names) ----------
do $$ declare t text; begin
  foreach t in array array['finance_funds','finance_categories','finance_pledges','finance_income','finance_expense_requests','finance_budgets'] loop
    execute format('drop trigger if exists audit_%I on public.%I',t,t);
    execute format('create trigger audit_%I after insert or update or delete on public.%I for each row execute function public.write_audit_log()',t,t);
  end loop;
end $$;

-- ---------- starting lists (the treasurer can add more in the portal) ----------
insert into public.finance_funds(name) values ('General Fund'),('Building Fund'),('Mission & Outreach'),('Benevolence (Helping the Needy)') on conflict (name) do nothing;
insert into public.finance_categories(kind,name) values
  ('income','Tithe'),('income','Offering'),('income','Special Offering'),('income','Donation'),('income','Pledge Payment'),('income','Other Income'),
  ('expense','Utilities'),('expense','Salaries & Support'),('expense','Maintenance & Repairs'),('expense','Ministry & Programs'),
  ('expense','Equipment & Supplies'),('expense','Transport'),('expense','Charity & Benevolence'),('expense','Other Expense')
on conflict (kind,name) do nothing;
