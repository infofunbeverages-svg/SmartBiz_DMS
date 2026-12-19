-- step53: rep type, loading sheet from bookings, and moving items that are not on the lorry to a later date
alter table public.profiles add column if not exists rep_type text not null default 'BOOKING';
do $$ begin
  alter table public.profiles add constraint profiles_rep_type_chk check (rep_type in ('BOOKING','ON_DELIVERY'));
exception when duplicate_object then null; end $$;
alter table public.bookings add column if not exists delivery_date date;
alter table public.bookings add column if not exists deferred_from uuid;
alter table public.bookings add column if not exists pending_reason text;

-- what the open bookings of a day need, against what is loaded on the lorries of that day
create or replace function public.loading_sheet(p_agency uuid, p_date date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_co uuid;
begin
  select company_id into v_co from public.agencies where id = p_agency;
  if v_co is null then raise exception 'Agency not found'; end if;
  if not public._can_read_stock_docs(p_agency, v_co) then raise exception 'Not allowed'; end if;
  return jsonb_build_object(
    'bookings', (select count(*) from public.bookings b where b.agency_id = p_agency and b.invoice_id is null and b.status <> 'CANCELLED'
                   and b.approval_status in ('NOT_REQUIRED','APPROVED') and coalesce(b.delivery_date, b.booking_date::date) = p_date),
    'lorries', (select count(*) from public.vehicle_loads where agency_id = p_agency and load_date = p_date and status = 'LOADED'),
    'rows', coalesce((select jsonb_agg(q.x order by q.x->>'name') from (
      select jsonb_build_object(
        'product_id', bi.inventory_id, 'name', max(bi.product_name), 'code', max(bi.product_code),
        'need', sum(case when not coalesce(bi.is_free, false) then bi.quantity else 0 end),
        'free', sum(case when coalesce(bi.is_free, false) and coalesce(bi.free_reason, '') <> 'SAMPLE' then bi.quantity else 0 end),
        'sample', sum(case when coalesce(bi.is_free, false) and bi.free_reason = 'SAMPLE' then bi.quantity else 0 end),
        'loaded', coalesce((select sum(i.qty_loaded) from public.vehicle_load_items i join public.vehicle_loads l on l.id = i.load_id
                             where l.agency_id = p_agency and l.load_date = p_date and l.status = 'LOADED' and i.product_id = bi.inventory_id), 0)) as x
        from public.booking_items bi join public.bookings b on b.id = bi.booking_id
       where b.agency_id = p_agency and b.invoice_id is null and b.status <> 'CANCELLED'
         and b.approval_status in ('NOT_REQUIRED','APPROVED') and coalesce(b.delivery_date, b.booking_date::date) = p_date
       group by bi.inventory_id) q), '[]'::jsonb));
end $$;

-- items that are not on the lorry move to new bookings for a later date (oldest booking is served first)
create or replace function public.defer_shortages(p_agency uuid, p_date date, p_to date, p_reason text default null) returns integer
language plpgsql security definer set search_path = public as $$
declare v_co uuid; v_prod uuid; v_load numeric; r record; d record; v_take numeric; v_new uuid; v_old uuid; v_n integer := 0; v_seq integer := 0;
begin
  select company_id into v_co from public.agencies where id = p_agency;
  if v_co is null then raise exception 'Agency not found'; end if;
  if not public._can_write_stock_docs(p_agency, v_co) then raise exception 'Not allowed'; end if;
  if p_to is null or p_to <= p_date then raise exception 'Pick a later delivery date'; end if;
  if not exists (select 1 from public.vehicle_loads where agency_id = p_agency and load_date = p_date and status = 'LOADED') then
    raise exception 'Create the lorry load for this date first';
  end if;

  create temp table _defer (booking_id uuid, item_id uuid, product_id uuid, take numeric, short numeric) on commit drop;
  for v_prod in select distinct bi.inventory_id from public.booking_items bi join public.bookings b on b.id = bi.booking_id
                 where b.agency_id = p_agency and b.invoice_id is null and b.status <> 'CANCELLED'
                   and b.approval_status in ('NOT_REQUIRED','APPROVED') and coalesce(b.delivery_date, b.booking_date::date) = p_date loop
    select coalesce(sum(i.qty_loaded), 0) into v_load from public.vehicle_load_items i join public.vehicle_loads l on l.id = i.load_id
     where l.agency_id = p_agency and l.load_date = p_date and l.status = 'LOADED' and i.product_id = v_prod;
    for r in select bi.id as item_id, bi.booking_id, bi.quantity from public.booking_items bi join public.bookings b on b.id = bi.booking_id
              where bi.inventory_id = v_prod and b.agency_id = p_agency and b.invoice_id is null and b.status <> 'CANCELLED'
                and b.approval_status in ('NOT_REQUIRED','APPROVED') and coalesce(b.delivery_date, b.booking_date::date) = p_date
              order by b.created_at, bi.id loop
      v_take := least(r.quantity, v_load);
      v_load := v_load - v_take;
      if r.quantity - v_take > 0 then insert into _defer values (r.booking_id, r.item_id, v_prod, v_take, r.quantity - v_take); end if;
    end loop;
  end loop;

  for v_old in select distinct booking_id from _defer loop
    v_seq := v_seq + 1;
    v_new := gen_random_uuid();
    insert into public.bookings (id, booking_number, order_kind, special_reason, approval_status, agency_id, sales_rep_id, shop_id, booking_date, delivery_date,
                                 gps_latitude, gps_longitude, subtotal, discount, total_amount, notes, status, deferred_from, pending_reason)
    select v_new, b.booking_number || '-P' || v_seq, b.order_kind, b.special_reason, b.approval_status, b.agency_id, b.sales_rep_id, b.shop_id, p_to, p_to,
           b.gps_latitude, b.gps_longitude, 0, 0, 0, b.notes, 'PENDING', b.id, nullif(trim(coalesce(p_reason, '')), '')
      from public.bookings b where b.id = v_old;
    for d in select x.*, bi.product_name, bi.product_code, bi.unit_price, bi.is_free, bi.free_reason, bi.inventory_id
               from _defer x join public.booking_items bi on bi.id = x.item_id where x.booking_id = v_old loop
      delete from public.booking_items where id = d.item_id;                       -- releases the old reservation
      if d.take > 0 then
        insert into public.booking_items (booking_id, inventory_id, product_name, product_code, quantity, unit_price, discount, total_amount, is_free, free_reason)
        values (v_old, d.inventory_id, d.product_name, d.product_code, d.take, d.unit_price, 0, d.take * d.unit_price, d.is_free, d.free_reason);
      end if;
      insert into public.booking_items (booking_id, inventory_id, product_name, product_code, quantity, unit_price, discount, total_amount, is_free, free_reason)
      values (v_new, d.inventory_id, d.product_name, d.product_code, d.short, d.unit_price, 0, d.short * d.unit_price, d.is_free, d.free_reason);
      v_n := v_n + 1;
    end loop;
    update public.bookings set subtotal = (select coalesce(sum(total_amount), 0) from public.booking_items where booking_id = v_old),
                               total_amount = (select coalesce(sum(total_amount), 0) from public.booking_items where booking_id = v_old) where id = v_old;
    update public.bookings set subtotal = (select coalesce(sum(total_amount), 0) from public.booking_items where booking_id = v_new),
                               total_amount = (select coalesce(sum(total_amount), 0) from public.booking_items where booking_id = v_new) where id = v_new;
    if not exists (select 1 from public.booking_items where booking_id = v_old) then
      update public.bookings set status = 'CANCELLED', cancel_reason = 'Moved to ' || p_to::text || ' (not on the lorry)', cancelled_at = now() where id = v_old;
    end if;
  end loop;
  return v_n;
end $$;
revoke all on function public.loading_sheet(uuid, date) from public, anon;
revoke all on function public.defer_shortages(uuid, date, date, text) from public, anon;
grant execute on function public.loading_sheet(uuid, date) to authenticated;
grant execute on function public.defer_shortages(uuid, date, date, text) to authenticated;
notify pgrst, 'reload schema';
