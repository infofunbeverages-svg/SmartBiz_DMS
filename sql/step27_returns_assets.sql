-- STEP 27: return requests (rep -> agency approval) and company assets (Asset Eye / transfer).
-- Run once in Supabase SQL Editor (after step26).

-- =====================================================================
-- A) Return requests
-- =====================================================================
create table if not exists public.return_requests (
  id uuid primary key default gen_random_uuid(),
  company_id uuid, agency_id uuid,
  rep_id uuid not null default auth.uid(),
  shop_id uuid not null references public.shops(id),
  product_id uuid references public.products(id),
  quantity numeric not null check (quantity > 0),
  category text not null default 'GOODS' check (category in ('GOODS','SHORT_EXPIRY','EXPIRED')),
  batch_no text,
  reason text,
  photo_paths text[] default '{}',
  status text not null default 'PENDING' check (status in ('PENDING','APPROVED','REJECTED','CANCELLED')),
  decided_by uuid, decided_at timestamptz, decision_note text,
  created_at timestamptz not null default now()
);
create index if not exists return_requests_agency on public.return_requests (agency_id, status);
alter table public.return_requests enable row level security;
drop policy if exists return_requests_select on public.return_requests;
create policy return_requests_select on public.return_requests for select to authenticated using (
  rep_id = auth.uid() or public._can_manage_rep(rep_id)
  or (public.get_my_role()::text = 'AGENCY_CLERK' and agency_id = public.my_agency_id()));

create or replace function public.request_return(p_shop uuid, p_product uuid, p_qty numeric, p_category text,
                                                 p_batch text default null, p_reason text default null, p_photos text[] default '{}')
returns uuid language plpgsql security definer set search_path = public as $$
declare sh public.shops; ag public.agencies; v_id uuid;
begin
  if public.get_my_role()::text not in ('SALES_REP','AGENCY_CLERK','AGENCY_OWNER') then raise exception 'Not allowed'; end if;
  select * into sh from public.shops where id = p_shop;
  if sh.id is null then raise exception 'Shop not found'; end if;
  if sh.agency_id is distinct from public.my_agency_id() then raise exception 'This shop belongs to another agency'; end if;
  select * into ag from public.agencies where id = sh.agency_id;
  insert into public.return_requests (company_id, agency_id, rep_id, shop_id, product_id, quantity, category, batch_no, reason, photo_paths)
  values (ag.company_id, sh.agency_id, auth.uid(), sh.id, p_product, p_qty, upper(coalesce(p_category,'GOODS')), nullif(p_batch,''), nullif(p_reason,''), coalesce(p_photos,'{}'))
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.decide_return_request(p_id uuid, p_status text, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_role text := public.get_my_role()::text; r public.return_requests; v_new text := upper(p_status); v_ok boolean := false;
begin
  select * into r from public.return_requests where id = p_id;
  if r.id is null then raise exception 'Request not found'; end if;
  if v_new = 'CANCELLED' then
    if r.rep_id <> auth.uid() or r.status <> 'PENDING' then raise exception 'Not allowed'; end if;
    update public.return_requests set status = 'CANCELLED' where id = p_id; return;
  end if;
  if v_new not in ('APPROVED','REJECTED') then raise exception 'Invalid status'; end if;
  if r.status <> 'PENDING' then raise exception 'Already decided'; end if;
  if v_role = 'SUPER_ADMIN' then v_ok := true;
  elsif v_role in ('AGENCY_OWNER','AGENCY_CLERK') then v_ok := r.agency_id is not distinct from public.my_agency_id();
  elsif v_role in ('ADMIN','SALES_MANAGER','SALES_ADMIN','AREA_SALES_MANAGER','REGIONAL_MANAGER') then v_ok := public._can_manage_rep(r.rep_id);
  end if;
  if not v_ok then raise exception 'You cannot decide this request'; end if;
  update public.return_requests set status = v_new, decided_by = auth.uid(), decided_at = now(), decision_note = p_note where id = p_id;
end $$;

-- =====================================================================
-- B) Assets (coolers, racks, signboards...)
-- =====================================================================
create table if not exists public.assets (
  id uuid primary key default gen_random_uuid(),
  company_id uuid, agency_id uuid not null references public.agencies(id),
  asset_code text not null,
  name text not null,
  asset_type text,
  serial_no text,
  shop_id uuid references public.shops(id),
  status text not null default 'IN_STORE' check (status in ('IN_STORE','AT_SHOP','DAMAGED','MISSING')),
  notes text,
  created_at timestamptz not null default now()
);
create unique index if not exists assets_code_key on public.assets (agency_id, asset_code);

