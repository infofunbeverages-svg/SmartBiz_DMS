-- step40: company details for report headings
alter table public.companies add column if not exists address text;
alter table public.companies add column if not exists phone text;
alter table public.companies add column if not exists email text;
alter table public.companies add column if not exists website text;
alter table public.companies add column if not exists reg_no text;
alter table public.companies add column if not exists logo_url text;
notify pgrst, 'reload schema';
