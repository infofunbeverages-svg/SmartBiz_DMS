-- Step 16: delivery sheets + print tracking (bookings and invoices)
-- Safe to run more than once. Run AFTER step14/15.

alter table public.bookings add column if not exists printed_at timestamptz;
alter table public.bookings add column if not exists printed_by uuid;
alter table public.bookings add column if not exists print_count integer not null default 0;

alter table public.invoices add column if not exists printed_at timestamptz;
alter table public.invoices add column if not exists printed_by uuid;
alter table public.invoices add column if not exists print_count integer not null default 0;

-- Owner / Clerk / Admin mark documents as printed (updates need no direct table permission)
create or replace function public.mark_printed(p_kind text, p_ids uuid[]) returns integer
language plpgsql security definer set search_path = public as $$
declare v_role text; v_agency uuid; v_company uuid; n integer := 0;
begin
  select role::text, agency_id, company_id into v_role, v_agency, v_company from public.profiles where id = auth.uid();
  if v_role is null or v_role not in ('SUPER_ADMIN','ADMIN','SALES_ADMIN','AGENCY_OWNER','AGENCY_CLERK') then
    raise exception 'Not allowed to print';
  end if;

  if p_kind = 'booking' then
    update public.bookings b
       set printed_at = coalesce(b.printed_at, now()), printed_by = coalesce(b.printed_by, auth.uid()), print_count = b.print_count + 1
     where b.id = any(p_ids)
       and exists (select 1 from public.agencies a where a.id = b.agency_id and a.company_id = v_company)
       and (v_role in ('SUPER_ADMIN','ADMIN','SALES_ADMIN') or b.agency_id = v_agency);
  elsif p_kind = 'invoice' then
    update public.invoices i
       set printed_at = coalesce(i.printed_at, now()), printed_by = coalesce(i.printed_by, auth.uid()), print_count = i.print_count + 1
     where i.id = any(p_ids)
       and exists (select 1 from public.agencies a where a.id = i.agency_id and a.company_id = v_company)
       and (v_role in ('SUPER_ADMIN','ADMIN','SALES_ADMIN') or i.agency_id = v_agency);
  else
    raise exception 'Unknown document kind';
  end if;
  get diagnostics n = row_count;
  return n;
end $$;
grant execute on function public.mark_printed(text, uuid[]) to authenticated;

notify pgrst, 'reload schema';
