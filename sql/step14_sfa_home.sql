-- Step 14: SFA home — sales tours (start/end route), shop reminders (+ reason list)
-- Safe to run more than once. Run AFTER step13.

-- ---------- reminder reasons (editable in Master Lists) ----------
insert into public.sfa_lookups (company_id, list_key, label, sort_order)
select null, 'REMINDER_REASON', v.l, v.o from (values
  ('Owner asked to call back',1),('Visit on a specific day',2),('Collect cheque / payment',3),
  ('Deliver pending order',4),('Follow up a complaint',5),('Introduce new product',6),
  ('Shop closed – come again',7),('Other',8)
) as v(l,o)
where not exists (select 1 from public.sfa_lookups x where x.company_id is null and x.list_key='REMINDER_REASON' and lower(x.label)=lower(v.l));

-- ---------- sales tours ----------
create table if not exists public.sfa_tours (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  agency_id uuid,
  sales_rep_id uuid not null,
  route_id uuid,
  tour_date date not null default current_date,
  started_at timestamptz not null default now(),
  start_lat double precision, start_lng double precision,
  ended_at timestamptz,
  end_lat double precision, end_lng double precision,
  status text not null default 'ACTIVE' check (status in ('ACTIVE','ENDED')),
  created_at timestamptz not null default now()
);
create index if not exists sfa_tours_rep_date on public.sfa_tours (sales_rep_id, tour_date);

alter table public.sfa_tours enable row level security;
drop policy if exists sfa_tours_rep on public.sfa_tours;
create policy sfa_tours_rep on public.sfa_tours for all to authenticated
  using (sales_rep_id = auth.uid())
  with check (sales_rep_id = auth.uid() and company_id = public.get_my_company_id());
drop policy if exists sfa_tours_mgr on public.sfa_tours;
create policy sfa_tours_mgr on public.sfa_tours for select to authenticated
  using (company_id = public.get_my_company_id() and public.get_my_role()::text <> 'SALES_REP');

-- ---------- shop reminders ----------
create table if not exists public.shop_reminders (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  agency_id uuid,
  sales_rep_id uuid not null,
  shop_id uuid references public.shops(id) on delete cascade,
  visit_id uuid,                                  -- the lost-call / visit it was created from (optional)
  reason text,
  note text,
  remind_at timestamptz not null,
  repeat text not null default 'NONE' check (repeat in ('NONE','DAILY','WEEKLY','MONTHLY')),
  status text not null default 'PENDING' check (status in ('PENDING','DONE')),
  done_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists shop_reminders_rep on public.shop_reminders (sales_rep_id, status, remind_at);
create index if not exists shop_reminders_shop on public.shop_reminders (shop_id);

alter table public.shop_reminders enable row level security;
drop policy if exists shop_reminders_rep on public.shop_reminders;
create policy shop_reminders_rep on public.shop_reminders for all to authenticated
  using (sales_rep_id = auth.uid())
  with check (sales_rep_id = auth.uid() and company_id = public.get_my_company_id());
drop policy if exists shop_reminders_mgr on public.shop_reminders;
create policy shop_reminders_mgr on public.shop_reminders for select to authenticated
  using (company_id = public.get_my_company_id() and public.get_my_role()::text <> 'SALES_REP');

-- mark done; repeating reminders create the next one automatically
create or replace function public.complete_reminder(p_id uuid) returns void
language plpgsql security invoker set search_path = public as $$
declare r public.shop_reminders;
begin
  select * into r from public.shop_reminders where id = p_id and sales_rep_id = auth.uid() for update;
  if not found then raise exception 'Reminder not found'; end if;
  if r.status = 'DONE' then return; end if;
  update public.shop_reminders set status = 'DONE', done_at = now() where id = p_id;
  if r.repeat <> 'NONE' then
    insert into public.shop_reminders (company_id, agency_id, sales_rep_id, shop_id, reason, note, remind_at, repeat)
    values (r.company_id, r.agency_id, r.sales_rep_id, r.shop_id, r.reason, r.note,
            r.remind_at + case r.repeat when 'DAILY' then interval '1 day' when 'WEEKLY' then interval '7 days' else interval '1 month' end,
            r.repeat);
  end if;
end $$;
grant execute on function public.complete_reminder(uuid) to authenticated;

notify pgrst, 'reload schema';
