-- Step 31: GRN (goods received), delivery-lorry loading / unloading with lorry & cash balance, route management
-- Run after step30. Safe to re-run.

------------------------------------------------------------------ helpers
create or replace function public._can_write_stock_docs(p_agency uuid, p_company uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare r text := public.get_my_role()::text; my_ag uuid;
begin
  if r = 'SUPER_ADMIN' then return true; end if;
  if r = 'ADMIN' then return p_company = public.get_my_company_id(); end if;
  if r in ('AGENCY_OWNER','AGENCY_CLERK') then
    select agency_id into my_ag from public.profiles where id = auth.uid();
    return my_ag = p_agency;
  end if;
  return false;
end $$;

create or replace function public._can_read_stock_docs(p_agency uuid, p_company uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare r text := public.get_my_role()::text; my_ag uuid;
begin
  if r = 'SUPER_ADMIN' then return true; end if;
  if r in ('ADMIN','SALES_MANAGER','SALES_ADMIN','ACCOUNTANT','AREA_SALES_MANAGER','REGIONAL_MANAGER') then return p_company = public.get_my_company_id(); end if;
  if r in ('AGENCY_OWNER','AGENCY_CLERK') then
    select agency_id into my_ag from public.profiles where id = auth.uid();
    return my_ag = p_agency;
  end if;
  return false;
end $$;

------------------------------------------------------------------ ROUTES
alter table public.routes add column if not exists company_id uuid;
alter table public.routes add column if not exists agency_id uuid;
alter table public.routes add column if not exists sales_rep_id uuid;
alter table public.routes add column if not exists day_of_week text;
alter table public.routes add column if not exists is_active boolean not null default true;
alter table public.routes add column if not exists notes text;

update public.routes r set company_id = a.company_id from public.agencies a where r.agency_id = a.id and r.company_id is null;

create or replace function public._routes_fill() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.company_id is null and new.agency_id is not null then
    select company_id into new.company_id from public.agencies where id = new.agency_id;
  end if;
  if new.company_id is null then new.company_id := public.get_my_company_id(); end if;
  return new;
end $$;
drop trigger if exists trg_routes_fill on public.routes;
create trigger trg_routes_fill before insert or update on public.routes for each row execute function public._routes_fill();

drop policy if exists routes_manage on public.routes;
create policy routes_manage on public.routes for all to authenticated
  using (public.get_my_role()::text = 'SUPER_ADMIN'
         or (public.get_my_role()::text in ('ADMIN','AGENCY_OWNER') and company_id = public.get_my_company_id()))
  with check (public.get_my_role()::text = 'SUPER_ADMIN'
         or (public.get_my_role()::text in ('ADMIN','AGENCY_OWNER') and company_id = public.get_my_company_id()));

------------------------------------------------------------------ GRN
create table if not exists public.grns (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  agency_id uuid not null references public.agencies(id),
  grn_no text not null,
  grn_date date not null default current_date,
  supplier text,
  reference text,
  vehicle_no text,
  notes text,
  status text not null default 'RECEIVED' check (status in ('RECEIVED','CANCELLED')),
  total_cost numeric not null default 0,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  cancelled_at timestamptz,
  cancel_reason text
);
create unique index if not exists grns_no_key on public.grns (company_id, grn_no);
create table if not exists public.grn_items (
  id uuid primary key default gen_random_uuid(),
  grn_id uuid not null references public.grns(id) on delete cascade,
  product_id uuid not null references public.products(id),
  quantity numeric not null check (quantity >= 0),
  free_qty numeric not null default 0 check (free_qty >= 0),
  cost_price numeric not null default 0,
  batch_no text,
  expiry_date date
);
alter table public.grns enable row level security;
alter table public.grn_items enable row level security;
drop policy if exists grns_select on public.grns;
create policy grns_select on public.grns for select to authenticated using (public._can_read_stock_docs(agency_id, company_id));
drop policy if exists grn_items_select on public.grn_items;
create policy grn_items_select on public.grn_items for select to authenticated
  using (exists (select 1 from public.grns g where g.id = grn_id and public._can_read_stock_docs(g.agency_id, g.company_id)));

drop trigger if exists trg_grns_block on public.grns;
create trigger trg_grns_block before insert on public.grns for each row execute function public._block_if_expired();

create or replace function public.create_grn(
  p_agency uuid, p_date date, p_supplier text, p_reference text, p_vehicle text, p_notes text,
  p_items jsonb, p_update_cost boolean default false) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_co uuid; v_id uuid := gen_random_uuid(); v_no text; v_next int; it record; v_total numeric := 0;
begin
  select company_id into v_co from public.agencies where id = p_agency;
  if v_co is null then raise exception 'Agency not found'; end if;
  if not public._can_write_stock_docs(p_agency, v_co) then raise exception 'You cannot receive stock for this agency'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'Add at least one item'; end if;

  perform pg_advisory_xact_lock(hashtext('grn:' || v_co::text));
  select coalesce(max(substring(grn_no from '([0-9]+)$')::int), 0) + 1 into v_next from public.grns where company_id = v_co;
  v_no := 'GRN-' || lpad(v_next::text, 6, '0');

  insert into public.grns (id, company_id, agency_id, grn_no, grn_date, supplier, reference, vehicle_no, notes)
  values (v_id, v_co, p_agency, v_no, coalesce(p_date, current_date), nullif(btrim(p_supplier), ''), nullif(btrim(p_reference), ''),
          nullif(btrim(p_vehicle), ''), nullif(btrim(p_notes), ''));

  for it in select * from jsonb_to_recordset(p_items) as x(product_id uuid, quantity numeric, free_qty numeric, cost_price numeric, batch_no text, expiry_date date) loop
    if it.product_id is null then raise exception 'Choose a product on every line'; end if;
    if coalesce(it.quantity, 0) + coalesce(it.free_qty, 0) <= 0 then raise exception 'Quantity must be more than zero'; end if;
    insert into public.grn_items (grn_id, product_id, quantity, free_qty, cost_price, batch_no, expiry_date)
    values (v_id, it.product_id, coalesce(it.quantity, 0), coalesce(it.free_qty, 0), coalesce(it.cost_price, 0), nullif(btrim(it.batch_no), ''), it.expiry_date);
    v_total := v_total + coalesce(it.quantity, 0) * coalesce(it.cost_price, 0);

    insert into public.agency_stock (company_id, agency_id, product_id, qty_on_hand)
    values (v_co, p_agency, it.product_id, coalesce(it.quantity, 0) + coalesce(it.free_qty, 0))
    on conflict (agency_id, product_id) do update set qty_on_hand = public.agency_stock.qty_on_hand + excluded.qty_on_hand, updated_at = now();
    insert into public.agency_stock_movements (company_id, agency_id, product_id, on_hand_change, movement_type, reference, note, created_by)
    values (v_co, p_agency, it.product_id, coalesce(it.quantity, 0) + coalesce(it.free_qty, 0), 'GRN', v_no, nullif(btrim(p_supplier), ''), auth.uid());

    if p_update_cost and coalesce(it.cost_price, 0) > 0 and public.get_my_role()::text in ('SUPER_ADMIN','ADMIN') then
      update public.products set cost_price = it.cost_price where id = it.product_id;
    end if;
  end loop;
  update public.grns set total_cost = v_total where id = v_id;
  return v_id;
end $$;

create or replace function public.cancel_grn(p_id uuid, p_reason text default null) returns void
language plpgsql security definer set search_path = public as $$
declare g public.grns; it record; v_name text; v_avail numeric;
begin
  select * into g from public.grns where id = p_id;
  if not found then raise exception 'GRN not found'; end if;
  if not public._can_write_stock_docs(g.agency_id, g.company_id) then raise exception 'You cannot cancel this GRN'; end if;
  if g.status <> 'RECEIVED' then raise exception 'This GRN is already cancelled'; end if;
  for it in select product_id, quantity + free_qty as qty from public.grn_items where grn_id = p_id loop
    select coalesce(qty_on_hand - qty_reserved, 0) into v_avail from public.agency_stock where agency_id = g.agency_id and product_id = it.product_id;
    if coalesce(v_avail, 0) < it.qty then
      select name into v_name from public.products where id = it.product_id;
      raise exception 'Cannot cancel: only % of "%" is left in stock (GRN had %)', coalesce(v_avail, 0), v_name, it.qty;
    end if;
  end loop;
  for it in select product_id, quantity + free_qty as qty from public.grn_items where grn_id = p_id loop
    update public.agency_stock set qty_on_hand = qty_on_hand - it.qty, updated_at = now() where agency_id = g.agency_id and product_id = it.product_id;
    insert into public.agency_stock_movements (company_id, agency_id, product_id, on_hand_change, movement_type, reference, note, created_by)
    values (g.company_id, g.agency_id, it.product_id, -it.qty, 'GRN_CANCEL', g.grn_no, p_reason, auth.uid());
  end loop;
  update public.grns set status = 'CANCELLED', cancelled_at = now(), cancel_reason = nullif(btrim(p_reason), '') where id = p_id;
end $$;

------------------------------------------------------------------ DELIVERY LORRY LOADS
create table if not exists public.vehicle_loads (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  agency_id uuid not null references public.agencies(id),
  load_no text not null,
  load_date date not null default current_date,
  vehicle_id uuid,
  vehicle_plate text not null,
  driver_name text,
  helper_name text,
  status text not null default 'LOADED' check (status in ('LOADED','UNLOADED','CANCELLED')),
  notes text,
  loaded_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  unloaded_at timestamptz,
  unloaded_by uuid,
  counted_cash numeric,
  counted_cheque numeric,
  cheque_count int,
  unload_notes text
);
create unique index if not exists vehicle_loads_no_key on public.vehicle_loads (company_id, load_no);
create table if not exists public.vehicle_load_items (
  id uuid primary key default gen_random_uuid(),
  load_id uuid not null references public.vehicle_loads(id) on delete cascade,
  product_id uuid not null references public.products(id),
  qty_loaded numeric not null default 0 check (qty_loaded >= 0),
  qty_returned numeric not null default 0,
  qty_damaged numeric not null default 0,
  unique (load_id, product_id)
);
create table if not exists public.vehicle_load_invoices (
  load_id uuid not null references public.vehicle_loads(id) on delete cascade,
  invoice_id uuid not null references public.invoices(id),
  primary key (load_id, invoice_id),
  unique (invoice_id)
);
create table if not exists public.vehicle_load_payments (
  load_id uuid not null references public.vehicle_loads(id) on delete cascade,
  payment_id uuid not null references public.shop_payments(id),
  primary key (load_id, payment_id),
  unique (payment_id)
);
alter table public.vehicle_loads enable row level security;
alter table public.vehicle_load_items enable row level security;
alter table public.vehicle_load_invoices enable row level security;
alter table public.vehicle_load_payments enable row level security;
drop policy if exists vehicle_loads_select on public.vehicle_loads;
create policy vehicle_loads_select on public.vehicle_loads for select to authenticated using (public._can_read_stock_docs(agency_id, company_id));
drop policy if exists vehicle_load_items_select on public.vehicle_load_items;
create policy vehicle_load_items_select on public.vehicle_load_items for select to authenticated
  using (exists (select 1 from public.vehicle_loads l where l.id = load_id and public._can_read_stock_docs(l.agency_id, l.company_id)));
drop trigger if exists trg_vehicle_loads_block on public.vehicle_loads;
create trigger trg_vehicle_loads_block before insert on public.vehicle_loads for each row execute function public._block_if_expired();

create or replace function public.create_vehicle_load(
  p_agency uuid, p_vehicle uuid, p_plate text, p_driver text, p_helper text, p_date date, p_notes text, p_items jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_co uuid; v_id uuid := gen_random_uuid(); v_next int; v_plate text := nullif(btrim(p_plate), '');
begin
  select company_id into v_co from public.agencies where id = p_agency;
  if v_co is null then raise exception 'Agency not found'; end if;
  if not public._can_write_stock_docs(p_agency, v_co) then raise exception 'You cannot create a load for this agency'; end if;
  if v_plate is null then raise exception 'Enter the vehicle number'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'Add at least one item to load'; end if;
  perform pg_advisory_xact_lock(hashtext('load:' || v_co::text));
  select coalesce(max(substring(load_no from '([0-9]+)$')::int), 0) + 1 into v_next from public.vehicle_loads where company_id = v_co;
  insert into public.vehicle_loads (id, company_id, agency_id, load_no, load_date, vehicle_id, vehicle_plate, driver_name, helper_name, notes)
  values (v_id, v_co, p_agency, 'LD-' || lpad(v_next::text, 6, '0'), coalesce(p_date, current_date), p_vehicle, v_plate,
          nullif(btrim(p_driver), ''), nullif(btrim(p_helper), ''), nullif(btrim(p_notes), ''));
  insert into public.vehicle_load_items (load_id, product_id, qty_loaded)
  select v_id, x.product_id, sum(x.quantity) from jsonb_to_recordset(p_items) as x(product_id uuid, quantity numeric)
   where x.product_id is not null and coalesce(x.quantity, 0) > 0 group by x.product_id;
  if not exists (select 1 from public.vehicle_load_items where load_id = v_id) then raise exception 'Enter a quantity for at least one item'; end if;
  return v_id;
end $$;

create or replace function public.set_vehicle_load_items(p_load uuid, p_items jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare l public.vehicle_loads;
begin
  select * into l from public.vehicle_loads where id = p_load;
  if not found then raise exception 'Load not found'; end if;
  if not public._can_write_stock_docs(l.agency_id, l.company_id) then raise exception 'Not allowed'; end if;
  if l.status <> 'LOADED' then raise exception 'Only a load that is not yet unloaded can be changed'; end if;
  delete from public.vehicle_load_items where load_id = p_load;
  insert into public.vehicle_load_items (load_id, product_id, qty_loaded)
  select p_load, x.product_id, sum(x.quantity) from jsonb_to_recordset(p_items) as x(product_id uuid, quantity numeric)
   where x.product_id is not null and coalesce(x.quantity, 0) > 0 group by x.product_id;
  if not exists (select 1 from public.vehicle_load_items where load_id = p_load) then raise exception 'Enter a quantity for at least one item'; end if;
end $$;

-- bills / receipts of that day that are not on another load yet (for the "delivered on this lorry" tick list)
create or replace function public.load_candidates(p_load uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare l public.vehicle_loads;
begin
  select * into l from public.vehicle_loads where id = p_load;
  if not found then raise exception 'Load not found'; end if;
  if not public._can_read_stock_docs(l.agency_id, l.company_id) then raise exception 'Not allowed'; end if;
  return jsonb_build_object(
    'invoices', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'invoice_no', i.invoice_no, 'shop', s.name, 'net_amount', i.net_amount,
                'payment_method', i.payment_method, 'selected', (li.load_id = p_load)) order by i.invoice_no)
        from public.invoices i left join public.shops s on s.id = i.customer_id
        left join public.vehicle_load_invoices li on li.invoice_id = i.id
       where i.agency_id = l.agency_id and i.date between l.load_date and l.load_date + 1 and coalesce(i.status, 'ACTIVE') <> 'CANCELLED'
         and (li.load_id is null or li.load_id = p_load)), '[]'::jsonb),
    'payments', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'receipt_no', p.receipt_no, 'shop', s.name, 'amount', p.amount,
                'method', p.method, 'selected', (lp.load_id = p_load)) order by p.receipt_no)
        from public.shop_payments p left join public.shops s on s.id = p.shop_id
        left join public.vehicle_load_payments lp on lp.payment_id = p.id
       where p.agency_id = l.agency_id and p.payment_date between l.load_date and l.load_date + 1 and p.status in ('PENDING','CLEARED')
         and (lp.load_id is null or lp.load_id = p_load)), '[]'::jsonb));
