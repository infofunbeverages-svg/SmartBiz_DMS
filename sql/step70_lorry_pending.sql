-- step70: items not on the lorry become a pending order with a delivery date (run after step69)
do $$
declare s text;
begin
  if to_regprocedure('public.lorry_bill(uuid,uuid,jsonb,text,text)') is not null then
    s := pg_get_functiondef('public.lorry_bill(uuid,uuid,jsonb,text,text)'::regprocedure);
    s := replace(s, 'p_key text)', 'p_key text, p_booking uuid DEFAULT NULL::uuid)');
    s := replace(s, 'create_invoice(ag, p_shop, null,', 'create_invoice(ag, p_shop, p_booking,');
    drop function public.lorry_bill(uuid, uuid, jsonb, text, text);
    execute s;
  end if;
end $$;

create or replace function public.lorry_pending(p_shop uuid, p_items jsonb, p_date date, p_key text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v uuid; free boolean := exists (select 1 from jsonb_array_elements(p_items) i where (i->>'is_free')::boolean);
begin
  if _on_delivery_agency() is null then raise exception 'Only an On-delivery rep can do this'; end if;
  if p_date is null or p_date < (now() at time zone 'Asia/Colombo')::date then raise exception 'Choose a delivery date'; end if;
  v := create_booking_k(p_key, p_shop, free, case when free then 'Free issue not on the lorry' end, 'Not on lorry', null, null, p_items);
  update bookings set delivery_date = p_date where id = v;
  return v;
end $$;

create or replace function public.lorry_due() returns table(id uuid, shop_id uuid, shop text, items jsonb)
language sql stable security definer set search_path = public as $$
  select b.id, b.shop_id, s.name::text, (select jsonb_agg(jsonb_build_object('product_id', i.inventory_id, 'qty', i.quantity, 'free', coalesce(i.is_free, false)))
    from booking_items i where i.booking_id = b.id)
  from bookings b join shops s on s.id = b.shop_id
  where b.sales_rep_id = auth.uid() and _on_delivery_agency() is not null and b.invoice_id is null and b.status::text = 'PENDING'
    and b.delivery_date <= (now() at time zone 'Asia/Colombo')::date $$;

create or replace function public.lorry_defer(p_booking uuid, p_date date) returns void language sql security definer set search_path = public as $$
  update bookings set delivery_date = p_date where id = p_booking and sales_rep_id = auth.uid() and invoice_id is null and _on_delivery_agency() is not null $$;

revoke all on function public.lorry_bill(uuid,uuid,jsonb,text,text,uuid), public.lorry_pending(uuid,jsonb,date,text), public.lorry_due(), public.lorry_defer(uuid,date) from public, anon;
grant execute on function public.lorry_bill(uuid,uuid,jsonb,text,text,uuid), public.lorry_pending(uuid,jsonb,date,text), public.lorry_due(), public.lorry_defer(uuid,date) to authenticated;
notify pgrst, 'reload schema';
