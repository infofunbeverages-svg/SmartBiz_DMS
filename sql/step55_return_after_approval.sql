-- step55: the rep sees a return only after the company approves it
do $$ declare n text; begin
  select conname into n from pg_constraint where conrelid = 'public.complaint_return_tasks'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%OPEN%';
  if n is not null then execute format('alter table public.complaint_return_tasks drop constraint %I', n); end if;
  alter table public.complaint_return_tasks add constraint complaint_return_tasks_status_chk check (status in ('WAITING','OPEN','DONE','CANCELLED'));
end $$;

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
  update public.complaint_return_tasks set status = 'CANCELLED' where complaint_id = p_id and status in ('OPEN','WAITING') and (s <> 'RESOLVED' or a <> 'RETURN');
  if s = 'RESOLVED' and a = 'RETURN' and coalesce(c.quantity, 0) > 0
     and not exists (select 1 from public.complaint_return_tasks where complaint_id = p_id and status in ('OPEN','WAITING','DONE')) then
    select name into v_pname from public.products where id = c.product_id;
    insert into public.complaint_return_tasks (complaint_id, company_id, agency_id, sales_rep_id, shop_id, product_id, product_name, qty_due, status)
    values (p_id, c.company_id, c.agency_id, c.sales_rep_id, c.shop_id, c.product_id, v_pname, c.quantity,
            case when v_role in ('ADMIN','SUPER_ADMIN') then 'OPEN' else 'WAITING' end);   -- the rep sees it only after the company approves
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
  if p_approve then update public.complaint_return_tasks set status = 'OPEN' where complaint_id = p_id and status = 'WAITING';
  else update public.complaint_return_tasks set status = 'CANCELLED' where complaint_id = p_id and status in ('OPEN','WAITING'); end if;
end $$;


revoke all on function public.resolve_complaint(uuid, text, text, text) from public, anon;
revoke all on function public.company_decide_complaint(uuid, boolean, text) from public, anon;
grant execute on function public.resolve_complaint(uuid, text, text, text) to authenticated;
grant execute on function public.company_decide_complaint(uuid, boolean, text) to authenticated;
notify pgrst, 'reload schema';
