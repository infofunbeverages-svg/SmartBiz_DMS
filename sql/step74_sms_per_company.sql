-- step74: SMS gateway per company, push on/off per company (run after step73)
create table if not exists public.company_sms (company_id uuid primary key, url text not null default '', api_key text not null default '',
  sender text not null default '', method text not null default 'GET', enabled boolean not null default false,
  on_bill boolean not null default false, push_on boolean not null default true);
alter table public.company_sms enable row level security; -- no policies: the key never reaches the browser
alter table public.sms_queue add column if not exists company_id uuid;

drop function if exists public.sms_get();
drop function if exists public.sms_save(text,text,text,text,boolean,boolean);
drop function if exists public.sms_test(text);

create or replace function public.sms_get(p_company uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare r public.company_sms;
begin
  if not _sa() then raise exception 'Super Admin only'; end if;
  select * into r from company_sms where company_id = p_company;
  return jsonb_build_object('url', coalesce(r.url, ''), 'sender', coalesce(r.sender, ''), 'method', coalesce(r.method, 'GET'),
    'enabled', coalesce(r.enabled, false), 'on_bill', coalesce(r.on_bill, false), 'push_on', coalesce(r.push_on, true), 'has_key', coalesce(r.api_key, '') <> '',
    'log', coalesce((select jsonb_agg(q) from (select phone, result, created_at from sms_queue where company_id = p_company order by id desc limit 10) q), '[]'));
end $$;

create or replace function public.sms_save(p_company uuid, p_url text, p_key text, p_sender text, p_method text, p_enabled boolean, p_on_bill boolean, p_push_on boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not _sa() then raise exception 'Super Admin only'; end if;
  if p_enabled and coalesce(p_url, '') !~ '^https://' then raise exception 'The gateway URL must start with https://'; end if;
  insert into company_sms (company_id) values (p_company) on conflict do nothing;
  update company_sms set url = coalesce(p_url, ''), api_key = coalesce(nullif(btrim(p_key), ''), api_key), sender = coalesce(p_sender, ''),
    method = case when p_method = 'POST' then 'POST' else 'GET' end, enabled = p_enabled, on_bill = p_on_bill, push_on = p_push_on where company_id = p_company;
end $$;

create or replace function public._sms(p_company uuid, p_phone text, p_message text) returns void language plpgsql security definer set search_path = public as $$
declare n text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
begin
  if n ~ '^0\d{9}$' then n := '94' || substr(n, 2); end if;
  if n ~ '^94\d{9}$' and exists (select 1 from company_sms where company_id = p_company and enabled) then
    insert into sms_queue (company_id, phone, message) values (p_company, n, p_message); end if;
end $$;

create or replace function public.sms_test(p_company uuid, p_phone text) returns void language plpgsql security definer set search_path = public as $$
begin
  if not _sa() then raise exception 'Super Admin only'; end if;
  if not exists (select 1 from company_sms where company_id = p_company and enabled) then raise exception 'Turn SMS on and save first'; end if;
  perform _sms(p_company, p_phone, 'SmartBiz test SMS');
end $$;

create or replace function public._sms_bill() returns trigger language plpgsql security definer set search_path = public as $$
declare j jsonb := to_jsonb(new); co uuid;
begin
  begin
    select company_id into co from agencies where id = (j->>'agency_id')::uuid;
    if exists (select 1 from company_sms where company_id = co and enabled and on_bill) then
      perform _sms(co, coalesce(to_jsonb(s)->>'phone', to_jsonb(s)->>'contact_number', to_jsonb(s)->>'mobile'),
        'Bill ' || (j->>'invoice_no') || ' Rs ' || (j->>'net_amount') || '. Thank you.')
      from shops s where s.id::text = coalesce(j->>'customer_id', j->>'shop_id');
    end if;
  exception when others then raise warning 'sms: %', sqlerrm;
  end;
  return new;
end $$;
drop function if exists public._sms(text, text);

create or replace function public._notify(p_user uuid, p_title text, p_body text, p_ref text default null) returns void
language sql security definer set search_path = public as $$
  insert into notifications (user_id, title, body, ref) select p_user, p_title, p_body, p_ref where p_user is not null
    and not exists (select 1 from profiles p left join agencies a on a.id = p.agency_id join company_sms c on c.company_id = coalesce(p.company_id, a.company_id)
      where p.id = p_user and not c.push_on)
  on conflict (user_id, ref) do nothing $$;

revoke all on function public._sms(uuid,text,text) from public, anon, authenticated;
revoke all on function public.sms_get(uuid), public.sms_save(uuid,text,text,text,text,boolean,boolean,boolean), public.sms_test(uuid,text) from public, anon;
grant execute on function public.sms_get(uuid), public.sms_save(uuid,text,text,text,text,boolean,boolean,boolean), public.sms_test(uuid,text) to authenticated;
notify pgrst, 'reload schema';
