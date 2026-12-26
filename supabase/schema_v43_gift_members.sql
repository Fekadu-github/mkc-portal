-- v43: members can see the payment choices (active income types only). Run after v42.
drop policy if exists gift_cat_read on public.finance_categories;
create policy gift_cat_read on public.finance_categories for select to authenticated
  using (kind='income' and active and public.current_role() is not null);
