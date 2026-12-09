-- Step 29: "My profile" (photo + personal details) for every user. Run after step28. Safe to re-run.

alter table public.profiles add column if not exists photo_path text;
alter table public.profiles add column if not exists address text;
alter table public.profiles add column if not exists nic_number text;
alter table public.profiles add column if not exists date_of_birth date;
alter table public.profiles add column if not exists emergency_contact_name text;
alter table public.profiles add column if not exists emergency_contact_phone text;

-- private bucket for profile photos (folder = the user's id)
insert into storage.buckets (id, name, public, file_size_limit)
values ('profile-photos', 'profile-photos', false, 5242880)
on conflict (id) do nothing;

drop policy if exists "profile photos insert own" on storage.objects;
create policy "profile photos insert own" on storage.objects for insert to authenticated
  with check (bucket_id = 'profile-photos' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "profile photos delete own" on storage.objects;
create policy "profile photos delete own" on storage.objects for delete to authenticated
  using (bucket_id = 'profile-photos' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "profile photos read" on storage.objects;
create policy "profile photos read" on storage.objects for select to authenticated
  using (bucket_id = 'profile-photos');

-- Users cannot update their own profile row directly (role / agency must stay admin-controlled),
-- so this function changes ONLY the personal fields.
create or replace function public.update_my_profile(
  p_phone text, p_address text, p_nic text, p_dob date, p_em_name text, p_em_phone text,
  p_photo_path text default null, p_clear_photo boolean default false)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  if p_photo_path is not null and p_photo_path not like auth.uid()::text || '/%' then
    raise exception 'Invalid photo path';
  end if;
  update public.profiles set
    phone = nullif(btrim(p_phone), ''),
    address = nullif(btrim(p_address), ''),
    nic_number = nullif(btrim(p_nic), ''),
    date_of_birth = p_dob,
    emergency_contact_name = nullif(btrim(p_em_name), ''),
    emergency_contact_phone = nullif(btrim(p_em_phone), ''),
    photo_path = case when p_clear_photo then null when p_photo_path is not null then p_photo_path else photo_path end
  where id = auth.uid();
end $$;
grant execute on function public.update_my_profile(text, text, text, date, text, text, text, boolean) to authenticated;

notify pgrst, 'reload schema';
