-- STEP 21: report functions for the new Reports hub.  Run once after step20.
-- All functions are SECURITY INVOKER, so Row Level Security decides what each user can see.
-- Each returns a JSON array of rows.

-- ---------- Sales by product / shop / rep ----------
create or replace function public.report_sales_by(p_from date, p_to date, p_agency uuid default null, p_by text default 'product')
returns jsonb language plpgsql stable security invoker set search_path = public as $$
declare r jsonb;
begin
  if p_by = 'shop' then
    select coalesce(jsonb_agg(x order by (x->>'net_sales')::numeric desc), '[]'::jsonb) into r from (
      select jsonb_build_object('name', coalesce(s.name,'(unknown shop)'), 'bills', count(*),
             'cash', coalesce(sum(i.net_amount) filter (where i.payment_method = 'CASH'),0),
             'credit', coalesce(sum(i.net_amount) filter (where i.payment_method <> 'CASH'),0),
             'net_sales', coalesce(sum(i.net_amount),0)) x
        from invoices i left join shops s on s.id = i.customer_id
       where i.date between p_from and p_to and coalesce(i.status,'ACTIVE') <> 'CANCELLED' and (p_agency is null or i.agency_id = p_agency)
       group by s.id, s.name) q;
  elsif p_by = 'rep' then
    select coalesce(jsonb_agg(x order by (x->>'net_sales')::numeric desc), '[]'::jsonb) into r from (
      select jsonb_build_object('name', case when i.channel = 'AGENCY' or i.sales_rep_id is null then 'Agency sales' else coalesce(p.full_name,'(rep)') end,
             'bills', count(*),
             'cash', coalesce(sum(i.net_amount) filter (where i.payment_method = 'CASH'),0),
             'credit', coalesce(sum(i.net_amount) filter (where i.payment_method <> 'CASH'),0),
             'net_sales', coalesce(sum(i.net_amount),0)) x
        from invoices i left join profiles p on p.id = i.sales_rep_id
       where i.date between p_from and p_to and coalesce(i.status,'ACTIVE') <> 'CANCELLED' and (p_agency is null or i.agency_id = p_agency)
       group by (case when i.channel = 'AGENCY' or i.sales_rep_id is null then 'Agency sales' else coalesce(p.full_name,'(rep)') end)) q;
  else
    select coalesce(jsonb_agg(x order by (x->>'sales')::numeric desc), '[]'::jsonb) into r from (
      select jsonb_build_object('name', coalesce(pr.name,'(product)'), 'bills', count(distinct i.id),
             'qty', coalesce(sum(ii.quantity) filter (where coalesce(ii.is_free,0) = 0),0),
             'free_qty', coalesce(sum(ii.quantity) filter (where coalesce(ii.is_free,0) = 1),0),
             'sales', coalesce(sum(ii.total_amount),0)) x
        from invoice_items ii join invoices i on i.id = ii.invoice_id left join products pr on pr.id = ii.inventory_id
       where i.date between p_from and p_to and coalesce(i.status,'ACTIVE') <> 'CANCELLED' and (p_agency is null or i.agency_id = p_agency)
       group by pr.id, pr.name) q;
  end if;
  return r;
end $$;

-- ---------- Debtors / credit ageing ----------
create or replace function public.report_debtors(p_agency uuid default null)
returns jsonb language sql stable security invoker set search_path = public as $$
with d as (
  select i.customer_id,
         greatest(i.net_amount - coalesce(i.paid_amount,0) - coalesce(i.returned_amount,0), 0) as due,
         (current_date - i.date) as age
    from invoices i
   where coalesce(i.status,'ACTIVE') <> 'CANCELLED' and i.payment_method <> 'CASH' and (p_agency is null or i.agency_id = p_agency)),
b as (
  select customer_id, sum(due) as total,
         sum(due) filter (where age <= 30) as b1, sum(due) filter (where age between 31 and 60) as b2,
         sum(due) filter (where age between 61 and 90) as b3, sum(due) filter (where age > 90) as b4
    from d where due > 0 group by customer_id)
select coalesce(jsonb_agg(jsonb_build_object(
         'name', s.name, 'area', s.area, 'outstanding', coalesce(s.outstanding,0), 'credit_limit', coalesce(s.credit_limit,0),
         'over_limit', coalesce(s.credit_limit,0) > 0 and coalesce(s.outstanding,0) > s.credit_limit,
         'b1', coalesce(b.b1,0), 'b2', coalesce(b.b2,0), 'b3', coalesce(b.b3,0), 'b4', coalesce(b.b4,0))
       order by coalesce(s.outstanding,0) desc), '[]'::jsonb)
  from shops s left join b on b.customer_id = s.id
 where (p_agency is null or s.agency_id = p_agency) and (coalesce(s.outstanding,0) <> 0 or coalesce(b.total,0) > 0)
