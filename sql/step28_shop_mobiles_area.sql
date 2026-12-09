-- Step 28: several mobile numbers per shop + "my agency" info for reps (name / sales area)
-- Safe to run more than once. Run after step27.

alter table public.shops add column if not exists mobile_numbers text[] not null default '{}';

-- carry the old single mobile number over
update public.shops
   set mobile_numbers = array[phone]
 where coalesce(phone, '') <> '' and coalesce(array_length(mobile_numbers, 1), 0) = 0;

-- Reps cannot read the agencies table directly, so give them their own agency's basic info
create or replace function public.my_agency_info()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', a.id, 'name', a.name, 'area', a.area, 'region', a.region, 'code', a.code)
    from public.agencies a join public.profiles p on p.agency_id = a.id
   where p.id = auth.uid()
$$;
grant execute on function public.my_agency_info() to authenticated;

notify pgrst, 'reload schema';
