-- Step 30: Super Admin control panel  (run after step29; safe to re-run)
--   * block / unblock a company (subscription) and an agency
--   * switch company (support view) and switch back
--   * list / delete company admins
--   * subscription plans (price list) + extend a subscription
--   * audit log of everything above

create or replace function public._require_super() returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if public.get_my_role()::text <> 'SUPER_ADMIN' then raise exception 'Only the Super Admin can do this'; end if;
end $$;

alter table public.agencies add column if not exists is_blocked boolean not null default false;
alter table public.agencies add column if not exists blocked_reason text;
alter table public.agencies add column if not exists blocked_at timestamptz;
alter table public.profiles add column if not exists home_company_id uuid;

-- ---------- audit log ----------
create table if not exists public.super_admin_log (
  id uuid primary key default gen_random_uuid(),
  actor uuid,
  action text not null,
  company_id uuid,
  agency_id uuid,
  target_user uuid,
  note text,
  created_at timestamptz not null default now()
);
alter table public.super_admin_log enable row level security;
drop policy if exists super_admin_log_read on public.super_admin_log;
create policy super_admin_log_read on public.super_admin_log for select to authenticated
  using (public.get_my_role()::text = 'SUPER_ADMIN');

create or replace function public._super_log(p_action text, p_company uuid, p_agency uuid, p_user uuid, p_note text)
returns void language sql security definer set search_path = public as $$
  insert into public.super_admin_log (actor, action, company_id, agency_id, target_user, note)
  values (auth.uid(), p_action, p_company, p_agency, p_user, p_note)
$$;

-- ---------- subscription plans ----------
create table if not exists public.subscription_plans (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  price_per_month numeric not null default 0,
  description text,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.subscription_plans enable row level security;
drop policy if exists subscription_plans_super on public.subscription_plans;
create policy subscription_plans_super on public.subscription_plans for all to authenticated
  using (public.get_my_role()::text = 'SUPER_ADMIN') with check (public.get_my_role()::text = 'SUPER_ADMIN');
insert into public.subscription_plans (name, price_per_month, description) values
  ('Basic', 0, 'Starter plan'), ('Standard', 0, 'Standard plan'), ('Premium', 0, 'Full plan')
on conflict (name) do nothing;

-- ---------- blocked agency: refuse new transactions + show the block screen ----------
create or replace function public._my_agency_blocked() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select a.is_blocked from public.agencies a join public.profiles p on p.agency_id = a.id where p.id = auth.uid()), false)
$$;

create or replace function public._block_if_expired() returns trigger
language plpgsql security definer set search_path = public as $$
declare st jsonb;
begin
  if public.get_my_role()::text = 'SUPER_ADMIN' then return new; end if;
  if public._my_agency_blocked() then
    raise exception 'This agency has been blocked. New entries are not allowed. Please contact SmartBiz.';
  end if;
  st := public.subscription_state(public._my_company());
  if st->>'state' = 'BLOCKED' then
    raise exception 'Subscription expired. New entries are blocked until the subscription is renewed.';
  end if;
  return new;
end $$;

create or replace function public.my_subscription() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if public.get_my_role()::text = 'SUPER_ADMIN' then return jsonb_build_object('state','ACTIVE','exempt',true); end if;
  if public._my_agency_blocked() then
    return jsonb_build_object('state','BLOCKED','agency_blocked',true,'message','Your agency has been blocked. Please contact SmartBiz.');
  end if;
  return public.subscription_state(public._my_company());
end $$;

-- ---------- overview lists ----------
create or replace function public.super_companies() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public._require_super();
  return coalesce((select jsonb_agg(x order by x->>'name') from (
    select jsonb_build_object(
      'id', c.id, 'name', c.name, 'phone', c.phone,
      'admins',   (select count(*) from public.profiles p where p.company_id = c.id and p.role::text = 'ADMIN'),
      'users',    (select count(*) from public.profiles p where p.company_id = c.id),
      'agencies', (select count(*) from public.agencies a where a.company_id = c.id),
      'blocked_agencies', (select count(*) from public.agencies a where a.company_id = c.id and a.is_blocked),
      'plan', s.plan, 'price', s.price_per_month, 'sub_status', s.status, 'period_end', s.period_end,
      'sub', public.subscription_state(c.id)) as x
    from public.companies c left join public.subscriptions s on s.company_id = c.id) t), '[]'::jsonb);
end $$;

