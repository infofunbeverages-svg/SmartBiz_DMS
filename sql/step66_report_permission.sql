-- step66: users with a company division see all reports (run after step65)
do $$
declare s text;
begin
  s := pg_get_functiondef('public.run_report(text,date,date,uuid)'::regprocedure);
  if position('division_id' in s) = 0 then
    s := replace(s, 'if v_role = ''SALES_REP'' then v_rep := auth.uid(); end if;',
      'if v_role is distinct from ''SALES_REP'' and v_role is distinct from ''SUPER_ADMIN'' and exists (select 1 from profiles where id = auth.uid() and division_id is not null) then v_role := ''ADMIN''; v_ag := null; end if;
  if v_role = ''SALES_REP'' then v_rep := auth.uid(); end if;');
    execute s;
  end if;
  s := pg_get_functiondef('public.report_list(uuid)'::regprocedure);
  if position('division_id' in s) = 0 then
    execute replace(s, 'coalesce(s.app_on, true)', 'coalesce(s.app_on, true) or exists (select 1 from profiles p where p.id = auth.uid() and p.division_id is not null and get_my_role()::text <> ''SALES_REP'')');
  end if;
end $$;
notify pgrst, 'reload schema';
