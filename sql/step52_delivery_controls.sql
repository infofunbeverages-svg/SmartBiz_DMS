-- step52: cancel a booking with a reason, and who may deliver & bill (set per agency by Super Admin)
alter table public.bookings add column if not exists cancel_reason text;
alter table public.bookings add column if not exists cancelled_by uuid;
alter table public.bookings add column if not exists cancelled_at timestamptz;
alter table public.agencies add column if not exists delivery_roles text[] not null default '{AGENCY_OWNER,AGENCY_CLERK}';

create or replace function public.cancel_booking_office(p_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare b public.bookings; v_role text := get_my_role()::text; ag public.agencies;
begin
  if coalesce(trim(p_reason), '') = '' then raise exception 'Enter the reason'; end if;
  select * into b from public.bookings where id = p_id;
  if b.id is null then raise exception 'Order not found'; end if;
  select * into ag from public.agencies where id = b.agency_id;
  if v_role not in ('SUPER_ADMIN','ADMIN','AGENCY_OWNER','AGENCY_CLERK') then raise exception 'Not allowed'; end if;
  if v_role <> 'SUPER_ADMIN' and ag.company_id is distinct from get_my_company_id() then raise exception 'Not your company'; end if;
  if v_role in ('AGENCY_OWNER','AGENCY_CLERK') and (b.agency_id is distinct from my_agency_id() or not (v_role = any (ag.delivery_roles))) then
    raise exception 'You cannot cancel orders of this agency';
  end if;
  if b.invoice_id is not null then raise exception 'This order is already billed'; end if;
  if b.status = 'CANCELLED' then return; end if;
  update public.bookings set status = 'CANCELLED', cancel_reason = trim(p_reason), cancelled_by = auth.uid(), cancelled_at = now() where id = p_id;
end $$;
revoke all on function public.cancel_booking_office(uuid, text) from public, anon;
grant execute on function public.cancel_booking_office(uuid, text) to authenticated;
notify pgrst, 'reload schema';
