-- step35: OFFLINE sync support for the SFA app.
-- Every record the phone creates offline carries a client_key. Sending it twice (bad signal, retry) never creates a duplicate.
-- Orders are also priced on the SERVER (a normal order always uses the real product price).

alter table public.bookings       add column if not exists client_key text;
alter table public.sfa_visits     add column if not exists client_key text;
alter table public.shop_payments  add column if not exists client_key text;
alter table public.shop_reminders add column if not exists client_key text;
alter table public.duty_logs      add column if not exists client_key text;
alter table public.sfa_tours      add column if not exists client_key text;
alter table public.shops          add column if not exists client_key text;
create unique index if not exists bookings_client_key_uq       on public.bookings(client_key);
create unique index if not exists sfa_visits_client_key_uq     on public.sfa_visits(client_key);
create unique index if not exists shop_payments_client_key_uq  on public.shop_payments(client_key);
create unique index if not exists shop_reminders_client_key_uq on public.shop_reminders(client_key);
create unique index if not exists duty_logs_client_key_uq      on public.duty_logs(client_key);
create unique index if not exists sfa_tours_client_key_uq      on public.sfa_tours(client_key);
create unique index if not exists shops_client_key_uq          on public.shops(client_key);

-- ---------------------------------------------------------------------
-- order (normal / special) in ONE call: booking + items + productive visit
-- SECURITY INVOKER: the same row-level rules as before apply
-- ---------------------------------------------------------------------
create or replace function public.create_booking_k(
  p_client_key text, p_shop uuid, p_special boolean, p_reason text, p_notes text,
  p_lat double precision, p_lng double precision, p_items jsonb, p_at timestamptz default now())
returns uuid language plpgsql as $$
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
  select company_id into v_company from public.profiles where id = v_uid;
  if coalesce(p_special, false) and nullif(trim(coalesce(p_reason, '')), '') is null then raise exception 'A special order needs a reason'; end if;

  insert into public.bookings (booking_number, order_kind, special_reason, agency_id, sales_rep_id, shop_id, booking_date,
                               gps_latitude, gps_longitude, subtotal, discount, total_amount, notes, status, client_key)
  values ('BK-' || (extract(epoch from clock_timestamp()) * 1000)::bigint, case when p_special then 'SPECIAL' else null end,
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
    values (v_id, v_pid, v_name, v_code, v_qty, v_price, 0, v_qty * v_price, v_free, case when v_free then 'FREE_ISSUE' else null end);
    v_sub := v_sub + v_qty * v_price; n := n + 1;
  end loop;
  update public.bookings set subtotal = v_sub, total_amount = v_sub where id = v_id;

  if not exists (select 1 from public.sfa_visits where sales_rep_id = v_uid and shop_id = p_shop and visit_date = v_date and status = 'PRODUCTIVE') then
    insert into public.sfa_visits (company_id, sales_rep_id, agency_id, route_id, shop_id, visit_date, visit_time, status, lat, lng)
    values (v_company, v_uid, v_agency, v_route, p_shop, v_date, coalesce(p_at, now()), 'PRODUCTIVE', p_lat, p_lng);
  end if;
  return v_id;
end $$;

-- ---------------------------------------------------------------------
-- lost call / visit
-- ---------------------------------------------------------------------
create or replace function public.log_visit_k(
  p_client_key text, p_shop uuid, p_status text, p_reason text, p_notes text,
  p_lat double precision, p_lng double precision, p_distance int, p_at timestamptz default now())
returns void language plpgsql as $$
declare v_uid uuid := auth.uid(); v_agency uuid; v_route uuid; v_company uuid;
begin
  if exists (select 1 from public.sfa_visits where client_key = p_client_key) then return; end if;
  select agency_id, route_id into v_agency, v_route from public.shops where id = p_shop;
  select company_id into v_company from public.profiles where id = v_uid;
  insert into public.sfa_visits (company_id, sales_rep_id, agency_id, route_id, shop_id, visit_date, visit_time, status, lost_reason, notes, lat, lng, distance_m, client_key)
  values (v_company, v_uid, v_agency, v_route, p_shop, (coalesce(p_at, now()) at time zone 'Asia/Colombo')::date, coalesce(p_at, now()),
          p_status, p_reason, nullif(trim(coalesce(p_notes, '')), ''), p_lat, p_lng, p_distance, p_client_key);
end $$;

-- ---------------------------------------------------------------------
-- collection (wraps record_shop_payment, adds the client key)
-- ---------------------------------------------------------------------
create or replace function public.record_shop_payment_k(
  p_client_key text, p_shop uuid, p_amount numeric, p_method text,
  p_cheque_no text default null, p_bank text default null, p_cheque_date date default null,
  p_reference text default null, p_notes text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  select id into v_id from public.shop_payments where client_key = p_client_key;
  if v_id is not null then return v_id; end if;
  v_id := public.record_shop_payment(p_shop, p_amount, p_method, p_cheque_no, p_bank, p_cheque_date, p_reference, p_notes, null);
  update public.shop_payments set client_key = p_client_key where id = v_id;
  return v_id;
end $$;

-- ---------------------------------------------------------------------
-- sales tour start / end (the end finds the tour by the START op's key, so it works offline too)
-- ---------------------------------------------------------------------
create or replace function public.start_tour_k(p_client_key text, p_route uuid, p_lat double precision, p_lng double precision, p_at timestamptz default now())
returns uuid language plpgsql as $$
declare v_id uuid; v_uid uuid := auth.uid(); v_company uuid; v_agency uuid;
begin
  select id into v_id from public.sfa_tours where client_key = p_client_key;
  if v_id is not null then return v_id; end if;
  select company_id, agency_id into v_company, v_agency from public.profiles where id = v_uid;
  insert into public.sfa_tours (company_id, agency_id, sales_rep_id, route_id, tour_date, started_at, start_lat, start_lng, client_key)
  values (v_company, v_agency, v_uid, p_route, (coalesce(p_at, now()) at time zone 'Asia/Colombo')::date, coalesce(p_at, now()), p_lat, p_lng, p_client_key)
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.end_tour_k(p_start_key text, p_lat double precision, p_lng double precision, p_at timestamptz default now())
returns void language plpgsql as $$
begin
  update public.sfa_tours set ended_at = coalesce(p_at, now()), end_lat = p_lat, end_lng = p_lng, status = 'ENDED'
   where client_key = p_start_key and sales_rep_id = auth.uid() and status = 'ACTIVE';
end $$;

grant execute on function public.create_booking_k(text, uuid, boolean, text, text, double precision, double precision, jsonb, timestamptz) to authenticated;
grant execute on function public.log_visit_k(text, uuid, text, text, text, double precision, double precision, int, timestamptz) to authenticated;
grant execute on function public.record_shop_payment_k(text, uuid, numeric, text, text, text, date, text, text) to authenticated;
grant execute on function public.start_tour_k(text, uuid, double precision, double precision, timestamptz) to authenticated;
grant execute on function public.end_tour_k(text, double precision, double precision, timestamptz) to authenticated;
notify pgrst, 'reload schema';
