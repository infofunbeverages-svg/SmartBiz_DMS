-- step71: discount schemes, purchase orders, batch/expiry, rep locations (needs step63)
create table if not exists public.schemes (id uuid primary key default gen_random_uuid(), company_id uuid not null, product_id uuid not null references public.products(id),
  buy_qty numeric not null check (buy_qty > 0), free_qty numeric not null default 0, discount_pct numeric not null default 0 check (discount_pct between 0 and 100),
  from_date date not null, to_date date not null);
create table if not exists public.purchase_orders (id uuid primary key default gen_random_uuid(), company_id uuid not null, po_date date not null default current_date,
  supplier text not null, product_id uuid not null references public.products(id), qty numeric not null check (qty > 0), unit_cost numeric not null default 0,
  status text not null default 'ORDERED' check (status in ('ORDERED','RECEIVED','CANCELLED')));
create table if not exists public.product_batches (id uuid primary key default gen_random_uuid(), company_id uuid not null, product_id uuid not null references public.products(id),
  batch_no text not null, expiry_date date not null, qty numeric not null default 0 check (qty >= 0));
do $$
declare t text;
begin
  foreach t in array array['schemes','purchase_orders','product_batches'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists admin_all on public.%I', t);
    execute format('create policy admin_all on public.%I for all to authenticated using (_hr_ok(company_id)) with check (_hr_ok(company_id))', t);
  end loop;
end $$;

-- latest known position of each rep today (duty, visits)
create or replace function public.rep_locations(p_company uuid) returns table(rep text, at timestamptz, source text, lat text, lng text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not _hr_ok(p_company) then raise exception 'Not allowed'; end if;
  return query
  with x as (
    select d.sales_rep_id r, d.recorded_at at, 'Duty ' || d.status::text src, to_jsonb(d) j from duty_logs d where d.duty_date = (now() at time zone 'Asia/Colombo')::date
    union all
    select v.sales_rep_id, v.visit_time, 'Shop visit', to_jsonb(v) from sfa_visits v where v.visit_date = (now() at time zone 'Asia/Colombo')::date),
  y as (select r, x.at, src, coalesce(j->>'lat', j->>'latitude', j->>'gps_latitude') la, coalesce(j->>'lng', j->>'longitude', j->>'gps_longitude') lo from x)
  select distinct on (p.id) p.full_name::text, y.at, y.src, y.la, y.lo from y join profiles p on p.id = y.r left join agencies a on a.id = p.agency_id
  where coalesce(p.company_id, a.company_id) = p_company and y.la is not null order by p.id, y.at desc;
end $$;
revoke all on function public.rep_locations(uuid) from public, anon;
grant execute on function public.rep_locations(uuid) to authenticated;
notify pgrst, 'reload schema';