$$;

-- ---------- Collections ----------
create or replace function public.report_collections(p_from date, p_to date, p_agency uuid default null)
returns jsonb language sql stable security invoker set search_path = public as $$
select coalesce(jsonb_agg(jsonb_build_object(
         'date', p.payment_date, 'receipt', p.receipt_no, 'shop', s.name, 'method', p.method, 'status', p.status,
         'cheque', nullif(concat_ws(' ', p.cheque_no, p.bank, p.cheque_date::text), ''),
         'collector', coalesce(u.full_name, p.collected_role), 'amount', p.amount)
       order by p.payment_date desc, p.receipt_no desc), '[]'::jsonb)
  from shop_payments p join shops s on s.id = p.shop_id left join profiles u on u.id = p.collected_by
 where p.payment_date between p_from and p_to and (p_agency is null or p.agency_id = p_agency)
$$;

-- ---------- Free issues ----------
create or replace function public.report_free_issue(p_from date, p_to date, p_agency uuid default null, p_by text default 'product')
returns jsonb language plpgsql stable security invoker set search_path = public as $$
declare r jsonb;
begin
  if p_by = 'shop' then
    select coalesce(jsonb_agg(x order by (x->>'value')::numeric desc), '[]'::jsonb) into r from (
      select jsonb_build_object('name', coalesce(s.name,'(shop)'), 'qty', sum(ii.quantity), 'value', sum(ii.quantity * ii.price),
             'cost', sum(ii.quantity * coalesce(ii.cost_price, pr.cost_price, 0))) x
        from invoice_items ii join invoices i on i.id = ii.invoice_id left join shops s on s.id = i.customer_id left join products pr on pr.id = ii.inventory_id
       where coalesce(ii.is_free,0) = 1 and i.date between p_from and p_to and coalesce(i.status,'ACTIVE') <> 'CANCELLED' and (p_agency is null or i.agency_id = p_agency)
       group by s.id, s.name) q;
  else
    select coalesce(jsonb_agg(x order by (x->>'value')::numeric desc), '[]'::jsonb) into r from (
      select jsonb_build_object('name', coalesce(pr.name,'(product)'), 'qty', sum(ii.quantity), 'value', sum(ii.quantity * ii.price),
             'cost', sum(ii.quantity * coalesce(ii.cost_price, pr.cost_price, 0))) x
        from invoice_items ii join invoices i on i.id = ii.invoice_id left join products pr on pr.id = ii.inventory_id
       where coalesce(ii.is_free,0) = 1 and i.date between p_from and p_to and coalesce(i.status,'ACTIVE') <> 'CANCELLED' and (p_agency is null or i.agency_id = p_agency)
       group by pr.id, pr.name) q;
  end if;
  return r;
end $$;

-- ---------- Stock ----------
create or replace function public.report_stock(p_agency uuid default null)
returns jsonb language sql stable security invoker set search_path = public as $$
select coalesce(jsonb_agg(jsonb_build_object(
         'agency', a.name, 'product', pr.name, 'on_hand', st.qty_on_hand, 'reserved', st.qty_reserved,
         'available', st.qty_on_hand - st.qty_reserved,
         'cost_value', st.qty_on_hand * coalesce(pr.cost_price,0), 'sell_value', st.qty_on_hand * coalesce(pr.price,0))
       order by (st.qty_on_hand - st.qty_reserved) asc, pr.name), '[]'::jsonb)
  from agency_stock st join products pr on pr.id = st.product_id join agencies a on a.id = st.agency_id
 where (p_agency is null or st.agency_id = p_agency)
$$;

-- ---------- Complaints summary ----------
create or replace function public.report_complaints(p_from date, p_to date, p_agency uuid default null)
returns jsonb language sql stable security invoker set search_path = public as $$
select coalesce(jsonb_agg(x order by (x->>'total')::int desc), '[]'::jsonb) from (
  select jsonb_build_object('type', coalesce(complaint_type,'(none)'), 'total', count(*),
         'open', count(*) filter (where status = 'OPEN'), 'in_review', count(*) filter (where status = 'IN_REVIEW'),
         'resolved', count(*) filter (where status = 'RESOLVED'), 'rejected', count(*) filter (where status = 'REJECTED')) x
    from complaints
   where complaint_date between p_from and p_to and (p_agency is null or agency_id = p_agency)
   group by complaint_type) q
