-- step58: dispatched goods arrive as a GRN the agency must accept line by line; the edited invoice goes back to the company
alter table public.company_order_items add column if not exists qty_dispatched numeric;
alter table public.company_order_items add column if not exists qty_received numeric;
alter table public.company_order_items add column if not exists receive_reason text;
alter table public.company_orders add column if not exists received_at timestamptz;
alter table public.company_orders add column if not exists received_by uuid;
alter table public.company_orders add column if not exists receive_note text;
do $$ declare n text; begin
  select conname into n from pg_constraint where conrelid = 'public.company_orders'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%DISPATCHED%';
  if n is not null then execute format('alter table public.company_orders drop constraint %I', n); end if;
  update public.company_orders set status = 'RECEIVED' where status = 'DISPATCHED';
  alter table public.company_orders add constraint company_orders_status_chk check (status in ('PENDING','APPROVED','IN_TRANSIT','RECEIVED','REJECTED','CANCELLED'));
end $$;

-- goods leave the company warehouse and are on the way; the agency stock changes only when the agency accepts them
create or replace function public.dispatch_company_order(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare o public.company_orders; w uuid; it record; v_avail numeric;
begin
  if get_my_role()::text not in ('SUPER_ADMIN','ADMIN','SALES_ADMIN') then raise exception 'Only the company can dispatch'; end if;
  select * into o from public.company_orders where id = p_id for update;
  if o.id is null then raise exception 'Order not found'; end if;
  if get_my_role()::text <> 'SUPER_ADMIN' and o.company_id is distinct from get_my_company_id() then raise exception 'Not your company'; end if;
  if o.status <> 'APPROVED' then raise exception 'Approve the order first'; end if;
  select id into w from public.agencies where company_id = o.company_id and is_company_warehouse limit 1;
  if w is null then raise exception 'Create the company warehouse first (an agency with "Company warehouse" ticked)'; end if;
  for it in select * from public.company_order_items where order_id = p_id and coalesce(qty_approved, 0) > 0 loop
    select coalesce(qty_on_hand - qty_reserved, 0) into v_avail from public.agency_stock where agency_id = w and product_id = it.product_id;
    if coalesce(v_avail, 0) < it.qty_approved then raise exception 'Not enough company stock of % (have %, need %)', it.product_name, coalesce(v_avail, 0), it.qty_approved; end if;
  end loop;
  for it in select * from public.company_order_items where order_id = p_id and coalesce(qty_approved, 0) > 0 loop
    update public.agency_stock set qty_on_hand = qty_on_hand - it.qty_approved, updated_at = now() where agency_id = w and product_id = it.product_id;
    update public.company_order_items set qty_dispatched = qty_approved where id = it.id;
    insert into public.agency_stock_movements (company_id, agency_id, product_id, on_hand_change, movement_type, reference, note, created_by)
      values (o.company_id, w, it.product_id, -it.qty_approved, 'COMPANY_ORDER_OUT', o.order_no, 'Sent to agency', auth.uid());
  end loop;
  update public.company_orders set status = 'IN_TRANSIT', dispatched_at = now() where id = p_id;
end $$;

-- the agency accepts the goods: ticked lines are received (quantity may be lowered with a reason); unticked lines are cancelled
create or replace function public.receive_company_order(p_id uuid, p_items jsonb, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare o public.company_orders; w uuid; it record; x jsonb; v_qty numeric; v_reason text; v_role text := get_my_role()::text; v_back numeric;
begin
  select * into o from public.company_orders where id = p_id for update;
  if o.id is null then raise exception 'Order not found'; end if;
  if v_role not in ('SUPER_ADMIN','ADMIN','AGENCY_OWNER','AGENCY_CLERK') then raise exception 'Not allowed'; end if;
  if v_role in ('AGENCY_OWNER','AGENCY_CLERK') and o.agency_id is distinct from my_agency_id() then raise exception 'Not your agency'; end if;
  if v_role = 'ADMIN' and o.company_id is distinct from get_my_company_id() then raise exception 'Not your company'; end if;
  if o.status <> 'IN_TRANSIT' then raise exception 'There is nothing to accept on this order'; end if;
  select id into w from public.agencies where company_id = o.company_id and is_company_warehouse limit 1;
  for it in select * from public.company_order_items where order_id = p_id and coalesce(qty_dispatched, 0) > 0 loop
    select value into x from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) where (value->>'item_id')::uuid = it.id limit 1;
    v_qty := coalesce((x->>'qty')::numeric, 0);
    v_reason := nullif(trim(coalesce(x->>'reason', '')), '');
    if v_qty < 0 or v_qty > it.qty_dispatched then raise exception 'Wrong quantity for %', it.product_name; end if;
    if v_qty < it.qty_dispatched and v_reason is null then raise exception 'Enter the reason for %', it.product_name; end if;
    update public.company_order_items set qty_received = v_qty, receive_reason = v_reason where id = it.id;
    if v_qty > 0 then
      insert into public.agency_stock (company_id, agency_id, product_id, qty_on_hand) values (o.company_id, o.agency_id, it.product_id, v_qty)
        on conflict (agency_id, product_id) do update set qty_on_hand = public.agency_stock.qty_on_hand + excluded.qty_on_hand, updated_at = now();
      insert into public.agency_stock_movements (company_id, agency_id, product_id, on_hand_change, movement_type, reference, note, created_by)
        values (o.company_id, o.agency_id, it.product_id, v_qty, 'COMPANY_ORDER_IN', o.order_no, 'Goods received from the company', auth.uid());
    end if;
    v_back := it.qty_dispatched - v_qty;
    if v_back > 0 and w is not null then                       -- not received: back to the company warehouse
      insert into public.agency_stock (company_id, agency_id, product_id, qty_on_hand) values (o.company_id, w, it.product_id, v_back)
        on conflict (agency_id, product_id) do update set qty_on_hand = public.agency_stock.qty_on_hand + excluded.qty_on_hand, updated_at = now();
      insert into public.agency_stock_movements (company_id, agency_id, product_id, on_hand_change, movement_type, reference, note, created_by)
        values (o.company_id, w, it.product_id, v_back, 'COMPANY_ORDER_RETURN', o.order_no, v_reason, auth.uid());
    end if;
  end loop;
  update public.company_orders set status = 'RECEIVED', received_at = now(), received_by = auth.uid(), receive_note = nullif(trim(coalesce(p_note, '')), '') where id = p_id;
end $$;
revoke all on function public.dispatch_company_order(uuid) from public, anon;
revoke all on function public.receive_company_order(uuid, jsonb, text) from public, anon;
grant execute on function public.dispatch_company_order(uuid) to authenticated;
grant execute on function public.receive_company_order(uuid, jsonb, text) to authenticated;
notify pgrst, 'reload schema';
