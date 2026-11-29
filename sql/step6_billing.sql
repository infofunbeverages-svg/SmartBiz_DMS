-- Step 6: Billing (invoices) + agency stock (reserve on booking, deduct on bill) + optional VAT
-- Run once in Supabase SQL Editor.

-- ---------- columns ----------
alter table public.agencies  add column if not exists track_stock boolean not null default false;
alter table public.bookings  add column if not exists invoice_id uuid;

alter table public.invoices add column if not exists agency_id uuid;
alter table public.invoices add column if not exists booking_id uuid;
alter table public.invoices add column if not exists status text default 'ACTIVE';
alter table public.invoices add column if not exists vat_applied boolean not null default false;
alter table public.invoices add column if not exists vat_rate numeric default 0;
alter table public.invoices add column if not exists notes text;
alter table public.invoices add column if not exists cancelled_at timestamptz;
alter table public.invoices add column if not exists cancel_reason text;

create sequence if not exists public.invoice_seq;

-- ---------- agency stock ----------
create table if not exists public.agency_stock (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  agency_id uuid not null references public.agencies(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  qty_on_hand numeric not null default 0,
  qty_reserved numeric not null default 0,
  updated_at timestamptz not null default now(),
  unique (agency_id, product_id)
);

create table if not exists public.agency_stock_movements (
  id uuid primary key default gen_random_uuid(),
  company_id uuid,
  agency_id uuid not null,
  product_id uuid not null,
  on_hand_change numeric not null default 0,
  reserved_change numeric not null default 0,
  movement_type text not null,      -- ADJUSTMENT, RESERVE, RELEASE, BILL, BILL_CANCEL
  reference text,
  note text,
  created_by uuid,
  created_at timestamptz not null default now()
);

alter table public.agency_stock enable row level security;
alter table public.agency_stock_movements enable row level security;

drop policy if exists agency_stock_select on public.agency_stock;
create policy agency_stock_select on public.agency_stock for select to authenticated using (
  public.get_my_role() = 'SUPER_ADMIN'
  or (company_id = public.get_my_company_id()
      and (public.get_my_role() not in ('AGENCY_OWNER','AGENCY_CLERK','SALES_REP')
           or agency_id = (select p.agency_id from public.profiles p where p.id = auth.uid())))
);

drop policy if exists agency_stock_mov_select on public.agency_stock_movements;
create policy agency_stock_mov_select on public.agency_stock_movements for select to authenticated using (
  public.get_my_role() = 'SUPER_ADMIN'
  or (company_id = public.get_my_company_id()
      and (public.get_my_role() not in ('AGENCY_OWNER','AGENCY_CLERK','SALES_REP')
           or agency_id = (select p.agency_id from public.profiles p where p.id = auth.uid())))
);

-- agency users must be able to read invoices of their agency
drop policy if exists invoices_select_agency on public.invoices;
create policy invoices_select_agency on public.invoices for select to authenticated using (
  public.get_my_role() = 'SUPER_ADMIN'
  or (company_id = public.get_my_company_id()
      and (public.get_my_role() not in ('AGENCY_OWNER','AGENCY_CLERK','SALES_REP')
           or agency_id = (select p.agency_id from public.profiles p where p.id = auth.uid())))
);

drop policy if exists invoice_items_select_agency on public.invoice_items;
create policy invoice_items_select_agency on public.invoice_items for select to authenticated using (
  exists (select 1 from public.invoices i where i.id = invoice_id)   -- invoices RLS decides
);

-- ---------- helper: make sure a stock row exists ----------
create or replace function public._ensure_stock_row(p_agency uuid, p_product uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_company uuid;
begin
  select company_id into v_company from public.agencies where id = p_agency;
  insert into public.agency_stock (company_id, agency_id, product_id)
  values (v_company, p_agency, p_product)
  on conflict (agency_id, product_id) do nothing;
end $$;

-- ---------- booking => reserve stock ----------
create or replace function public.trg_booking_item_reserve()
returns trigger language plpgsql security definer set search_path = public as $$
declare b public.bookings; ag public.agencies; s public.agency_stock; v_name text;
begin
  select * into b from public.bookings where id = new.booking_id;
  if not found then return new; end if;
  select * into ag from public.agencies where id = b.agency_id;
  if not found or not ag.track_stock then return new; end if;
  if b.stock_status in ('BILLED','RELEASED') then return new; end if;
  if new.inventory_id is null then return new; end if;

  perform public._ensure_stock_row(b.agency_id, new.inventory_id);
  select * into s from public.agency_stock where agency_id = b.agency_id and product_id = new.inventory_id for update;

  if s.qty_on_hand - s.qty_reserved < new.quantity then
    select name into v_name from public.products where id = new.inventory_id;
    raise exception 'Insufficient stock for % (available %)', coalesce(v_name, 'product'), greatest(s.qty_on_hand - s.qty_reserved, 0);
  end if;

  update public.agency_stock set qty_reserved = qty_reserved + new.quantity, updated_at = now() where id = s.id;
  insert into public.agency_stock_movements (company_id, agency_id, product_id, reserved_change, movement_type, reference, created_by)
  values (ag.company_id, b.agency_id, new.inventory_id, new.quantity, 'RESERVE', b.booking_number, auth.uid());

  update public.bookings set stock_status = 'RESERVED' where id = b.id and stock_status is distinct from 'RESERVED';
  return new;
end $$;

drop trigger if exists trg_booking_item_reserve on public.booking_items;
create trigger trg_booking_item_reserve after insert on public.booking_items
  for each row execute function public.trg_booking_item_reserve();

-- ---------- booking item removed / booking cancelled => release ----------
create or replace function public._release_item(p_agency uuid, p_product uuid, p_qty numeric, p_ref text)
returns void language plpgsql security definer set search_path = public as $$
declare v_company uuid;
begin
  select company_id into v_company from public.agencies where id = p_agency;
  update public.agency_stock set qty_reserved = greatest(qty_reserved - p_qty, 0), updated_at = now()
   where agency_id = p_agency and product_id = p_product;
  insert into public.agency_stock_movements (company_id, agency_id, product_id, reserved_change, movement_type, reference, created_by)
  values (v_company, p_agency, p_product, -p_qty, 'RELEASE', p_ref, auth.uid());
end $$;

create or replace function public.trg_booking_item_release()
returns trigger language plpgsql security definer set search_path = public as $$
declare b public.bookings;
begin
  select * into b from public.bookings where id = old.booking_id;
  if found and b.stock_status = 'RESERVED' and old.inventory_id is not null
     and exists (select 1 from public.agencies a where a.id = b.agency_id and a.track_stock) then
    perform public._release_item(b.agency_id, old.inventory_id, old.quantity, b.booking_number);
  end if;
  return old;
end $$;

drop trigger if exists trg_booking_item_release on public.booking_items;
create trigger trg_booking_item_release after delete on public.booking_items
  for each row execute function public.trg_booking_item_release();

create or replace function public.trg_booking_cancel_release()
returns trigger language plpgsql security definer set search_path = public as $$
declare it record;
begin
  if new.status = 'CANCELLED' and old.status is distinct from 'CANCELLED' and old.stock_status = 'RESERVED'
     and exists (select 1 from public.agencies a where a.id = new.agency_id and a.track_stock) then
    for it in select inventory_id, sum(quantity) as q from public.booking_items
               where booking_id = new.id and inventory_id is not null group by inventory_id loop
      perform public._release_item(new.agency_id, it.inventory_id, it.q, new.booking_number);
    end loop;
    new.stock_status := 'RELEASED';
  end if;
  return new;
end $$;

drop trigger if exists trg_booking_cancel_release on public.bookings;
create trigger trg_booking_cancel_release before update on public.bookings
  for each row execute function public.trg_booking_cancel_release();

-- ---------- create a bill ----------
-- p_items: [{"product_id": "...", "quantity": 5, "price": 120, "discount": 0, "is_free": false}, ...]
create or replace function public.create_invoice(
  p_agency_id uuid, p_shop_id uuid, p_booking_id uuid, p_items jsonb,
  p_vat_applied boolean default false, p_vat_rate numeric default 18,
  p_payment_method text default 'CASH', p_discount numeric default 0, p_notes text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  ag public.agencies; sh public.shops; bk public.bookings;
  v_role text := public.get_my_role();
  v_my_agency uuid;
  v_method text := upper(coalesce(p_payment_method, 'CASH'));
  v_release boolean := false;
  v_total numeric := 0; v_taxable numeric; v_tax numeric := 0; v_net numeric;
  v_inv uuid; v_no text; v_rep uuid := auth.uid();
  it record; s record; st public.agency_stock; v_name text; v_new_hand numeric; v_new_res numeric;
begin
  if v_role not in ('SUPER_ADMIN','ADMIN','AGENCY_OWNER','AGENCY_CLERK','SALES_REP','SALES_ADMIN','ACCOUNTANT') then
    raise exception 'You are not allowed to create bills';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'Add at least one item'; end if;
  if v_method not in ('CASH','CREDIT','CHEQUE') then raise exception 'Invalid payment method'; end if;

  select * into ag from public.agencies where id = p_agency_id for update;
  if not found then raise exception 'Agency not found'; end if;
  if v_role <> 'SUPER_ADMIN' and ag.company_id <> public.get_my_company_id() then raise exception 'Agency belongs to another company'; end if;
  if v_role in ('AGENCY_OWNER','AGENCY_CLERK','SALES_REP') then
    select agency_id into v_my_agency from public.profiles where id = auth.uid();
    if v_my_agency is distinct from p_agency_id then raise exception 'You can only bill for your own agency'; end if;
  end if;

  select * into sh from public.shops where id = p_shop_id for update;
  if not found or sh.agency_id is distinct from p_agency_id then raise exception 'Shop does not belong to this agency'; end if;

  if p_booking_id is not null then
    select * into bk from public.bookings where id = p_booking_id for update;
    if not found or bk.agency_id <> p_agency_id or bk.shop_id is distinct from p_shop_id then raise exception 'Booking does not match this agency / shop'; end if;
    if bk.invoice_id is not null or bk.stock_status = 'BILLED' then raise exception 'This booking is already billed'; end if;
    if bk.status = 'CANCELLED' then raise exception 'This booking was cancelled'; end if;
    v_release := (bk.stock_status = 'RESERVED');
    v_rep := coalesce(bk.sales_rep_id, auth.uid());
  end if;

  -- totals
  select coalesce(sum(case when coalesce(x.is_free,false) then 0
                           else greatest(round(x.quantity * x.price - coalesce(x.discount,0), 2), 0) end), 0)
    into v_total
    from jsonb_to_recordset(p_items) as x(product_id uuid, quantity numeric, price numeric, discount numeric, is_free boolean);

  v_taxable := v_total - least(coalesce(p_discount,0), v_total);
  if p_vat_applied then v_tax := round(v_taxable * coalesce(p_vat_rate,0) / 100, 2); end if;
  v_net := v_taxable + v_tax;

  if v_method <> 'CASH' and coalesce(sh.credit_limit,0) > 0 and coalesce(sh.outstanding,0) + v_net > sh.credit_limit then
    raise exception 'Credit limit exceeded (limit %, outstanding %, this bill %)', sh.credit_limit, coalesce(sh.outstanding,0), v_net;
  end if;

  -- stock: release the booking reservation, deduct what is actually billed
  if ag.track_stock then
    for s in
      select coalesce(b.product_id, k.inventory_id) as product_id,
             coalesce(b.billed, 0) as billed,
             case when v_release then coalesce(k.booked, 0) else 0 end as booked
        from (select product_id, sum(quantity) as billed
                from jsonb_to_recordset(p_items) as x(product_id uuid, quantity numeric) group by product_id) b
        full join (select inventory_id, sum(quantity) as booked from public.booking_items
                    where booking_id = p_booking_id and inventory_id is not null group by inventory_id) k
               on k.inventory_id = b.product_id
    loop
      select name into v_name from public.products where id = s.product_id;
      select * into st from public.agency_stock where agency_id = p_agency_id and product_id = s.product_id for update;
      if not found then
        if s.billed > 0 then raise exception 'No stock recorded for %', coalesce(v_name,'product'); end if;
        continue;
      end if;
      v_new_hand := st.qty_on_hand - s.billed;
      v_new_res  := greatest(st.qty_reserved - s.booked, 0);
      if v_new_hand < 0 then raise exception 'Insufficient stock for % (on hand %)', coalesce(v_name,'product'), st.qty_on_hand; end if;
      if v_new_hand < v_new_res then raise exception 'Stock for % is reserved for other bookings', coalesce(v_name,'product'); end if;
      update public.agency_stock set qty_on_hand = v_new_hand, qty_reserved = v_new_res, updated_at = now() where id = st.id;
      insert into public.agency_stock_movements (company_id, agency_id, product_id, on_hand_change, reserved_change, movement_type, reference, created_by)
      values (ag.company_id, p_agency_id, s.product_id, -s.billed, -(st.qty_reserved - v_new_res), 'BILL', null, auth.uid());
    end loop;
  end if;

  v_no := 'INV-' || to_char(now(), 'YYMM') || '-' || lpad(nextval('public.invoice_seq')::text, 5, '0');

  insert into public.invoices (invoice_no, customer_id, sales_rep_id, company_id, agency_id, booking_id, date,
      total_amount, discount, tax, net_amount, payment_method, payment_status, status, vat_applied, vat_rate, notes)
  values (v_no, p_shop_id, v_rep, ag.company_id, p_agency_id, p_booking_id, current_date,
      v_total, least(coalesce(p_discount,0), v_total), v_tax, v_net, v_method,
      case when v_method = 'CASH' then 'PAID' else 'UNPAID' end, 'ACTIVE', coalesce(p_vat_applied,false),
      case when p_vat_applied then p_vat_rate else 0 end, p_notes)
  returning id into v_inv;

  insert into public.invoice_items (invoice_id, inventory_id, quantity, price, discount, is_free, total_amount)
  select v_inv, x.product_id, x.quantity, x.price, coalesce(x.discount,0), case when coalesce(x.is_free,false) then 1 else 0 end,
         case when coalesce(x.is_free,false) then 0 else greatest(round(x.quantity * x.price - coalesce(x.discount,0), 2), 0) end
    from jsonb_to_recordset(p_items) as x(product_id uuid, quantity numeric, price numeric, discount numeric, is_free boolean);

  if v_method <> 'CASH' then
    update public.shops set outstanding = coalesce(outstanding,0) + v_net where id = p_shop_id;
  end if;

  if p_booking_id is not null then
    update public.bookings set invoice_id = v_inv, stock_status = 'BILLED' where id = p_booking_id;
  end if;
  return v_inv;
end $$;

-- ---------- cancel a bill (stock goes back) ----------
create or replace function public.cancel_invoice(p_invoice_id uuid, p_reason text default null)
returns void language plpgsql security definer set search_path = public as $$
declare inv public.invoices; ag public.agencies; r record; v_my uuid;
begin
  if public.get_my_role() not in ('SUPER_ADMIN','ADMIN','AGENCY_OWNER') then raise exception 'You are not allowed to cancel bills'; end if;
  select * into inv from public.invoices where id = p_invoice_id for update;
  if not found then raise exception 'Bill not found'; end if;
  if coalesce(inv.status,'ACTIVE') = 'CANCELLED' then return; end if;
  if public.get_my_role() <> 'SUPER_ADMIN' and inv.company_id <> public.get_my_company_id() then raise exception 'Bill belongs to another company'; end if;
  if public.get_my_role() = 'AGENCY_OWNER' then
    select agency_id into v_my from public.profiles where id = auth.uid();
    if v_my is distinct from inv.agency_id then raise exception 'Not your agency'; end if;
  end if;

  select * into ag from public.agencies where id = inv.agency_id;
  if found and ag.track_stock then
    for r in select inventory_id, sum(quantity) as q from public.invoice_items where invoice_id = inv.id and inventory_id is not null group by inventory_id loop
      perform public._ensure_stock_row(inv.agency_id, r.inventory_id);
      update public.agency_stock set qty_on_hand = qty_on_hand + r.q, updated_at = now()
       where agency_id = inv.agency_id and product_id = r.inventory_id;
      insert into public.agency_stock_movements (company_id, agency_id, product_id, on_hand_change, movement_type, reference, note, created_by)
      values (inv.company_id, inv.agency_id, r.inventory_id, r.q, 'BILL_CANCEL', inv.invoice_no, p_reason, auth.uid());
    end loop;
  end if;

  if inv.payment_method <> 'CASH' and inv.payment_status = 'UNPAID' then
    update public.shops set outstanding = greatest(coalesce(outstanding,0) - inv.net_amount, 0) where id = inv.customer_id;
  end if;

  update public.invoices set status = 'CANCELLED', cancelled_at = now(), cancel_reason = p_reason where id = inv.id;
end $$;

-- ---------- stock adjustment (opening stock / GRN / correction) ----------
create or replace function public.adjust_agency_stock(p_agency_id uuid, p_product_id uuid, p_new_on_hand numeric, p_reason text default null)
returns void language plpgsql security definer set search_path = public as $$
declare ag public.agencies; st public.agency_stock; v_my uuid; v_role text := public.get_my_role();
begin
  if v_role not in ('SUPER_ADMIN','ADMIN','AGENCY_OWNER','AGENCY_CLERK') then raise exception 'You are not allowed to adjust stock'; end if;
  if p_new_on_hand is null or p_new_on_hand < 0 then raise exception 'Quantity cannot be negative'; end if;
  select * into ag from public.agencies where id = p_agency_id;
  if not found then raise exception 'Agency not found'; end if;
  if v_role <> 'SUPER_ADMIN' and ag.company_id <> public.get_my_company_id() then raise exception 'Agency belongs to another company'; end if;
  if v_role in ('AGENCY_OWNER','AGENCY_CLERK') then
    select agency_id into v_my from public.profiles where id = auth.uid();
    if v_my is distinct from p_agency_id then raise exception 'Not your agency'; end if;
  end if;

  perform public._ensure_stock_row(p_agency_id, p_product_id);
  select * into st from public.agency_stock where agency_id = p_agency_id and product_id = p_product_id for update;
  if p_new_on_hand < st.qty_reserved then raise exception 'Cannot go below reserved quantity (%)', st.qty_reserved; end if;

  update public.agency_stock set qty_on_hand = p_new_on_hand, updated_at = now() where id = st.id;
  insert into public.agency_stock_movements (company_id, agency_id, product_id, on_hand_change, movement_type, note, created_by)
  values (ag.company_id, p_agency_id, p_product_id, p_new_on_hand - st.qty_on_hand, 'ADJUSTMENT', p_reason, auth.uid());
end $$;

-- ---------- switch stock tracking on/off per agency ----------
create or replace function public.set_track_stock(p_agency_id uuid, p_on boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if public.get_my_role() not in ('SUPER_ADMIN','ADMIN') then raise exception 'Only an admin can change this'; end if;
  update public.agencies set track_stock = p_on where id = p_agency_id
     and (public.get_my_role() = 'SUPER_ADMIN' or company_id = public.get_my_company_id());
end $$;

grant execute on function public.create_invoice(uuid, uuid, uuid, jsonb, boolean, numeric, text, numeric, text) to authenticated;
grant execute on function public.cancel_invoice(uuid, text) to authenticated;
grant execute on function public.adjust_agency_stock(uuid, uuid, numeric, text) to authenticated;
grant execute on function public.set_track_stock(uuid, boolean) to authenticated;

notify pgrst, 'reload schema';
