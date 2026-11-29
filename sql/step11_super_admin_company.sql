-- Step 11: Super Admin can create agencies/users in ANY company; Admin only in own company.
-- Safe to run more than once.

drop policy if exists agencies_admin_all on public.agencies;
create policy agencies_admin_all on public.agencies for all to authenticated
  using (public.get_my_role()::text = 'SUPER_ADMIN'
         or (public.get_my_role()::text = 'ADMIN' and company_id = public.get_my_company_id()))
  with check (public.get_my_role()::text = 'SUPER_ADMIN'
         or (public.get_my_role()::text = 'ADMIN' and company_id = public.get_my_company_id()));

drop policy if exists profiles_admin_all on public.profiles;
create policy profiles_admin_all on public.profiles for all to authenticated
  using (public.get_my_role()::text = 'SUPER_ADMIN'
         or (public.get_my_role()::text = 'ADMIN' and (company_id = public.get_my_company_id() or company_id is null)))
  with check (public.get_my_role()::text = 'SUPER_ADMIN'
         or (public.get_my_role()::text = 'ADMIN' and (company_id = public.get_my_company_id() or company_id is null)));

-- companies readable by authenticated users (needed for the Company picker)
drop policy if exists companies_read_auth on public.companies;
create policy companies_read_auth on public.companies for select to authenticated using (true);

notify pgrst, 'reload schema';
