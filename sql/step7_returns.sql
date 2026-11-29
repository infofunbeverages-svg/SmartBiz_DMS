-- Step 7: Market / goods returns (linked to a bill or not), return categories, stock restore, reports

alter table public.agencies add column if not exists return_deduction_pct numeric not null default 0;
alter table public.invoices add column if not exists returned_amount numeric not null default 0;
create sequence if not exists public.return_seq;

create table if not exists public.sales_returns (
  id uuid primary key default gen_random_uuid(),
  return_no text unique,
  company_id uuid not null,
  agency_id uuid not null references public.agencies(id),
  shop_id uuid not null references public.shops(id),
  invoice_id uuid references public.invoices(id),          -- null = market return (no bill)
  return_kind text not null default 'MARKET_RETURN',        -- BILL_RETURN / MARKET_RETURN
  return_date date not null default current_date,
  deduction_pct numeric not null default 0,
  total_amount numeric not null default 0,
  notes text,
  status text not null default 'ACTIVE',                    -- ACTIVE / CANCELLED
  created_by uuid,
  created_at timestamptz not null default now(),
  cancelled_at timestamptz
);

create table if not exists public.sales_return_items (
  id uuid primary key default gen_random_uuid(),
  return_id uuid not null references public.sales_returns(id) on delete cascade,
  product_id uuid not null references public.products(id),
  quantity numeric not null check (quantity > 0),
  unit_price numeric not null default 0,                    -- price on the bill (or product price)
  return_price numeric not null default 0,                  -- price credited per unit (after % / edit)
  category text not null default 'GOODS',                   -- GOODS / SHORT_EXPIRY / EXPIRED
  reason text,
  total_amount numeric not null default 0
);

create index if not exists sales_returns_agency_date on public.sales_returns (agency_id, return_date);
create index if not exists sales_return_items_return on public.sales_return_items (return_id);

alter table public.sales_returns enable row level security;
alter table public.sales_return_items enable row level security;

drop policy if exists sales_returns_select on public.sales_returns;
create policy sales_returns_select on public.sales_returns for select to authenticated using (
  public.get_my_role() = 'SUPER_ADMIN'
  or (company_id = public.get_my_company_id()
      and (public.get_my_role() not in ('AGENCY_OWNER','AGENCY_CLERK','SALES_REP')
           or agency_id = (select p.agency_id from public.profiles p where p.id = auth.uid())))
);
drop policy if exists sales_return_items_select on public.sales_return_items;
create policy sales_return_items_select on public.sales_return_items for select to authenticated using (
  exists (select 1 from public.sales_returns r where r.id = return_id)   -- parent RLS decides
);

