-- step54: resolving a complaint as return / dispose, company approval, and returns the rep must collect
alter table public.complaints add column if not exists resolution_action text;       -- RETURN / DISPOSE / CREDIT_NOTE
alter table public.complaints add column if not exists company_status text not null default 'NA';   -- NA / PENDING / APPROVED / REJECTED
alter table public.complaints add column if not exists company_note text;
alter table public.complaints add column if not exists company_decided_by uuid;
alter table public.complaints add column if not exists company_decided_at timestamptz;

create table if not exists public.complaint_return_tasks (
  id uuid primary key default gen_random_uuid(),
  complaint_id uuid not null references public.complaints(id) on delete cascade,
  company_id uuid not null,
  agency_id uuid,
  sales_rep_id uuid not null,
  shop_id uuid,
  product_id uuid,
  product_name text,
  qty_due numeric not null check (qty_due > 0),
  qty_collected numeric not null default 0,
  status text not null default 'OPEN' check (status in ('OPEN','DONE','CANCELLED')),
  created_at timestamptz not null default now(),
  done_at timestamptz
);
create index if not exists crt_rep_shop on public.complaint_return_tasks (sales_rep_id, shop_id, status);
alter table public.complaint_return_tasks enable row level security;
drop policy if exists crt_read on public.complaint_return_tasks;
create policy crt_read on public.complaint_return_tasks for select to authenticated using (
  sales_rep_id = auth.uid()
  or get_my_role() = 'SUPER_ADMIN'
  or (get_my_role() in ('ADMIN','SALES_MANAGER','AREA_SALES_MANAGER','REGIONAL_MANAGER','SALES_ADMIN') and company_id = get_my_company_id())
  or (get_my_role() in ('AGENCY_OWNER','AGENCY_CLERK') and agency_id = my_agency_id()));

create or replace function public.resolve_complaint(p_id uuid, p_status text, p_action text, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare c public.complaints; s text := upper(p_status); a text := upper(coalesce(p_action, '')); v_role text := get_my_role()::text; v_pname text;
begin
  if s = 'RESOLVED' then
    if a not in ('RETURN','DISPOSE','CREDIT_NOTE') then raise exception 'Choose what happens to the goods: return, dispose or credit note'; end if;
    if a in ('RETURN','DISPOSE') and coalesce(trim(p_note), '') = '' then raise exception 'Enter the reason'; end if;
  end if;
  perform public.update_complaint_status(p_id, s, p_note);   -- checks the role, company and agency
  select * into c from public.complaints where id = p_id;
  update public.complaints set resolution_action = case when s = 'RESOLVED' then a else null end,
         company_status = case when s <> 'RESOLVED' then 'NA' when v_role in ('ADMIN','SUPER_ADMIN') then 'APPROVED' else 'PENDING' end
   where id = p_id;
  update public.complaint_return_tasks set status = 'CANCELLED' where complaint_id = p_id and status = 'OPEN' and (s <> 'RESOLVED' or a <> 'RETURN');
  if s = 'RESOLVED' and a = 'RETURN' and coalesce(c.quantity, 0) > 0
     and not exists (select 1 from public.complaint_return_tasks where complaint_id = p_id and status in ('OPEN','DONE')) then
    select name into v_pname from public.products where id = c.product_id;
    insert into public.complaint_return_tasks (complaint_id, company_id, agency_id, sales_rep_id, shop_id, product_id, product_name, qty_due)
    values (p_id, c.company_id, c.agency_id, c.sales_rep_id, c.shop_id, c.product_id, v_pname, c.quantity);
  end if;
end $$;

create or replace function public.company_decide_complaint(p_id uuid, p_approve boolean, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare c public.complaints;
begin
  if get_my_role() not in ('ADMIN','SUPER_ADMIN') then raise exception 'Only the company can decide this'; end if;
  select * into c from public.complaints where id = p_id for update;
  if c.id is null then raise exception 'Complaint not found'; end if;
  if get_my_role() <> 'SUPER_ADMIN' and c.company_id <> get_my_company_id() then raise exception 'Complaint belongs to another company'; end if;
  if c.company_status <> 'PENDING' then raise exception 'Nothing to approve'; end if;
  update public.complaints set company_status = case when p_approve then 'APPROVED' else 'REJECTED' end, company_note = p_note,
         company_decided_by = auth.uid(), company_decided_at = now(), status = case when p_approve then status else 'IN_REVIEW' end where id = p_id;
  if not p_approve then update public.complaint_return_tasks set status = 'CANCELLED' where complaint_id = p_id and status = 'OPEN'; end if;
end $$;

-- the rep records goods taken back from the shop; the rest stays open for the next bill
create or replace function public.collect_return(p_task uuid, p_qty numeric) returns void
language plpgsql security definer set search_path = public as $$
declare t public.complaint_return_tasks;
begin
  select * into t from public.complaint_return_tasks where id = p_task for update;
  if t.id is null or t.sales_rep_id <> auth.uid() then raise exception 'Not your return'; end if;
  if t.status <> 'OPEN' then raise exception 'This return is closed'; end if;
  if coalesce(p_qty, 0) <= 0 or t.qty_collected + p_qty > t.qty_due then raise exception 'Quantity must be between 0 and %', t.qty_due - t.qty_collected; end if;
  update public.complaint_return_tasks set qty_collected = qty_collected + p_qty,
         status = case when qty_collected + p_qty >= qty_due then 'DONE' else 'OPEN' end,
         done_at = case when qty_collected + p_qty >= qty_due then now() else null end where id = p_task;
end $$;
revoke all on function public.resolve_complaint(uuid, text, text, text) from public, anon;
revoke all on function public.company_decide_complaint(uuid, boolean, text) from public, anon;
revoke all on function public.collect_return(uuid, numeric) from public, anon;
grant execute on function public.resolve_complaint(uuid, text, text, text) to authenticated;
grant execute on function public.company_decide_complaint(uuid, boolean, text) to authenticated;
grant execute on function public.collect_return(uuid, numeric) to authenticated;
notify pgrst, 'reload schema';
