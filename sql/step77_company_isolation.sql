-- step77: every company sees only its own rows; reports can be filtered by rep
create or replace function public._my_company() returns uuid language sql stable security definer set search_path = public as $$
  select coalesce(p.company_id, a.company_id) from profiles p left join agencies a on a.id = p.agency_id where p.id = auth.uid() $$;
create or replace function public._row_is_mine(p_company uuid, p_agency uuid) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(get_my_role()::text = 'SUPER_ADMIN', false)
    or coalesce(p_company, (select company_id from agencies where id = p_agency), _my_company()) is not distinct from _my_company() $$;

do $$
declare t record;
begin
  for t in select c.relname as name,
      bool_or(a.attname = 'company_id' and a.atttypid = 'uuid'::regtype) has_co,
      bool_or(a.attname = 'agency_id' and a.atttypid = 'uuid'::regtype) has_ag
    from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
    where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relrowsecurity and c.relname not in ('profiles','companies')
    group by c.relname
    having bool_or(a.attname in ('company_id','agency_id') and a.atttypid = 'uuid'::regtype)
  loop
    execute format('drop policy if exists company_isolation on public.%I', t.name);
    execute format('create policy company_isolation on public.%I as restrictive for all to authenticated using (public._row_is_mine(%s, %s))',
      t.name, case when t.has_co then 'company_id' else 'null::uuid' end, case when t.has_ag then 'agency_id' else 'null::uuid' end);
  end loop;
end $$;
drop policy if exists company_isolation on public.companies;
create policy company_isolation on public.companies as restrictive for all to authenticated
  using (coalesce(public.get_my_role()::text = 'SUPER_ADMIN', false) or id = public._my_company());

do $$
declare s text;
begin
  if to_regprocedure('public.run_report(text,date,date,uuid)') is null then return; end if;
  s := pg_get_functiondef('public.run_report(text,date,date,uuid)'::regprocedure);
  s := replace(s, 'p_company uuid DEFAULT NULL::uuid)', 'p_company uuid DEFAULT NULL::uuid, p_rep uuid DEFAULT NULL::uuid)');
  s := replace(s, 'if v_role = ''SALES_REP'' then v_rep := auth.uid(); end if;',
    'if v_role = ''SALES_REP'' then v_rep := auth.uid(); else v_rep := p_rep; end if;');
  s := replace(s, 'else raise exception ''Unknown report'';', $new$when 'sales_source' then h := '{Sold by,Bills,Amount}'; q := q || 'select jsonb_build_array(coalesce(p.full_name, ''Direct (agency)''), count(*), sum((inv.j->>''net_amount'')::numeric)) from inv left join profiles p on p.id::text = inv.j->>''sales_rep_id'' where inv.d between $1 and $2 group by p.full_name order by 1';
  else raise exception 'Unknown report';$new$);
  drop function public.run_report(text, date, date, uuid);
  execute s;
  revoke all on function public.run_report(text,date,date,uuid,uuid) from public, anon;
  grant execute on function public.run_report(text,date,date,uuid,uuid) to authenticated;
  execute replace(pg_get_functiondef('public.report_list(uuid)'::regprocedure), '(''order_lines'',''Order download'')', '(''order_lines'',''Order download''),(''sales_source'',''Sales: by rep / direct'')');
end $$;
notify pgrst, 'reload schema';
