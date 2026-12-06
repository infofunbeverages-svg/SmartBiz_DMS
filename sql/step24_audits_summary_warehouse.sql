-- STEP 24: shop survey / stock taking / competitor capture, rep day summary, company warehouse (agency-less reps)
-- Run once in Supabase SQL Editor (after step23).

-- ---------- company warehouse: reps without an agency work from the company's own warehouse ----------
-- Create an agency, tick "Company warehouse", and add the direct reps + a clerk to it.
-- Stock, billing, deliveries, collections and reports then work unchanged.
alter table public.agencies add column if not exists is_company_warehouse boolean not null default false;

-- ---------- survey questions ----------
create table if not exists public.survey_questions (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references public.companies(id) on delete cascade,     -- null = global default
  question text not null,
  answer_type text not null default 'YESNO' check (answer_type in ('YESNO','TEXT','NUMBER','CHOICE')),
  choices text[] default '{}',
  sort_order int not null default 100,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.survey_questions enable row level security;
drop policy if exists survey_questions_read on public.survey_questions;
create policy survey_questions_read on public.survey_questions for select to authenticated
  using (company_id is null or company_id = public._my_company() or public.get_my_role()::text = 'SUPER_ADMIN');
drop policy if exists survey_questions_write on public.survey_questions;
create policy survey_questions_write on public.survey_questions for all to authenticated
  using (public.get_my_role()::text = 'SUPER_ADMIN' or (public.get_my_role()::text = 'ADMIN' and company_id = public.get_my_company_id()))
  with check (public.get_my_role()::text = 'SUPER_ADMIN' or (public.get_my_role()::text = 'ADMIN' and company_id = public.get_my_company_id()));

insert into public.survey_questions (company_id, question, answer_type, choices, sort_order)
select null, v.q, v.t, v.c, v.o from (values
  ('Does the shop have a cooler / display fridge?', 'YESNO', '{}'::text[], 10),
  ('Are our products displayed at eye level?', 'YESNO', '{}'::text[], 20),
  ('Is our branding / signboard visible?', 'YESNO', '{}'::text[], 30),
  ('Approximate daily customer count', 'NUMBER', '{}'::text[], 40),
  ('Main reason for low stock of our products', 'CHOICE', array['No money','Slow moving','Supplier delay','Other brand preferred','Not applicable'], 50),
  ('Any other comment from the shop owner', 'TEXT', '{}'::text[], 60)
) as v(q, t, c, o)
where not exists (select 1 from public.survey_questions s where s.company_id is null and s.question = v.q);

-- ---------- audits (survey / stock take / competitor) ----------
create table if not exists public.shop_audits (
  id uuid primary key default gen_random_uuid(),
  company_id uuid, agency_id uuid,
  rep_id uuid not null default auth.uid(),
  shop_id uuid not null references public.shops(id),
  kind text not null check (kind in ('SURVEY','STOCK_TAKE','COMPETITOR')),
  audit_date date not null default current_date,
  data jsonb not null default '{}'::jsonb,
  photo_paths text[] default '{}',
  notes text,
  created_at timestamptz not null default now()
);
create index if not exists shop_audits_shop on public.shop_audits (shop_id, audit_date);
create index if not exists shop_audits_rep on public.shop_audits (rep_id, audit_date);
alter table public.shop_audits enable row level security;
drop policy if exists shop_audits_select on public.shop_audits;
create policy shop_audits_select on public.shop_audits for select to authenticated using (
  rep_id = auth.uid() or public._can_manage_rep(rep_id)
  or (public.get_my_role()::text = 'AGENCY_CLERK' and agency_id = public.my_agency_id()));

create or replace function public.save_shop_audit(p_shop uuid, p_kind text, p_data jsonb, p_photos text[] default '{}', p_notes text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_role text := public.get_my_role()::text; sh public.shops; ag public.agencies; v_id uuid; v_kind text := upper(p_kind);
begin
  if v_role not in ('SALES_REP','AGENCY_OWNER','AGENCY_CLERK','ADMIN','SUPER_ADMIN') then raise exception 'Not allowed'; end if;
  if v_kind not in ('SURVEY','STOCK_TAKE','COMPETITOR') then raise exception 'Invalid type'; end if;
  select * into sh from public.shops where id = p_shop;
  if sh.id is null then raise exception 'Shop not found'; end if;
  select * into ag from public.agencies where id = sh.agency_id;
  if v_role in ('SALES_REP','AGENCY_OWNER','AGENCY_CLERK') and sh.agency_id is distinct from public.my_agency_id() then raise exception 'This shop belongs to another agency'; end if;
  if v_role = 'ADMIN' and ag.company_id is distinct from public.get_my_company_id() then raise exception 'Not your company'; end if;
  insert into public.shop_audits (company_id, agency_id, rep_id, shop_id, kind, data, photo_paths, notes)
  values (ag.company_id, sh.agency_id, auth.uid(), sh.id, v_kind, coalesce(p_data,'{}'::jsonb), coalesce(p_photos,'{}'), nullif(p_notes,''))
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.report_audits(p_from date, p_to date, p_agency uuid default null, p_by text default 'ALL')
returns jsonb language sql stable security invoker set search_path = public as $$
select coalesce(jsonb_agg(x order by (x->>'date') desc, (x->>'shop')), '[]'::jsonb) from (
  select jsonb_build_object(
    'date', a.audit_date, 'rep', coalesce(p.full_name,'(rep)'), 'shop', s.name,
    'kind', case a.kind when 'SURVEY' then 'Survey' when 'STOCK_TAKE' then 'Stock take' else 'Competitor' end,
    'summary', case a.kind
        when 'SURVEY' then (select count(*) from jsonb_object_keys(a.data))::text || ' answers'
        when 'STOCK_TAKE' then coalesce((select count(*) from jsonb_array_elements(a.data->'items')),0)::text || ' products, '
                               || coalesce((select sum((e->>'qty')::numeric) from jsonb_array_elements(a.data->'items') e),0)::text || ' units'
        else coalesce((select count(*) from jsonb_array_elements(a.data->'items')),0)::text || ' competitor entries' end,
    'photos', coalesce(array_length(a.photo_paths,1),0), 'notes', a.notes) x
    from shop_audits a join shops s on s.id = a.shop_id left join profiles p on p.id = a.rep_id
   where a.audit_date between p_from and p_to and (p_agency is null or a.agency_id = p_agency)
     and (p_by = 'ALL' or a.kind = p_by)) q
$$;

-- ---------- rep day summary (gross / discount / sale / returns / net / free) ----------
create or replace function public.rep_summary(p_from date, p_to date, p_rep uuid default null)
returns jsonb language sql stable security invoker set search_path = public as $$
with r as (select coalesce(p_rep, auth.uid()) as id),
d as (select gs::date as day from generate_series(p_from, p_to, interval '1 day') gs),
inv as (select i.date as day, sum(i.total_amount) as gross, sum(coalesce(i.discount,0)) as disc, count(*) as bills
          from invoices i join r on i.sales_rep_id = r.id
         where coalesce(i.channel,'REP') = 'REP' and i.date between p_from and p_to and coalesce(i.status,'ACTIVE') <> 'CANCELLED' group by i.date),
fr as (select i.date as day, sum(ii.quantity * ii.price) as free
         from invoice_items ii join invoices i on i.id = ii.invoice_id join r on i.sales_rep_id = r.id
        where coalesce(ii.is_free,0) = 1 and coalesce(i.channel,'REP') = 'REP' and i.date between p_from and p_to and coalesce(i.status,'ACTIVE') <> 'CANCELLED' group by i.date),
ret as (select sr.return_date as day, sum(sr.total_amount) as amt
          from sales_returns sr join invoices i on i.id = sr.invoice_id join r on i.sales_rep_id = r.id
         where sr.status = 'ACTIVE' and sr.return_date between p_from and p_to group by sr.return_date),
bk as (select b.booking_date as day, count(*) as n, sum(b.total_amount) as amt
         from bookings b join r on b.sales_rep_id = r.id
        where coalesce(b.status,'') <> 'CANCELLED' and b.booking_date between p_from and p_to group by b.booking_date),
col as (select p.payment_date as day, sum(p.amount) as amt
          from shop_payments p join r on p.sales_rep_id = r.id
         where p.status in ('PENDING','CLEARED') and p.payment_date between p_from and p_to group by p.payment_date),
vis as (select v.visit_date as day, count(*) as n, count(*) filter (where v.status = 'PRODUCTIVE') as prod
          from sfa_visits v join r on v.sales_rep_id = r.id
         where v.visit_date between p_from and p_to group by v.visit_date)
select coalesce(jsonb_agg(x order by (x->>'date') desc), '[]'::jsonb) from (
  select jsonb_build_object('date', d.day, 'bills', coalesce(inv.bills,0), 'gross', coalesce(inv.gross,0), 'discount', coalesce(inv.disc,0),
         'sale', coalesce(inv.gross,0) - coalesce(inv.disc,0), 'returns', coalesce(ret.amt,0),
         'net', coalesce(inv.gross,0) - coalesce(inv.disc,0) - coalesce(ret.amt,0), 'free', coalesce(fr.free,0),
         'orders', coalesce(bk.n,0), 'order_value', coalesce(bk.amt,0), 'collected', coalesce(col.amt,0),
         'visits', coalesce(vis.n,0), 'productive', coalesce(vis.prod,0)) x
    from d left join inv on inv.day = d.day left join fr on fr.day = d.day left join ret on ret.day = d.day
           left join bk on bk.day = d.day left join col on col.day = d.day left join vis on vis.day = d.day
   where coalesce(inv.bills,0) + coalesce(bk.n,0) + coalesce(vis.n,0) + coalesce(col.amt,0) + coalesce(ret.amt,0) > 0) q
$$;
grant execute on function public.report_audits(date, date, uuid, text) to authenticated;
grant execute on function public.rep_summary(date, date, uuid) to authenticated;

notify pgrst, 'reload schema';
