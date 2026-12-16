-- SmartBiz: one-time FIX for the SFA app (safe to run again)
--  1) make sure every shops column the app writes exists, and refresh the API schema cache
--     (fixes: "Could not find the 'mobile_numbers' column of 'shops' in the schema cache")
--  2) move the TEST shops + TEST items to "Agency 001" (and its Test Route / rep if they exist)

-- ---------- 1) columns ----------
alter table public.shops add column if not exists mobile_numbers text[] not null default '{}';
alter table public.shops add column if not exists land_numbers text[] not null default '{}';
alter table public.shops add column if not exists owner_name text;
alter table public.shops add column if not exists purchasing_person text;
alter table public.shops add column if not exists purchasing_person_phone text;
alter table public.shops add column if not exists address_line2 text;
alter table public.shops add column if not exists town text;
alter table public.shops add column if not exists area text;
alter table public.shops add column if not exists br_number text;
alter table public.shops add column if not exists nic_number text;
alter table public.shops add column if not exists shop_type text;
alter table public.shops add column if not exists shop_class text;
alter table public.shops add column if not exists channel text;
alter table public.shops add column if not exists route_id uuid;
alter table public.shops add column if not exists photo_paths text[] not null default '{}';
alter table public.shops add column if not exists document_paths text[] not null default '{}';
alter table public.shops add column if not exists gps_captured_at timestamptz;
alter table public.shops add column if not exists credit_days int not null default 0;
alter table public.shops add column if not exists outstanding numeric not null default 0;
alter table public.shops add column if not exists special_notes text;
alter table public.shops add column if not exists is_closed boolean not null default false;
alter table public.shops add column if not exists closed_at timestamptz;
alter table public.shops add column if not exists closed_reason text;
alter table public.shops add column if not exists closed_by uuid;
notify pgrst, 'reload schema';

-- ---------- 2) TEST data -> Agency 001 ----------
do $$
declare
  v_agency_name text := 'Agency 001';
  v_route_name  text := 'Test Route';
  v_rep_login   text := 'RepAgency001';
  v_company uuid := '7610fc27-347b-4790-a217-15b215cead81';
  v_agency uuid; v_route uuid; v_rep uuid; v_email text; n_shops int := 0; n_items int := 0; pr record;
begin
  select id into v_agency from public.agencies
   where company_id = v_company and name ilike '%' || v_agency_name || '%'
   order by (name ilike v_agency_name) desc, created_at limit 1;
  if v_agency is null then raise exception 'Agency "%" not found - check the name on the Agencies page', v_agency_name; end if;

  v_email := lower(regexp_replace(v_rep_login, '[^a-zA-Z0-9._-]', '', 'g')) || '@smartbiz-dms.pages.dev';
  select id into v_rep from public.profiles where lower(email) = v_email limit 1;
  select id into v_route from public.routes where name ilike v_route_name and (agency_id = v_agency or agency_id is null)
   order by (agency_id = v_agency) desc nulls last limit 1;

  if v_route is not null then
    update public.routes set agency_id = v_agency, company_id = v_company, is_active = true,
           sales_rep_id = coalesce(v_rep, sales_rep_id) where id = v_route;
  else
    raise notice 'Route "%" not found - shops will have no route (create it on the Routes page, then run this again)', v_route_name;
  end if;
  if v_rep is null then raise notice 'Rep "%" not found - route was not assigned to a rep', v_rep_login; end if;

  update public.shops set agency_id = v_agency, route_id = coalesce(v_route, route_id) where name like 'TEST %';
  get diagnostics n_shops = row_count;

  update public.agencies set track_stock = true where id = v_agency;
  for pr in select id, code from public.products where company_id = v_company and code like 'TEST-%' loop
    update public.agency_stock set qty_on_hand = case when pr.code = 'TEST-RICE-5KG' then 20 else 100 end, qty_reserved = 0
     where agency_id = v_agency and product_id = pr.id;
    if not found then
      insert into public.agency_stock (company_id, agency_id, product_id, qty_on_hand, qty_reserved)
      values (v_company, v_agency, pr.id, case when pr.code = 'TEST-RICE-5KG' then 20 else 100 end, 0);
    end if;
    n_items := n_items + 1;
  end loop;

  raise notice 'DONE: % TEST shops and % TEST items now belong to "%".', n_shops, n_items, v_agency_name;
end $$;

-- ---------- check ----------
select s.name as shop, a.name as agency, r.name as route
  from public.shops s left join public.agencies a on a.id = s.agency_id left join public.routes r on r.id = s.route_id
 where s.name like 'TEST %' order by s.name;

select a.name as agency, pr.code, pr.name as item, coalesce(st.qty_on_hand, 0) as qty_on_hand
  from public.products pr cross join public.agencies a
  left join public.agency_stock st on st.product_id = pr.id and st.agency_id = a.id
 where pr.code like 'TEST-%' and a.company_id = pr.company_id and a.name ilike '%001%'
 order by pr.code;
