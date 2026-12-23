insert into public.departments(name,description) values ('Deacons','Deacons / የዲያቆናት ክፍል') on conflict (name) do nothing;
create table if not exists public.telegram_links(
  person_id uuid primary key references public.people(id) on delete cascade,
  code text not null unique default replace(gen_random_uuid()::text,'-',''), chat_id bigint);
create table if not exists public.duty_notices(
  duty_id uuid references public.duties(id) on delete cascade, kind text, signature text,
  sent_at timestamptz not null default now(), primary key(duty_id,kind,signature));
alter table public.telegram_links enable row level security;
alter table public.duty_notices enable row level security;
revoke all on public.telegram_links, public.duty_notices from anon, authenticated;
grant select, insert on public.telegram_links to authenticated;
drop policy if exists tg_staff on public.telegram_links;
create policy tg_staff on public.telegram_links for all to authenticated
  using (public.is_admin() or public.serve_role()='department_user')
  with check ((public.is_admin() or public.serve_role()='department_user') and chat_id is null);
