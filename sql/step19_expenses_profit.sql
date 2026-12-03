-- STEP 19: product cost price, expenses / salary / wages, Profit & Loss report
-- Run once in Supabase SQL Editor (after step18).

-- ---------- 1) cost price ----------
alter table public.products add column if not exists cost_price numeric not null default 0;
alter table public.invoice_items add column if not exists cost_price numeric;
alter table public.sales_return_items add column if not exists cost_price numeric;

-- snapshot the product cost when a bill / return line is created (later cost changes do not rewrite history)
create or replace function public._snap_invoice_item_cost() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.cost_price is null then
    select p.cost_price into new.cost_price from public.products p where p.id = new.inventory_id;
  end if;
  return new;
end $$;
drop trigger if exists trg_snap_invoice_item_cost on public.invoice_items;
create trigger trg_snap_invoice_item_cost before insert on public.invoice_items
  for each row execute function public._snap_invoice_item_cost();

create or replace function public._snap_return_item_cost() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.cost_price is null then
    select p.cost_price into new.cost_price from public.products p where p.id = new.product_id;
  end if;
  return new;
end $$;
drop trigger if exists trg_snap_return_item_cost on public.sales_return_items;
create trigger trg_snap_return_item_cost before insert on public.sales_return_items
  for each row execute function public._snap_return_item_cost();

