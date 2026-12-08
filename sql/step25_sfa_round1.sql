-- STEP 25: SFA round 1 – shop details (NIC/town/class/channel/credit days/customer code), day-wise route requests,
--          rep dashboard KPIs, customer info (before ordering).  Run once after step24.

-- ---------- shop details ----------
alter table public.shops add column if not exists nic_number text;
alter table public.shops add column if not exists town text;
alter table public.shops add column if not exists shop_class text;        -- Horeca / Retail / Wholesale ...
alter table public.shops add column if not exists channel text;
alter table public.shops add column if not exists credit_days int not null default 0;
alter table public.shops add column if not exists customer_code text;
create unique index if not exists shops_customer_code_key on public.shops (customer_code) where customer_code is not null;

-- customer code = <agency code>-<6 digit running number>, e.g. MT-REP-011-000001
create or replace function public._shop_customer_code() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_code text; v_next int;
begin
  if new.customer_code is not null and new.customer_code <> '' then return new; end if;
  select coalesce(nullif(code,''), upper(left(regexp_replace(name,'[^A-Za-z0-9]','','g'), 4)), 'SHOP') into v_code from public.agencies where id = new.agency_id;
  v_code := coalesce(v_code, 'SHOP');
  perform pg_advisory_xact_lock(hashtext('shopcode:' || coalesce(new.agency_id::text,'')));
  select coalesce(max((regexp_replace(customer_code, '^.*-', ''))::int), 0) + 1 into v_next
    from public.shops where agency_id is not distinct from new.agency_id and customer_code ~ '-[0-9]+$';
  new.customer_code := v_code || '-' || lpad(v_next::text, 6, '0');
  return new;
end $$;
drop trigger if exists trg_shop_customer_code on public.shops;
create trigger trg_shop_customer_code before insert on public.shops for each row execute function public._shop_customer_code();

-- give existing shops a code (oldest first)
do $$
declare r record; v_code text; n int;
begin
  for r in select s.id, s.agency_id from public.shops s where s.customer_code is null order by s.created_at loop
    select coalesce(nullif(code,''), upper(left(regexp_replace(name,'[^A-Za-z0-9]','','g'), 4)), 'SHOP') into v_code from public.agencies where id = r.agency_id;
    v_code := coalesce(v_code, 'SHOP');
    select coalesce(max((regexp_replace(customer_code, '^.*-', ''))::int), 0) + 1 into n
      from public.shops where agency_id is not distinct from r.agency_id and customer_code ~ '-[0-9]+$';
    update public.shops set customer_code = v_code || '-' || lpad(n::text, 6, '0') where id = r.id;
  end loop;
end $$;

-- ---------- day-wise route requests (Add plan route / Change plan route) ----------
create table if not exists public.route_date_requests (
  id uuid primary key default gen_random_uuid(),
  company_id uuid, agency_id uuid,
  rep_id uuid not null default auth.uid(),
  kind text not null default 'CHANGE' check (kind in ('ADD','CHANGE')),
  plan_date date not null,
  route_id uuid not null,
  reason text,
  status text not null default 'PENDING' check (status in ('PENDING','APPROVED','REJECTED','CANCELLED')),
  decided_by uuid, decided_at timestamptz, decision_note text,
  created_at timestamptz not null default now()
);
create index if not exists route_date_requests_rep on public.route_date_requests (rep_id, plan_date);
alter table public.route_date_requests enable row level security;
drop policy if exists route_date_requests_select on public.route_date_requests;
create policy route_date_requests_select on public.route_date_requests for select to authenticated
  using (rep_id = auth.uid() or public._can_manage_rep(rep_id));

