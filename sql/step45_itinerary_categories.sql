-- step45: targets by product category (any business) and the company's own unit
alter table public.rep_itinerary add column if not exists targets jsonb not null default '[]'::jsonb;
alter table public.rep_itinerary add column if not exists unit text not null default 'KG';
notify pgrst, 'reload schema';