$$;

-- ---------- Daily visits per rep ----------
create or replace function public.report_visits(p_from date, p_to date, p_agency uuid default null)
returns jsonb language sql stable security invoker set search_path = public as $$
select coalesce(jsonb_agg(x order by (x->>'date') desc, (x->>'rep')), '[]'::jsonb) from (
  select jsonb_build_object('date', v.visit_date, 'rep', coalesce(p.full_name,'(rep)'), 'visits', count(*),
         'productive', count(*) filter (where v.status = 'PRODUCTIVE'), 'lost', count(*) filter (where v.status = 'UNPRODUCTIVE'),
         'productive_pct', round(100.0 * count(*) filter (where v.status = 'PRODUCTIVE') / nullif(count(*),0), 1)) x
    from sfa_visits v left join profiles p on p.id = v.sales_rep_id
   where v.visit_date between p_from and p_to and (p_agency is null or v.agency_id = p_agency)
   group by v.visit_date, v.sales_rep_id, p.full_name) q
$$;

-- ---------- Rep attendance (duty on / off, odometer) ----------
create or replace function public.report_attendance(p_from date, p_to date, p_agency uuid default null)
returns jsonb language sql stable security invoker set search_path = public as $$
select coalesce(jsonb_agg(x order by (x->>'date') desc, (x->>'rep')), '[]'::jsonb) from (
  select jsonb_build_object('date', d.duty_date, 'rep', coalesce(p.full_name,'(rep)'),
         'on_time', min(d.recorded_at) filter (where d.status = 'ON'),
         'off_time', max(d.recorded_at) filter (where d.status = 'OFF'),
         'start_odo', (array_agg(d.odometer order by d.recorded_at) filter (where d.status = 'ON'))[1],
         'end_odo', (array_agg(d.odometer order by d.recorded_at desc) filter (where d.status = 'OFF'))[1]) x
    from duty_logs d join profiles p on p.id = d.sales_rep_id
   where d.duty_date between p_from and p_to and (p_agency is null or p.agency_id = p_agency)
   group by d.duty_date, d.sales_rep_id, p.full_name) q
$$;

-- ---------- Pending (not yet billed) orders ----------
create or replace function public.report_pending_orders(p_agency uuid default null, p_by text default 'sku')
returns jsonb language plpgsql stable security invoker set search_path = public as $$
declare r jsonb;
begin
  if p_by = 'order' then
    select coalesce(jsonb_agg(jsonb_build_object('date', b.booking_date, 'booking', b.booking_number, 'shop', s.name,
             'rep', p.full_name, 'total', b.total_amount, 'printed', b.printed_at is not null) order by b.booking_date, b.booking_number), '[]'::jsonb) into r
      from bookings b left join shops s on s.id = b.shop_id left join profiles p on p.id = b.sales_rep_id
     where b.invoice_id is null and coalesce(b.status,'') <> 'CANCELLED' and (p_agency is null or b.agency_id = p_agency);
  else
    select coalesce(jsonb_agg(x order by (x->>'qty')::numeric desc), '[]'::jsonb) into r from (
      select jsonb_build_object('name', coalesce(pr.name,'(product)'), 'orders', count(distinct b.id), 'qty', sum(bi.quantity)) x
        from booking_items bi join bookings b on b.id = bi.booking_id left join products pr on pr.id = bi.inventory_id
       where b.invoice_id is null and coalesce(b.status,'') <> 'CANCELLED' and (p_agency is null or b.agency_id = p_agency)
       group by pr.id, pr.name) q;
  end if;
  return r;
end $$;

grant execute on function public.report_sales_by(date, date, uuid, text) to authenticated;
grant execute on function public.report_debtors(uuid) to authenticated;
grant execute on function public.report_collections(date, date, uuid) to authenticated;
grant execute on function public.report_free_issue(date, date, uuid, text) to authenticated;
grant execute on function public.report_stock(uuid) to authenticated;
grant execute on function public.report_complaints(date, date, uuid) to authenticated;
grant execute on function public.report_visits(date, date, uuid) to authenticated;
grant execute on function public.report_attendance(date, date, uuid) to authenticated;
grant execute on function public.report_pending_orders(uuid, text) to authenticated;
grant execute on function public.report_profit(date, date, uuid) to authenticated;

notify pgrst, 'reload schema';
