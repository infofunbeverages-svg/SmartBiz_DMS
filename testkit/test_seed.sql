-- TEST DATA for trying out Billing / Stock / Returns.
-- Safe to run more than once. Everything is named "TEST ..." so you can delete it later (test_cleanup.sql).
-- Uses the FIRST agency of your SmartBiz company. Change v_agency below if you want a different one.

do $$
declare
  v_company uuid := '7610fc27-347b-4790-a217-15b215cead81';
  v_agency  uuid;
  v_agency_name text;
  p record;
  s record;
begin
  select id, name into v_agency, v_agency_name from public.agencies where company_id = v_company order by created_at limit 1;
  if v_agency is null then raise exception 'No agency found for this company. Create an agency first (Agencies page).'; end if;

  -- products
  for p in select * from (values
      ('TEST-COLA-1L',  'TEST Cola 1L',     'Beverages', 250.00, 24),
      ('TEST-COLA-500', 'TEST Cola 500ml',  'Beverages', 140.00, 24),
      ('TEST-JUICE-1L', 'TEST Juice 1L',    'Beverages', 320.00, 12),
      ('TEST-WATER-1L', 'TEST Water 1L',    'Beverages',  90.00, 12),
      ('TEST-RICE-5KG', 'TEST Rice 5kg',    'Grocery',  1275.00,  4)
    ) as t(code, name, cat, price, per_case) loop
    if not exists (select 1 from public.products where company_id = v_company and code = p.code) then
      insert into public.products (company_id, name, code, category, price, bottles_per_case, stock_quantity, status)
      values (v_company, p.name, p.code, p.cat, p.price, p.per_case, 0, 'ACTIVE');
    end if;
  end loop;

  -- shops
  for s in select * from (values
      ('TEST Shop 1 (big credit)',  'Test Owner 1', 'Colombo', 100000.00),
      ('TEST Shop 2 (small credit)','Test Owner 2', 'Gampaha',   5000.00),
      ('TEST Shop 3 (cash only)',   'Test Owner 3', 'Kandy',         0.00)
    ) as t(name, owner, area, credit) loop
    if not exists (select 1 from public.shops where company_id = v_company and name = s.name) then
      insert into public.shops (company_id, agency_id, name, owner_name, area, credit_limit, outstanding, status)
      values (v_company, v_agency, s.name, s.owner, s.area, s.credit, 0, 'ACTIVE');
    end if;
  end loop;

  -- turn stock tracking on and give every TEST product 100 units (qty 20 for rice)
  update public.agencies set track_stock = true where id = v_agency;

  insert into public.agency_stock (company_id, agency_id, product_id, qty_on_hand, qty_reserved)
  select v_company, v_agency, pr.id, case when pr.code = 'TEST-RICE-5KG' then 20 else 100 end, 0
    from public.products pr
   where pr.company_id = v_company and pr.code like 'TEST-%'
  on conflict (agency_id, product_id) do update set qty_on_hand = excluded.qty_on_hand, qty_reserved = 0;

  raise notice 'Test data ready for agency: % (%)', v_agency_name, v_agency;
end $$;

-- what you should see now
select 'products' as what, count(*) from public.products where code like 'TEST-%'
union all select 'shops', count(*) from public.shops where name like 'TEST %'
union all select 'stock rows', count(*) from public.agency_stock s join public.products p on p.id = s.product_id where p.code like 'TEST-%';
