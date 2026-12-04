-- STEP 20: Shop collections (payments received from shops) + cheque register
-- Run once in Supabase SQL Editor (after step19).
-- NOTE: this is shop -> agency money. It is NOT agency_payments (agency -> company).

-- ---------- 1) tables ----------
alter table public.invoices add column if not exists paid_amount numeric not null default 0;
-- cash bills are paid in full at billing time
update public.invoices set paid_amount = net_amount where payment_method = 'CASH' and paid_amount = 0;

create sequence if not exists public.shop_receipt_seq;

create table if not exists public.shop_payments (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references public.companies(id),
  agency_id uuid not null references public.agencies(id),
  shop_id uuid not null references public.shops(id),
  receipt_no text not null,
  payment_date date not null default current_date,
  amount numeric not null check (amount > 0),
  method text not null check (method in ('CASH','CHEQUE','BANK_TRANSFER')),
  cheque_no text,
  bank text,
  cheque_date date,                    -- cheque date; later than today = post-dated (PD) cheque
  reference text,
  notes text,
  status text not null default 'CLEARED' check (status in ('PENDING','CLEARED','RETURNED','CANCELLED')),
  collected_by uuid default auth.uid(),
  collected_role text,
  sales_rep_id uuid,
  status_changed_at timestamptz,
  status_note text,
  created_at timestamptz not null default now()
);
create unique index if not exists shop_payments_receipt_no_key on public.shop_payments (receipt_no);
create index if not exists shop_payments_shop on public.shop_payments (shop_id, payment_date);
create index if not exists shop_payments_agency_date on public.shop_payments (agency_id, payment_date);

create table if not exists public.shop_payment_allocations (
  id uuid primary key default gen_random_uuid(),
  payment_id uuid not null references public.shop_payments(id) on delete cascade,
  invoice_id uuid not null references public.invoices(id),
  amount numeric not null check (amount > 0)
);
create index if not exists shop_pay_alloc_payment on public.shop_payment_allocations (payment_id);
create index if not exists shop_pay_alloc_invoice on public.shop_payment_allocations (invoice_id);

alter table public.shop_payments enable row level security;
alter table public.shop_payment_allocations enable row level security;

drop policy if exists shop_payments_select on public.shop_payments;
create policy shop_payments_select on public.shop_payments for select to authenticated using (
  public.get_my_role()::text = 'SUPER_ADMIN'
  or (company_id = public.get_my_company_id()
      and (public.get_my_role()::text not in ('AGENCY_OWNER','AGENCY_CLERK','SALES_REP','CASH_COLLECTOR')
           or agency_id = public.my_agency_id()))
);
drop policy if exists shop_pay_alloc_select on public.shop_payment_allocations;
create policy shop_pay_alloc_select on public.shop_payment_allocations for select to authenticated using (
  exists (select 1 from public.shop_payments p where p.id = payment_id)     -- shop_payments RLS decides
);

-- ---------- 2) internal: undo a payment ----------
create or replace function public._reverse_shop_payment(p_id uuid, p_new_status text, p_note text)
returns void language plpgsql security definer set search_path = public as $$
declare pay public.shop_payments; a record;
begin
  select * into pay from public.shop_payments where id = p_id for update;
  if pay.id is null then raise exception 'Receipt not found'; end if;
  if pay.status in ('CANCELLED','RETURNED') then return; end if;
  for a in select * from public.shop_payment_allocations where payment_id = p_id loop
    update public.invoices i
       set paid_amount = greatest(coalesce(i.paid_amount,0) - a.amount, 0),
           payment_status = case
             when greatest(coalesce(i.paid_amount,0) - a.amount, 0) <= 0 then 'UNPAID'
             when greatest(coalesce(i.paid_amount,0) - a.amount, 0) + coalesce(i.returned_amount,0) >= i.net_amount then 'PAID'
             else 'PARTIAL' end
     where i.id = a.invoice_id;
  end loop;
  update public.shops set outstanding = coalesce(outstanding,0) + pay.amount where id = pay.shop_id;
  update public.shop_payments set status = p_new_status, status_changed_at = now(), status_note = p_note where id = p_id;
end $$;

