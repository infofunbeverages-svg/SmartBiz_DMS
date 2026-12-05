-- STEP 23: rep targets vs achievement (+ KPIs) and leave requests.  Run once after step22.

-- helper: may the caller manage this rep?
create or replace function public._can_manage_rep(p_rep uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare v_role text := public.get_my_role()::text; r record; v_rep_company uuid;
begin
  if v_role = 'SUPER_ADMIN' then return true; end if;
  select p.agency_id, coalesce(p.company_id, (select a.company_id from agencies a where a.id = p.agency_id)) as company_id
    into r from profiles p where p.id = p_rep;
  if r.company_id is null and r.agency_id is null then return false; end if;
  v_rep_company := r.company_id;
  if v_role in ('ADMIN','SALES_MANAGER','SALES_ADMIN','AREA_SALES_MANAGER','REGIONAL_MANAGER') then
    return v_rep_company is not distinct from public.get_my_company_id();
  end if;
  if v_role = 'AGENCY_OWNER' then return r.agency_id is not distinct from public.my_agency_id(); end if;
  return false;
end $$;

-- ---------- targets ----------
create table if not exists public.rep_targets (
  id uuid primary key default gen_random_uuid(),
  company_id uuid, agency_id uuid,
  rep_id uuid not null,
  month date not null,                       -- first day of the month
  sales_target numeric not null default 0,
  visit_target int not null default 0,
  productive_target int not null default 0,
  new_shop_target int not null default 0,
  set_by uuid default auth.uid(),
  updated_at timestamptz not null default now(),
  unique (rep_id, month)
);
alter table public.rep_targets enable row level security;
drop policy if exists rep_targets_select on public.rep_targets;
create policy rep_targets_select on public.rep_targets for select to authenticated
  using (rep_id = auth.uid() or public._can_manage_rep(rep_id));

create or replace function public.set_rep_target(p_rep uuid, p_month date, p_sales numeric, p_visits int, p_productive int, p_new_shops int)
returns void language plpgsql security definer set search_path = public as $$
declare ag uuid; co uuid;
begin
  if not public._can_manage_rep(p_rep) then raise exception 'You cannot set targets for this rep'; end if;
  if public.get_my_role()::text = 'SALES_REP' then raise exception 'Not allowed'; end if;
  select p.agency_id, coalesce(p.company_id, (select a.company_id from agencies a where a.id = p.agency_id)) into ag, co from profiles p where p.id = p_rep;
  insert into public.rep_targets (company_id, agency_id, rep_id, month, sales_target, visit_target, productive_target, new_shop_target, set_by, updated_at)
  values (co, ag, p_rep, date_trunc('month', p_month)::date, greatest(coalesce(p_sales,0),0), greatest(coalesce(p_visits,0),0),
          greatest(coalesce(p_productive,0),0), greatest(coalesce(p_new_shops,0),0), auth.uid(), now())
  on conflict (rep_id, month) do update
     set sales_target = excluded.sales_target, visit_target = excluded.visit_target, productive_target = excluded.productive_target,
         new_shop_target = excluded.new_shop_target, set_by = auth.uid(), updated_at = now();
end $$;

create or replace function public.report_targets(p_month date, p_agency uuid default null)
returns jsonb language plpgsql stable security invoker set search_path = public as $$
declare s date := date_trunc('month', p_month)::date; e date := (date_trunc('month', p_month) + interval '1 month - 1 day')::date; r jsonb;
begin
  select coalesce(jsonb_agg(x order by (x->>'name')), '[]'::jsonb) into r from (
    select jsonb_build_object(
      'rep_id', p.id, 'name', coalesce(p.full_name, '(rep)'),
      'sales_target', coalesce(t.sales_target,0), 'visit_target', coalesce(t.visit_target,0),
      'productive_target', coalesce(t.productive_target,0), 'new_shop_target', coalesce(t.new_shop_target,0),
      'sales', coalesce(inv.sales,0), 'bills', coalesce(inv.bills,0),
      'lines_per_bill', case when coalesce(inv.bills,0) > 0 then round(coalesce(ln.lines,0)::numeric / inv.bills, 1) else 0 end,
      'visits', coalesce(v.visits,0), 'productive', coalesce(v.productive,0),
      'productive_pct', case when coalesce(v.visits,0) > 0 then round(100.0 * v.productive / v.visits, 1) else 0 end,
      'coverage_pct', case when coalesce(sh.total,0) > 0 then round(100.0 * coalesce(v.shops,0) / sh.total, 1) else 0 end,
      'new_shops', coalesce(ns.n,0)) x
    from profiles p
    left join rep_targets t on t.rep_id = p.id and t.month = s
    left join lateral (
      select sum(i.total_amount - coalesce(i.discount,0)) as sales, count(*) as bills
        from invoices i where i.sales_rep_id = p.id and coalesce(i.channel,'REP') = 'REP' and i.date between s and e
         and coalesce(i.status,'ACTIVE') <> 'CANCELLED') inv on true
    left join lateral (
      select count(*) as lines
        from invoice_items ii join invoices i on i.id = ii.invoice_id
       where i.sales_rep_id = p.id and coalesce(i.channel,'REP') = 'REP' and i.date between s and e
         and coalesce(i.status,'ACTIVE') <> 'CANCELLED' and coalesce(ii.is_free,0) = 0) ln on true
    left join lateral (
      select count(*) as visits, count(*) filter (where status = 'PRODUCTIVE') as productive, count(distinct shop_id) as shops
        from sfa_visits where sales_rep_id = p.id and visit_date between s and e) v on true
    left join lateral (select count(*) as total from shops where agency_id = p.agency_id and coalesce(activation_status,'ACTIVE') = 'ACTIVE') sh on true
    left join lateral (select count(*) as n from shops where registered_by = p.id and created_at::date between s and e) ns on true
    where p.role::text = 'SALES_REP' and (p_agency is null or p.agency_id = p_agency)
  ) q;
  return r;
end $$;
grant execute on function public.report_targets(date, uuid) to authenticated;

-- ---------- leave ----------
create table if not exists public.leave_requests (
  id uuid primary key default gen_random_uuid(),
  company_id uuid, agency_id uuid,
  user_id uuid not null default auth.uid(),
  leave_type text not null default 'CASUAL' check (leave_type in ('CASUAL','SICK','ANNUAL','NO_PAY','OTHER')),
  from_date date not null, to_date date not null,
  days numeric not null,
  reason text,
  status text not null default 'PENDING' check (status in ('PENDING','APPROVED','REJECTED','CANCELLED')),
  decided_by uuid, decided_at timestamptz, decision_note text,
  created_at timestamptz not null default now()
);
create index if not exists leave_requests_user on public.leave_requests (user_id, from_date);
alter table public.leave_requests enable row level security;
drop policy if exists leave_requests_select on public.leave_requests;
create policy leave_requests_select on public.leave_requests for select to authenticated
  using (user_id = auth.uid() or public._can_manage_rep(user_id));

create or replace function public.request_leave(p_type text, p_from date, p_to date, p_reason text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare ag uuid; co uuid; v_id uuid; v_days numeric;
begin
  if p_from is null or p_to is null or p_to < p_from then raise exception 'Check the leave dates'; end if;
  if exists (select 1 from leave_requests where user_id = auth.uid() and status in ('PENDING','APPROVED') and from_date <= p_to and to_date >= p_from) then
    raise exception 'You already have leave in these dates';
  end if;
  v_days := (p_to - p_from) + 1;
  select p.agency_id, coalesce(p.company_id, (select a.company_id from agencies a where a.id = p.agency_id)) into ag, co from profiles p where p.id = auth.uid();
  insert into leave_requests (company_id, agency_id, user_id, leave_type, from_date, to_date, days, reason)
  values (co, ag, auth.uid(), upper(coalesce(p_type,'CASUAL')), p_from, p_to, v_days, nullif(p_reason,'')) returning id into v_id;
  return v_id;
end $$;

create or replace function public.decide_leave(p_id uuid, p_status text, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare l leave_requests; v_new text := upper(p_status);
begin
  select * into l from leave_requests where id = p_id;
  if l.id is null then raise exception 'Leave not found'; end if;
  if v_new = 'CANCELLED' then
    if l.user_id <> auth.uid() then raise exception 'Not allowed'; end if;
    if l.status <> 'PENDING' then raise exception 'Only pending leave can be cancelled'; end if;
    update leave_requests set status = 'CANCELLED' where id = p_id; return;
  end if;
  if v_new not in ('APPROVED','REJECTED') then raise exception 'Invalid status'; end if;
  if l.user_id = auth.uid() or not public._can_manage_rep(l.user_id) then raise exception 'You cannot decide this leave'; end if;
  update leave_requests set status = v_new, decided_by = auth.uid(), decided_at = now(), decision_note = p_note where id = p_id;
end $$;

notify pgrst, 'reload schema';