create table if not exists public.asset_movements (
  id uuid primary key default gen_random_uuid(),
  asset_id uuid not null references public.assets(id) on delete cascade,
  from_shop_id uuid, to_shop_id uuid,
  moved_by uuid default auth.uid(), note text,
  created_at timestamptz not null default now()
);
create table if not exists public.asset_checks (
  id uuid primary key default gen_random_uuid(),
  asset_id uuid not null references public.assets(id) on delete cascade,
  shop_id uuid, checked_by uuid default auth.uid(),
  condition text not null check (condition in ('OK','DAMAGED','MISSING')),
  note text,
  created_at timestamptz not null default now()
);
alter table public.assets enable row level security;
alter table public.asset_movements enable row level security;
alter table public.asset_checks enable row level security;

drop policy if exists assets_select on public.assets;
create policy assets_select on public.assets for select to authenticated using (
  public.get_my_role()::text = 'SUPER_ADMIN' or agency_id = public.my_agency_id()
  or (company_id is not null and company_id = public.get_my_company_id()));
drop policy if exists asset_movements_select on public.asset_movements;
create policy asset_movements_select on public.asset_movements for select to authenticated using (exists (select 1 from public.assets a where a.id = asset_id));
drop policy if exists asset_checks_select on public.asset_checks;
create policy asset_checks_select on public.asset_checks for select to authenticated using (exists (select 1 from public.assets a where a.id = asset_id));

