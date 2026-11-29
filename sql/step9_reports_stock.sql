-- Step 9: reports, "bill without stock" switch (Admin / Super Admin decides per agency)

alter table public.agencies add column if not exists allow_out_of_stock boolean not null default false;

create or replace function public.set_allow_out_of_stock(p_agency_id uuid, p_on boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if public.get_my_role() not in ('SUPER_ADMIN','ADMIN') then raise exception 'Only an admin can change this'; end if;
  update public.agencies set allow_out_of_stock = p_on where id = p_agency_id
     and (public.get_my_role() = 'SUPER_ADMIN' or company_id = public.get_my_company_id());
end $$;
grant execute on function public.set_allow_out_of_stock(uuid, boolean) to authenticated;

-- booking reservation + billing now respect the switch (replaces the step 6 versions)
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

  if s.qty_on_hand - s.qty_reserved < new.quantity and not coalesce(ag.allow_out_of_stock, false) then
    select name into v_name from public.products where id = new.inventory_id;
    raise exception 'Insufficient stock for % (available %)', coalesce(v_name, 'product'), greatest(s.qty_on_hand - s.qty_reserved, 0);
  end if;

  update public.agency_stock set qty_reserved = qty_reserved + new.quantity, updated_at = now() where id = s.id;
  insert into public.agency_stock_movements (company_id, agency_id, product_id, reserved_change, movement_type, reference, created_by)
  values (ag.company_id, b.agency_id, new.inventory_id, new.quantity, 'RESERVE', b.booking_number, auth.uid());

  update public.bookings set stock_status = 'RESERVED' where id = b.id and stock_status is distinct from 'RESERVED';
  return new;
end $$;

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
        if s.billed > 0 then
          perform public._ensure_stock_row(p_agency_id, s.product_id);
          select * into st from public.agency_stock where agency_id = p_agency_id and product_id = s.product_id for update;
        else
          continue;
        end if;
      end if;
      v_new_hand := st.qty_on_hand - s.billed;
      v_new_res  := greatest(st.qty_reserved - s.booked, 0);
      if v_new_hand < 0 and not coalesce(ag.allow_out_of_stock, false) then raise exception 'Insufficient stock for % (on hand %)', coalesce(v_name,'product'), st.qty_on_hand; end if;
      if v_new_hand < v_new_res and not coalesce(ag.allow_out_of_stock, false) then raise exception 'Stock for % is reserved for other bookings', coalesce(v_name,'product'); end if;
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

-- ---------- sales / loss summary for a date range (respects the caller's RLS) ----------
create or replace function public.report_sales_summary(p_from date, p_to date, p_agency uuid default null)
returns jsonb language sql stable as $$
with inv as (
  select * from public.invoices
   where date between p_from and p_to and coalesce(status,'ACTIVE') <> 'CANCELLED'
     and (p_agency is null or agency_id = p_agency)),
items as (select ii.* from public.invoice_items ii join inv on inv.id = ii.invoice_id),
ret as (
  select r.return_kind, i.category, i.quantity, i.total_amount
    from public.sales_return_items i join public.sales_returns r on r.id = i.return_id
   where r.status = 'ACTIVE' and r.return_date between p_from and p_to and (p_agency is null or r.agency_id = p_agency)),
canc as (
  select * from public.invoices
   where date between p_from and p_to and status = 'CANCELLED' and (p_agency is null or agency_id = p_agency))
select jsonb_build_object(
  'bills',          (select count(*) from inv),
  'item_total',     (select coalesce(sum(total_amount),0) from inv),
  'item_discounts', (select coalesce(sum(discount),0) from items where coalesce(is_free,0) = 0),
  'bill_discounts', (select coalesce(sum(discount),0) from inv),
  'vat',            (select coalesce(sum(tax),0) from inv),
  'net_sales',      (select coalesce(sum(net_amount),0) from inv),
  'cash_sales',     (select coalesce(sum(net_amount),0) from inv where payment_method = 'CASH'),
  'credit_sales',   (select coalesce(sum(net_amount),0) from inv where payment_method <> 'CASH'),
  'free_qty',       (select coalesce(sum(quantity),0) from items where coalesce(is_free,0) = 1),
  'free_value',     (select coalesce(sum(quantity * price),0) from items where coalesce(is_free,0) = 1),
  'returns',        (select coalesce(jsonb_object_agg(category, jsonb_build_object('qty', q, 'value', v)), '{}'::jsonb)
                       from (select category, sum(quantity) q, sum(total_amount) v from ret group by category) x),
  'return_kinds',   (select coalesce(jsonb_object_agg(return_kind, v), '{}'::jsonb)
                       from (select return_kind, sum(total_amount) v from ret group by return_kind) x),
  'return_total',   (select coalesce(sum(total_amount),0) from ret),
  'cancelled_count',(select count(*) from canc),
  'cancelled_value',(select coalesce(sum(net_amount),0) from canc),
  'daily',          (select coalesce(jsonb_agg(jsonb_build_object('date', d, 'net', n, 'bills', c) order by d), '[]'::jsonb)
                       from (select date d, sum(net_amount) n, count(*) c from inv group by date) x)
);
$$;
grant execute on function public.report_sales_summary(date, date, uuid) to authenticated;

notify pgrst, 'reload schema';
