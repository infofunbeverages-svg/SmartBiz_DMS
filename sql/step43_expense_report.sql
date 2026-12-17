-- step43: rep claim info, lunch changes by day, admin can correct odometer
create table if not exists public.rep_claim_info (
  sales_rep_id uuid primary key, company_id uuid not null,
  designation text, territory text, base text, vehicle_no text
);
create table if not exists public.rep_lunch_override (
  sales_rep_id uuid not null, company_id uuid not null, exp_date date not null,
  amount numeric not null check (amount >= 0),
  primary key (sales_rep_id, exp_date)
);
do $$ declare t text; begin
  foreach t in array array['rep_claim_info','rep_lunch_override'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_admin', t);
    execute format($p$create policy %I on public.%I for all to authenticated
      using (get_my_role() = 'SUPER_ADMIN' or (get_my_role() = 'ADMIN' and company_id = get_my_company_id()))
      with check (get_my_role() = 'SUPER_ADMIN' or (get_my_role() = 'ADMIN' and company_id = get_my_company_id()))$p$, t || '_admin', t);
  end loop;
end $$;

drop policy if exists sfa_tours_admin_fix on public.sfa_tours;
create policy sfa_tours_admin_fix on public.sfa_tours for update to authenticated
  using (get_my_role() = 'SUPER_ADMIN' or (get_my_role() = 'ADMIN' and company_id = get_my_company_id()))
  with check (get_my_role() = 'SUPER_ADMIN' or (get_my_role() = 'ADMIN' and company_id = get_my_company_id()));
drop policy if exists sfa_tours_super_read on public.sfa_tours;
create policy sfa_tours_super_read on public.sfa_tours for select to authenticated
  using (get_my_role() = 'SUPER_ADMIN');
notify pgrst, 'reload schema';
