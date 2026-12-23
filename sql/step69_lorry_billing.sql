-- step69: on-delivery rep bills straight from the lorry
create table if not exists public.lorry_bills (client_key text primary key, invoice_id uuid not null);
alter table public.lorry_bills enable row level security;

create or replace function public._on_delivery_agency() returns uuid language sql stable security definer set search_path = public as $$
  select agency_id from profiles where id = auth.uid() and role::text = 'SALES_REP' and rep_type = 'ON_DELIVERY' $$;

create or replace function public.lorry_loads() returns table(id uuid, load_no text, vehicle_plate text, load_date date)
language sql stable security definer set search_path = public as $$
  select id, load_no, vehicle_plate, load_date from vehicle_loads where agency_id = _on_delivery_agency() and status = 'LOADED' order by load_date desc $$;

create or replace function public.lorry_stock(p_load uuid) returns table(product_id uuid, name text, price numeric, qty numeric)
language sql stable security definer set search_path = public as $$
  select p.id, p.name::text, p.price::numeric, i.qty_loaded - coalesce((select sum(ii.quantity) from vehicle_load_invoices li
      join invoices v on v.id = li.invoice_id and coalesce(v.status::text, '') <> 'CANCELLED' join invoice_items ii on ii.invoice_id = v.id
      where li.load_id = p_load and ii.inventory_id = p.id), 0)
  from vehicle_loads l join vehicle_load_items i on i.load_id = l.id join products p on p.id = i.product_id
  where l.id = p_load and l.agency_id = _on_delivery_agency() and l.status = 'LOADED' order by p.name $$;

-- p_items: [{product_id, qty, free}] ; prices come from the database
create or replace function public.lorry_bill(p_load uuid, p_shop uuid, p_items jsonb, p_method text, p_key text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare ag uuid := _on_delivery_agency(); v_inv uuid; v_items jsonb; bad text;
begin
  if ag is null then raise exception 'Only an On-delivery rep can bill from the lorry'; end if;
  perform 1 from vehicle_loads where id = p_load and agency_id = ag and status = 'LOADED' for update;
  if not found then raise exception 'This lorry load is not open'; end if;
  select invoice_id into v_inv from lorry_bills where client_key = p_key;
  if v_inv is null then
    if exists (select 1 from jsonb_to_recordset(p_items) x(qty numeric) where coalesce(x.qty, 0) <= 0) then raise exception 'Invalid quantity'; end if;
    select coalesce(s.name, 'Item') into bad from (select product_id, sum(qty) q from jsonb_to_recordset(p_items) x(product_id uuid, qty numeric) group by 1) w
      left join lorry_stock(p_load) s on s.product_id = w.product_id where w.q > coalesce(s.qty, 0) limit 1;
    if found then raise exception 'Not enough on the lorry: %', bad; end if;
    select jsonb_agg(jsonb_build_object('product_id', x.product_id, 'quantity', x.qty, 'price', p.price, 'discount', 0, 'is_free', coalesce(x.free, false)))
      into v_items from jsonb_to_recordset(p_items) x(product_id uuid, qty numeric, free boolean) join products p on p.id = x.product_id;
    v_inv := create_invoice(ag, p_shop, null, v_items, false, 18, p_method, 0, null);
    insert into vehicle_load_invoices (load_id, invoice_id) values (p_load, v_inv);
    insert into lorry_bills values (p_key, v_inv);
  end if;
  return (select jsonb_build_object('invoice_no', v.invoice_no, 'net', v.net_amount, 'method', v.payment_method, 'shop', s.name, 'agency', a.name,
      'items', (select jsonb_agg(jsonb_build_object('name', p.name, 'qty', ii.quantity, 'amount', ii.total_amount, 'free', ii.is_free))
        from invoice_items ii join products p on p.id = ii.inventory_id where ii.invoice_id = v.id))
    from invoices v join agencies a on a.id = v.agency_id join shops s on s.id = p_shop where v.id = v_inv);
end $$;
revoke all on function public.lorry_loads(), public.lorry_stock(uuid), public.lorry_bill(uuid, uuid, jsonb, text, text) from public, anon;
grant execute on function public.lorry_loads(), public.lorry_stock(uuid), public.lorry_bill(uuid, uuid, jsonb, text, text) to authenticated;
notify pgrst, 'reload schema';
