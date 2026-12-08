-- STEP 26: Special orders with approval, cancel-my-booking, image upload + merchandising audits.
-- Run once in Supabase SQL Editor (after step25).

-- ---------- bookings: kind + approval ----------
alter table public.bookings add column if not exists order_kind text not null default 'NORMAL' check (order_kind in ('NORMAL','SPECIAL'));
alter table public.bookings add column if not exists approval_status text not null default 'NOT_REQUIRED'
  check (approval_status in ('NOT_REQUIRED','PENDING','APPROVED','REJECTED'));
alter table public.bookings add column if not exists special_reason text;
alter table public.bookings add column if not exists approval_note text;
alter table public.bookings add column if not exists approved_by uuid;
alter table public.bookings add column if not exists approved_at timestamptz;

-- A rep / clerk order that has a changed price, a discount or a free item is automatically a SPECIAL order waiting for approval.
-- (Owners / admins are trusted: their orders need no approval.)
create or replace function public._booking_item_special_check() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_role text := public.get_my_role()::text; v_std numeric; v_special boolean := false;
begin
  if v_role not in ('SALES_REP','AGENCY_CLERK') then return new; end if;
  select price into v_std from public.products where id = new.inventory_id;
  if coalesce(new.is_free::text, 'false') in ('true','t','1') then v_special := true; end if;
  if coalesce(new.discount, 0) > 0 then v_special := true; end if;
  if v_std is not null and new.unit_price is distinct from v_std and coalesce(new.is_free::text,'false') not in ('true','t','1') then v_special := true; end if;
  if v_special then
    update public.bookings
       set order_kind = 'SPECIAL',
           approval_status = case when approval_status = 'APPROVED' then approval_status else 'PENDING' end
     where id = new.booking_id;
  end if;
  return new;
end $$;
drop trigger if exists trg_booking_item_special_check on public.booking_items;
create trigger trg_booking_item_special_check after insert on public.booking_items
  for each row execute function public._booking_item_special_check();

-- a booking that is waiting for approval (or was rejected) cannot be billed
create or replace function public._block_bill_unapproved_booking() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.invoice_id is not null and old.invoice_id is null and old.approval_status in ('PENDING','REJECTED') then
    raise exception 'This special order is not approved yet.';
  end if;
  return new;
end $$;
drop trigger if exists trg_block_bill_unapproved_booking on public.bookings;
create trigger trg_block_bill_unapproved_booking before update on public.bookings
  for each row execute function public._block_bill_unapproved_booking();