create or replace function public.request_route_date(p_kind text, p_date date, p_route uuid, p_reason text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare ag uuid; co uuid; v_id uuid;
begin
  if p_date is null or p_date < current_date then raise exception 'Choose today or a future date'; end if;
  if exists (select 1 from route_date_requests where rep_id = auth.uid() and plan_date = p_date and route_id = p_route and status in ('PENDING','APPROVED')) then
    raise exception 'You already requested this route for that date';
  end if;
  select p.agency_id, coalesce(p.company_id, (select a.company_id from agencies a where a.id = p.agency_id)) into ag, co from profiles p where p.id = auth.uid();
  insert into route_date_requests (company_id, agency_id, rep_id, kind, plan_date, route_id, reason)
  values (co, ag, auth.uid(), upper(coalesce(p_kind,'CHANGE')), p_date, p_route, nullif(p_reason,'')) returning id into v_id;
  return v_id;
end $$;

create or replace function public.decide_route_date(p_id uuid, p_status text, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare r route_date_requests; v_new text := upper(p_status);
begin
  select * into r from route_date_requests where id = p_id;
  if r.id is null then raise exception 'Request not found'; end if;
  if v_new = 'CANCELLED' then
    if r.rep_id <> auth.uid() or r.status <> 'PENDING' then raise exception 'Not allowed'; end if;
    update route_date_requests set status = 'CANCELLED' where id = p_id; return;
  end if;
  if v_new not in ('APPROVED','REJECTED') then raise exception 'Invalid status'; end if;
  if r.rep_id = auth.uid() or not public._can_manage_rep(r.rep_id) then raise exception 'You cannot decide this request'; end if;
  if r.status <> 'PENDING' then raise exception 'Already decided'; end if;
  update route_date_requests set status = v_new, decided_by = auth.uid(), decided_at = now(), decision_note = p_note where id = p_id;
end $$;

-- routes the signed-in rep may use today: own routes + routes approved for today
create or replace function public.my_routes_today() returns setof public.routes
language sql stable security definer set search_path = public as $$
  select r.* from public.routes r where r.sales_rep_id = auth.uid()
  union
  select r.* from public.routes r join public.route_date_requests q on q.route_id = r.id
   where q.rep_id = auth.uid() and q.plan_date = current_date and q.status = 'APPROVED'
$$;

-- ---------- rep dashboard KPIs ----------
create or replace function public.rep_dashboard(p_from date, p_to date)
returns jsonb language plpgsql stable security invoker set search_path = public as $$
declare
  v_rep uuid := auth.uid(); v_agency uuid; v_sales numeric; v_gross numeric; v_disc numeric; v_bills int; v_cancelled int;
  v_lines int; v_prod_calls int; v_visits int; v_prod_shops int; v_visit_shops int; v_total_shops int; v_items_sold int; v_total_items int;
  v_target numeric; v_month date := date_trunc('month', p_to)::date; v_monthly numeric;
begin
  select agency_id into v_agency from profiles where id = v_rep;
  select coalesce(sum(i.total_amount - coalesce(i.discount,0)),0), coalesce(sum(i.total_amount),0), coalesce(sum(coalesce(i.discount,0)),0), count(*)
    into v_sales, v_gross, v_disc, v_bills
    from invoices i where i.sales_rep_id = v_rep and coalesce(i.channel,'REP') = 'REP' and i.date between p_from and p_to and coalesce(i.status,'ACTIVE') <> 'CANCELLED';
  select count(*) into v_cancelled from invoices i where i.sales_rep_id = v_rep and coalesce(i.channel,'REP') = 'REP' and i.date between p_from and p_to and i.status = 'CANCELLED';
  select count(*), count(distinct ii.inventory_id) into v_lines, v_items_sold
    from invoice_items ii join invoices i on i.id = ii.invoice_id
   where i.sales_rep_id = v_rep and coalesce(i.channel,'REP') = 'REP' and i.date between p_from and p_to and coalesce(i.status,'ACTIVE') <> 'CANCELLED' and coalesce(ii.is_free,0) = 0;
  select count(*), count(*) filter (where status = 'PRODUCTIVE'), count(distinct shop_id), count(distinct shop_id) filter (where status = 'PRODUCTIVE')
    into v_visits, v_prod_calls, v_visit_shops, v_prod_shops from sfa_visits where sales_rep_id = v_rep and visit_date between p_from and p_to;
  select count(*) into v_total_shops from shops where agency_id = v_agency and coalesce(activation_status,'ACTIVE') = 'ACTIVE';
  select count(*) into v_total_items from products;
  select sales_target into v_monthly from rep_targets where rep_id = v_rep and month = v_month;
  v_monthly := coalesce(v_monthly, 0);
  v_target := case when p_from = p_to then round(v_monthly / 26.0, 2) else v_monthly end;
  return jsonb_build_object(
    'target', v_target, 'sales', v_sales, 'gross', v_gross, 'discount', v_disc, 'bills', v_bills, 'cancelled', v_cancelled,
    'lines', v_lines, 'visits', v_visits, 'productive_calls', v_prod_calls, 'visit_shops', v_visit_shops, 'productive_shops', v_prod_shops,
    'total_shops', v_total_shops, 'items_sold', v_items_sold, 'total_items', v_total_items);
end $$;
grant execute on function public.rep_dashboard(date, date) to authenticated;

-- ---------- customer info shown before taking an order ----------
create or replace function public.shop_insights(p_shop uuid)
returns jsonb language plpgsql stable security invoker set search_path = public as $$
declare s record; v_last date; v_recent jsonb; v_out jsonb; v_top jsonb;
begin
  select id, name, coalesce(credit_limit,0) as credit_limit, coalesce(credit_days,0) as credit_days, coalesce(outstanding,0) as outstanding into s from shops where id = p_shop;
  select max(date) into v_last from invoices where customer_id = p_shop and coalesce(status,'ACTIVE') <> 'CANCELLED';
  select coalesce(jsonb_agg(jsonb_build_object('no', invoice_no, 'date', date, 'amount', net_amount, 'status', payment_status) order by date desc, invoice_no desc), '[]'::jsonb) into v_recent
    from (select * from invoices where customer_id = p_shop and coalesce(status,'ACTIVE') <> 'CANCELLED' order by date desc, invoice_no desc limit 5) x;
  select coalesce(jsonb_agg(jsonb_build_object('no', invoice_no, 'date', date, 'due', due, 'days', current_date - date) order by date), '[]'::jsonb) into v_out
    from (select invoice_no, date, greatest(net_amount - coalesce(paid_amount,0) - coalesce(returned_amount,0), 0) as due
            from invoices where customer_id = p_shop and coalesce(status,'ACTIVE') <> 'CANCELLED' and payment_method <> 'CASH') y where due > 0;
  select coalesce(jsonb_agg(jsonb_build_object('name', name, 'qty', q) order by q desc), '[]'::jsonb) into v_top from (
    select coalesce(pr.name,'(product)') as name, sum(ii.quantity) as q
      from invoice_items ii join invoices i on i.id = ii.invoice_id left join products pr on pr.id = ii.inventory_id
     where i.customer_id = p_shop and coalesce(i.status,'ACTIVE') <> 'CANCELLED' and coalesce(ii.is_free,0) = 0
     group by pr.id, pr.name order by sum(ii.quantity) desc limit 10) z;
  return jsonb_build_object('name', s.name, 'credit_limit', s.credit_limit, 'credit_days', s.credit_days, 'outstanding', s.outstanding,
                            'last_invoice_date', v_last, 'recent', v_recent, 'outstanding_invoices', v_out, 'top_products', v_top);
end $$;
grant execute on function public.shop_insights(uuid) to authenticated;

notify pgrst, 'reload schema';