create or replace function public.register_asset(p_agency uuid, p_code text, p_name text, p_type text default null, p_serial text default null, p_notes text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_role text := public.get_my_role()::text; v_agency uuid := p_agency; v_company uuid; v_id uuid;
begin
  if v_role not in ('SUPER_ADMIN','ADMIN','AGENCY_OWNER','AGENCY_CLERK') then raise exception 'Not allowed'; end if;
  if v_role in ('AGENCY_OWNER','AGENCY_CLERK') then v_agency := public.my_agency_id(); end if;
  if v_agency is null then raise exception 'Select an agency'; end if;
  if coalesce(trim(p_code),'') = '' or coalesce(trim(p_name),'') = '' then raise exception 'Code and name are required'; end if;
  select company_id into v_company from public.agencies where id = v_agency;
  if v_role = 'ADMIN' and v_company is distinct from public.get_my_company_id() then raise exception 'Not your company'; end if;
  insert into public.assets (company_id, agency_id, asset_code, name, asset_type, serial_no, notes)
  values (v_company, v_agency, upper(trim(p_code)), trim(p_name), nullif(p_type,''), nullif(p_serial,''), nullif(p_notes,'')) returning id into v_id;
  return v_id;
end $$;

-- move an asset to a shop (p_to_shop) or back to the agency store (p_to_shop = null)
create or replace function public.transfer_asset(p_asset uuid, p_to_shop uuid, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_role text := public.get_my_role()::text; a public.assets; sh public.shops;
begin
  if v_role not in ('SUPER_ADMIN','ADMIN','AGENCY_OWNER','AGENCY_CLERK','SALES_REP') then raise exception 'Not allowed'; end if;
  select * into a from public.assets where id = p_asset;
  if a.id is null then raise exception 'Asset not found'; end if;
  if v_role in ('AGENCY_OWNER','AGENCY_CLERK','SALES_REP') and a.agency_id is distinct from public.my_agency_id() then raise exception 'This asset belongs to another agency'; end if;
  if v_role = 'ADMIN' and a.company_id is distinct from public.get_my_company_id() then raise exception 'Not your company'; end if;
  if p_to_shop is not null then
    select * into sh from public.shops where id = p_to_shop;
    if sh.id is null or sh.agency_id is distinct from a.agency_id then raise exception 'Shop must belong to the same agency'; end if;
  end if;
  insert into public.asset_movements (asset_id, from_shop_id, to_shop_id, note) values (a.id, a.shop_id, p_to_shop, nullif(p_note,''));
  update public.assets set shop_id = p_to_shop, status = case when p_to_shop is null then 'IN_STORE' else 'AT_SHOP' end where id = a.id;
end $$;

-- Asset Eye: the rep confirms the asset is at the shop (and in what condition)
create or replace function public.check_asset(p_asset uuid, p_shop uuid, p_condition text, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_role text := public.get_my_role()::text; a public.assets; v_c text := upper(p_condition);
begin
  if v_role not in ('SUPER_ADMIN','ADMIN','AGENCY_OWNER','AGENCY_CLERK','SALES_REP') then raise exception 'Not allowed'; end if;
  if v_c not in ('OK','DAMAGED','MISSING') then raise exception 'Invalid condition'; end if;
  select * into a from public.assets where id = p_asset;
  if a.id is null then raise exception 'Asset not found'; end if;
  if v_role in ('AGENCY_OWNER','AGENCY_CLERK','SALES_REP') and a.agency_id is distinct from public.my_agency_id() then raise exception 'This asset belongs to another agency'; end if;
  insert into public.asset_checks (asset_id, shop_id, condition, note) values (a.id, p_shop, v_c, nullif(p_note,''));
  update public.assets set status = case v_c when 'OK' then 'AT_SHOP' when 'DAMAGED' then 'DAMAGED' else 'MISSING' end where id = a.id and shop_id is not null;
end $$;

create or replace function public.rep_dashboard(p_from date, p_to date)
returns jsonb language plpgsql stable security invoker set search_path = public as $$
declare
  v_rep uuid := auth.uid(); v_agency uuid; v_sales numeric; v_gross numeric; v_disc numeric; v_bills int; v_cancelled int;
  v_lines int; v_prod_calls int; v_visits int; v_prod_shops int; v_visit_shops int; v_total_shops int; v_items_sold int; v_total_items int;
  v_asset_out int := 0; v_asset_chk int := 0; v_target numeric; v_month date := date_trunc('month', p_to)::date; v_monthly numeric;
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
  select count(distinct shop_id) into v_asset_out from assets where agency_id = v_agency and status = 'AT_SHOP' and shop_id is not null;
  select count(distinct shop_id) into v_asset_chk from asset_checks where checked_by = v_rep and created_at::date between p_from and p_to;
  select sales_target into v_monthly from rep_targets where rep_id = v_rep and month = v_month;
  v_monthly := coalesce(v_monthly, 0);
  v_target := case when p_from = p_to then round(v_monthly / 26.0, 2) else v_monthly end;
  return jsonb_build_object(
    'target', v_target, 'sales', v_sales, 'gross', v_gross, 'discount', v_disc, 'bills', v_bills, 'cancelled', v_cancelled,
    'lines', v_lines, 'visits', v_visits, 'productive_calls', v_prod_calls, 'visit_shops', v_visit_shops, 'productive_shops', v_prod_shops,
    'total_shops', v_total_shops, 'asset_outlets', v_asset_out, 'asset_checked', v_asset_chk, 'items_sold', v_items_sold, 'total_items', v_total_items);
end $$;
grant execute on function public.rep_dashboard(date, date) to authenticated;

notify pgrst, 'reload schema';
