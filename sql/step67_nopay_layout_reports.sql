-- step67: no-pay deduction, print layout, statement + cheque register (run after step66)
alter table public.companies add column if not exists nopay_divisor numeric not null default 30 check (nopay_divisor > 0);
alter table public.companies add column if not exists report_orientation text;
alter table public.companies add column if not exists report_sign text;

do $$
declare s text; np text;
begin
  s := pg_get_functiondef('public.payroll_sheet(uuid,text)'::regprocedure);
  if position('nopay' in s) = 0 then
    np := 'round(basic / (select nopay_divisor from companies where id = p_company) * coalesce((select sum(least(l.to_date, d2 - 1) - greatest(l.from_date, d1) + 1) from leave_requests l where l.user_id = x.profile_id and l.status = ''APPROVED'' and l.leave_type = ''NO_PAY'' and l.from_date < d2 and l.to_date >= d1), 0), 2)';
    s := replace(s, '''lunch'', lunch,', '''nopay'', ' || np || ', ''lunch'', lunch,');
    s := replace(s, '''net'', basic +', '''net'', basic - ' || np || ' +');
    execute s;
  end if;
  s := pg_get_functiondef('public.run_report(text,date,date,uuid)'::regprocedure);
  if position('cheque_register' in s) = 0 then
    execute replace(s, 'else raise exception ''Unknown report'';', $new$when 'statement' then h := '{Shop,Date,Bill,Amount,Paid,Returned,Balance}'; q := q || 'select jsonb_build_array(s.name, d, j->>''invoice_no'', n, p, r, n - p - r) from (select inv.*, (j->>''net_amount'')::numeric n, coalesce((j->>''paid_amount'')::numeric, 0) p, coalesce((j->>''returned_amount'')::numeric, 0) r from inv where d <= $2) t left join sh s on s.id = sid where d >= $1 or n - p - r > 0.01 order by s.name, d';
  when 'cheque_register' then h := '{Received,Shop,Cheque,Bank,Cheque date,Status,Amount}'; q := q || 'select jsonb_build_array(c.payment_date, s.name, c.cheque_no, coalesce(to_jsonb(c)->>''bank_name'', to_jsonb(c)->>''bank''), to_jsonb(c)->>''cheque_date'', c.status, c.amount) from shop_payments c join ag on ag.id = c.agency_id left join sh s on s.id = c.shop_id::text where c.method = ''CHEQUE'' and c.payment_date between $1 and $2 and ($5 is null or c.sales_rep_id = $5) order by c.payment_date';
  else raise exception 'Unknown report';$new$);
  end if;
  s := pg_get_functiondef('public.report_list(uuid)'::regprocedure);
  if position('cheque_register' in s) = 0 then
    execute replace(s, '(''order_lines'',''Order download'')', '(''order_lines'',''Order download''),(''statement'',''Customer statement''),(''cheque_register'',''Cheque register'')');
  end if;
end $$;
notify pgrst, 'reload schema';
