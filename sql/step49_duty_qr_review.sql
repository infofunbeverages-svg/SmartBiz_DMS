-- step49: agency duty QR, verification rule, and admin view of duty selfies
alter table public.agencies add column if not exists qr_token text;
alter table public.agencies add column if not exists duty_verify text not null default 'ANY';
do $$ begin
  alter table public.agencies add constraint agencies_duty_verify_chk check (duty_verify in ('ANY','QR','SELFIE'));
exception when duplicate_object then null; end $$;
update public.agencies set qr_token = replace(gen_random_uuid()::text, '-', '') where qr_token is null;
create unique index if not exists agencies_qr_token_idx on public.agencies(qr_token);

drop policy if exists duty_selfies_admin_read on storage.objects;
create policy duty_selfies_admin_read on storage.objects for select to authenticated
using (
  bucket_id = 'duty-selfies'
  and get_my_role() in ('SUPER_ADMIN','ADMIN','AGENCY_OWNER','SALES_MANAGER','AREA_SALES_MANAGER','REGIONAL_MANAGER','SALES_ADMIN')
  and exists (
    select 1 from public.profiles p
    where p.id::text = (storage.foldername(name))[1]
      and (get_my_role() = 'SUPER_ADMIN'
           or (p.company_id = get_my_company_id()
               and (get_my_role() <> 'AGENCY_OWNER' or p.agency_id = my_agency_id())))
  )
);
notify pgrst, 'reload schema';
