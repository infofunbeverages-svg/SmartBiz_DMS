-- STEP 22: (A) shop registration + company activation  (B) subscription plans with automatic blocking
-- Run once in Supabase SQL Editor (after step21).

-- =====================================================================
-- A) Shop registration + activation
-- =====================================================================
alter table public.shops add column if not exists activation_status text not null default 'ACTIVE'
  check (activation_status in ('ACTIVE','PENDING','REJECTED'));
alter table public.shops add column if not exists activation_note text;
alter table public.shops add column if not exists activated_by uuid;
alter table public.shops add column if not exists activated_at timestamptz;
alter table public.shops add column if not exists document_paths text[] default '{}';
alter table public.shops add column if not exists registered_by uuid;

-- a shop registered by a sales rep always starts as PENDING; nobody but company admins may change the status
create or replace function public._shop_activation_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_role text := public.get_my_role()::text;
begin
  if tg_op = 'INSERT' then
    new.registered_by := auth.uid();
    if v_role = 'SALES_REP' then new.activation_status := 'PENDING'; end if;
  else
    if new.activation_status is distinct from old.activation_status and v_role not in ('SUPER_ADMIN','ADMIN') then
      new.activation_status := old.activation_status;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_shop_activation_guard on public.shops;
create trigger trg_shop_activation_guard before insert or update on public.shops
  for each row execute function public._shop_activation_guard();

create or replace function public.set_shop_activation(p_id uuid, p_status text, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_role text := public.get_my_role()::text; v_new text := upper(p_status); ag_company uuid;
begin
  if v_role not in ('SUPER_ADMIN','ADMIN') then raise exception 'Only the company can activate shops'; end if;
  if v_new not in ('ACTIVE','REJECTED','PENDING') then raise exception 'Invalid status'; end if;
  select a.company_id into ag_company from public.shops s join public.agencies a on a.id = s.agency_id where s.id = p_id;
  if v_role = 'ADMIN' and ag_company is distinct from public.get_my_company_id() then raise exception 'Not your company'; end if;
  update public.shops set activation_status = v_new, activation_note = p_note, activated_by = auth.uid(), activated_at = now() where id = p_id;
end $$;

-- orders may be booked for a pending shop, but it cannot be billed until the company activates it
create or replace function public._block_bill_pending_shop() returns trigger
language plpgsql security definer set search_path = public as $$
declare v text;
begin
  select activation_status into v from public.shops where id = new.customer_id;
  if v is not null and v <> 'ACTIVE' then
    raise exception 'This shop is not activated yet. The company must activate it before billing.';
  end if;
  return new;
end $$;
drop trigger if exists trg_block_bill_pending_shop on public.invoices;
create trigger trg_block_bill_pending_shop before insert on public.invoices
  for each row execute function public._block_bill_pending_shop();

-- =====================================================================
-- B) Subscriptions
-- =====================================================================
create table if not exists public.subscriptions (
  company_id uuid primary key references public.companies(id) on delete cascade,
  plan text not null default 'Standard',
  price_per_month numeric not null default 0,
  status text not null default 'ACTIVE' check (status in ('TRIAL','ACTIVE','SUSPENDED','CANCELLED')),
  period_end date not null default (current_date + 30),
  grace_days int not null default 7,
  notes text,
  updated_at timestamptz not null default now()
);

create table if not exists public.subscription_payments (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  amount numeric not null default 0,
  months int not null default 1,
  paid_on date not null default current_date,
  period_from date not null,
  period_to date not null,
  method text,
  reference text,
  note text,
  recorded_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);

alter table public.subscriptions enable row level security;
alter table public.subscription_payments enable row level security;

drop policy if exists subscriptions_super on public.subscriptions;
create policy subscriptions_super on public.subscriptions for all to authenticated
  using (public.get_my_role()::text = 'SUPER_ADMIN') with check (public.get_my_role()::text = 'SUPER_ADMIN');
drop policy if exists subscription_payments_super on public.subscription_payments;
create policy subscription_payments_super on public.subscription_payments for all to authenticated
  using (public.get_my_role()::text = 'SUPER_ADMIN') with check (public.get_my_role()::text = 'SUPER_ADMIN');

