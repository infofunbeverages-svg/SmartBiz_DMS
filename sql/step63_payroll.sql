-- step63: HRM payroll (employees, monthly salary sheet, shortage recovery)
create table if not exists public.hr_employees (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  profile_id uuid,
  name text not null,
  designation text,
  basic numeric not null default 0 check (basic >= 0),
  allowance numeric not null default 0 check (allowance >= 0),
  epf boolean not null default false,
  active boolean not null default true
);
create unique index if not exists hr_employees_name on public.hr_employees (company_id, lower(trim(name)));
create table if not exists public.hr_payslips (
  employee_id uuid not null references public.hr_employees(id),
  company_id uuid not null,
  month text not null,
  data jsonb not null,
  primary key (employee_id, month)
);
alter table public.load_recoveries add column if not exists employee_id uuid references public.hr_employees(id);

create or replace function public._hr_ok(p_company uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(get_my_role()::text = 'SUPER_ADMIN' or (get_my_role()::text = 'ADMIN' and p_company = get_my_company_id()), false) $$;

alter table public.hr_employees enable row level security;
alter table public.hr_payslips enable row level security;
drop policy if exists hr_employees_admin on public.hr_employees;
create policy hr_employees_admin on public.hr_employees for all to authenticated using (_hr_ok(company_id)) with check (_hr_ok(company_id));
drop policy if exists hr_payslips_read on public.hr_payslips;
create policy hr_payslips_read on public.hr_payslips for select to authenticated using (_hr_ok(company_id));

create or replace function public.payroll_sheet(p_company uuid, p_month text) returns setof jsonb
language plpgsql stable security definer set search_path = public as $$
declare d1 date := (p_month || '-01')::date; d2 date := ((p_month || '-01')::date + interval '1 month')::date;
begin
  if not _hr_ok(p_company) then raise exception 'Not allowed'; end if;
  if exists (select 1 from hr_payslips where company_id = p_company and month = p_month) then
    return query select data || '{"final":true}' from hr_payslips where company_id = p_company and month = p_month order by data->>'name';
    return;
  end if;
  return query
  with co as (select lunch_rate, lunch_min_hours from companies where id = p_company),
  e as (select * from hr_employees where company_id = p_company and active),
  duty as (
    select sales_rep_id rep, duty_date d from duty_logs
    where duty_date >= d1 and duty_date < d2
    group by 1, 2
    having extract(epoch from max(recorded_at) filter (where status::text = 'OFF') - min(recorded_at) filter (where status::text = 'ON')) / 3600
           >= (select lunch_min_hours from co)),
  lunch as (
    select coalesce(o.sales_rep_id, duty.rep) rep, sum(coalesce(o.amount, (select lunch_rate from co))) amt
    from duty full join (select * from rep_lunch_override where exp_date >= d1 and exp_date < d2) o
      on o.sales_rep_id = duty.rep and o.exp_date = duty.d
    group by 1),
  x as (
    select e.*,
      coalesce((select amt from lunch where rep = e.profile_id), 0) lunch,
      coalesce((select sum(amount) from rep_expenses r where r.sales_rep_id = e.profile_id and r.status = 'APPROVED' and r.exp_date >= d1 and r.exp_date < d2), 0) expenses,
      r.amt recovery, r.ids
    from e cross join lateral (
      select coalesce(sum(l.amount), 0) amt, coalesce(jsonb_agg(l.id), '[]') ids from load_recoveries l
      where l.company_id = p_company and l.decision = 'RECOVER' and l.deduction_status = 'PENDING' and l.created_at < d2
        and (l.employee_id = e.id or (l.employee_id is null and lower(trim(l.responsible_name)) = lower(trim(e.name))))) r)
  select jsonb_build_object('employee_id', id, 'name', name, 'designation', designation, 'basic', basic, 'allowance', allowance,
    'lunch', lunch, 'expenses', expenses, 'recovery', recovery, 'recovery_ids', ids,
    'epf8', case when epf then round(basic * 0.08, 2) else 0 end,
    'epf12', case when epf then round(basic * 0.12, 2) else 0 end,
    'etf3', case when epf then round(basic * 0.03, 2) else 0 end,
    'net', basic + allowance + lunch + expenses - recovery - case when epf then round(basic * 0.08, 2) else 0 end,
    'final', false)
  from x order by name;
end $$;

-- p_final true = lock the month and mark shortages DEDUCTED; false = reopen
create or replace function public.set_payroll(p_company uuid, p_month text, p_final boolean) returns void
language plpgsql security definer set search_path = public as $$
declare r jsonb;
begin
  if not _hr_ok(p_company) then raise exception 'Not allowed'; end if;
  perform pg_advisory_xact_lock(hashtext(p_company::text));
  if p_final then
    if exists (select 1 from hr_payslips where company_id = p_company and month = p_month) then raise exception 'Already finalised'; end if;
    for r in select * from payroll_sheet(p_company, p_month) loop
      insert into hr_payslips values ((r->>'employee_id')::uuid, p_company, p_month, r);
    end loop;
    if exists (select 1 from hr_payslips where company_id = p_company and month = p_month and (data->>'net')::numeric < 0) then
      raise exception 'A net salary is below zero';
    end if;
    update load_recoveries l set deduction_status = 'DEDUCTED', employee_id = p.employee_id
      from hr_payslips p where p.company_id = p_company and p.month = p_month and p.data->'recovery_ids' ? l.id::text;
  else
    update load_recoveries l set deduction_status = 'PENDING'
      from hr_payslips p where p.company_id = p_company and p.month = p_month and p.data->'recovery_ids' ? l.id::text;
    delete from hr_payslips where company_id = p_company and month = p_month;
  end if;
end $$;

create or replace function public.assign_recovery(p_id uuid, p_employee uuid) returns void
language plpgsql security definer set search_path = public as $$
declare c uuid;
begin
  select company_id into c from hr_employees where id = p_employee;
  if not _hr_ok(c) then raise exception 'Not allowed'; end if;
  update load_recoveries set employee_id = p_employee where id = p_id and company_id = c and deduction_status = 'PENDING';
end $$;

revoke all on function public.payroll_sheet(uuid, text), public.set_payroll(uuid, text, boolean), public.assign_recovery(uuid, uuid) from public, anon;
grant execute on function public.payroll_sheet(uuid, text), public.set_payroll(uuid, text, boolean), public.assign_recovery(uuid, uuid) to authenticated;
notify pgrst, 'reload schema';
