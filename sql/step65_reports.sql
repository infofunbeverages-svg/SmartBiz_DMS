-- step65: reports for web and app, with app on/off per company
alter table public.companies add column if not exists report_header text;
alter table public.companies add column if not exists report_footer text;
create table if not exists public.report_settings (company_id uuid, key text, app_on boolean not null, primary key (company_id, key));
alter table public.report_settings enable row level security;
drop policy if exists report_settings_admin on public.report_settings;
create policy report_settings_admin on public.report_settings for all to authenticated using (_hr_ok(company_id)) with check (_hr_ok(company_id));

create or replace function public.report_list(p_company uuid default null) returns table(key text, title text, app_on boolean)
language sql stable security definer set search_path = public as $$
  select d.k, d.t, coalesce(s.app_on, true)
  from (values ('daily_bills','Daily sales (bill wise)'),('daily_summary','Daily sales summary'),('sales_date','Sales: date wise'),('sales_item','Sales: item wise'),
    ('sales_shop','Sales: shop wise'),('sales_route','Sales: route wise'),('free_issue','Free issue (shop, item)'),('market_return','Market return (shop, item)'),
    ('goods_return','Goods return (shop, item)'),('grn','GRN'),('shop_history','Shop history'),('target_weekly','Target vs weekly'),('credit','Credit'),
    ('collection','Collection'),('attendance','Attendance with GPS'),('visit_daily','Daily visit summary'),('route_visit','Route visit summary'),
    ('pending_sku','SKU wise pending orders'),('pending_orders','Total pending orders'),('order_status','Orders by status'),('order_lines','Order download')) d(k, t)
  left join report_settings s on s.key = d.k and s.company_id = coalesce(p_company, get_my_company_id()) $$;

