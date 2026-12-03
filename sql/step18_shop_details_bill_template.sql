-- STEP 18: richer shop details (photos, GPS, 2 address lines, BR no, land numbers, purchasing person)
--          + fully editable bill template (Super Admin) per company / per agency
-- Run once in Supabase SQL Editor.

-- ---------- 1) shop details ----------
alter table public.shops add column if not exists address_line2 text;
alter table public.shops add column if not exists br_number text;
alter table public.shops add column if not exists land_numbers text[] default '{}';
alter table public.shops add column if not exists purchasing_person text;
alter table public.shops add column if not exists purchasing_person_phone text;
alter table public.shops add column if not exists photo_paths text[] default '{}';
alter table public.shops add column if not exists gps_captured_at timestamptz;
-- (existing columns reused: name, owner_name, phone = mobile, address = line 1, area, lat, lng)

insert into storage.buckets (id, name, public, file_size_limit)
values ('shop-photos', 'shop-photos', false, 10485760)
on conflict (id) do nothing;

drop policy if exists "shop photos insert own" on storage.objects;
create policy "shop photos insert own" on storage.objects for insert to authenticated
  with check (bucket_id = 'shop-photos' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "shop photos read" on storage.objects;
create policy "shop photos read" on storage.objects for select to authenticated
  using (bucket_id = 'shop-photos');

-- ---------- 2) bill templates ----------
create table if not exists public.bill_templates (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  agency_id uuid references public.agencies(id) on delete cascade,   -- null = company default
  config jsonb not null default '{}'::jsonb,
  logo_data text,                                                     -- small data-URL image
  updated_by uuid,
  updated_at timestamptz not null default now()
);

create unique index if not exists bill_templates_scope_uq
  on public.bill_templates (company_id, coalesce(agency_id, '00000000-0000-0000-0000-000000000000'::uuid));

alter table public.bill_templates enable row level security;

drop policy if exists bill_templates_super_all on public.bill_templates;
create policy bill_templates_super_all on public.bill_templates for all to authenticated
  using (public.get_my_role()::text = 'SUPER_ADMIN')
  with check (public.get_my_role()::text = 'SUPER_ADMIN');

-- everybody who can see the company / agency may read the template (needed to print bills)
drop policy if exists bill_templates_read on public.bill_templates;
create policy bill_templates_read on public.bill_templates for select to authenticated
  using (
    company_id = public.get_my_company_id()
    or exists (select 1 from public.agencies a where a.id = bill_templates.agency_id)
    or exists (select 1 from public.agencies a where a.company_id = bill_templates.company_id)
  );

notify pgrst, 'reload schema';