create or replace function public.decide_special_order(p_id uuid, p_status text, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_role text := public.get_my_role()::text; b public.bookings; v_new text := upper(p_status); v_ok boolean := false;
begin
  if v_new not in ('APPROVED','REJECTED') then raise exception 'Invalid status'; end if;
  select * into b from public.bookings where id = p_id;
  if b.id is null then raise exception 'Order not found'; end if;
  if b.approval_status <> 'PENDING' then raise exception 'This order is not waiting for approval'; end if;
  if v_role = 'SUPER_ADMIN' then v_ok := true;
  elsif v_role = 'AGENCY_OWNER' then v_ok := b.agency_id is not distinct from public.my_agency_id();
  elsif v_role in ('ADMIN','SALES_MANAGER','SALES_ADMIN','AREA_SALES_MANAGER','REGIONAL_MANAGER') then
    v_ok := b.sales_rep_id is not null and public._can_manage_rep(b.sales_rep_id);
    if not v_ok then v_ok := exists (select 1 from public.agencies a where a.id = b.agency_id and a.company_id = public.get_my_company_id()); end if;
  end if;
  if not v_ok then raise exception 'You cannot approve this order'; end if;
  if v_new = 'APPROVED' then
    update public.bookings set approval_status = 'APPROVED', approval_note = p_note, approved_by = auth.uid(), approved_at = now() where id = p_id;
  else
    -- rejecting cancels the booking and releases the reserved stock
    update public.bookings set approval_status = 'REJECTED', approval_note = p_note, approved_by = auth.uid(), approved_at = now(), status = 'CANCELLED' where id = p_id;
  end if;
end $$;

-- rep cancels his own booking before it is printed / billed (used by "Edit order")
create or replace function public.cancel_my_booking(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare b public.bookings;
begin
  select * into b from public.bookings where id = p_id;
  if b.id is null then raise exception 'Order not found'; end if;
  if b.sales_rep_id is distinct from auth.uid() then raise exception 'This is not your order'; end if;
  if b.invoice_id is not null or b.printed_at is not null then raise exception 'This order is already printed / billed'; end if;
  if b.status = 'CANCELLED' then return; end if;
  update public.bookings set status = 'CANCELLED' where id = p_id;
end $$;

-- ---------- image upload + merchandising use the shop audit table ----------
alter table public.shop_audits drop constraint if exists shop_audits_kind_check;
alter table public.shop_audits add constraint shop_audits_kind_check check (kind in ('SURVEY','STOCK_TAKE','COMPETITOR','MERCHANDISING','IMAGES'));

create or replace function public.save_shop_audit(p_shop uuid, p_kind text, p_data jsonb, p_photos text[] default '{}', p_notes text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_role text := public.get_my_role()::text; sh public.shops; ag public.agencies; v_id uuid; v_kind text := upper(p_kind);
begin
  if v_role not in ('SALES_REP','AGENCY_OWNER','AGENCY_CLERK','ADMIN','SUPER_ADMIN') then raise exception 'Not allowed'; end if;
  if v_kind not in ('SURVEY','STOCK_TAKE','COMPETITOR','MERCHANDISING','IMAGES') then raise exception 'Invalid type'; end if;
  if v_kind = 'IMAGES' and coalesce(array_length(p_photos,1),0) = 0 then raise exception 'Add at least one photo'; end if;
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

-- report: new kinds + readable summary
create or replace function public.report_audits(p_from date, p_to date, p_agency uuid default null, p_by text default 'ALL')
returns jsonb language sql stable security invoker set search_path = public as $$
select coalesce(jsonb_agg(x order by (x->>'date') desc, (x->>'shop')), '[]'::jsonb) from (
  select jsonb_build_object(
    'date', a.audit_date, 'rep', coalesce(p.full_name,'(rep)'), 'shop', s.name,
    'kind', case a.kind when 'SURVEY' then 'Survey' when 'STOCK_TAKE' then 'Stock take' when 'MERCHANDISING' then 'Merchandising'
                        when 'IMAGES' then 'Images' else 'Competitor' end,
    'summary', case a.kind
        when 'SURVEY' then (select count(*) from jsonb_object_keys(a.data))::text || ' answers'
        when 'STOCK_TAKE' then coalesce((select count(*) from jsonb_array_elements(a.data->'items')),0)::text || ' products, '
                               || coalesce((select sum((e->>'qty')::numeric) from jsonb_array_elements(a.data->'items') e),0)::text || ' units'
        when 'COMPETITOR' then coalesce((select count(*) from jsonb_array_elements(a.data->'items')),0)::text || ' competitor entries'
        when 'MERCHANDISING' then coalesce((select count(*) from jsonb_each_text(a.data->'checks') c where c.value = 'Yes'),0)::text || ' of '
                               || coalesce((select count(*) from jsonb_each_text(a.data->'checks')),0)::text || ' checks passed'
        else coalesce(array_length(a.photo_paths,1),0)::text || ' photos' end,
    'photos', coalesce(array_length(a.photo_paths,1),0), 'notes', a.notes) x
    from shop_audits a join shops s on s.id = a.shop_id left join profiles p on p.id = a.rep_id
   where a.audit_date between p_from and p_to and (p_agency is null or a.agency_id = p_agency)
     and (p_by = 'ALL' or a.kind = p_by)) q
$$;

notify pgrst, 'reload schema';
