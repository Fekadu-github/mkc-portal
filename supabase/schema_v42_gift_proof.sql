-- v42: choose from active income types; optional payment screenshot. Run after v41.
begin;
alter table public.finance_gift_reports add column if not exists proof_path text;
alter table public.finance_gift_reports drop constraint if exists finance_gift_reports_gift_type_check;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('gift-proofs','gift-proofs',false,5242880,array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public=false,file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;
drop policy if exists gift_proof_add on storage.objects;
create policy gift_proof_add on storage.objects for insert to authenticated
  with check (bucket_id='gift-proofs' and public.current_role() is not null and (storage.foldername(name))[1]=auth.uid()::text);
drop policy if exists gift_proof_read on storage.objects;
create policy gift_proof_read on storage.objects for select to authenticated
  using (bucket_id='gift-proofs' and public.current_role() is not null and ((storage.foldername(name))[1]=auth.uid()::text or public.fin_can_read()));

drop function if exists public.submit_gift(text,numeric,text,text,date);
create or replace function public.submit_gift(p_type text,p_amount numeric,p_method text,p_reference text,p_date date,p_proof text default null)
returns void language plpgsql security definer set search_path=public as $$
declare pf public.profiles;
begin
  select * into pf from public.profiles where id=auth.uid() and active=true;
  if not found then raise exception 'Please sign in with an active account'; end if;
  if not exists(select 1 from public.finance_categories where kind='income' and active and name=p_type) then raise exception 'Choose what you are paying'; end if;
  if length(trim(coalesce(p_reference,'')))<6 then raise exception 'Enter the full transaction number'; end if;
  if p_date>current_date+1 then raise exception 'The payment date is in the future'; end if;
  if p_proof is not null and p_proof not like auth.uid()::text||'/%' then raise exception 'Invalid screenshot'; end if;
  insert into public.finance_gift_reports(user_id,person_id,giver_name,gift_type,amount,method,reference,paid_on,proof_path)
  values(auth.uid(),pf.person_id,pf.full_name,p_type,p_amount,p_method,upper(trim(p_reference)),p_date,p_proof);
exception when unique_violation then raise exception 'This transaction number was already reported';
end $$;
revoke execute on function public.submit_gift(text,numeric,text,text,date,text) from public,anon;
grant execute on function public.submit_gift(text,numeric,text,text,date,text) to authenticated;
commit;
