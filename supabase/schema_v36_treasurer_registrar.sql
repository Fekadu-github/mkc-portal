create or replace function public.is_asset_registrar() returns boolean language sql stable security definer set search_path=public as $$
  select public.fac_role() in ('super_admin','secretary','pastor','elder','treasurer')
    or (public.fac_role()='department_user' and exists(select 1 from public.departments d
        where d.id=public.current_department_id() and d.name ~* '(deacon|diakon|diyakon|ዲያቆን)')) $$;
