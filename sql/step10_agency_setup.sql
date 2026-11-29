-- Step 10 (setup): agency location + owner/team management by Super Admin
-- Safe to run more than once.

alter table public.agencies add column if not exists owner_name text;
alter table public.agencies add column if not exists phone text;
alter table public.agencies add column if not exists email text;
alter table public.agencies add column if not exists address text;
alter table public.agencies add column if not exists area text;
alter table public.agencies add column if not exists region text;
alter table public.agencies add column if not exists credit_limit numeric default 0;
alter table public.agencies add column if not exists lat double precision;
alter table public.agencies add column if not exists lng double precision;

alter table public.profiles add column if not exists phone text;
alter table public.profiles add column if not exists status text default 'ACTIVE';

-- Super Admin / Admin can manage agencies and every profile in their company
drop policy if exists agencies_admin_all on public.agencies;
create policy agencies_admin_all on public.agencies for all to authenticated
  using (public.get_my_role()::text in ('SUPER_ADMIN','ADMIN') and company_id = public.get_my_company_id())
  with check (public.get_my_role()::text in ('SUPER_ADMIN','ADMIN') and company_id = public.get_my_company_id());

drop policy if exists profiles_admin_all on public.profiles;
create policy profiles_admin_all on public.profiles for all to authenticated
  using (public.get_my_role()::text in ('SUPER_ADMIN','ADMIN') and (company_id = public.get_my_company_id() or company_id is null))
  with check (public.get_my_role()::text in ('SUPER_ADMIN','ADMIN') and (company_id = public.get_my_company_id() or company_id is null));

notify pgrst, 'reload schema';
