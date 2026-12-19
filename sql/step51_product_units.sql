-- step51: product units (kg / box size), categories for the app, free issue vs sample
alter table public.products add column if not exists category text;
alter table public.products add column if not exists uom text not null default 'PCS';
alter table public.products add column if not exists box_qty numeric;
do $$ begin
  alter table public.products add constraint products_uom_chk check (uom in ('PCS','KG','G','NOS','BAG','BOX','L','ML'));
exception when duplicate_object then null; end $$;

create or replace function public.create_booking_k(
  p_client_key text, p_shop uuid, p_special boolean, p_reason text, p_notes text,
  p_lat double precision, p_lng double precision, p_items jsonb, p_at timestamptz default now())
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id uuid; v_agency uuid; v_company uuid; v_route uuid; v_uid uuid := auth.uid();
  it jsonb; v_pid uuid; v_qty numeric; v_price numeric; v_free boolean; v_name text; v_code text;
  v_sub numeric := 0; v_date date := (coalesce(p_at, now()) at time zone 'Asia/Colombo')::date; n int := 0;
begin
  if p_client_key is null or length(p_client_key) < 8 then raise exception 'Missing client key'; end if;
  select id into v_id from public.bookings where client_key = p_client_key;
  if v_id is not null then return v_id; end if;                          -- already received

  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'The order has no items'; end if;
  select agency_id, route_id into v_agency, v_route from public.shops where id = p_shop;
  if v_agency is null then raise exception 'Shop not found'; end if;
  -- runs with full access, so check here that the shop belongs to this user's agency
  if get_my_role() not in ('SUPER_ADMIN','ADMIN') and v_agency is distinct from my_agency_id() and not (v_agency = any (coalesce(get_my_agency_ids(), '{}'))) then
    raise exception 'This shop is not in your agency';
  end if;
  select company_id into v_company from public.profiles where id = v_uid;
  if coalesce(p_special, false) and nullif(trim(coalesce(p_reason, '')), '') is null then raise exception 'A special order needs a reason'; end if;

  insert into public.bookings (booking_number, order_kind, special_reason, agency_id, sales_rep_id, shop_id, booking_date,
                               gps_latitude, gps_longitude, subtotal, discount, total_amount, notes, status, client_key)
  values ('BK-' || (extract(epoch from clock_timestamp()) * 1000)::bigint, case when coalesce(p_special, false) then 'SPECIAL' else 'NORMAL' end,
          case when p_special then p_reason else null end, v_agency, v_uid, p_shop, v_date,
          p_lat, p_lng, 0, 0, 0, nullif(trim(coalesce(p_notes, '')), ''), 'PENDING', p_client_key)
  returning id into v_id;

  for it in select * from jsonb_array_elements(p_items) loop
    v_pid := (it->>'product_id')::uuid; v_qty := (it->>'quantity')::numeric;
    if v_qty is null or v_qty <= 0 then raise exception 'Invalid quantity'; end if;
    select name, code, price into v_name, v_code, v_price from public.products where id = v_pid;
    if v_name is null then raise exception 'Product not found'; end if;
    v_free := coalesce(p_special, false) and coalesce((it->>'is_free')::boolean, false);
    if coalesce(p_special, false) and not v_free then v_price := coalesce((it->>'price')::numeric, v_price); end if;   -- only special orders may change the price
    if v_free then v_price := 0; end if;
    insert into public.booking_items (booking_id, inventory_id, product_name, product_code, quantity, unit_price, discount, total_amount, is_free, free_reason)
    values (v_id, v_pid, v_name, v_code, v_qty, v_price, 0, v_qty * v_price, v_free, case when v_free then case when it->>'free_kind' = 'SAMPLE' then 'SAMPLE' else 'FREE_ISSUE' end else null end);
    v_sub := v_sub + v_qty * v_price; n := n + 1;
  end loop;
  update public.bookings set subtotal = v_sub, total_amount = v_sub where id = v_id;

  if not exists (select 1 from public.sfa_visits where sales_rep_id = v_uid and shop_id = p_shop and visit_date = v_date and status = 'PRODUCTIVE') then
    insert into public.sfa_visits (company_id, sales_rep_id, agency_id, route_id, shop_id, visit_date, visit_time, status, lat, lng)
    values (v_company, v_uid, v_agency, v_route, p_shop, v_date, coalesce(p_at, now()), 'PRODUCTIVE', p_lat, p_lng);
  end if;
  return v_id;
end $$;
revoke all on function public.create_booking_k(text, uuid, boolean, text, text, double precision, double precision, jsonb, timestamptz) from public, anon;
grant execute on function public.create_booking_k(text, uuid, boolean, text, text, double precision, double precision, jsonb, timestamptz) to authenticated;
notify pgrst, 'reload schema';
