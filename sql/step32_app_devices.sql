-- step32: SFA mobile app device registration (activation codes)
-- One code = one phone. An agency can have any number of codes/phones.
-- The phone must be activated with a code (app + device verified) before anybody can log in on it.

create table if not exists public.app_devices (
  id            uuid primary key default gen_random_uuid(),
  company_id    uuid not null,
  agency_id     uuid not null references public.agencies(id) on delete cascade,
  code          text not null unique,
  label         text,
  status        text not null default 'UNUSED' check (status in ('UNUSED','ACTIVE','REVOKED')),
  device_uid    text,
  device_name   text,
  activated_at  timestamptz,
  last_seen_at  timestamptz,
  created_by    uuid default auth.uid(),
  created_at    timestamptz not null default now()
);
create index if not exists app_devices_agency_idx on public.app_devices(agency_id);
alter table public.app_devices enable row level security;

-- who may manage the devices of an agency
create or replace function public._can_manage_devices(p_agency uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare v_role text := public.get_my_role()::text; v_company uuid;
begin
  if v_role = 'SUPER_ADMIN' then return true; end if;
  select company_id into v_company from public.agencies where id = p_agency;
  if v_role = 'ADMIN' then return v_company is not distinct from public.get_my_company_id(); end if;
  if v_role = 'AGENCY_OWNER' then return p_agency is not distinct from public.my_agency_id(); end if;
  return false;
end $$;

drop policy if exists app_devices_read on public.app_devices;
create policy app_devices_read on public.app_devices for select to authenticated
  using (public._can_manage_devices(agency_id));
-- no insert/update/delete policies: everything goes through the RPCs below

create or replace function public._gen_device_code() returns text
language plpgsql volatile as $$
declare chars text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; s text := ''; i int;
begin
  for i in 1..8 loop
    s := s || substr(chars, 1 + floor(random() * length(chars))::int, 1);
    if i = 4 then s := s || '-'; end if;
  end loop;
  return 'SB-' || s;
end $$;

-- Admin / owner: make N new activation codes for an agency
create or replace function public.create_device_codes(p_agency uuid, p_count int default 1, p_label text default null)
returns setof public.app_devices
language plpgsql security definer set search_path = public as $$
declare v_company uuid; i int; v_code text; r public.app_devices;
begin
  if not public._can_manage_devices(p_agency) then raise exception 'You cannot manage devices of this agency'; end if;
  if p_count is null or p_count < 1 or p_count > 20 then raise exception 'Count must be between 1 and 20'; end if;
  select company_id into v_company from public.agencies where id = p_agency;
  if v_company is null then raise exception 'Agency not found'; end if;
  for i in 1..p_count loop
    loop
      v_code := public._gen_device_code();
      exit when not exists (select 1 from public.app_devices where code = v_code);
    end loop;
    insert into public.app_devices (company_id, agency_id, code, label)
      values (v_company, p_agency, v_code, nullif(trim(coalesce(p_label,'')), ''))
      returning * into r;
    return next r;
  end loop;
end $$;

-- Admin / owner: REVOKE (block the phone), RESET (free the code so another phone can use it), DELETE
create or replace function public.set_device_status(p_id uuid, p_action text) returns void
language plpgsql security definer set search_path = public as $$
declare v_agency uuid;
begin
  select agency_id into v_agency from public.app_devices where id = p_id;
  if v_agency is null then raise exception 'Device not found'; end if;
  if not public._can_manage_devices(v_agency) then raise exception 'You cannot manage devices of this agency'; end if;
  if upper(p_action) = 'REVOKE' then
    update public.app_devices set status = 'REVOKED' where id = p_id;
  elsif upper(p_action) = 'RESET' then
    update public.app_devices set status = 'UNUSED', device_uid = null, device_name = null, activated_at = null where id = p_id;
  elsif upper(p_action) = 'DELETE' then
    delete from public.app_devices where id = p_id;
  else
    raise exception 'Unknown action';
  end if;
end $$;

-- APP (before login): activate this phone with a code
create or replace function public.activate_device(p_code text, p_device_uid text, p_device_name text default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare d public.app_devices; v_code text := upper(trim(coalesce(p_code,''))); a record; c record;
begin
  if length(coalesce(p_device_uid,'')) < 8 then raise exception 'Invalid device'; end if;
  select * into d from public.app_devices where code = v_code;
  if not found then raise exception 'Invalid activation code'; end if;
  if d.status = 'REVOKED' then raise exception 'This code has been blocked. Contact your admin.'; end if;
  if d.status = 'ACTIVE' and d.device_uid is distinct from p_device_uid then
    raise exception 'This code is already used on another phone. Ask your admin to reset it.';
  end if;
  update public.app_devices
     set status = 'ACTIVE', device_uid = p_device_uid, device_name = nullif(trim(coalesce(p_device_name,'')),''),
         activated_at = coalesce(activated_at, now()), last_seen_at = now()
   where id = d.id;
  select id, name into a from public.agencies where id = d.agency_id;
  select id, name into c from public.companies where id = d.company_id;
  return jsonb_build_object('device_id', d.id, 'agency_id', a.id, 'agency_name', a.name,
                            'company_id', c.id, 'company_name', c.name);
end $$;

-- APP (any time): is this phone still valid?
create or replace function public.check_device(p_device_uid text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare d public.app_devices; a record; c record;
begin
  select * into d from public.app_devices where device_uid = p_device_uid and status <> 'UNUSED' limit 1;
  if not found then return jsonb_build_object('ok', false, 'status', 'NONE'); end if;
  if d.status = 'ACTIVE' then update public.app_devices set last_seen_at = now() where id = d.id; end if;
  select id, name into a from public.agencies where id = d.agency_id;
  select id, name into c from public.companies where id = d.company_id;
  return jsonb_build_object('ok', d.status = 'ACTIVE', 'status', d.status, 'agency_id', a.id, 'agency_name', a.name,
                            'company_id', c.id, 'company_name', c.name);
end $$;

grant execute on function public.activate_device(text, text, text) to anon, authenticated;
grant execute on function public.check_device(text) to anon, authenticated;
grant execute on function public.create_device_codes(uuid, int, text) to authenticated;
grant execute on function public.set_device_status(uuid, text) to authenticated;
