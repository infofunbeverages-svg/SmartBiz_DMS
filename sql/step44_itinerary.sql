-- step44: monthly itinerary plan per rep
create table if not exists public.rep_itinerary (
  sales_rep_id uuid not null, company_id uuid not null, month text not null,
  asm_name text, target_kg numeric not null default 0,
  days jsonb not null default '{}'::jsonb,
  primary key (sales_rep_id, month)
);
alter table public.rep_itinerary enable row level security;
drop policy if exists rep_itinerary_admin on public.rep_itinerary;
create policy rep_itinerary_admin on public.rep_itinerary for all to authenticated
  using (get_my_role() = 'SUPER_ADMIN' or (get_my_role() = 'ADMIN' and company_id = get_my_company_id()))
  with check (get_my_role() = 'SUPER_ADMIN' or (get_my_role() = 'ADMIN' and company_id = get_my_company_id()));
drop policy if exists rep_itinerary_own on public.rep_itinerary;
create policy rep_itinerary_own on public.rep_itinerary for select to authenticated
  using (sales_rep_id = auth.uid());
notify pgrst, 'reload schema';
