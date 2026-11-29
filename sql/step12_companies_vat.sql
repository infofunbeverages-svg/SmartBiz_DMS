-- Step 12: Companies (tenants) + VAT on/off per company + BMS-integration groundwork + product supplier tag
-- Safe to run more than once. Run AFTER step11.

-- 1) company profile + VAT switch (Super Admin / company Admin can change it)
alter table public.companies add column if not exists vat_enabled boolean not null default false;
alter table public.companies add column if not exists vat_rate numeric not null default 18;
alter table public.companies add column if not exists vat_reg_no text;
alter table public.companies add column if not exists address text;
alter table public.companies add column if not exists phone text;
alter table public.companies add column if not exists email text;
alter table public.companies add column if not exists status text default 'ACTIVE';

-- 2) a distributor can sell products of several principal companies: tag each product with its supplier/brand owner
alter table public.products add column if not exists supplier_name text;

-- 3) BMS integration groundwork: every synced record keeps where it came from + its id in the other system,
--    so a future sync can upsert without creating duplicates.
do $$
declare t text;
begin
  foreach t in array array['companies','agencies','products','shops','invoices'] loop
    if to_regclass('public.'||t) is not null then
      execute format('alter table public.%I add column if not exists source text default ''DMS''', t);
      execute format('alter table public.%I add column if not exists external_ref text', t);
      if t = 'companies' then
        execute 'create unique index if not exists uq_companies_external on public.companies (source, external_ref) where external_ref is not null';
      elsif exists (select 1 from information_schema.columns where table_schema='public' and table_name=t and column_name='company_id') then
        execute format('create unique index if not exists uq_%s_external on public.%I (company_id, source, external_ref) where external_ref is not null', t, t);
      end if;
    end if;
  end loop;
end $$;

-- 4) who may create / edit companies
drop policy if exists companies_super_all on public.companies;
create policy companies_super_all on public.companies for all to authenticated
  using (public.get_my_role()::text = 'SUPER_ADMIN')
  with check (public.get_my_role()::text = 'SUPER_ADMIN');

drop policy if exists companies_admin_update on public.companies;
create policy companies_admin_update on public.companies for update to authenticated
  using (public.get_my_role()::text = 'ADMIN' and id = public.get_my_company_id())
  with check (public.get_my_role()::text = 'ADMIN' and id = public.get_my_company_id());

-- 5) bill creation refuses VAT when the company has VAT off (same function as step 6 + one check)
create or replace function public.create_invoice(
  p_agency_id uuid, p_shop_id uuid, p_booking_id uuid, p_items jsonb,
  p_vat_applied boolean default false, p_vat_rate numeric default 18,
  p_payment_method text default 'CASH', p_discount numeric default 0, p_notes text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  ag public.agencies; sh public.shops; bk public.bookings;
  v_role text := public.get_my_role();
  v_my_agency uuid; v_vat_on boolean := false;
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

  -- VAT only when the agency's company has VAT switched on
  select coalesce(c.vat_enabled, false) into v_vat_on from public.companies c where c.id = ag.company_id;
  if coalesce(p_vat_applied,false) and not coalesce(v_vat_on,false) then
    raise exception 'VAT is not enabled for this company';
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

grant execute on function public.create_invoice(uuid, uuid, uuid, jsonb, boolean, numeric, text, numeric, text) to authenticated;
notify pgrst, 'reload schema';