-- ---------- create a return ----------
-- p_items: [{"product_id":"..","quantity":2,"return_price":90,"category":"GOODS|SHORT_EXPIRY|EXPIRED","reason":"..."}]
create or replace function public.create_sales_return(
  p_agency_id uuid, p_shop_id uuid, p_invoice_id uuid, p_items jsonb,
  p_deduction_pct numeric default 0, p_notes text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  ag public.agencies; sh public.shops; inv public.invoices;
  v_role text := public.get_my_role(); v_my uuid; v_id uuid; v_no text; v_total numeric := 0;
  it record; v_billed numeric; v_returned numeric; v_unit numeric; v_name text;
begin
  if v_role not in ('SUPER_ADMIN','ADMIN','AGENCY_OWNER','AGENCY_CLERK','SALES_REP','SALES_ADMIN','ACCOUNTANT') then
    raise exception 'You are not allowed to record returns';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'Add at least one item'; end if;

  select * into ag from public.agencies where id = p_agency_id for update;
  if not found then raise exception 'Agency not found'; end if;
  if v_role <> 'SUPER_ADMIN' and ag.company_id <> public.get_my_company_id() then raise exception 'Agency belongs to another company'; end if;
  if v_role in ('AGENCY_OWNER','AGENCY_CLERK','SALES_REP') then
    select agency_id into v_my from public.profiles where id = auth.uid();
    if v_my is distinct from p_agency_id then raise exception 'You can only record returns for your own agency'; end if;
  end if;

  select * into sh from public.shops where id = p_shop_id for update;
  if not found or sh.agency_id is distinct from p_agency_id then raise exception 'Shop does not belong to this agency'; end if;

  if p_invoice_id is not null then
    select * into inv from public.invoices where id = p_invoice_id for update;
    if not found or inv.agency_id is distinct from p_agency_id or inv.customer_id is distinct from p_shop_id then
      raise exception 'Bill does not match this agency / shop';
    end if;
    if coalesce(inv.status,'ACTIVE') = 'CANCELLED' then raise exception 'This bill is cancelled'; end if;
  end if;

  v_no := 'RT-' || to_char(now(), 'YYMM') || '-' || lpad(nextval('public.return_seq')::text, 5, '0');
  insert into public.sales_returns (return_no, company_id, agency_id, shop_id, invoice_id, return_kind, deduction_pct, notes, created_by)
  values (v_no, ag.company_id, p_agency_id, p_shop_id, p_invoice_id,
          case when p_invoice_id is null then 'MARKET_RETURN' else 'BILL_RETURN' end,
          coalesce(p_deduction_pct,0), p_notes, auth.uid())
  returning id into v_id;

  for it in select * from jsonb_to_recordset(p_items)
              as x(product_id uuid, quantity numeric, return_price numeric, category text, reason text) loop
    if it.quantity is null or it.quantity <= 0 then raise exception 'Quantity must be greater than zero'; end if;
    if it.return_price is null or it.return_price < 0 then raise exception 'Return price cannot be negative'; end if;
    if upper(coalesce(it.category,'GOODS')) not in ('GOODS','SHORT_EXPIRY','EXPIRED') then raise exception 'Invalid return category'; end if;
    select name into v_name from public.products where id = it.product_id;

    if p_invoice_id is not null then
      select coalesce(sum(quantity),0),
             coalesce(sum(total_amount) / nullif(sum(quantity),0), 0)
        into v_billed, v_unit
        from public.invoice_items where invoice_id = p_invoice_id and inventory_id = it.product_id and coalesce(is_free,0) = 0;
      if v_billed = 0 then
        select coalesce(sum(quantity),0) into v_billed from public.invoice_items where invoice_id = p_invoice_id and inventory_id = it.product_id;
        v_unit := 0;
      end if;
      select coalesce(sum(i.quantity),0) into v_returned
        from public.sales_return_items i join public.sales_returns r on r.id = i.return_id
       where r.invoice_id = p_invoice_id and r.status = 'ACTIVE' and i.product_id = it.product_id and r.id <> v_id;
      if v_billed = 0 then raise exception '% is not on this bill', coalesce(v_name,'Product'); end if;
      if v_returned + it.quantity > v_billed then
        raise exception 'Cannot return % of % — only % left on this bill', it.quantity, coalesce(v_name,'product'), v_billed - v_returned;
      end if;
      if it.return_price > v_unit + 0.005 then
        raise exception 'Return price for % cannot be more than the bill price (%)', coalesce(v_name,'product'), round(v_unit,2);
      end if;
    else
      select coalesce(price,0) into v_unit from public.products where id = it.product_id;
    end if;

    insert into public.sales_return_items (return_id, product_id, quantity, unit_price, return_price, category, reason, total_amount)
    values (v_id, it.product_id, it.quantity, round(v_unit,2), it.return_price, upper(coalesce(it.category,'GOODS')), it.reason,
            round(it.quantity * it.return_price, 2));
    v_total := v_total + round(it.quantity * it.return_price, 2);

    -- only resaleable goods go back to stock; short-expiry / expired are counted but kept out of stock
    if upper(coalesce(it.category,'GOODS')) = 'GOODS' and ag.track_stock then
      perform public._ensure_stock_row(p_agency_id, it.product_id);
      update public.agency_stock set qty_on_hand = qty_on_hand + it.quantity, updated_at = now()
       where agency_id = p_agency_id and product_id = it.product_id;
      insert into public.agency_stock_movements (company_id, agency_id, product_id, on_hand_change, movement_type, reference, created_by)
      values (ag.company_id, p_agency_id, it.product_id, it.quantity, 'RETURN', v_no, auth.uid());
    end if;
  end loop;

  update public.sales_returns set total_amount = v_total where id = v_id;
  update public.shops set outstanding = coalesce(outstanding,0) - v_total where id = p_shop_id;   -- credit note
  if p_invoice_id is not null then
    update public.invoices set returned_amount = coalesce(returned_amount,0) + v_total where id = p_invoice_id;
  end if;
  return v_id;
end $$;

-- ---------- cancel a return ----------
create or replace function public.cancel_sales_return(p_return_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare r public.sales_returns; ag public.agencies; i record; st public.agency_stock; v_my uuid;
begin
  if public.get_my_role() not in ('SUPER_ADMIN','ADMIN','AGENCY_OWNER') then raise exception 'You are not allowed to cancel returns'; end if;
  select * into r from public.sales_returns where id = p_return_id for update;
  if not found then raise exception 'Return not found'; end if;
  if r.status = 'CANCELLED' then return; end if;
  if public.get_my_role() <> 'SUPER_ADMIN' and r.company_id <> public.get_my_company_id() then raise exception 'Return belongs to another company'; end if;
  if public.get_my_role() = 'AGENCY_OWNER' then
    select agency_id into v_my from public.profiles where id = auth.uid();
    if v_my is distinct from r.agency_id then raise exception 'Not your agency'; end if;
  end if;
  select * into ag from public.agencies where id = r.agency_id;

  if ag.track_stock then
    for i in select product_id, sum(quantity) as q from public.sales_return_items where return_id = r.id and category = 'GOODS' group by product_id loop
      select * into st from public.agency_stock where agency_id = r.agency_id and product_id = i.product_id for update;
      if found then
        if st.qty_on_hand - i.q < st.qty_reserved then raise exception 'Stock has already been used — cannot cancel this return'; end if;
        update public.agency_stock set qty_on_hand = qty_on_hand - i.q, updated_at = now() where id = st.id;
        insert into public.agency_stock_movements (company_id, agency_id, product_id, on_hand_change, movement_type, reference, created_by)
        values (r.company_id, r.agency_id, i.product_id, -i.q, 'RETURN_CANCEL', r.return_no, auth.uid());
      end if;
    end loop;
  end if;

  update public.shops set outstanding = coalesce(outstanding,0) + r.total_amount where id = r.shop_id;
  if r.invoice_id is not null then
    update public.invoices set returned_amount = greatest(coalesce(returned_amount,0) - r.total_amount, 0) where id = r.invoice_id;
  end if;
  update public.sales_returns set status = 'CANCELLED', cancelled_at = now() where id = r.id;
end $$;

-- ---------- default deduction % per agency ----------
create or replace function public.set_return_deduction(p_agency_id uuid, p_pct numeric)
returns void language plpgsql security definer set search_path = public as $$
begin
  if public.get_my_role() not in ('SUPER_ADMIN','ADMIN') then raise exception 'Only an admin can change this'; end if;
  if p_pct < 0 or p_pct > 100 then raise exception 'Percentage must be between 0 and 100'; end if;
  update public.agencies set return_deduction_pct = p_pct where id = p_agency_id
     and (public.get_my_role() = 'SUPER_ADMIN' or company_id = public.get_my_company_id());
end $$;

grant execute on function public.create_sales_return(uuid, uuid, uuid, jsonb, numeric, text) to authenticated;
grant execute on function public.cancel_sales_return(uuid) to authenticated;
grant execute on function public.set_return_deduction(uuid, numeric) to authenticated;

notify pgrst, 'reload schema';
