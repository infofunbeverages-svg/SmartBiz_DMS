-- step33: shop special notes, shop change/close/issue REQUESTS (approved by Admin / Super Admin),
--         approval with credit limit, closed shops (history kept), permanent delete = Super Admin only.

alter table public.shops add column if not exists special_notes text;      -- e.g. delivery time, closed days, non-purchase days
alter table public.shops add column if not exists is_closed boolean not null default false;
alter table public.shops add column if not exists closed_at timestamptz;
alter table public.shops add column if not exists closed_reason text;
alter table public.shops add column if not exists closed_by uuid;

-- ---------------------------------------------------------------------
-- requests raised by reps / clerks
-- ---------------------------------------------------------------------
create table if not exists public.shop_change_requests (
  id            uuid primary key default gen_random_uuid(),
  company_id    uuid not null,
  agency_id     uuid,
  shop_id       uuid not null references public.shops(id) on delete cascade,
  kind          text not null check (kind in ('EDIT','CLOSE','ISSUE')),
  changes       jsonb not null default '{}'::jsonb,   -- EDIT: new values
  reason        text,
  note          text,
  status        text not null default 'PENDING' check (status in ('PENDING','APPROVED','REJECTED')),
  requested_by  uuid not null default auth.uid(),
  decided_by    uuid,
  decided_at    timestamptz,
  decision_note text,
  created_at    timestamptz not null default now()
);
create index if not exists shop_change_requests_shop_idx on public.shop_change_requests(shop_id, status);
create index if not exists shop_change_requests_company_idx on public.shop_change_requests(company_id, status);
alter table public.shop_change_requests enable row level security;

drop policy if exists shop_change_requests_read on public.shop_change_requests;
create policy shop_change_requests_read on public.shop_change_requests for select to authenticated using (
  requested_by = auth.uid()
  or (public.get_my_role()::text = 'SUPER_ADMIN')
  or (public.get_my_role()::text in ('ADMIN','AGENCY_OWNER','SALES_MANAGER','SALES_ADMIN','AREA_SALES_MANAGER','REGIONAL_MANAGER')
      and company_id is not distinct from public.get_my_company_id())
);
-- inserts / updates only through the RPCs below

