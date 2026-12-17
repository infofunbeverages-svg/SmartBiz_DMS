-- step42: lunch allowance only for a full day (admin sets the minimum hours)
alter table public.companies add column if not exists lunch_min_hours numeric not null default 6;
notify pgrst, 'reload schema';
