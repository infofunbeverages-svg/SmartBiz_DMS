-- step64: leave balance + monthly attendance (run after step63)
alter table public.hr_employees add column if not exists annual_days numeric not null default 14;
alter table public.hr_employees add column if not exists casual_days numeric not null default 7;
alter table public.hr_employees add column if not exists sick_days numeric not null default 7;

create or replace function public.attendance_sheet(p_company uuid, p_month text) returns setof jsonb
language plpgsql stable security definer set search_path = public as $$
declare d1 date := (p_month || '-01')::date;
  d2 date := ((p_month || '-01')::date + interval '1 month - 1 day')::date;
  y1 date; y2 date;
begin
  if not _hr_ok(p_company) then raise exception 'Not allowed'; end if;
  y1 := date_trunc('year', d1)::date; y2 := (y1 + interval '1 year - 1 day')::date;
  return query
  select jsonb_build_object('employee_id', e.id, 'name', e.name, 'linked', e.profile_id is not null,
    'annual_days', e.annual_days, 'casual_days', e.casual_days, 'sick_days', e.sick_days,
    'used', coalesce((select jsonb_object_agg(t, n) from (
        select l.leave_type t, sum(least(l.to_date, y2) - greatest(l.from_date, y1) + 1) n
        from leave_requests l where l.user_id = e.profile_id and l.status = 'APPROVED' and l.from_date <= y2 and l.to_date >= y1
        group by 1) u), '{}'),
    'marks', coalesce((select jsonb_object_agg(extract(day from g.d)::int, coalesce(lv.t, 'P'))
      from generate_series(d1, d2, interval '1 day') g(d)
      left join lateral (select l.leave_type t from leave_requests l where l.user_id = e.profile_id and l.status = 'APPROVED'
        and g.d::date between l.from_date and l.to_date limit 1) lv on true
      where lv.t is not null or exists (select 1 from duty_logs x where x.sales_rep_id = e.profile_id and x.duty_date = g.d::date and x.status::text = 'ON')), '{}'))
  from hr_employees e where e.company_id = p_company and e.active order by e.name;
end $$;
revoke all on function public.attendance_sheet(uuid, text) from public, anon;
grant execute on function public.attendance_sheet(uuid, text) to authenticated;
notify pgrst, 'reload schema';
