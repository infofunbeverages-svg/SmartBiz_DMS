-- Step 13: make sure agencies.code exists (some setups require it when inserting an agency)
alter table public.agencies add column if not exists code text;
notify pgrst, 'reload schema';
