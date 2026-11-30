-- Run each block separately and send me a screenshot of the results.

-- A) Who am I (Super Admin)?  role + company_id must NOT be empty
select p.id, p.email, p.role, p.company_id, p.agency_id from public.profiles p where p.role = 'SUPER_ADMIN';

-- B) Do the helper functions work for the logged-in session? (run in SQL editor => may show null, that's normal)
select proname, pg_get_function_result(oid) as returns from pg_proc where proname in ('get_my_role','get_my_company_id');

-- C) Columns of agencies that are REQUIRED (not null, no default)
select column_name, data_type, is_nullable, column_default
from information_schema.columns
where table_schema='public' and table_name='agencies'
order by ordinal_position;

-- D) Policies on agencies / profiles / companies
select tablename, policyname, cmd, roles, qual, with_check
from pg_policies where tablename in ('agencies','profiles','companies') order by tablename, policyname;

-- E) Triggers on agencies / profiles (a trigger can block inserts)
select event_object_table, trigger_name, action_timing, event_manipulation
from information_schema.triggers where event_object_table in ('agencies','profiles');
