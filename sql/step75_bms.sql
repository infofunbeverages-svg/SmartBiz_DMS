-- step75: BMS invoices become "goods on the way" for DMS agencies (run after step74)
alter table public.company_orders add column if not exists external_ref text unique;
create table if not exists public.bms_config (company_id uuid primary key, bms_company_id text not null);
create table if not exists public.bms_agency_map (company_id uuid not null, bms_id text not null, agency_id uuid not null references public.agencies(id), primary key (company_id, bms_id));
create table if not exists public.bms_product_map (company_id uuid not null, bms_id text not null, product_id uuid not null references public.products(id),
  per_unit numeric not null default 1 check (per_unit > 0), primary key (company_id, bms_id));
do $$
declare t text;
begin
  foreach t in array array['bms_config','bms_agency_map','bms_product_map'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists admin_all on public.%I', t);
    execute format('create policy admin_all on public.%I for all to authenticated using (_hr_ok(company_id)) with check (_hr_ok(company_id))', t);
  end loop;
end $$;

-- p_items: [{id, bottles}] ; called only by the bms-sync function
create or replace function public.bms_import(p_company uuid, p_ref text, p_order_no text, p_customer text, p_items jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare ag uuid; o uuid; n int;
begin
  select m.agency_id into ag from bms_agency_map m join agencies a on a.id = m.agency_id where m.company_id = p_company and m.bms_id = p_customer and a.company_id = p_company;
  if ag is null then raise exception 'Link this BMS customer to an agency first'; end if;
  if jsonb_array_length(p_items) = 0 or exists (select 1 from jsonb_array_elements(p_items) i
      where not exists (select 1 from bms_product_map m where m.company_id = p_company and m.bms_id = i->>'id')) then
    raise exception 'Link all BMS items to products first'; end if;
  if exists (select 1 from company_orders where external_ref = p_ref) then raise exception 'This invoice is already imported'; end if;
  insert into company_orders (company_id, agency_id, order_no, status, notes, external_ref, dispatched_at)
    values (p_company, ag, 'BMS-' || p_order_no || '-' || left(p_ref, 4), 'PENDING', 'From BMS invoice ' || p_order_no, p_ref, now()) returning id into o;
  insert into company_order_items (order_id, product_id, product_name, qty_requested, qty_approved, qty_dispatched)
    select o, p.id, p.name, q, q, q from (select m.product_id, round(sum((i->>'bottles')::numeric / m.per_unit), 3) q
      from jsonb_array_elements(p_items) i join bms_product_map m on m.company_id = p_company and m.bms_id = i->>'id' group by 1) x
    join products p on p.id = x.product_id where q > 0;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'The invoice has no quantities'; end if;
  update company_orders set status = 'IN_TRANSIT' where id = o;
  return o;
end $$;
revoke all on function public.bms_import(uuid,text,text,text,jsonb) from public, anon, authenticated;
grant execute on function public.bms_import(uuid,text,text,text,jsonb) to service_role;

-- shortages of BMS goods must not be added to a DMS warehouse
do $$
declare s text := pg_get_functiondef('public.receive_company_order(uuid,jsonb,text)'::regprocedure);
begin
  if position('external_ref' in s) = 0 then
    if position('and is_company_warehouse limit 1' in s) = 0 then raise exception 'receive_company_order is different from expected'; end if;
    execute replace(s, 'and is_company_warehouse limit 1', 'and is_company_warehouse and o.external_ref is null limit 1');
  end if;
end $$;
notify pgrst, 'reload schema';
