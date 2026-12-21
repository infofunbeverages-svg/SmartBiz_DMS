-- step59: decide who pays for lorry shortages (goods, cash, cheques). Salary deduction (HRM) reads from this later
create table if not exists public.load_recoveries (
  id uuid primary key default gen_random_uuid(),
  load_id uuid not null references public.vehicle_loads(id) on delete cascade,
  company_id uuid not null,
  agency_id uuid not null,
  kind text not null check (kind in ('GOODS','CASH','CHEQUE')),
  product_id uuid,
  product_name text,
  qty numeric,
  amount numeric not null default 0,
  responsible_role text check (responsible_role in ('DRIVER','HELPER','REP','OTHER','COMPANY')),
  responsible_name text,
  decision text not null check (decision in ('RECOVER','WRITE_OFF')),
  note text,
  deduction_status text not null default 'PENDING' check (deduction_status in ('PENDING','DEDUCTED','NONE')),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create unique index if not exists load_recoveries_key on public.load_recoveries (load_id, kind, coalesce(product_id, '00000000-0000-0000-0000-000000000000'::uuid));
alter table public.load_recoveries enable row level security;
drop policy if exists load_recoveries_read on public.load_recoveries;
create policy load_recoveries_read on public.load_recoveries for select to authenticated using (public._can_read_stock_docs(agency_id, company_id));

create or replace function public.save_load_recovery(p_load uuid, p_kind text, p_product uuid, p_qty numeric, p_amount numeric,
                                                      p_role text, p_name text, p_decision text, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare l public.vehicle_loads; v_amount numeric := p_amount; v_pname text; v_status text;
begin
  select * into l from public.vehicle_loads where id = p_load;
  if l.id is null then raise exception 'Load not found'; end if;
  if not public._can_write_stock_docs(l.agency_id, l.company_id) then raise exception 'Not allowed'; end if;
  if l.status <> 'UNLOADED' then raise exception 'Complete the unloading first'; end if;
  if upper(p_decision) = 'RECOVER' and coalesce(trim(p_name), '') = '' and upper(coalesce(p_role, '')) <> 'COMPANY' then raise exception 'Enter who must pay'; end if;
  if upper(p_kind) = 'GOODS' then
    select name, price * coalesce(p_qty, 0) into v_pname, v_amount from public.products where id = p_product;
    v_amount := coalesce(p_amount, v_amount, 0);
  end if;
  v_status := case when upper(p_decision) = 'RECOVER' then 'PENDING' else 'NONE' end;
  delete from public.load_recoveries where load_id = p_load and kind = upper(p_kind) and coalesce(product_id, '00000000-0000-0000-0000-000000000000'::uuid) = coalesce(p_product, '00000000-0000-0000-0000-000000000000'::uuid);
  insert into public.load_recoveries (load_id, company_id, agency_id, kind, product_id, product_name, qty, amount, responsible_role, responsible_name, decision, note, deduction_status)
  values (p_load, l.company_id, l.agency_id, upper(p_kind), p_product, v_pname, p_qty, coalesce(v_amount, 0), upper(p_role), nullif(trim(coalesce(p_name, '')), ''), upper(p_decision), nullif(trim(coalesce(p_note, '')), ''), v_status);
end $$;
revoke all on function public.save_load_recovery(uuid, text, uuid, numeric, numeric, text, text, text, text) from public, anon;
grant execute on function public.save_load_recovery(uuid, text, uuid, numeric, numeric, text, text, text, text) to authenticated;
notify pgrst, 'reload schema';
