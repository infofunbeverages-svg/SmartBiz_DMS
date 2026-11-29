-- Step 8: Editable master lists, Lost-call reasons, Complaints (with photos / video)

-- ---------- master lists (reasons, types, categories) ----------
create table if not exists public.sfa_lookups (
  id uuid primary key default gen_random_uuid(),
  company_id uuid,                       -- null = default list for everyone
  list_key text not null,                -- LOST_CALL_REASON, COMPLAINT_TYPE, COMPLAINT_REASON, RECOMMENDED_ACTION, EXPENSE_CATEGORY, LEAVE_TYPE
  label text not null,
  sort_order int not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index if not exists sfa_lookups_unique
  on public.sfa_lookups (coalesce(company_id, '00000000-0000-0000-0000-000000000000'::uuid), list_key, lower(label));

alter table public.sfa_lookups enable row level security;
drop policy if exists sfa_lookups_select on public.sfa_lookups;
create policy sfa_lookups_select on public.sfa_lookups for select to authenticated using (
  company_id is null or company_id = public.get_my_company_id() or public.get_my_role() = 'SUPER_ADMIN');
drop policy if exists sfa_lookups_write on public.sfa_lookups;
create policy sfa_lookups_write on public.sfa_lookups for all to authenticated
  using (public.get_my_role() in ('SUPER_ADMIN','ADMIN')
         and (company_id = public.get_my_company_id() or (company_id is null and public.get_my_role() = 'SUPER_ADMIN')))
  with check (public.get_my_role() in ('SUPER_ADMIN','ADMIN')
         and (company_id = public.get_my_company_id() or (company_id is null and public.get_my_role() = 'SUPER_ADMIN')));

insert into public.sfa_lookups (company_id, list_key, label, sort_order)
select null, v.k, v.l, v.o from (values
  ('LOST_CALL_REASON','Shop closed',1),('LOST_CALL_REASON','Owner not available',2),('LOST_CALL_REASON','Has enough stock',3),
  ('LOST_CALL_REASON','Cash problem',4),('LOST_CALL_REASON','Credit / outstanding issue',5),('LOST_CALL_REASON','Price too high',6),
  ('LOST_CALL_REASON','Competitor supplying',7),('LOST_CALL_REASON','Will order later',8),('LOST_CALL_REASON','Other',9),
  ('COMPLAINT_TYPE','Product quality',1),('COMPLAINT_TYPE','Packaging / damage',2),('COMPLAINT_TYPE','Expiry / short expiry',3),
  ('COMPLAINT_TYPE','Quantity shortage',4),('COMPLAINT_TYPE','Wrong item delivered',5),('COMPLAINT_TYPE','Delivery delay',6),
  ('COMPLAINT_TYPE','Billing / price',7),('COMPLAINT_TYPE','Service / rep behaviour',8),
  ('COMPLAINT_REASON','Damaged on arrival',1),('COMPLAINT_REASON','Seal broken / leaking',2),('COMPLAINT_REASON','Expired product',3),
  ('COMPLAINT_REASON','Short expiry',4),('COMPLAINT_REASON','Bad smell / taste',5),('COMPLAINT_REASON','Foreign matter',6),
  ('COMPLAINT_REASON','Less quantity',7),('COMPLAINT_REASON','Wrong product',8),('COMPLAINT_REASON','Late delivery',9),
  ('COMPLAINT_REASON','Overcharged',10),('COMPLAINT_REASON','Other',11),
  ('RECOMMENDED_ACTION','Replace item',1),('RECOMMENDED_ACTION','Issue credit note',2),('RECOMMENDED_ACTION','Collect and dispose',3),
  ('RECOMMENDED_ACTION','Investigate / quality check',4),('RECOMMENDED_ACTION','Visit customer',5),('RECOMMENDED_ACTION','No action',6),
  ('EXPENSE_CATEGORY','Fuel',1),('EXPENSE_CATEGORY','Meals',2),('EXPENSE_CATEGORY','Lodging',3),('EXPENSE_CATEGORY','Parking',4),
  ('EXPENSE_CATEGORY','Phone',5),('EXPENSE_CATEGORY','Other',6),
  ('LEAVE_TYPE','Annual',1),('LEAVE_TYPE','Casual',2),('LEAVE_TYPE','Medical',3),('LEAVE_TYPE','No-pay',4)
) as v(k,l,o)
where not exists (select 1 from public.sfa_lookups x where x.company_id is null and x.list_key = v.k and lower(x.label) = lower(v.l));

-- ---------- lost call reason on visits ----------
alter table public.sfa_visits add column if not exists lost_reason text;

-- ---------- complaints ----------
create sequence if not exists public.complaint_seq;

create table if not exists public.complaints (
  id uuid primary key default gen_random_uuid(),
  complaint_no text unique default ('CP-' || to_char(now(), 'YYMM') || '-' || lpad(nextval('public.complaint_seq')::text, 5, '0')),
  company_id uuid not null,
  agency_id uuid,
  sales_rep_id uuid not null,
  shop_id uuid references public.shops(id),
  product_id uuid references public.products(id),
  quantity numeric,
  batch_no text,
  complaint_type text,
  reason text,
  recommended_action text,
  description text,
  complaint_date date not null default current_date,
  status text not null default 'OPEN',            -- OPEN / IN_REVIEW / RESOLVED / REJECTED
  resolution_note text,
  resolved_by uuid,
  resolved_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.complaint_media (
  id uuid primary key default gen_random_uuid(),
  complaint_id uuid not null references public.complaints(id) on delete cascade,
  kind text not null default 'IMAGE',              -- IMAGE / VIDEO
  path text not null,
  created_at timestamptz not null default now()
);

create index if not exists complaints_company_date on public.complaints (company_id, complaint_date);

alter table public.complaints enable row level security;
alter table public.complaint_media enable row level security;

drop policy if exists complaints_select on public.complaints;
create policy complaints_select on public.complaints for select to authenticated using (
  public.get_my_role() = 'SUPER_ADMIN'
  or sales_rep_id = auth.uid()
  or (company_id = public.get_my_company_id()
      and (public.get_my_role() not in ('AGENCY_OWNER','AGENCY_CLERK','SALES_REP')
           or agency_id = (select p.agency_id from public.profiles p where p.id = auth.uid()))));

drop policy if exists complaints_insert on public.complaints;
create policy complaints_insert on public.complaints for insert to authenticated
  with check (sales_rep_id = auth.uid() and company_id = public.get_my_company_id());

drop policy if exists complaint_media_select on public.complaint_media;
create policy complaint_media_select on public.complaint_media for select to authenticated
  using (exists (select 1 from public.complaints c where c.id = complaint_id));      -- parent RLS decides

drop policy if exists complaint_media_insert on public.complaint_media;
create policy complaint_media_insert on public.complaint_media for insert to authenticated
  with check (exists (select 1 from public.complaints c where c.id = complaint_id and c.sales_rep_id = auth.uid()));

-- managers change the status
create or replace function public.update_complaint_status(p_id uuid, p_status text, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare c public.complaints; v_my uuid; s text := upper(p_status);
begin
  if public.get_my_role() not in ('SUPER_ADMIN','ADMIN','SALES_MANAGER','AREA_SALES_MANAGER','REGIONAL_MANAGER','AGENCY_OWNER') then
    raise exception 'You are not allowed to update complaints';
  end if;
  if s not in ('OPEN','IN_REVIEW','RESOLVED','REJECTED') then raise exception 'Invalid status'; end if;
  select * into c from public.complaints where id = p_id for update;
  if not found then raise exception 'Complaint not found'; end if;
  if public.get_my_role() <> 'SUPER_ADMIN' and c.company_id <> public.get_my_company_id() then raise exception 'Complaint belongs to another company'; end if;
  if public.get_my_role() = 'AGENCY_OWNER' then
    select agency_id into v_my from public.profiles where id = auth.uid();
    if v_my is distinct from c.agency_id then raise exception 'Not your agency'; end if;
  end if;
  update public.complaints
     set status = s, resolution_note = coalesce(p_note, resolution_note),
         resolved_by = case when s in ('RESOLVED','REJECTED') then auth.uid() else null end,
         resolved_at = case when s in ('RESOLVED','REJECTED') then now() else null end
   where id = p_id;
end $$;
grant execute on function public.update_complaint_status(uuid, text, text) to authenticated;

-- ---------- storage for photos / videos ----------
insert into storage.buckets (id, name, public, file_size_limit)
values ('complaint-media', 'complaint-media', false, 52428800)
on conflict (id) do nothing;

drop policy if exists "complaint media insert own" on storage.objects;
create policy "complaint media insert own" on storage.objects for insert to authenticated
  with check (bucket_id = 'complaint-media' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "complaint media read" on storage.objects;
create policy "complaint media read" on storage.objects for select to authenticated
  using (bucket_id = 'complaint-media'
         and ((storage.foldername(name))[1] = auth.uid()::text
              or public.get_my_role() in ('SUPER_ADMIN','ADMIN','SALES_MANAGER','AREA_SALES_MANAGER','REGIONAL_MANAGER','AGENCY_OWNER')));

notify pgrst, 'reload schema';
