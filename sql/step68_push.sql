-- step68: push notifications + reminders
create table if not exists public.push_tokens (token text primary key, user_id uuid not null, updated_at timestamptz not null default now());
create table if not exists public.notifications (id bigint generated always as identity primary key, user_id uuid not null,
  title text not null, body text not null, ref text, created_at timestamptz not null default now(), sent_at timestamptz);
create unique index if not exists notifications_once on public.notifications (user_id, ref);
alter table public.push_tokens enable row level security;
alter table public.notifications enable row level security;

create or replace function public.save_push_token(p_token text) returns void language sql security definer set search_path = public as $$
  insert into push_tokens (token, user_id) select p_token, auth.uid() where auth.uid() is not null
  on conflict (token) do update set user_id = excluded.user_id, updated_at = now() $$;

create or replace function public._notify(p_user uuid, p_title text, p_body text, p_ref text default null) returns void
language sql security definer set search_path = public as $$
  insert into notifications (user_id, title, body, ref) select p_user, p_title, p_body, p_ref where p_user is not null
  on conflict (user_id, ref) do nothing $$;

create or replace function public._admins(p_company uuid) returns setof uuid language sql stable security definer set search_path = public as $$
  select id from profiles where role::text in ('ADMIN','SUPER_ADMIN') and company_id = p_company $$;

create or replace function public._push_event() returns trigger language plpgsql security definer set search_path = public as $$
declare j jsonb := to_jsonb(new); co uuid; u uuid;
begin
  begin
    if tg_table_name = 'bookings' then
      select company_id into co from agencies where id = (j->>'agency_id')::uuid;
      for u in select _admins(co) loop perform _notify(u, 'New order', coalesce(j->>'booking_number', '')); end loop;
    elsif tg_table_name in ('rep_expenses','leave_requests') then
      u := coalesce(j->>'sales_rep_id', j->>'user_id')::uuid;
      if tg_op = 'INSERT' then
        select coalesce(p.company_id, a.company_id) into co from profiles p left join agencies a on a.id = p.agency_id where p.id = u;
        for u in select _admins(co) loop perform _notify(u, case when tg_table_name = 'rep_expenses' then 'New expense claim' else 'New leave request' end, 'Waiting for approval'); end loop;
      elsif j->>'status' is distinct from to_jsonb(old)->>'status' then
        perform _notify(u, case when tg_table_name = 'rep_expenses' then 'Expense claim' else 'Leave request' end, initcap(j->>'status'));
      end if;
    elsif tg_table_name = 'complaint_return_tasks' and j->>'status' = 'OPEN' then
      perform _notify((j->>'sales_rep_id')::uuid, 'Return to collect', coalesce(j->>'product_name', ''), 'ret-' || (j->>'id'));
    elsif tg_table_name = 'company_orders' and j->>'status' = 'IN_TRANSIT' then
      for u in select id from profiles where agency_id = (j->>'agency_id')::uuid and role::text in ('AGENCY_OWNER','AGENCY_CLERK') loop
        perform _notify(u, 'Goods on the way', 'Accept the GRN when they arrive', 'grn-' || (j->>'id')); end loop;
    end if;
  exception when others then raise warning 'push: %', sqlerrm; -- never block the business record
  end;
  return new;
end $$;

do $$
declare t text; ev text;
begin
  foreach t in array array['bookings','rep_expenses','leave_requests','complaint_return_tasks','company_orders'] loop
    ev := case t when 'bookings' then 'insert' else 'insert or update of status' end;
    execute format('drop trigger if exists push_event on public.%I', t);
    execute format('create trigger push_event after %s on public.%I for each row execute function public._push_event()', ev, t);
  end loop;
end $$;

-- p_when: 'AM' (8.00) or 'PM' (18.00), Sri Lanka time
create or replace function public.run_reminders(p_when text) returns void language plpgsql security definer set search_path = public as $$
declare d date := (now() at time zone 'Asia/Colombo')::date; r record;
begin
  if p_when = 'AM' then
    if extract(dow from d) <> 0 then
      for r in select id from profiles p where role::text = 'SALES_REP' and coalesce(to_jsonb(p)->>'status', 'ACTIVE') = 'ACTIVE'
        and not exists (select 1 from duty_logs where sales_rep_id = p.id and duty_date = d) loop
        perform _notify(r.id, 'Good morning', 'Remember to start duty', 'duty-' || d); end loop;
    end if;
    for r in select sales_rep_id u, count(*) n from bookings where delivery_date <= d and status::text not in ('CANCELLED','REJECTED','DELIVERED','BILLED','INVOICED')
      and coalesce(to_jsonb(bookings)->>'invoice_id', '') = '' group by 1 loop
      perform _notify(r.u, 'Deliveries due', r.n || ' order(s) to deliver', 'del-' || d); end loop;
    for r in select sales_rep_id u, count(*) n from complaint_return_tasks where status = 'OPEN' group by 1 loop
      perform _notify(r.u, 'Returns to collect', r.n || ' waiting', 'retd-' || d); end loop;
    for r in select a.company_id co, count(*) n, sum(c.amount) amt from shop_payments c join agencies a on a.id = c.agency_id
      where c.method::text = 'CHEQUE' and c.status::text = 'PENDING' and left(to_jsonb(c)->>'cheque_date', 10) = (d + 1)::text group by 1 loop
      perform _notify(x, 'Cheques due tomorrow', r.n || ' cheque(s), Rs ' || r.amt, 'chq-' || d) from _admins(r.co) x; end loop;
  else
    for r in select sales_rep_id u from duty_logs where duty_date = d group by 1 having bool_and(status::text <> 'OFF') loop
      perform _notify(r.u, 'End of day', 'Remember to end your tour and duty', 'off-' || d); end loop;
  end if;
  delete from notifications where created_at < now() - interval '30 days';
end $$;
revoke all on function public._notify(uuid,text,text,text), public._admins(uuid), public.run_reminders(text), public.save_push_token(text) from public, anon, authenticated;
grant execute on function public.save_push_token(text) to authenticated;

create extension if not exists pg_cron;
select cron.schedule('push-am', '30 2 * * *', $$select public.run_reminders('AM')$$);
select cron.schedule('push-pm', '30 12 * * *', $$select public.run_reminders('PM')$$);
notify pgrst, 'reload schema';
