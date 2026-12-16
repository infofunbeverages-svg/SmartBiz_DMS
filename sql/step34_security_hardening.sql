-- step34: security hardening (safe to run again)
--  1) nobody except the Super Admin can create / promote / change / delete a SUPER_ADMIN account,
--     and ordinary users cannot change their own role / company / agency / status
--  2) a logged-in user can read only HIS OWN company (Super Admin: all)
--  3) internal helper functions cannot be called from outside (REST API)
--  4) the anonymous (not logged in) role can call ONLY the two phone-activation functions

-- ---------------------------------------------------------------------
-- 1) profiles guard
-- ---------------------------------------------------------------------
create or replace function public._profiles_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_role text; r_old text; r_new text;
begin
  if auth.uid() is null then return coalesce(new, old); end if;      -- SQL editor / service role / signup trigger
  v_role := public.get_my_role()::text;
  if v_role = 'SUPER_ADMIN' then return coalesce(new, old); end if;

  if tg_op = 'DELETE' then
    if old.role::text = 'SUPER_ADMIN' then raise exception 'Only the Super Admin can remove a Super Admin account'; end if;
    return old;
  end if;
  if tg_op = 'INSERT' then
    if new.role::text = 'SUPER_ADMIN' then raise exception 'Only the Super Admin can create a Super Admin account'; end if;
    return new;
  end if;

  r_old := old.role::text; r_new := new.role::text;
  if r_old = 'SUPER_ADMIN' or r_new = 'SUPER_ADMIN' then raise exception 'Only the Super Admin can change a Super Admin account'; end if;
  if new.id is distinct from old.id then raise exception 'Cannot change the account id'; end if;

  if v_role <> 'ADMIN' then
    -- an agency owner may only REMOVE a member of his own agency (agency_id -> null)
    if v_role = 'AGENCY_OWNER' and new.agency_id is null and old.agency_id is not distinct from public.my_agency_id()
       and new.role is not distinct from old.role and new.company_id is not distinct from old.company_id
       and new.status is not distinct from old.status then
      return new;
    end if;
    if new.role is distinct from old.role or new.company_id is distinct from old.company_id
       or new.agency_id is distinct from old.agency_id or new.status is distinct from old.status then
      raise exception 'You cannot change role, company, agency or status';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_profiles_guard on public.profiles;
create trigger trg_profiles_guard before insert or update or delete on public.profiles for each row execute function public._profiles_guard();

-- ---------------------------------------------------------------------
-- 2) companies: own company only (Super Admin: all)
-- ---------------------------------------------------------------------
drop policy if exists companies_read_auth on public.companies;
drop policy if exists companies_read_own on public.companies;
create policy companies_read_own on public.companies for select to authenticated
  using (public.get_my_role()::text = 'SUPER_ADMIN' or id = public.get_my_company_id());

-- ---------------------------------------------------------------------
-- 3 + 4) function execute rights
-- ---------------------------------------------------------------------
do $$
declare r record;
begin
  -- internal helpers: only other (SECURITY DEFINER) functions may call them
  for r in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname in ('_reverse_shop_payment','_ensure_stock_row','_release_item','_super_log','_gen_device_code')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', r.sig);
  end loop;

  -- everything else: logged-in users only (not anonymous), except the two phone-activation functions
  for r in select p.oid::regprocedure as sig, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.prokind = 'f'
              and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
              and p.proname not in ('_reverse_shop_payment','_ensure_stock_row','_release_item','_super_log','_gen_device_code')
  loop
    execute format('revoke execute on function %s from public, anon', r.sig);
    execute format('grant execute on function %s to authenticated', r.sig);
    if r.proname in ('activate_device', 'check_device') then
      execute format('grant execute on function %s to anon', r.sig);
    end if;
  end loop;
end $$;

-- new functions created later are not callable by anonymous users by default
alter default privileges in schema public revoke execute on functions from anon;
alter default privileges in schema public revoke execute on functions from public;

notify pgrst, 'reload schema';
