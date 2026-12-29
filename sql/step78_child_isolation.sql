-- step78: tables without company_id / agency_id follow their parent row (run after step77)
create or replace function public._parent_is_mine(p_parent text, p_id uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare ok boolean;
begin
  if coalesce(get_my_role()::text = 'SUPER_ADMIN', false) or p_id is null then return true; end if;
  execute format('select _row_is_mine((to_jsonb(x)->>''company_id'')::uuid, (to_jsonb(x)->>''agency_id'')::uuid) from public.%I x where x.id = $1', p_parent)
    into ok using p_id;
  return coalesce(ok, false);
end $$;

do $$
declare t record; col text; parent text;
begin
  for t in select c.oid, c.relname as name from pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relrowsecurity
      and c.relname not in ('profiles','companies','keepalive','sms_settings','subscription_plans')
      and not exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname in ('company_id','agency_id') and not a.attisdropped)
  loop
    col := null;
    -- a parent that carries the company, else the person who owns the row
    select a.attname, p.relname into col, parent from pg_constraint k
      join pg_class p on p.oid = k.confrelid
      join pg_attribute a on a.attrelid = k.conrelid and a.attnum = k.conkey[1]
      where k.conrelid = t.oid and k.contype = 'f' and a.atttypid = 'uuid'::regtype and p.relnamespace = 'public'::regnamespace and p.relname <> 'products'
        and exists (select 1 from pg_attribute x where x.attrelid = p.oid and x.attname in ('company_id','agency_id') and not x.attisdropped)
      order by (p.relname = 'profiles'), a.attnotnull desc, a.attnum limit 1;
    if col is null then
      select a.attname, 'profiles' into col, parent from pg_attribute a
        where a.attrelid = t.oid and a.attname in ('sales_rep_id','rep_id','user_id') and a.atttypid = 'uuid'::regtype limit 1;
    end if;
    execute format('drop policy if exists company_isolation on public.%I', t.name);
    if col is not null then
      execute format('create policy company_isolation on public.%I as restrictive for all to authenticated using (public._parent_is_mine(%L, %I))', t.name, parent, col);
    end if;
  end loop;
end $$;
notify pgrst, 'reload schema';

-- anything listed here is still not separated
select c.relname as not_isolated from pg_class c
where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
  and not exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname and p.policyname in ('company_isolation','profiles_hide_super'))
order by 1;
