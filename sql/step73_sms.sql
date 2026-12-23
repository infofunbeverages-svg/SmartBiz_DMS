-- step73: SMS gateway settings (Super Admin) and send queue
create table if not exists public.sms_settings (id int primary key default 1 check (id = 1), url text not null default '', api_key text not null default '',
  sender text not null default '', method text not null default 'GET', enabled boolean not null default false, on_bill boolean not null default false);
insert into public.sms_settings (id) values (1) on conflict do nothing;
create table if not exists public.sms_queue (id bigint generated always as identity primary key, phone text not null, message text not null,
  created_at timestamptz not null default now(), sent_at timestamptz, result text);
-- no policies: the browser can never read the key
alter table public.sms_settings enable row level security;
alter table public.sms_queue enable row level security;

create or replace function public._sa() returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(get_my_role()::text = 'SUPER_ADMIN', false) $$;

create or replace function public.sms_get() returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not _sa() then raise exception 'Super Admin only'; end if;
  return (select jsonb_build_object('url', url, 'sender', sender, 'method', method, 'enabled', enabled, 'on_bill', on_bill, 'has_key', api_key <> '',
    'log', coalesce((select jsonb_agg(q) from (select phone, result, created_at from sms_queue order by id desc limit 10) q), '[]')) from sms_settings);
end $$;

-- an empty key keeps the saved one
create or replace function public.sms_save(p_url text, p_key text, p_sender text, p_method text, p_enabled boolean, p_on_bill boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not _sa() then raise exception 'Super Admin only'; end if;
  if p_enabled and coalesce(p_url, '') !~ '^https://' then raise exception 'The gateway URL must start with https://'; end if;
  update sms_settings set url = coalesce(p_url, ''), api_key = coalesce(nullif(btrim(p_key), ''), api_key), sender = coalesce(p_sender, ''),
    method = case when p_method = 'POST' then 'POST' else 'GET' end, enabled = p_enabled, on_bill = p_on_bill where id = 1;
end $$;

create or replace function public._sms(p_phone text, p_message text) returns void language plpgsql security definer set search_path = public as $$
declare n text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
begin
  if n ~ '^0\d{9}$' then n := '94' || substr(n, 2); end if;
  if n ~ '^94\d{9}$' and exists (select 1 from sms_settings where enabled) then insert into sms_queue (phone, message) values (n, p_message); end if;
end $$;

create or replace function public.sms_test(p_phone text) returns void language plpgsql security definer set search_path = public as $$
begin
  if not _sa() then raise exception 'Super Admin only'; end if;
  if not exists (select 1 from sms_settings where enabled) then raise exception 'Turn SMS on and save first'; end if;
  perform _sms(p_phone, 'SmartBiz test SMS');
end $$;

create or replace function public._sms_bill() returns trigger language plpgsql security definer set search_path = public as $$
declare j jsonb := to_jsonb(new);
begin
  begin
    if exists (select 1 from sms_settings where enabled and on_bill) then
      perform _sms(coalesce(to_jsonb(s)->>'phone', to_jsonb(s)->>'contact_number', to_jsonb(s)->>'mobile'),
        'Bill ' || (j->>'invoice_no') || ' Rs ' || (j->>'net_amount') || '. Thank you.')
      from shops s where s.id::text = coalesce(j->>'customer_id', j->>'shop_id');
    end if;
  exception when others then raise warning 'sms: %', sqlerrm; -- never block a bill
  end;
  return new;
end $$;
drop trigger if exists sms_bill on public.invoices;
create trigger sms_bill after insert on public.invoices for each row execute function public._sms_bill();

revoke all on function public._sms(text, text) from public, anon, authenticated;
revoke all on function public.sms_get(), public.sms_save(text,text,text,text,boolean,boolean), public.sms_test(text) from public, anon;
grant execute on function public.sms_get(), public.sms_save(text,text,text,text,boolean,boolean), public.sms_test(text) to authenticated;
notify pgrst, 'reload schema';
