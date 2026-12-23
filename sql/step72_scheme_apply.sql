-- step72: apply discount schemes on bills (run after step71). Off until a company turns it on.
alter table public.companies add column if not exists schemes_auto boolean not null default false;

create or replace function public.apply_schemes(p_agency uuid, p_items jsonb) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare out jsonb := '[]'; it jsonb; s public.schemes; q numeric; price numeric; free numeric; pid uuid; co uuid;
  d date := (now() at time zone 'Asia/Colombo')::date;
begin
  select a.company_id into co from agencies a join companies c on c.id = a.company_id where a.id = p_agency and c.schemes_auto;
  if co is null then return p_items; end if;
  for it in select * from jsonb_array_elements(p_items) loop
    pid := (it->>'product_id')::uuid; q := (it->>'quantity')::numeric; price := (it->>'price')::numeric;
    s := null;
    if not coalesce((it->>'is_free')::boolean, false) then
      select * into s from schemes where company_id = co and product_id = pid and d between from_date and to_date and buy_qty <= q order by buy_qty desc limit 1;
    end if;
    if s.id is null then out := out || jsonb_build_array(it); continue; end if;
    if s.discount_pct > 0 then
      it := it || jsonb_build_object('discount', coalesce((it->>'discount')::numeric, 0) + round(q * price * s.discount_pct / 100, 2));
    end if;
    out := out || jsonb_build_array(it);
    free := floor(q / s.buy_qty) * s.free_qty;
    -- a free line typed by the user is kept as it is and no second one is added
    if free > 0 and not exists (select 1 from jsonb_array_elements(p_items) x where x->>'product_id' = pid::text and coalesce((x->>'is_free')::boolean, false)) then
      out := out || jsonb_build_array(jsonb_build_object('product_id', pid, 'quantity', free, 'price', price, 'discount', 0, 'is_free', true));
    end if;
  end loop;
  return out;
end $$;

do $$
declare s text; mark text := 'if v_role not in (''SUPER_ADMIN'',''ADMIN'',''AGENCY_OWNER''';
begin
  s := pg_get_functiondef('public.create_invoice(uuid,uuid,uuid,jsonb,boolean,numeric,text,numeric,text)'::regprocedure);
  if position('apply_schemes' in s) = 0 then
    if position(mark in s) = 0 then raise exception 'create_invoice is different from expected; nothing changed'; end if;
    execute replace(s, mark, 'p_items := public.apply_schemes(p_agency_id, p_items);
  ' || mark);
  end if;
  -- free goods from a scheme must also be on the lorry
  s := pg_get_functiondef('public.lorry_bill(uuid,uuid,jsonb,text,text,uuid)'::regprocedure);
  if position('scheme free' in s) = 0 then
    execute replace(s, 'insert into lorry_bills values', 'if exists (select 1 from lorry_stock(p_load) z where z.qty < 0) then raise exception ''Not enough on the lorry for the scheme free quantity''; end if;
    insert into lorry_bills values');
  end if;
end $$;
revoke all on function public.apply_schemes(uuid, jsonb) from public, anon, authenticated;
notify pgrst, 'reload schema';