create or replace function public.super_agencies(p_company uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public._require_super();
  return coalesce((select jsonb_agg(x order by x->>'company_name', x->>'name') from (
    select jsonb_build_object(
      'id', a.id, 'name', a.name, 'code', a.code, 'area', a.area,
      'company_id', a.company_id, 'company_name', c.name,
      'is_blocked', a.is_blocked, 'blocked_reason', a.blocked_reason, 'blocked_at', a.blocked_at,
      'users', (select count(*) from public.profiles p where p.agency_id = a.id)) as x
    from public.agencies a left join public.companies c on c.id = a.company_id
    where p_company is null or a.company_id = p_company) t), '[]'::jsonb);
end $$;

create or replace function public.list_company_admins() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public._require_super();
  return coalesce((select jsonb_agg(x order by x->>'company_name', x->>'full_name') from (
    select jsonb_build_object(
      'id', p.id, 'full_name', p.full_name, 'email', p.email, 'phone', p.phone, 'status', p.status,
      'company_id', p.company_id, 'company_name', c.name, 'created_at', p.created_at) as x
    from public.profiles p left join public.companies c on c.id = p.company_id
    where p.role::text = 'ADMIN') t), '[]'::jsonb);
end $$;

-- ---------- actions ----------
create or replace function public.set_agency_blocked(p_agency uuid, p_blocked boolean, p_reason text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_co uuid;
begin
  perform public._require_super();
  select company_id into v_co from public.agencies where id = p_agency;
  if not found then raise exception 'Agency not found'; end if;
  update public.agencies set is_blocked = p_blocked,
         blocked_reason = case when p_blocked then nullif(btrim(p_reason), '') else null end,
         blocked_at = case when p_blocked then now() else null end
   where id = p_agency;
  perform public._super_log(case when p_blocked then 'AGENCY_BLOCK' else 'AGENCY_UNBLOCK' end, v_co, p_agency, null, p_reason);
end $$;

create or replace function public.set_company_blocked(p_company uuid, p_blocked boolean, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  perform public._require_super();
  if not exists (select 1 from public.companies where id = p_company) then raise exception 'Company not found'; end if;
  insert into public.subscriptions (company_id, status, period_end, notes)
  values (p_company, case when p_blocked then 'SUSPENDED' else 'ACTIVE' end, current_date + case when p_blocked then 0 else 30 end, nullif(btrim(p_note), ''))
  on conflict (company_id) do update
     set status = excluded.status, updated_at = now(), notes = coalesce(excluded.notes, public.subscriptions.notes);
  perform public._super_log(case when p_blocked then 'COMPANY_BLOCK' else 'COMPANY_UNBLOCK' end, p_company, null, null, p_note);
  return public.subscription_state(p_company);   -- an expired period still shows BLOCKED: extend it too
end $$;

create or replace function public.extend_subscription(p_company uuid, p_days int, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  perform public._require_super();
  if p_days is null or p_days < 1 or p_days > 366 then raise exception 'Days must be between 1 and 366'; end if;
  insert into public.subscriptions (company_id, status, period_end) values (p_company, 'ACTIVE', current_date + p_days)
  on conflict (company_id) do update
     set period_end = greatest(public.subscriptions.period_end, current_date) + p_days,
         status = case when public.subscriptions.status in ('SUSPENDED','CANCELLED') then 'ACTIVE' else public.subscriptions.status end,
         updated_at = now();
  perform public._super_log('SUBSCRIPTION_EXTEND', p_company, null, null, p_days::text || ' days. ' || coalesce(p_note, ''));
  return public.subscription_state(p_company);
end $$;

-- support view: the Super Admin steps into a company (null = back to the home company)
create or replace function public.switch_company(p_company uuid default null) returns void
language plpgsql security definer set search_path = public as $$
declare v_cur uuid; v_home uuid;
begin
  perform public._require_super();
  select company_id, home_company_id into v_cur, v_home from public.profiles where id = auth.uid();
  if p_company is null then
    if v_home is null then return; end if;
    update public.profiles set company_id = v_home, home_company_id = null where id = auth.uid();
    perform public._super_log('SWITCH_BACK', v_home, null, null, null);
  else
    if not exists (select 1 from public.companies where id = p_company) then raise exception 'Company not found'; end if;
    v_home := coalesce(v_home, v_cur);
    update public.profiles set company_id = p_company, home_company_id = case when p_company = v_home then null else v_home end where id = auth.uid();
    perform public._super_log('SWITCH', p_company, null, null, null);
  end if;
end $$;

create or replace function public.my_switch_state() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare p public.profiles;
begin
  if public.get_my_role()::text <> 'SUPER_ADMIN' then return jsonb_build_object('switched', false); end if;
  select * into p from public.profiles where id = auth.uid();
  return jsonb_build_object('switched', p.home_company_id is not null, 'company_id', p.company_id,
    'company_name', (select name from public.companies where id = p.company_id),
    'home_company_id', p.home_company_id);
end $$;

-- remove a company admin: really delete the login if possible, otherwise deactivate + ban it
create or replace function public.delete_company_admin(p_user uuid) returns text
language plpgsql security definer set search_path = public as $$
declare v_role text; v_co uuid;
begin
  perform public._require_super();
  select role::text, company_id into v_role, v_co from public.profiles where id = p_user;
  if v_role is distinct from 'ADMIN' then raise exception 'This user is not a company admin'; end if;
  begin
    delete from public.profiles where id = p_user;
    delete from auth.users where id = p_user;
    perform public._super_log('ADMIN_DELETE', v_co, null, p_user, null);
    return 'DELETED';
  exception when foreign_key_violation then
    update public.profiles set status = 'INACTIVE' where id = p_user;
    update auth.users set banned_until = 'infinity' where id = p_user;
    perform public._super_log('ADMIN_DEACTIVATE', v_co, null, p_user, 'has history, could not delete');
    return 'DEACTIVATED';
  end;
end $$;

grant execute on function public.super_companies() to authenticated;
grant execute on function public.super_agencies(uuid) to authenticated;
grant execute on function public.list_company_admins() to authenticated;
grant execute on function public.set_agency_blocked(uuid, boolean, text) to authenticated;
grant execute on function public.set_company_blocked(uuid, boolean, text) to authenticated;
grant execute on function public.extend_subscription(uuid, int, text) to authenticated;
grant execute on function public.switch_company(uuid) to authenticated;
grant execute on function public.my_switch_state() to authenticated;
grant execute on function public.delete_company_admin(uuid) to authenticated;
notify pgrst, 'reload schema';