-- ---------- 3) record a payment ----------
create or replace function public.record_shop_payment(
  p_shop uuid, p_amount numeric, p_method text,
  p_cheque_no text default null, p_bank text default null, p_cheque_date date default null,
  p_reference text default null, p_notes text default null, p_invoice_ids uuid[] default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_role text := public.get_my_role()::text;
  v_method text := upper(coalesce(p_method,''));
  sh public.shops; ag public.agencies;
  v_id uuid; v_receipt text; v_status text; v_left numeric; v_due numeric; v_apply numeric; inv record;
begin
  if v_role not in ('SUPER_ADMIN','ADMIN','ACCOUNTANT','AGENCY_OWNER','AGENCY_CLERK','SALES_REP','CASH_COLLECTOR') then
    raise exception 'You are not allowed to receive payments';
  end if;
  if coalesce(p_amount,0) <= 0 then raise exception 'Amount must be greater than zero'; end if;
  if v_method not in ('CASH','CHEQUE','BANK_TRANSFER') then raise exception 'Invalid payment method'; end if;
  if v_method = 'CHEQUE' and (coalesce(trim(p_cheque_no),'') = '' or p_cheque_date is null) then
    raise exception 'Cheque number and cheque date are required';
  end if;

  select * into sh from public.shops where id = p_shop for update;
  if sh.id is null then raise exception 'Shop not found'; end if;
  select * into ag from public.agencies where id = sh.agency_id;
  if v_role in ('AGENCY_OWNER','AGENCY_CLERK','SALES_REP','CASH_COLLECTOR') and sh.agency_id is distinct from public.my_agency_id() then
    raise exception 'This shop belongs to another agency';
  end if;
  if v_role in ('ADMIN','ACCOUNTANT') and ag.company_id is distinct from public.get_my_company_id() then
    raise exception 'This shop belongs to another company';
  end if;
  if round(p_amount,2) > round(coalesce(sh.outstanding,0),2) then
    raise exception 'Amount (%) is more than the shop outstanding (%)', round(p_amount,2), round(coalesce(sh.outstanding,0),2);
  end if;

  v_status  := case when v_method = 'CHEQUE' then 'PENDING' else 'CLEARED' end;
  v_receipt := 'SR-' || to_char(now(), 'YYMM') || '-' || lpad(nextval('public.shop_receipt_seq')::text, 5, '0');

  insert into public.shop_payments (company_id, agency_id, shop_id, receipt_no, amount, method, cheque_no, bank, cheque_date,
                                    reference, notes, status, collected_by, collected_role, sales_rep_id)
  values (ag.company_id, sh.agency_id, sh.id, v_receipt, round(p_amount,2), v_method, nullif(trim(p_cheque_no),''), nullif(p_bank,''), p_cheque_date,
          nullif(p_reference,''), nullif(p_notes,''), v_status, auth.uid(), v_role, case when v_role = 'SALES_REP' then auth.uid() end)
  returning id into v_id;

  -- allocate to credit bills, oldest first (or only the bills the user ticked)
  v_left := round(p_amount,2);
  for inv in
    select i.* from public.invoices i
     where i.customer_id = p_shop and coalesce(i.status,'ACTIVE') <> 'CANCELLED' and i.payment_method <> 'CASH'
       and greatest(i.net_amount - coalesce(i.paid_amount,0) - coalesce(i.returned_amount,0), 0) > 0
       and (p_invoice_ids is null or i.id = any(p_invoice_ids))
     order by i.date, i.invoice_no
       for update
  loop
    exit when v_left <= 0;
    v_due := greatest(inv.net_amount - coalesce(inv.paid_amount,0) - coalesce(inv.returned_amount,0), 0);
    v_apply := least(v_left, v_due);
    insert into public.shop_payment_allocations (payment_id, invoice_id, amount) values (v_id, inv.id, v_apply);
    update public.invoices
       set paid_amount = coalesce(paid_amount,0) + v_apply,
           payment_status = case when coalesce(paid_amount,0) + v_apply + coalesce(returned_amount,0) >= net_amount then 'PAID' else 'PARTIAL' end
     where id = inv.id;
    v_left := v_left - v_apply;
  end loop;

  update public.shops set outstanding = coalesce(outstanding,0) - round(p_amount,2) where id = sh.id;
  return v_id;
end $$;

-- ---------- 4) cheque cleared / returned, cancel receipt ----------
create or replace function public.set_shop_cheque_status(p_id uuid, p_status text, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_role text := public.get_my_role()::text; pay public.shop_payments; v_new text := upper(p_status);
begin
  if v_role not in ('SUPER_ADMIN','ADMIN','ACCOUNTANT','AGENCY_OWNER') then raise exception 'Not allowed'; end if;
  if v_new not in ('CLEARED','RETURNED') then raise exception 'Invalid status'; end if;
  select * into pay from public.shop_payments where id = p_id;
  if pay.id is null then raise exception 'Receipt not found'; end if;
  if pay.method <> 'CHEQUE' then raise exception 'Only cheques can be cleared or returned'; end if;
  if v_role = 'AGENCY_OWNER' and pay.agency_id is distinct from public.my_agency_id() then raise exception 'Not your agency'; end if;
  if v_role in ('ADMIN','ACCOUNTANT') and pay.company_id is distinct from public.get_my_company_id() then raise exception 'Not your company'; end if;
  if pay.status <> 'PENDING' then raise exception 'This cheque is already %', lower(pay.status); end if;
  if v_new = 'CLEARED' then
    update public.shop_payments set status = 'CLEARED', status_changed_at = now(), status_note = p_note where id = p_id;
  else
    perform public._reverse_shop_payment(p_id, 'RETURNED', p_note);
  end if;
end $$;

create or replace function public.cancel_shop_payment(p_id uuid, p_reason text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_role text := public.get_my_role()::text; pay public.shop_payments;
begin
  if v_role not in ('SUPER_ADMIN','ADMIN','ACCOUNTANT','AGENCY_OWNER') then raise exception 'Only the owner / accounts can cancel a receipt'; end if;
  select * into pay from public.shop_payments where id = p_id;
  if pay.id is null then raise exception 'Receipt not found'; end if;
  if v_role = 'AGENCY_OWNER' and pay.agency_id is distinct from public.my_agency_id() then raise exception 'Not your agency'; end if;
  if v_role in ('ADMIN','ACCOUNTANT') and pay.company_id is distinct from public.get_my_company_id() then raise exception 'Not your company'; end if;
  perform public._reverse_shop_payment(p_id, 'CANCELLED', p_reason);
end $$;

-- ---------- 5) a bill that has live payments cannot be cancelled ----------
create or replace function public._block_cancel_paid_invoice() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'CANCELLED' and old.status is distinct from 'CANCELLED' and exists (
       select 1 from public.shop_payment_allocations a join public.shop_payments p on p.id = a.payment_id
        where a.invoice_id = old.id and p.status in ('PENDING','CLEARED')) then
    raise exception 'This bill has payments received. Cancel the receipt(s) first.';
  end if;
  return new;
end $$;
drop trigger if exists trg_block_cancel_paid_invoice on public.invoices;
create trigger trg_block_cancel_paid_invoice before update on public.invoices
  for each row execute function public._block_cancel_paid_invoice();

notify pgrst, 'reload schema';
