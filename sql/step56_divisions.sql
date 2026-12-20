-- step56: divisions (e.g. Sales Admin Division, Central Control Unit). Members see company sales; edit rights are given per division
create table if not exists public.divisions (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  name text not null,
  can_edit boolean not null default false,
  created_at timestamptz not null default now(),
  unique (company_id, name)
);
alter table public.divisions enable row level security;
drop policy if exists divisions_read on public.divisions;
create policy divisions_read on public.divisions for select to authenticated
  using (get_my_role() = 'SUPER_ADMIN' or company_id = get_my_company_id());
alter table public.profiles add column if not exists division_id uuid;
alter table public.profiles add column if not exists division_can_edit boolean not null default false;

create or replace function public.save_division(p_id uuid, p_name text, p_can_edit boolean, p_company uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_co uuid := coalesce(p_company, get_my_company_id()); v_id uuid := p_id;
begin
  if get_my_role() not in ('SUPER_ADMIN','ADMIN') then raise exception 'Not allowed'; end if;
  if get_my_role() = 'ADMIN' and v_co is distinct from get_my_company_id() then raise exception 'Not your company'; end if;
  if coalesce(trim(p_name), '') = '' then raise exception 'Enter the division name'; end if;
  if v_id is null then
    insert into public.divisions (company_id, name, can_edit) values (v_co, trim(p_name), coalesce(p_can_edit, false)) returning id into v_id;
  else
    update public.divisions set name = trim(p_name), can_edit = coalesce(p_can_edit, false) where id = v_id and company_id = v_co;
    update public.profiles set division_can_edit = coalesce(p_can_edit, false) where division_id = v_id;   -- members follow the division
  end if;
  return v_id;
end $$;

create or replace function public.assign_division(p_user uuid, p_division uuid)
returns void language plpgsql security definer set search_path = public as $$
declare d public.divisions; u public.profiles;
begin
  if get_my_role() not in ('SUPER_ADMIN','ADMIN') then raise exception 'Not allowed'; end if;
  select * into u from public.profiles where id = p_user;
  if u.id is null then raise exception 'User not found'; end if;
  if get_my_role() = 'ADMIN' and u.company_id is distinct from get_my_company_id() then raise exception 'Not your company'; end if;
  if p_division is null then
    update public.profiles set division_id = null, division_can_edit = false where id = p_user;
  else
    select * into d from public.divisions where id = p_division;
    if d.id is null or d.company_id is distinct from u.company_id then raise exception 'Division is not in this company'; end if;
    update public.profiles set division_id = d.id, division_can_edit = d.can_edit where id = p_user;
  end if;
end $$;
revoke all on function public.save_division(uuid, text, boolean, uuid) from public, anon;
revoke all on function public.assign_division(uuid, uuid) from public, anon;
grant execute on function public.save_division(uuid, text, boolean, uuid) to authenticated;
grant execute on function public.assign_division(uuid, uuid) to authenticated;
notify pgrst, 'reload schema';
