-- step76: company admins cannot see or touch Super Admin / other companies' users; menu permissions per role
-- security definer, so the policy below cannot loop back into itself
create or replace function public._agency_in_my_company(p uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from agencies where id = p and company_id = get_my_company_id()) $$;
drop policy if exists profiles_hide_super on public.profiles;
create policy profiles_hide_super on public.profiles as restrictive for all to authenticated
using (
  id = auth.uid() or public.get_my_role()::text = 'SUPER_ADMIN'
  or (role::text <> 'SUPER_ADMIN' and (public.get_my_role()::text <> 'ADMIN' or company_id = public.get_my_company_id()
      or (company_id is null and public._agency_in_my_company(agency_id))))
)
with check (id = auth.uid() or public.get_my_role()::text = 'SUPER_ADMIN' or role::text <> 'SUPER_ADMIN');

create table if not exists public.role_menu_hidden (company_id uuid not null, role text not null, path text not null, primary key (company_id, role, path));
alter table public.role_menu_hidden enable row level security;
drop policy if exists role_menu_admin on public.role_menu_hidden;
create policy role_menu_admin on public.role_menu_hidden for all to authenticated
  using (public._hr_ok(company_id) and (public.get_my_role()::text = 'SUPER_ADMIN' or role <> 'ADMIN'))
  with check (public._hr_ok(company_id) and role <> 'SUPER_ADMIN' and (public.get_my_role()::text = 'SUPER_ADMIN' or role <> 'ADMIN'));
create or replace function public.my_hidden_menu() returns setof text language sql stable security definer set search_path = public as $$
  select h.path from role_menu_hidden h join profiles p on p.id = auth.uid() left join agencies a on a.id = p.agency_id
  where h.company_id = coalesce(p.company_id, a.company_id) and h.role = p.role::text $$;
revoke all on function public.my_hidden_menu() from public, anon;
grant execute on function public.my_hidden_menu() to authenticated;
notify pgrst, 'reload schema';