-- every existing company starts with 30 days so nothing is blocked by this migration
insert into public.subscriptions (company_id, status, period_end)
select c.id, 'ACTIVE', current_date + 30 from public.companies c
where not exists (select 1 from public.subscriptions s where s.company_id = c.id);

-- new companies get a 30 day trial automatically
create or replace function public._new_company_trial() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.subscriptions (company_id, status, period_end) values (new.id, 'TRIAL', current_date + 30) on conflict do nothing;
  return new;
end $$;
drop trigger if exists trg_new_company_trial on public.companies;
create trigger trg_new_company_trial after insert on public.companies for each row execute function public._new_company_trial();

-- state of one company: ACTIVE / GRACE / BLOCKED
create or replace function public.subscription_state(p_company uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare s public.subscriptions; v_days int; v_state text; v_msg text;
begin
  select * into s from public.subscriptions where company_id = p_company;
  if s.company_id is null then return jsonb_build_object('state','ACTIVE'); end if;
  v_days := s.period_end - current_date;
  if s.status in ('SUSPENDED','CANCELLED') then
    v_state := 'BLOCKED'; v_msg := 'This account has been suspended. Please contact SmartBiz.';
  elsif v_days >= 0 then
    v_state := 'ACTIVE';
  elsif v_days >= -s.grace_days then
    v_state := 'GRACE'; v_msg := 'Your subscription has expired. Please pay to avoid being blocked.';
  else
    v_state := 'BLOCKED'; v_msg := 'Your subscription has expired. Please contact SmartBiz to renew.';
  end if;
  return jsonb_build_object('state', v_state, 'days_left', v_days, 'period_end', s.period_end, 'plan', s.plan,
                            'grace_days', s.grace_days, 'status', s.status, 'message', v_msg);
end $$;

create or replace function public._my_company() returns uuid
language sql stable security definer set search_path = public as $$
  select coalesce(p.company_id, (select a.company_id from public.agencies a where a.id = p.agency_id))
    from public.profiles p where p.id = auth.uid()
$$;

create or replace function public.my_subscription() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if public.get_my_role()::text = 'SUPER_ADMIN' then return jsonb_build_object('state','ACTIVE','exempt',true); end if;
  return public.subscription_state(public._my_company());
end $$;

-- block every new transaction while the company is BLOCKED (read-only mode); grace period still works
create or replace function public._block_if_expired() returns trigger
language plpgsql security definer set search_path = public as $$
declare st jsonb;
begin
  if public.get_my_role()::text = 'SUPER_ADMIN' then return new; end if;
  st := public.subscription_state(public._my_company());
  if st->>'state' = 'BLOCKED' then
    raise exception 'Subscription expired. New entries are blocked until the subscription is renewed.';
  end if;
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['invoices','bookings','shop_payments','sales_returns','agency_expenses','sfa_visits','complaints','shops'] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop trigger if exists trg_block_if_expired on public.%I', t);
      execute format('create trigger trg_block_if_expired before insert on public.%I for each row execute function public._block_if_expired()', t);
    end if;
  end loop;
end $$;

-- Super Admin: record a payment and extend the period
create or replace function public.record_subscription_payment(
  p_company uuid, p_amount numeric, p_months int, p_method text default null, p_reference text default null, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare s public.subscriptions; v_from date; v_to date;
begin
  if public.get_my_role()::text <> 'SUPER_ADMIN' then raise exception 'Only the Super Admin can record subscription payments'; end if;
  if coalesce(p_months,0) < 1 then raise exception 'Months must be at least 1'; end if;
  select * into s from public.subscriptions where company_id = p_company;
  if s.company_id is null then
    insert into public.subscriptions (company_id, status, period_end) values (p_company, 'ACTIVE', current_date - 1) returning * into s;
  end if;
  v_from := greatest(s.period_end + 1, current_date);
  v_to := (v_from + make_interval(months => p_months))::date - 1;
  insert into public.subscription_payments (company_id, amount, months, period_from, period_to, method, reference, note)
  values (p_company, coalesce(p_amount,0), p_months, v_from, v_to, p_method, p_reference, p_note);
  update public.subscriptions set period_end = v_to, status = 'ACTIVE', updated_at = now() where company_id = p_company;
end $$;

notify pgrst, 'reload schema';