-- ---------- 2) expenses ----------
create table if not exists public.agency_expenses (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references public.companies(id),
  agency_id uuid not null references public.agencies(id),
  expense_date date not null default current_date,
  kind text not null default 'EXPENSE' check (kind in ('EXPENSE','SALARY','WAGE')),
  category text,
  payee text,                         -- employee name for SALARY / WAGE
  period_month text,                  -- 'YYYY-MM' for SALARY / WAGE
  description text,
  ref_no text,
  amount numeric not null check (amount > 0),
  image_path text,
  status text not null default 'PENDING' check (status in ('PENDING','APPROVED','REJECTED')),
  status_note text,
  created_by uuid default auth.uid(),
  approved_by uuid,
  approved_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists agency_expenses_agency_date on public.agency_expenses (agency_id, expense_date);

alter table public.agency_expenses enable row level security;

create or replace function public.my_agency_id() returns uuid
language sql stable security definer set search_path = public as $$
  select agency_id from public.profiles where id = auth.uid()
$$;

drop policy if exists agency_expenses_select on public.agency_expenses;
create policy agency_expenses_select on public.agency_expenses for select to authenticated using (
  public.get_my_role()::text = 'SUPER_ADMIN'
  or created_by = auth.uid()
  or (public.get_my_role()::text in ('ADMIN','ACCOUNTANT') and company_id = public.get_my_company_id())
  or (public.get_my_role()::text in ('AGENCY_OWNER','AGENCY_CLERK') and agency_id = public.my_agency_id())
);
-- no direct insert/update/delete policies: everything goes through the RPCs below

create or replace function public.add_expense(
  p_agency uuid, p_date date, p_kind text, p_category text, p_payee text, p_period_month text,
  p_description text, p_ref text, p_amount numeric, p_image text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_role text := public.get_my_role()::text;
  v_kind text := upper(coalesce(p_kind,'EXPENSE'));
  v_agency uuid := p_agency;
  v_company uuid;
  v_status text := 'PENDING';
  v_id uuid;
begin
  if v_role not in ('SUPER_ADMIN','ADMIN','ACCOUNTANT','AGENCY_OWNER','AGENCY_CLERK','SALES_REP') then
    raise exception 'You are not allowed to add expenses';
  end if;
  if v_kind not in ('EXPENSE','SALARY','WAGE') then raise exception 'Invalid kind'; end if;
  if v_kind <> 'EXPENSE' and v_role not in ('SUPER_ADMIN','ADMIN','ACCOUNTANT','AGENCY_OWNER') then
    raise exception 'Only the owner / accounts can record salary and wages';
  end if;
  if coalesce(p_amount,0) <= 0 then raise exception 'Amount must be greater than 0'; end if;
  if v_role in ('AGENCY_OWNER','AGENCY_CLERK','SALES_REP') then v_agency := public.my_agency_id(); end if;
  if v_agency is null then raise exception 'Select an agency'; end if;
  select company_id into v_company from public.agencies where id = v_agency;
  if v_role in ('ADMIN','ACCOUNTANT') and v_company is distinct from public.get_my_company_id() then
    raise exception 'Agency belongs to another company';
  end if;
  if v_role in ('SUPER_ADMIN','ADMIN','ACCOUNTANT','AGENCY_OWNER') then v_status := 'APPROVED'; end if;

  insert into public.agency_expenses (company_id, agency_id, expense_date, kind, category, payee, period_month,
                                      description, ref_no, amount, image_path, status, created_by, approved_by, approved_at)
  values (v_company, v_agency, coalesce(p_date, current_date), v_kind, nullif(p_category,''), nullif(p_payee,''), nullif(p_period_month,''),
          nullif(p_description,''), nullif(p_ref,''), round(p_amount,2), p_image, v_status, auth.uid(),
          case when v_status='APPROVED' then auth.uid() end, case when v_status='APPROVED' then now() end)
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.set_expense_status(p_id uuid, p_status text, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_role text := public.get_my_role()::text;
  e public.agency_expenses;
begin
  if upper(p_status) not in ('APPROVED','REJECTED','PENDING') then raise exception 'Invalid status'; end if;
  select * into e from public.agency_expenses where id = p_id;
  if e.id is null then raise exception 'Expense not found'; end if;
  if v_role not in ('SUPER_ADMIN','ADMIN','ACCOUNTANT','AGENCY_OWNER') then raise exception 'Not allowed'; end if;
  if v_role = 'AGENCY_OWNER' and e.agency_id is distinct from public.my_agency_id() then raise exception 'Not your agency'; end if;
  if v_role in ('ADMIN','ACCOUNTANT') and e.company_id is distinct from public.get_my_company_id() then raise exception 'Not your company'; end if;
  update public.agency_expenses
     set status = upper(p_status), status_note = p_note, approved_by = auth.uid(), approved_at = now()
   where id = p_id;
end $$;

create or replace function public.delete_expense(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_role text := public.get_my_role()::text;
  e public.agency_expenses;
begin
  select * into e from public.agency_expenses where id = p_id;
  if e.id is null then return; end if;
  if v_role = 'SUPER_ADMIN'
     or (v_role in ('ADMIN','ACCOUNTANT') and e.company_id = public.get_my_company_id())
     or (v_role = 'AGENCY_OWNER' and e.agency_id = public.my_agency_id())
     or (e.created_by = auth.uid() and e.status = 'PENDING')
  then delete from public.agency_expenses where id = p_id;
  else raise exception 'Not allowed'; end if;
end $$;

-- receipt photos
insert into storage.buckets (id, name, public, file_size_limit)
values ('expense-photos', 'expense-photos', false, 10485760) on conflict (id) do nothing;

drop policy if exists "expense photos insert own" on storage.objects;
create policy "expense photos insert own" on storage.objects for insert to authenticated
  with check (bucket_id = 'expense-photos' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "expense photos read" on storage.objects;
create policy "expense photos read" on storage.objects for select to authenticated
  using (bucket_id = 'expense-photos'
         and ((storage.foldername(name))[1] = auth.uid()::text
              or public.get_my_role()::text in ('SUPER_ADMIN','ADMIN','ACCOUNTANT','AGENCY_OWNER','AGENCY_CLERK')));

-- default expense categories (global master list; Super Admin can edit under Settings > Master Lists)
insert into public.sfa_lookups (company_id, list_key, label, sort_order)
select null, 'EXPENSE_CATEGORY', v.l, v.o from (values
  ('Fuel', 1), ('Vehicle repair', 2), ('Lorry hire', 3), ('Loading / unloading', 4), ('Electricity', 5),
  ('Water', 6), ('Telephone / internet', 7), ('Rent', 8), ('Stationery', 9), ('Meals / tea', 10),
  ('Travelling', 11), ('Repairs & maintenance', 12), ('Other', 99)) as v(l, o)
where not exists (select 1 from public.sfa_lookups x where x.company_id is null and x.list_key = 'EXPENSE_CATEGORY' and lower(x.label) = lower(v.l));

-- ---------- 3) Profit & Loss ----------
create or replace function public.report_profit(p_from date, p_to date, p_agency uuid default null)
returns jsonb language plpgsql stable security invoker set search_path = public as $$
declare
  v_sales numeric; v_returns numeric; v_cogs numeric; v_ret_cost numeric; v_free_cost numeric; v_free_value numeric;
  v_loss numeric; v_missing int; v_bills int;
  v_exp jsonb; v_exp_cat jsonb; v_exp_total numeric; v_prod jsonb;
begin
  select coalesce(sum(i.total_amount - coalesce(i.discount,0)),0), count(*)
    into v_sales, v_bills
    from invoices i
   where i.date between p_from and p_to and coalesce(i.status,'ACTIVE') <> 'CANCELLED'
     and (p_agency is null or i.agency_id = p_agency);

  select coalesce(sum(r.total_amount),0) into v_returns
    from sales_returns r
   where r.return_date between p_from and p_to and r.status = 'ACTIVE'
     and (p_agency is null or r.agency_id = p_agency);

  select coalesce(sum(ii.quantity * coalesce(ii.cost_price, p.cost_price, 0)),0),
         coalesce(sum(case when ii.is_free = 1 then ii.quantity * coalesce(ii.cost_price, p.cost_price, 0) else 0 end),0),
         coalesce(sum(case when ii.is_free = 1 then ii.quantity * ii.price else 0 end),0),
         count(*) filter (where coalesce(ii.cost_price, p.cost_price, 0) = 0)
    into v_cogs, v_free_cost, v_free_value, v_missing
    from invoice_items ii
    join invoices i on i.id = ii.invoice_id
    left join products p on p.id = ii.inventory_id
   where i.date between p_from and p_to and coalesce(i.status,'ACTIVE') <> 'CANCELLED'
     and (p_agency is null or i.agency_id = p_agency);

  select coalesce(sum(ri.quantity * coalesce(ri.cost_price, p.cost_price, 0)),0) into v_ret_cost
    from sales_return_items ri
    join sales_returns r on r.id = ri.return_id
    left join products p on p.id = ri.product_id
   where r.return_date between p_from and p_to and r.status = 'ACTIVE' and ri.category = 'GOODS'
     and (p_agency is null or r.agency_id = p_agency);

  select coalesce(sum(ri.total_amount),0) into v_loss
    from sales_return_items ri join sales_returns r on r.id = ri.return_id
   where r.return_date between p_from and p_to and r.status = 'ACTIVE' and ri.category in ('EXPIRED','SHORT_EXPIRY')
     and (p_agency is null or r.agency_id = p_agency);

  select coalesce(jsonb_object_agg(k, t), '{}'::jsonb), coalesce(sum(t),0) into v_exp, v_exp_total from (
    select kind as k, sum(amount) as t from agency_expenses
     where expense_date between p_from and p_to and status = 'APPROVED' and (p_agency is null or agency_id = p_agency)
     group by kind) x;

  select coalesce(jsonb_agg(jsonb_build_object('category', c, 'amount', t) order by t desc), '[]'::jsonb) into v_exp_cat from (
    select coalesce(category, case kind when 'SALARY' then 'Salaries' when 'WAGE' then 'Wages' else 'Uncategorised' end) as c, sum(amount) as t
      from agency_expenses
     where expense_date between p_from and p_to and status = 'APPROVED' and (p_agency is null or agency_id = p_agency)
     group by 1) y;

  select coalesce(jsonb_agg(jsonb_build_object('product_id', z.pid, 'name', z.name, 'qty', z.q, 'sales', z.s, 'cost', z.c, 'margin', z.s - z.c)
                           order by (z.s - z.c) desc), '[]'::jsonb) into v_prod from (
    select ii.inventory_id as pid, coalesce(p.name,'Item') as name, sum(ii.quantity) as q, sum(ii.total_amount) as s,
           sum(ii.quantity * coalesce(ii.cost_price, p.cost_price, 0)) as c
      from invoice_items ii join invoices i on i.id = ii.invoice_id left join products p on p.id = ii.inventory_id
     where i.date between p_from and p_to and coalesce(i.status,'ACTIVE') <> 'CANCELLED' and (p_agency is null or i.agency_id = p_agency)
     group by ii.inventory_id, p.name) z;

  return jsonb_build_object(
    'bills', v_bills,
    'sales', v_sales, 'returns', v_returns, 'net_sales', v_sales - v_returns,
    'cogs', v_cogs - v_ret_cost, 'gross_profit', (v_sales - v_returns) - (v_cogs - v_ret_cost),
    'free_issue_cost', v_free_cost, 'free_issue_value', v_free_value,
    'expiry_returns_value', v_loss,
    'expenses_by_kind', v_exp, 'expenses_by_category', v_exp_cat, 'expenses_total', v_exp_total,
    'net_profit', (v_sales - v_returns) - (v_cogs - v_ret_cost) - v_exp_total,
    'lines_missing_cost', v_missing, 'products', v_prod);
end $$;

notify pgrst, 'reload schema';