end $$;

create or replace function public.tag_load_documents(p_load uuid, p_invoices uuid[], p_payments uuid[]) returns void
language plpgsql security definer set search_path = public as $$
declare l public.vehicle_loads;
begin
  select * into l from public.vehicle_loads where id = p_load;
  if not found then raise exception 'Load not found'; end if;
  if not public._can_write_stock_docs(l.agency_id, l.company_id) then raise exception 'Not allowed'; end if;
  if l.status <> 'LOADED' then raise exception 'Reopen the load before changing its bills'; end if;
  delete from public.vehicle_load_invoices where load_id = p_load;
  delete from public.vehicle_load_payments where load_id = p_load;
  begin
    insert into public.vehicle_load_invoices (load_id, invoice_id)
    select p_load, i.id from public.invoices i where i.id = any(coalesce(p_invoices, '{}')) and i.agency_id = l.agency_id;
    insert into public.vehicle_load_payments (load_id, payment_id)
    select p_load, p.id from public.shop_payments p where p.id = any(coalesce(p_payments, '{}')) and p.agency_id = l.agency_id;
  exception when unique_violation then
    raise exception 'One of the selected bills or receipts is already on another lorry load';
  end;
end $$;

create or replace function public.vehicle_load_report(p_load uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare l public.vehicle_loads; v_items jsonb; v_sales jsonb; v_coll jsonb; v_ag text;
        v_cash_exp numeric; v_chq_exp numeric;
begin
  select * into l from public.vehicle_loads where id = p_load;
  if not found then raise exception 'Load not found'; end if;
  if not public._can_read_stock_docs(l.agency_id, l.company_id) then raise exception 'Not allowed'; end if;
  select name into v_ag from public.agencies where id = l.agency_id;

  with sold as (
    select ii.inventory_id as product_id, sum(ii.quantity) as qty
      from public.vehicle_load_invoices li
      join public.invoices i on i.id = li.invoice_id and coalesce(i.status, 'ACTIVE') <> 'CANCELLED'
      join public.invoice_items ii on ii.invoice_id = i.id
     where li.load_id = p_load group by ii.inventory_id)
  select coalesce(jsonb_agg(jsonb_build_object('product_id', b.pid, 'name', p.name, 'loaded', b.loaded, 'sold', b.sold,
           'returned', b.returned, 'damaged', b.damaged, 'expected_balance', b.loaded - b.sold,
           'variance', (b.returned + b.damaged) - (b.loaded - b.sold)) order by p.name), '[]'::jsonb) into v_items
    from (select coalesce(it.product_id, s.product_id) as pid, coalesce(it.qty_loaded, 0) as loaded, coalesce(s.qty, 0) as sold,
                 coalesce(it.qty_returned, 0) as returned, coalesce(it.qty_damaged, 0) as damaged
            from (select * from public.vehicle_load_items where load_id = p_load) it
            full join sold s on s.product_id = it.product_id) b
    left join public.products p on p.id = b.pid;

  select jsonb_build_object('bills', count(*), 'total', coalesce(sum(i.net_amount), 0),
         'cash',   coalesce(sum(i.net_amount) filter (where upper(coalesce(i.payment_method, '')) = 'CASH'), 0),
         'cheque', coalesce(sum(i.net_amount) filter (where upper(coalesce(i.payment_method, '')) = 'CHEQUE'), 0),
         'credit', coalesce(sum(i.net_amount) filter (where upper(coalesce(i.payment_method, 'CREDIT')) not in ('CASH','CHEQUE')), 0)) into v_sales
    from public.vehicle_load_invoices li join public.invoices i on i.id = li.invoice_id
   where li.load_id = p_load and coalesce(i.status, 'ACTIVE') <> 'CANCELLED';

  select jsonb_build_object('receipts', count(*),
         'cash',   coalesce(sum(sp.amount) filter (where sp.method = 'CASH'), 0),
         'cheque', coalesce(sum(sp.amount) filter (where sp.method = 'CHEQUE'), 0),
         'bank',   coalesce(sum(sp.amount) filter (where sp.method = 'BANK_TRANSFER'), 0)) into v_coll
    from public.vehicle_load_payments lp join public.shop_payments sp on sp.id = lp.payment_id
   where lp.load_id = p_load and sp.status in ('PENDING','CLEARED');

  v_cash_exp := (v_sales->>'cash')::numeric + (v_coll->>'cash')::numeric;
  v_chq_exp  := (v_sales->>'cheque')::numeric + (v_coll->>'cheque')::numeric;
  return jsonb_build_object(
    'load', to_jsonb(l) || jsonb_build_object('agency_name', v_ag),
    'items', v_items, 'sales', v_sales, 'collections', v_coll,
    'expected', jsonb_build_object('cash', v_cash_exp, 'cheque', v_chq_exp),
    'counted',  jsonb_build_object('cash', l.counted_cash, 'cheque', l.counted_cheque, 'cheque_count', l.cheque_count),
    'variance', jsonb_build_object('cash', case when l.status = 'UNLOADED' then coalesce(l.counted_cash, 0) - v_cash_exp end,
                                   'cheque', case when l.status = 'UNLOADED' then coalesce(l.counted_cheque, 0) - v_chq_exp end));
end $$;

create or replace function public.complete_unload(p_load uuid, p_returns jsonb, p_cash numeric, p_cheque numeric, p_cheque_count int, p_notes text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare l public.vehicle_loads;
begin
  select * into l from public.vehicle_loads where id = p_load;
  if not found then raise exception 'Load not found'; end if;
  if not public._can_write_stock_docs(l.agency_id, l.company_id) then raise exception 'Not allowed'; end if;
  if l.status <> 'LOADED' then raise exception 'This load is already unloaded'; end if;
  update public.vehicle_load_items it set qty_returned = greatest(coalesce(x.returned, 0), 0), qty_damaged = greatest(coalesce(x.damaged, 0), 0)
    from jsonb_to_recordset(coalesce(p_returns, '[]'::jsonb)) as x(product_id uuid, returned numeric, damaged numeric)
   where it.load_id = p_load and it.product_id = x.product_id;
  update public.vehicle_loads set status = 'UNLOADED', unloaded_at = now(), unloaded_by = auth.uid(),
         counted_cash = coalesce(p_cash, 0), counted_cheque = coalesce(p_cheque, 0), cheque_count = p_cheque_count,
         unload_notes = nullif(btrim(p_notes), '') where id = p_load;
  return public.vehicle_load_report(p_load);
end $$;

create or replace function public.reopen_vehicle_load(p_load uuid) returns void
language plpgsql security definer set search_path = public as $$
declare l public.vehicle_loads;
begin
  select * into l from public.vehicle_loads where id = p_load;
  if not found then raise exception 'Load not found'; end if;
  if public.get_my_role()::text not in ('SUPER_ADMIN','ADMIN') or not public._can_write_stock_docs(l.agency_id, l.company_id) then raise exception 'Only an Admin can reopen a load'; end if;
  update public.vehicle_loads set status = 'LOADED', unloaded_at = null, unloaded_by = null where id = p_load;
end $$;

create or replace function public.cancel_vehicle_load(p_load uuid) returns void
language plpgsql security definer set search_path = public as $$
declare l public.vehicle_loads;
begin
  select * into l from public.vehicle_loads where id = p_load;
  if not found then raise exception 'Load not found'; end if;
  if not public._can_write_stock_docs(l.agency_id, l.company_id) then raise exception 'Not allowed'; end if;
  if l.status <> 'LOADED' then raise exception 'Only a load that is not yet unloaded can be cancelled'; end if;
  delete from public.vehicle_load_invoices where load_id = p_load;
  delete from public.vehicle_load_payments where load_id = p_load;
  update public.vehicle_loads set status = 'CANCELLED' where id = p_load;
end $$;

grant execute on function public.create_grn(uuid, date, text, text, text, text, jsonb, boolean) to authenticated;
grant execute on function public.cancel_grn(uuid, text) to authenticated;
grant execute on function public.create_vehicle_load(uuid, uuid, text, text, text, date, text, jsonb) to authenticated;
grant execute on function public.set_vehicle_load_items(uuid, jsonb) to authenticated;
grant execute on function public.load_candidates(uuid) to authenticated;
grant execute on function public.tag_load_documents(uuid, uuid[], uuid[]) to authenticated;
grant execute on function public.vehicle_load_report(uuid) to authenticated;
grant execute on function public.complete_unload(uuid, jsonb, numeric, numeric, int, text) to authenticated;
grant execute on function public.reopen_vehicle_load(uuid) to authenticated;
grant execute on function public.cancel_vehicle_load(uuid) to authenticated;
notify pgrst, 'reload schema';