-- first row = column names
create or replace function public.run_report(p_key text, p_from date, p_to date, p_company uuid default null) returns setof jsonb
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare v_role text := get_my_role()::text; v_co uuid; v_ag uuid; v_rep uuid; q text; h text[];
begin
  select case when v_role = 'SUPER_ADMIN' then coalesce(p_company, get_my_company_id()) else coalesce(p.company_id, a.company_id) end,
         case when v_role in ('AGENCY_OWNER','AGENCY_CLERK','SALES_REP') then p.agency_id end
    into v_co, v_ag from profiles p left join agencies a on a.id = p.agency_id where p.id = auth.uid();
  if v_role = 'SALES_REP' then v_rep := auth.uid(); end if;
  if v_co is null or v_role not in ('SUPER_ADMIN','ADMIN','AGENCY_OWNER','AGENCY_CLERK','SALES_REP')
     or (v_role in ('AGENCY_OWNER','AGENCY_CLERK','SALES_REP') and v_ag is null) then raise exception 'Not allowed'; end if;
  if v_rep is not null and exists (select 1 from report_settings where company_id = v_co and key = p_key and not app_on) then raise exception 'Report is turned off'; end if;

  -- $1 from, $2 to, $3 company, $4 agency, $5 rep
  q := 'with ag as (select id, name from agencies where company_id = $3 and ($4 is null or id = $4)),
   inv as (select i.id, i.date::date d, to_jsonb(i) j, coalesce(to_jsonb(i)->>''customer_id'', to_jsonb(i)->>''shop_id'') sid, ag.name agency from invoices i join ag on ag.id = i.agency_id
     where ($5 is null or i.sales_rep_id = $5) and coalesce(i.status::text,'''') <> ''CANCELLED''),
   sh as (select s.id::text id, s.name, to_jsonb(s)->>''route_id'' route_id from shops s where s.agency_id in (select id from ag)),
   bk as (select b.id, to_jsonb(b) j, b.booking_date::date d, b.status::text st, s.name shop from bookings b join ag on ag.id = b.agency_id left join sh s on s.id = b.shop_id::text where $5 is null or b.sales_rep_id = $5),
   il as (select inv.d, inv.j, inv.sid, coalesce(p.name, ''?'') item, to_jsonb(x) x from invoice_items x join inv on inv.id = x.invoice_id left join products p on p.id::text = to_jsonb(x)->>''inventory_id'' where inv.d between $1 and $2),
   rt as (select r.return_date d, r.return_kind kind, s.name shop, p.name item, i.quantity q, i.total_amount amt from sales_returns r join ag on ag.id = r.agency_id join sales_return_items i on i.return_id = r.id
     join products p on p.id = i.product_id left join sh s on s.id = r.shop_id::text where r.return_date between $1 and $2 and r.status::text <> ''CANCELLED'' and ($5 is null or r.created_by = $5)),
   pend as (select * from bk where d <= $2 and coalesce(j->>''invoice_id'','''') = '''' and st not in (''CANCELLED'',''REJECTED'',''DELIVERED'',''BILLED'',''INVOICED'')),
   vis as (select v.*, s.name shop, r.name route, pr.full_name rep from sfa_visits v join ag on ag.id = v.agency_id left join sh s on s.id = v.shop_id::text left join routes r on r.id = v.route_id
     left join profiles pr on pr.id = v.sales_rep_id where v.visit_date between $1 and $2 and ($5 is null or v.sales_rep_id = $5)) ';

  case p_key
  when 'daily_bills' then h := '{Date,Bill,Shop,Type,Amount}'; q := q || 'select jsonb_build_array(inv.d, j->>''invoice_no'', s.name, j->>''payment_method'', (j->>''net_amount'')::numeric) from inv left join sh s on s.id = sid where inv.d between $1 and $2 order by inv.d, j->>''invoice_no''';
  when 'daily_summary' then h := '{Date,Type,Bills,Amount}'; q := q || 'select jsonb_build_array(d, j->>''payment_method'', count(*), sum((j->>''net_amount'')::numeric)) from inv where d between $1 and $2 group by d, j->>''payment_method'' order by 1';
  when 'sales_date' then h := '{Date,Bills,Amount}'; q := q || 'select jsonb_build_array(d, count(*), sum((j->>''net_amount'')::numeric)) from inv where d between $1 and $2 group by d order by d';
  when 'sales_item' then h := '{Item,Qty,Amount}'; q := q || 'select jsonb_build_array(item, sum((x->>''quantity'')::numeric), sum((x->>''total_amount'')::numeric)) from il where coalesce(x->>''is_free'',''false'') <> ''true'' group by item order by item';
  when 'sales_shop' then h := '{Shop,Bills,Amount}'; q := q || 'select jsonb_build_array(s.name, count(*), sum((j->>''net_amount'')::numeric)) from inv left join sh s on s.id = sid where d between $1 and $2 group by s.name order by s.name';
  when 'sales_route' then h := '{Route,Bills,Amount}'; q := q || 'select jsonb_build_array(r.name, count(*), sum((j->>''net_amount'')::numeric)) from inv left join sh s on s.id = sid left join routes r on r.id::text = s.route_id where d between $1 and $2 group by r.name order by r.name';
  when 'free_issue' then h := '{Shop,Item,Qty}'; q := q || 'select jsonb_build_array(s.name, item, sum((x->>''quantity'')::numeric)) from il left join sh s on s.id = sid where x->>''is_free'' = ''true'' group by s.name, item order by 1';
  when 'market_return', 'goods_return' then h := '{Shop,Item,Qty,Amount}'; q := q || format('select jsonb_build_array(shop, item, sum(q), sum(amt)) from rt where kind %s ''MARKET_RETURN'' group by shop, item order by 1', case when p_key = 'market_return' then '=' else '<>' end);
  when 'grn' then h := '{Date,GRN,Agency,Item,Qty,Free}'; q := q || 'select jsonb_build_array(g.grn_date, g.grn_no, ag.name, p.name, i.quantity, i.free_qty) from grns g join ag on ag.id = g.agency_id join grn_items i on i.grn_id = g.id join products p on p.id = i.product_id where $5 is null and g.status = ''RECEIVED'' and g.grn_date between $1 and $2 order by g.grn_date, g.grn_no';
  when 'shop_history' then h := '{Shop,Date,Bill,Item,Qty,Amount}'; q := q || 'select jsonb_build_array(s.name, d, j->>''invoice_no'', item, (x->>''quantity'')::numeric, (x->>''total_amount'')::numeric) from il left join sh s on s.id = sid order by s.name, d';
  when 'target_weekly' then h := '{Rep,Week,Month target,Week sales,Month to date,Achieved %}'; q := q || ', w as (select i.sales_rep_id rep, date_trunc(''month'', i.date)::date m, ((extract(day from i.date)::int - 1) / 7) + 1 wk, sum(i.net_amount) amt from invoices i join ag on ag.id = i.agency_id
      where i.date::date between date_trunc(''month'', $1)::date and $2 and i.status::text <> ''CANCELLED'' and ($5 is null or i.sales_rep_id = $5) group by 1, 2, 3),
    c as (select w.*, sum(amt) over (partition by rep, m order by wk) mtd from w)
    select jsonb_build_array(pr.full_name, to_char(c.m, ''YYYY-MM'') || '' W'' || c.wk, t.sales_target, c.amt, c.mtd, round(c.mtd * 100 / nullif(t.sales_target, 0), 1))
    from c join profiles pr on pr.id = c.rep left join rep_targets t on t.rep_id = c.rep and left(t.month::text, 7) = to_char(c.m, ''YYYY-MM'') order by pr.full_name, c.m, c.wk';
  when 'credit' then h := '{Shop,Bill,Date,Days,Outstanding}'; q := q || 'select jsonb_build_array(s.name, j->>''invoice_no'', d, $2 - d, o) from (select inv.*, (j->>''net_amount'')::numeric - coalesce((j->>''paid_amount'')::numeric, 0) - coalesce((j->>''returned_amount'')::numeric, 0) o from inv where d <= $2) inv left join sh s on s.id = sid where o > 0.01 order by s.name, d';
  when 'collection' then h := '{Date,Receipt,Shop,Method,Cheque,Status,Amount}'; q := q || 'select jsonb_build_array(c.payment_date, c.receipt_no, s.name, c.method, c.cheque_no, c.status, c.amount) from shop_payments c join ag on ag.id = c.agency_id left join sh s on s.id = c.shop_id::text where c.payment_date between $1 and $2 and ($5 is null or c.sales_rep_id = $5) order by c.payment_date';
  when 'attendance' then h := '{Date,Rep,On,On GPS,Off,Off GPS}'; q := q || ', dl as (select l.duty_date d, l.sales_rep_id rep, l.status::text st, l.recorded_at at, to_jsonb(l) j from duty_logs l where l.duty_date between $1 and $2 and ($5 is null or l.sales_rep_id = $5)
      and l.sales_rep_id in (select id from profiles where agency_id in (select id from ag))),
    g as (select *, ''https://maps.google.com/?q='' || coalesce(j->>''lat'', j->>''latitude'', j->>''gps_latitude'') || '','' || coalesce(j->>''lng'', j->>''longitude'', j->>''gps_longitude'') url from dl)
    select jsonb_build_array(d, pr.full_name, to_char(min(at) filter (where st = ''ON'') at time zone ''Asia/Colombo'', ''HH24:MI''), (array_agg(url order by at) filter (where st = ''ON''))[1],
      to_char(max(at) filter (where st = ''OFF'') at time zone ''Asia/Colombo'', ''HH24:MI''), (array_agg(url order by at desc) filter (where st = ''OFF''))[1]) from g join profiles pr on pr.id = rep group by d, pr.full_name order by d, pr.full_name';
  when 'visit_daily' then h := '{Date,Rep,Visits,Productive}'; q := q || 'select jsonb_build_array(visit_date, rep, count(*), count(*) filter (where status::text = ''PRODUCTIVE'')) from vis group by visit_date, rep order by visit_date, rep';
  when 'route_visit' then h := '{Route,Visits,Shops,Productive}'; q := q || 'select jsonb_build_array(route, count(*), count(distinct shop_id), count(*) filter (where status::text = ''PRODUCTIVE'')) from vis group by route order by 1';
  when 'pending_sku' then h := '{Item,Orders,Qty,Amount}'; q := q || 'select jsonb_build_array(i.product_name, count(distinct p.id), sum(i.quantity), sum(i.total_amount)) from pend p join booking_items i on i.booking_id = p.id group by i.product_name order by 1';
  when 'pending_orders' then h := '{Order,Date,Shop,Status,Amount}'; q := q || 'select jsonb_build_array(j->>''booking_number'', d, shop, st, (j->>''total_amount'')::numeric) from pend order by d';
  when 'order_status' then h := '{Status,Orders,Amount}'; q := q || 'select jsonb_build_array(st, count(*), sum((j->>''total_amount'')::numeric)) from bk where d between $1 and $2 group by st order by 1';
  when 'order_lines' then h := '{Order,Date,Shop,Status,Code,Item,Qty,Price,Amount}'; q := q || 'select jsonb_build_array(j->>''booking_number'', d, shop, st, i.product_code, i.product_name, i.quantity, i.unit_price, i.total_amount) from bk join booking_items i on i.booking_id = bk.id where d between $1 and $2 order by d, bk.id';
  else raise exception 'Unknown report';
  end case;
  return next to_jsonb(h);
  return query execute q using p_from, p_to, v_co, v_ag, v_rep;
end $$;
revoke all on function public.report_list(uuid), public.run_report(text, date, date, uuid) from public, anon;
grant execute on function public.report_list(uuid), public.run_report(text, date, date, uuid) to authenticated;
notify pgrst, 'reload schema';
