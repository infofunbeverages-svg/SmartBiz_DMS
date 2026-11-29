-- Step 5B: Agency receipts, cheque tracking and safe outstanding updates

alter table public.agency_payments add column if not exists receipt_no text;
alter table public.agency_payments add column if not exists received_by uuid;
alter table public.agency_payments add column if not exists cleared_at timestamptz;
create unique index if not exists agency_payments_receipt_no_key on public.agency_payments (receipt_no);
create sequence if not exists public.receipt_seq;

-- Record a payment (cash / bank transfer = cleared now, cheque = pending)
create or replace function public.record_agency_payment(
  p_agency_id uuid, p_amount numeric, p_method text,
  p_reference text default null, p_bank text default null,
  p_cheque_date date default null, p_post_date date default null, p_notes text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_agency public.agencies;
  v_method text := upper(p_method);
  v_status text;
  v_id uuid;
  v_receipt text;
begin
  if public.get_my_role() not in ('SUPER_ADMIN','ADMIN','ACCOUNTANT') then
    raise exception 'You are not allowed to record payments';
  end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Amount must be greater than zero'; end if;
  if v_method not in ('CASH','CHEQUE','BANK_TRANSFER') then raise exception 'Invalid payment method'; end if;

  select * into v_agency from public.agencies where id = p_agency_id for update;
  if not found then raise exception 'Agency not found'; end if;
  if public.get_my_role() <> 'SUPER_ADMIN' and v_agency.company_id <> public.get_my_company_id() then
    raise exception 'This agency belongs to another company';
  end if;

  v_status  := case when v_method = 'CHEQUE' then 'PENDING' else 'CLEARED' end;
  v_receipt := 'RC-' || to_char(now(), 'YYMM') || '-' || lpad(nextval('public.receipt_seq')::text, 5, '0');

  insert into public.agency_payments
    (company_id, agency_id, amount, payment_method, reference_no, bank_name, cheque_date, post_date,
     status, notes, receipt_no, received_by, cleared_at)
  values
    (v_agency.company_id, p_agency_id, p_amount, v_method, p_reference, p_bank, p_cheque_date, p_post_date,
     v_status, p_notes, v_receipt, auth.uid(), case when v_status = 'CLEARED' then now() end)
  returning id into v_id;

  insert into public.agency_ledger
    (company_id, agency_id, date, type, reference, description, debit, credit, status, payment_id)
  values
    (v_agency.company_id, p_agency_id, current_date, 'PAYMENT', v_receipt,
     'Payment received (' || v_method || ')' || coalesce(' ' || p_reference, ''), 0, p_amount,
     case when v_status = 'CLEARED' then 'COMPLETED' else 'PENDING' end, v_id);

  if v_status = 'CLEARED' then
    update public.agencies set outstanding = coalesce(outstanding, 0) - p_amount where id = p_agency_id;
  end if;
  return v_id;
end $$;

-- Clear or return a cheque
create or replace function public.set_agency_payment_status(p_payment_id uuid, p_status text)
returns void language plpgsql security definer set search_path = public as $$
declare
  p public.agency_payments;
  ag public.agencies;
  s text := upper(p_status);
begin
  if public.get_my_role() not in ('SUPER_ADMIN','ADMIN','ACCOUNTANT') then
    raise exception 'You are not allowed to change payment status';
  end if;
  if s not in ('CLEARED','RETURNED') then raise exception 'Invalid status'; end if;

  select * into p from public.agency_payments where id = p_payment_id for update;
  if not found then raise exception 'Payment not found'; end if;
  select * into ag from public.agencies where id = p.agency_id for update;
  if public.get_my_role() <> 'SUPER_ADMIN' and ag.company_id <> public.get_my_company_id() then
    raise exception 'This payment belongs to another company';
  end if;

  if p.status = s then return; end if;
  if p.payment_method <> 'CHEQUE' and s = 'RETURNED' then raise exception 'Only cheques can be returned'; end if;
  if p.status = 'RETURNED' then raise exception 'A returned cheque cannot be changed'; end if;

  if s = 'CLEARED' then
    update public.agency_payments set status = 'CLEARED', cleared_at = now() where id = p.id;
    update public.agency_ledger set status = 'COMPLETED' where payment_id = p.id;
    update public.agencies set outstanding = coalesce(outstanding, 0) - p.amount where id = p.agency_id;
  else
    update public.agency_payments set status = 'RETURNED' where id = p.id;
    update public.agency_ledger set status = 'CANCELLED' where payment_id = p.id;
    if p.status = 'CLEARED' then
      update public.agencies set outstanding = coalesce(outstanding, 0) + p.amount where id = p.agency_id;
      insert into public.agency_ledger (company_id, agency_id, date, type, reference, description, debit, credit, status, payment_id)
      values (ag.company_id, p.agency_id, current_date, 'CHEQUE_RETURN', p.receipt_no,
              'Cheque returned ' || coalesce(p.reference_no, ''), p.amount, 0, 'COMPLETED', p.id);
    end if;
  end if;
end $$;

grant execute on function public.record_agency_payment(uuid, numeric, text, text, text, date, date, text) to authenticated;
grant execute on function public.set_agency_payment_status(uuid, text) to authenticated;

notify pgrst, 'reload schema';
