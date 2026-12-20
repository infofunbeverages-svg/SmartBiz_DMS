-- step57: company stock (the main company's own warehouse) and Agency -> Company orders
alter table public.companies add column if not exists has_inventory boolean not null default false;   -- the main company keeps its own stock

create sequence if not exists public.company_order_seq;
create table if not exists public.company_orders (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  agency_id uuid not null references public.agencies(id),
  order_no text not null unique,
  status text not null default 'PENDING' check (status in ('PENDING','APPROVED','DISPATCHED','REJECTED','CANCELLED')),
  notes text,
  reject_reason text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  decided_by uuid, decided_at timestamptz, dispatched_at timestamptz
);
create table if not exists public.company_order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.company_orders(id) on delete cascade,
  product_id uuid not null references public.products(id),
  product_name text,
  qty_requested numeric not null check (qty_requested > 0),
  qty_approved numeric
);
alter table public.company_orders enable row level security;
alter table public.company_order_items enable row level security;
drop policy if exists company_orders_read on public.company_orders;
create policy company_orders_read on public.company_orders for select to authenticated using (
  get_my_role() = 'SUPER_ADMIN'
  or (get_my_role() in ('ADMIN','SALES_ADMIN','SALES_MANAGER','AREA_SALES_MANAGER','REGIONAL_MANAGER') and company_id = get_my_company_id())
  or (get_my_role() in ('AGENCY_OWNER','AGENCY_CLERK') and agency_id = my_agency_id()));
drop policy if exists company_order_items_read on public.company_order_items;
create policy company_order_items_read on public.company_order_items for select to authenticated using (
  exists (select 1 from public.company_orders o where o.id = order_id));

create or replace function public.create_company_order(p_agency uuid, p_items jsonb, p_notes text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare ag public.agencies; v_id uuid := gen_random_uuid(); it jsonb; v_role text := get_my_role()::text; v_name text;
begin
  select * into ag from public.agencies where id = p_agency;
  if ag.id is null then raise exception 'Agency not found'; end if;
  if v_role not in ('SUPER_ADMIN','ADMIN','SALES_ADMIN','AGENCY_OWNER','AGENCY_CLERK') then raise exception 'Not allowed'; end if;
  if v_role in ('AGENCY_OWNER','AGENCY_CLERK') and ag.id is distinct from my_agency_id() then raise exception 'Not your agency'; end if;
  if v_role in ('ADMIN','SALES_ADMIN') and ag.company_id is distinct from get_my_company_id() then raise exception 'Not your company'; end if;
  if not coalesce((select has_inventory from public.companies where id = ag.company_id), false) then raise exception 'The company does not keep stock, so orders to the company are turned off'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'Add at least one product'; end if;
  insert into public.company_orders (id, company_id, agency_id, order_no, notes)
  values (v_id, ag.company_id, ag.id, 'CO-' || lpad(nextval('public.company_order_seq')::text, 5, '0'), nullif(trim(coalesce(p_notes, '')), ''));
  for it in select * from jsonb_array_elements(p_items) loop
    select name into v_name from public.products where id = (it->>'product_id')::uuid;
    if v_name is null then raise exception 'Unknown product'; end if;
    insert into public.company_order_items (order_id, product_id, product_name, qty_requested)
    values (v_id, (it->>'product_id')::uuid, v_name, (it->>'qty')::numeric);
  end loop;
  return v_id;
end $$;

-- the company approves (it may lower the quantities) or rejects with a reason
create or replace function public.decide_company_order(p_id uuid, p_approve boolean, p_items jsonb default null, p_reason text default null) returns void
language plpgsql security definer set search_path = public as $$
declare o public.company_orders; it jsonb;
begin
  if get_my_role()::text not in ('SUPER_ADMIN','ADMIN','SALES_ADMIN') then raise exception 'Only the company can decide this'; end if;
  select * into o from public.company_orders where id = p_id for update;
  if o.id is null then raise exception 'Order not found'; end if;
  if get_my_role()::text <> 'SUPER_ADMIN' and o.company_id is distinct from get_my_company_id() then raise exception 'Not your company'; end if;
  if o.status <> 'PENDING' then raise exception 'This order is already %', lower(o.status); end if;
  if not p_approve then
    if coalesce(trim(p_reason), '') = '' then raise exception 'Enter the reason'; end if;
    update public.company_orders set status = 'REJECTED', reject_reason = trim(p_reason), decided_by = auth.uid(), decided_at = now() where id = p_id;
    return;
  end if;
  update public.company_order_items set qty_approved = qty_requested where order_id = p_id;
  for it in select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
    update public.company_order_items set qty_approved = greatest(least((it->>'qty')::numeric, qty_requested), 0) where id = (it->>'item_id')::uuid and order_id = p_id;
  end loop;
  update public.company_orders set status = 'APPROVED', decided_by = auth.uid(), decided_at = now() where id = p_id;
end $$;

-- goods leave the company warehouse and arrive in the agency stock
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
    insert into public.agency_stock (company_id, agency_id, product_id, qty_on_hand) values (o.company_id, o.agency_id, it.product_id, it.qty_approved)
      on conflict (agency_id, product_id) do update set qty_on_hand = public.agency_stock.qty_on_hand + excluded.qty_on_hand, updated_at = now();
    insert into public.agency_stock_movements (company_id, agency_id, product_id, on_hand_change, movement_type, reference, note, created_by)
      values (o.company_id, w, it.product_id, -it.qty_approved, 'COMPANY_ORDER_OUT', o.order_no, 'Sent to agency', auth.uid()),
             (o.company_id, o.agency_id, it.product_id, it.qty_approved, 'COMPANY_ORDER_IN', o.order_no, 'From the company', auth.uid());
  end loop;
  update public.company_orders set status = 'DISPATCHED', dispatched_at = now() where id = p_id;
end $$;
revoke all on function public.create_company_order(uuid, jsonb, text) from public, anon;
revoke all on function public.decide_company_order(uuid, boolean, jsonb, text) from public, anon;
revoke all on function public.dispatch_company_order(uuid) from public, anon;
grant execute on function public.create_company_order(uuid, jsonb, text) to authenticated;
grant execute on function public.decide_company_order(uuid, boolean, jsonb, text) to authenticated;
grant execute on function public.dispatch_company_order(uuid) to authenticated;
notify pgrst, 'reload schema';
