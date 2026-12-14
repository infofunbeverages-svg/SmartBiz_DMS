-- Move the TEST shops + TEST items (from testkit/test_seed.sql) to ONE agency,
-- put the shops on a route, and give that route to a rep so the app shows them.
-- Edit the 3 names below, run in Supabase SQL Editor. Safe to run again.
do $$
declare
  v_agency_name text := 'Agency 001';        -- agency that should own the test data
  v_route_name  text := 'Test Route';        -- route the TEST shops go on
  v_rep_login   text := 'RepAgency001';      -- the rep's username (or full email)
  v_company uuid := '7610fc27-347b-4790-a217-15b215cead81';
  v_agency uuid; v_route uuid; v_rep uuid; v_email text; n_shops int; n_stock int;
begin
  select id into v_agency from public.agencies
   where company_id = v_company and (name ilike v_agency_name or name ilike '%'||v_agency_name||'%')
   order by (name ilike v_agency_name) desc, created_at limit 1;
  if v_agency is null then raise exception 'Agency "%" not found', v_agency_name; end if;

  v_email := case when position('@' in v_rep_login) > 0 then lower(v_rep_login)
                  else lower(regexp_replace(v_rep_login, '[^a-zA-Z0-9._-]', '', 'g')) || '@smartbiz-dms.pages.dev' end;
  select id into v_rep from public.profiles where lower(email) = v_email limit 1;
  if v_rep is null then raise exception 'Rep "%" (%) not found in profiles', v_rep_login, v_email; end if;

  select id into v_route from public.routes
   where name ilike v_route_name and (agency_id = v_agency or agency_id is null)
   order by (agency_id = v_agency) desc nulls last limit 1;
  if v_route is null then raise exception 'Route "%" not found for this agency. Create it on the Routes page first.', v_route_name; end if;

  -- route -> this agency + this rep
  update public.routes set agency_id = v_agency, company_id = v_company, sales_rep_id = v_rep, is_active = true where id = v_route;

  -- TEST shops -> this agency + this route
  update public.shops set agency_id = v_agency, route_id = v_route where name like 'TEST %';
  get diagnostics n_shops = row_count;

  -- TEST items: stock for this agency (100 units, rice 20) and stock tracking on
  update public.agencies set track_stock = true where id = v_agency;
  insert into public.agency_stock (company_id, agency_id, product_id, qty_on_hand, qty_reserved)
  select v_company, v_agency, pr.id, case when pr.code = 'TEST-RICE-5KG' then 20 else 100 end, 0
    from public.products pr where pr.company_id = v_company and pr.code like 'TEST-%'
  on conflict (agency_id, product_id) do update set qty_on_hand = excluded.qty_on_hand, qty_reserved = 0;
  get diagnostics n_stock = row_count;

  raise notice 'Done: % TEST shops and % TEST items now belong to "%"; route "%" is assigned to %.', n_shops, n_stock, v_agency_name, v_route_name, v_email;
end $$;

-- check
select s.name as shop, a.name as agency, r.name as route
  from public.shops s left join public.agencies a on a.id = s.agency_id left join public.routes r on r.id = s.route_id
 where s.name like 'TEST %' order by s.name;

-- stock of the TEST items per agency (an agency sees quantities only where it has a stock row)
select a.name as agency, pr.code, pr.name as item, coalesce(st.qty_on_hand, 0) as qty_on_hand
  from public.products pr
  cross join public.agencies a
  left join public.agency_stock st on st.product_id = pr.id and st.agency_id = a.id
 where pr.code like 'TEST-%' and a.company_id = pr.company_id
 order by a.name, pr.code;
