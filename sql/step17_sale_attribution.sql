-- Step 17: who made the bill + "Agency sale" vs "Rep sale" (attach / detach a rep, even later)
-- Safe to run more than once. Run AFTER step16.

alter table public.invoices add column if not exists created_by uuid;
alter table public.invoices add column if not exists created_by_role text;
alter table public.invoices add column if not exists sales_rep_id uuid;     -- the rep this sale is counted for (null = agency sale)
alter table public.invoices add column if not exists channel text not null default 'AGENCY';
do $$ begin
  alter table public.invoices add constraint invoices_channel_chk check (channel in ('REP','AGENCY'));
exception when duplicate_object then null; end $$;

-- every new bill records its creator; booking bills belong to the booking's rep, owner/clerk direct bills are agency sales
create or replace function public.trg_invoice_attribution() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_role text; v_rep uuid;
begin
  select role::text into v_role from public.profiles where id = auth.uid();
  new.created_by      := coalesce(new.created_by, auth.uid());
  new.created_by_role := coalesce(new.created_by_role, v_role);
  if new.sales_rep_id is null then
    if new.booking_id is not null then
      select sales_rep_id into v_rep from public.bookings where id = new.booking_id;
      new.sales_rep_id := v_rep;
    elsif v_role = 'SALES_REP' then
      new.sales_rep_id := auth.uid();
    end if;
  end if;
  new.channel := case when new.sales_rep_id is not null then 'REP' else 'AGENCY' end;
  return new;
end $$;
drop trigger if exists trg_invoice_attribution on public.invoices;
create trigger trg_invoice_attribution before insert on public.invoices
  for each row execute function public.trg_invoice_attribution();

-- old bills: booking bills belong to the booking's rep
update public.invoices i
   set sales_rep_id = b.sales_rep_id,
       channel = case when b.sales_rep_id is not null then 'REP' else 'AGENCY' end
  from public.bookings b
 where b.id = i.booking_id and i.sales_rep_id is null;

-- Owner / Clerk / Admin: count a bill for a rep, or make it an agency sale (p_rep_id = null). Works any time.
create or replace function public.set_invoice_attribution(p_invoice_id uuid, p_rep_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_role text; v_agency uuid; v_company uuid; inv public.invoices;
begin
  select role::text, agency_id, company_id into v_role, v_agency, v_company from public.profiles where id = auth.uid();
  if v_role is null or v_role not in ('SUPER_ADMIN','ADMIN','SALES_ADMIN','AGENCY_OWNER','AGENCY_CLERK') then
    raise exception 'Not allowed';
  end if;
  select * into inv from public.invoices where id = p_invoice_id;
  if not found then raise exception 'Bill not found'; end if;
  if not exists (select 1 from public.agencies a where a.id = inv.agency_id and a.company_id = v_company) then raise exception 'Not allowed'; end if;
  if v_role in ('AGENCY_OWNER','AGENCY_CLERK') and inv.agency_id is distinct from v_agency then raise exception 'Not allowed'; end if;
  if p_rep_id is not null and not exists (
       select 1 from public.profiles p where p.id = p_rep_id and p.role::text = 'SALES_REP' and p.agency_id = inv.agency_id) then
    raise exception 'That rep does not belong to this agency';
  end if;
  update public.invoices set sales_rep_id = p_rep_id, channel = case when p_rep_id is null then 'AGENCY' else 'REP' end where id = p_invoice_id;
end $$;
grant execute on function public.set_invoice_attribution(uuid, uuid) to authenticated;

notify pgrst, 'reload schema';