create or replace function public.request_shop_change(p_shop uuid, p_kind text, p_changes jsonb default '{}'::jsonb,
                                                      p_reason text default null, p_note text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_role text := public.get_my_role()::text; v_kind text := upper(coalesce(p_kind,''));
  sh record; v_changes jsonb := '{}'::jsonb; v_id uuid;
  v_allowed text[] := array['name','owner_name','purchasing_person','purchasing_person_phone','mobile_numbers','address','address_line2',
                            'town','area','br_number','nic_number','route_id','shop_type','credit_limit','credit_days','special_notes'];
begin
  if v_kind not in ('EDIT','CLOSE','ISSUE') then raise exception 'Invalid request type'; end if;
  select s.id, s.agency_id, a.company_id into sh from public.shops s join public.agencies a on a.id = s.agency_id where s.id = p_shop;
  if not found then raise exception 'Shop not found'; end if;
  if v_role = 'SUPER_ADMIN' then null;
  elsif v_role = 'ADMIN' then
    if sh.company_id is distinct from public.get_my_company_id() then raise exception 'Not your company'; end if;
  elsif v_role in ('AGENCY_OWNER','AGENCY_CLERK','SALES_REP') then
    if sh.agency_id is distinct from public.my_agency_id() then raise exception 'This shop is not in your agency'; end if;
  else raise exception 'You cannot raise shop requests'; end if;

  if v_kind = 'EDIT' then
    select coalesce(jsonb_object_agg(k, v), '{}'::jsonb) into v_changes from jsonb_each(coalesce(p_changes, '{}'::jsonb)) as t(k, v) where k = any(v_allowed);
    if v_changes = '{}'::jsonb then raise exception 'Nothing to change'; end if;
  else
    if nullif(trim(coalesce(p_reason,'')), '') is null then raise exception 'Select a reason'; end if;
  end if;
  if v_kind = 'CLOSE' and exists (select 1 from public.shop_change_requests where shop_id = p_shop and kind = 'CLOSE' and status = 'PENDING') then
    raise exception 'A request to remove this shop is already waiting for approval';
  end if;

  insert into public.shop_change_requests (company_id, agency_id, shop_id, kind, changes, reason, note)
  values (sh.company_id, sh.agency_id, p_shop, v_kind, v_changes, nullif(trim(coalesce(p_reason,'')), ''), nullif(trim(coalesce(p_note,'')), ''))
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.decide_shop_change(p_id uuid, p_approve boolean, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare v_role text := public.get_my_role()::text; r public.shop_change_requests; c jsonb;
begin
  if v_role not in ('SUPER_ADMIN','ADMIN') then raise exception 'Only an Admin or Super Admin can decide shop requests'; end if;
  select * into r from public.shop_change_requests where id = p_id for update;
  if not found then raise exception 'Request not found'; end if;
  if v_role = 'ADMIN' and r.company_id is distinct from public.get_my_company_id() then raise exception 'Not your company'; end if;
  if r.status <> 'PENDING' then raise exception 'This request was already decided'; end if;

  if p_approve then
    c := r.changes;
    if r.kind = 'EDIT' then
      update public.shops s set
        name                    = case when c ? 'name' then nullif(trim(c->>'name'), '') else s.name end,
        owner_name              = case when c ? 'owner_name' then c->>'owner_name' else s.owner_name end,
        purchasing_person       = case when c ? 'purchasing_person' then c->>'purchasing_person' else s.purchasing_person end,
        purchasing_person_phone = case when c ? 'purchasing_person_phone' then c->>'purchasing_person_phone' else s.purchasing_person_phone end,
        mobile_numbers          = case when c ? 'mobile_numbers' then array(select jsonb_array_elements_text(c->'mobile_numbers')) else s.mobile_numbers end,
        phone                   = case when c ? 'mobile_numbers' then coalesce((c->'mobile_numbers'->>0), '') else s.phone end,
        address                 = case when c ? 'address' then c->>'address' else s.address end,
        address_line2           = case when c ? 'address_line2' then c->>'address_line2' else s.address_line2 end,
        town                    = case when c ? 'town' then c->>'town' else s.town end,
        area                    = case when c ? 'area' then c->>'area' else s.area end,
        br_number               = case when c ? 'br_number' then c->>'br_number' else s.br_number end,
        nic_number              = case when c ? 'nic_number' then c->>'nic_number' else s.nic_number end,
        route_id                = case when c ? 'route_id' then nullif(c->>'route_id', '')::uuid else s.route_id end,
        shop_type               = case when c ? 'shop_type' then c->>'shop_type' else s.shop_type end,
        credit_limit            = case when c ? 'credit_limit' then coalesce(nullif(c->>'credit_limit', '')::numeric, 0) else s.credit_limit end,
        credit_days             = case when c ? 'credit_days' then coalesce(nullif(c->>'credit_days', '')::int, 0) else s.credit_days end,
        special_notes           = case when c ? 'special_notes' then c->>'special_notes' else s.special_notes end
      where s.id = r.shop_id;
    elsif r.kind = 'CLOSE' then
      -- the shop is only CLOSED: invoices, payments and history stay. A permanent delete is Super Admin only.
      update public.shops set is_closed = true, closed_at = now(), closed_reason = r.reason, closed_by = auth.uid() where id = r.shop_id;
    end if;
  end if;

  update public.shop_change_requests
     set status = case when p_approve then 'APPROVED' else 'REJECTED' end, decided_by = auth.uid(), decided_at = now(),
         decision_note = nullif(trim(coalesce(p_note,'')), '')
   where id = p_id;
end $$;

-- bring a closed shop back
create or replace function public.reopen_shop(p_shop uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_role text := public.get_my_role()::text; v_company uuid;
begin
  if v_role not in ('SUPER_ADMIN','ADMIN') then raise exception 'Only an Admin or Super Admin can re-open a shop'; end if;
  select a.company_id into v_company from public.shops s join public.agencies a on a.id = s.agency_id where s.id = p_shop;
  if v_role = 'ADMIN' and v_company is distinct from public.get_my_company_id() then raise exception 'Not your company'; end if;
  update public.shops set is_closed = false, closed_at = null, closed_reason = null, closed_by = null where id = p_shop;
end $$;

-- approve a NEW shop and (optionally) fix credit limit / credit days / special notes in the same step
create or replace function public.approve_shop(p_id uuid, p_credit_limit numeric default null, p_credit_days int default null,
                                               p_special_notes text default null, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare v_role text := public.get_my_role()::text; v_company uuid;
begin
  if v_role not in ('SUPER_ADMIN','ADMIN') then raise exception 'Only the company can activate shops'; end if;
  select a.company_id into v_company from public.shops s join public.agencies a on a.id = s.agency_id where s.id = p_id;
  if v_role = 'ADMIN' and v_company is distinct from public.get_my_company_id() then raise exception 'Not your company'; end if;
  update public.shops set
    credit_limit  = coalesce(p_credit_limit, credit_limit),
    credit_days   = coalesce(p_credit_days, credit_days),
    special_notes = case when p_special_notes is null then special_notes else nullif(trim(p_special_notes), '') end,
    activation_status = 'ACTIVE', activation_note = p_note, activated_by = auth.uid(), activated_at = now()
  where id = p_id;
end $$;

-- ---------------------------------------------------------------------
-- permanent delete of a shop: Super Admin only (everybody else must CLOSE it, history stays)
-- ---------------------------------------------------------------------
create or replace function public._shop_delete_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return old; end if;                       -- SQL editor / service role
  if public.get_my_role()::text = 'SUPER_ADMIN' then return old; end if;
  -- deleting a whole agency / company cascades here too; only the Super Admin may do that anyway
  raise exception 'Only the Super Admin can delete a shop permanently. Use "Close shop" (the history is kept).';
end $$;
drop trigger if exists trg_shop_delete_guard on public.shops;
create trigger trg_shop_delete_guard before delete on public.shops for each row execute function public._shop_delete_guard();

-- closed shops cannot get new orders / bills
create or replace function public._block_closed_shop() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_shop uuid; v_closed boolean;
begin
  if tg_table_name = 'invoices' then v_shop := new.customer_id; else v_shop := new.shop_id; end if;
  select is_closed into v_closed from public.shops where id = v_shop;
  if coalesce(v_closed, false) then raise exception 'This shop is closed. Ask the admin to re-open it.'; end if;
  return new;
end $$;
drop trigger if exists trg_block_closed_shop_inv on public.invoices;
create trigger trg_block_closed_shop_inv before insert on public.invoices for each row execute function public._block_closed_shop();
drop trigger if exists trg_block_closed_shop_bk on public.bookings;
create trigger trg_block_closed_shop_bk before insert on public.bookings for each row execute function public._block_closed_shop();

grant execute on function public.request_shop_change(uuid, text, jsonb, text, text) to authenticated;
grant execute on function public.decide_shop_change(uuid, boolean, text) to authenticated;
grant execute on function public.reopen_shop(uuid) to authenticated;
grant execute on function public.approve_shop(uuid, numeric, int, text, text) to authenticated;
