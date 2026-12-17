-- step41: rep expense claims + bill photos + lunch rate
alter table public.companies add column if not exists lunch_rate numeric not null default 0;

create table if not exists public.rep_expenses (
  id uuid primary key default gen_random_uuid(),
  company_id uuid default get_my_company_id(),
  agency_id uuid default my_agency_id(),
  sales_rep_id uuid not null default auth.uid(),
  exp_date date not null,
  category text not null check (category in ('FUEL','PHOTOCOPY','POST','COURIER','ACCOMMODATION','OTHER')),
  amount numeric not null check (amount > 0),
  liters numeric,
  reason text,
  bill_path text,
  status text not null default 'PENDING' check (status in ('PENDING','APPROVED','REJECTED')),
  client_key text unique,
  created_at timestamptz not null default now()
);
alter table public.rep_expenses enable row level security;

drop policy if exists rep_expenses_own_read on public.rep_expenses;
create policy rep_expenses_own_read on public.rep_expenses for select to authenticated
  using (sales_rep_id = auth.uid());
drop policy if exists rep_expenses_own_add on public.rep_expenses;
create policy rep_expenses_own_add on public.rep_expenses for insert to authenticated
  with check (sales_rep_id = auth.uid() and company_id = get_my_company_id()
              and agency_id is not distinct from my_agency_id() and status = 'PENDING');
drop policy if exists rep_expenses_admin on public.rep_expenses;
create policy rep_expenses_admin on public.rep_expenses for all to authenticated
  using (get_my_role() = 'SUPER_ADMIN' or (get_my_role() = 'ADMIN' and company_id = get_my_company_id()))
  with check (get_my_role() = 'SUPER_ADMIN' or (get_my_role() = 'ADMIN' and company_id = get_my_company_id()));

insert into storage.buckets (id, name, public) values ('expense-bills','expense-bills',false)
  on conflict (id) do nothing;
drop policy if exists expense_bills_own on storage.objects;
create policy expense_bills_own on storage.objects for all to authenticated
  using (bucket_id = 'expense-bills' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'expense-bills' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists expense_bills_admin_read on storage.objects;
create policy expense_bills_admin_read on storage.objects for select to authenticated
  using (bucket_id = 'expense-bills' and exists (select 1 from public.rep_expenses e where e.bill_path = name));
notify pgrst, 'reload schema';
