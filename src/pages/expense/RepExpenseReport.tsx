import React, { useCallback, useEffect, useState } from 'react';
import * as XLSX from 'xlsx';
import { supabase } from '../../lib/supabase';

const CATS = ['FUEL', 'PHOTOCOPY', 'POST', 'COURIER', 'ACCOMMODATION', 'OTHER'];
const HEAD = ['Day', 'Itinerary', 'Opening KM', 'Closing KM', 'Total KM', 'Fuel Ltr', 'Fuel Rs', 'Lunch', 'Photo Copy', 'Post', 'Courier', 'Accommodation', 'Other', 'Other reason', 'Total'];
const INFO: [string, string][] = [['designation', 'Designation'], ['territory', 'Territory'], ['base', 'Base'], ['vehicle_no', 'Vehicle No']];
const esc = (v: unknown) => String(v ?? '').replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
const num = (v: unknown) => Number(v) || 0;

const RepExpenseReport: React.FC = () => {
  const [reps, setReps] = useState<any[]>([]);
  const [repId, setRepId] = useState('');
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const [d, setD] = useState<any>(null);
  const [err, setErr] = useState('');
  const [add, setAdd] = useState({ exp_date: '', category: 'FUEL', amount: '', liters: '', reason: '' });

  useEffect(() => {
    supabase.from('profiles').select('id, full_name, company_id').eq('role', 'SALES_REP').order('full_name')
      .then(({ data }) => setReps(data || []));
  }, []);
  const rep = reps.find(r => r.id === repId);

  const load = useCallback(async () => {
    if (!rep) return;
    const [y, m] = month.split('-').map(Number);
    const days = new Date(y, m, 0).getDate();
    const from = `${month}-01`, to = `${month}-${days}`;
    const res = await Promise.all([
      supabase.from('companies').select('*').eq('id', rep.company_id).single(),
      supabase.from('rep_claim_info').select('*').eq('sales_rep_id', rep.id).maybeSingle(),
      supabase.from('rep_expenses').select('*').eq('sales_rep_id', rep.id).gte('exp_date', from).lte('exp_date', to).order('exp_date'),
      supabase.from('rep_lunch_override').select('*').eq('sales_rep_id', rep.id).gte('exp_date', from).lte('exp_date', to),
      supabase.from('sfa_tours').select('id, tour_date, route_id, start_odometer, end_odometer, started_at').eq('sales_rep_id', rep.id).gte('tour_date', from).lte('tour_date', to).order('started_at'),
      supabase.from('duty_logs').select('duty_date, status, recorded_at, odometer').eq('sales_rep_id', rep.id).gte('duty_date', from).lte('duty_date', to).order('recorded_at'),
      supabase.from('routes').select('id, name'),
      supabase.from('rep_itinerary').select('days').eq('sales_rep_id', rep.id).eq('month', month).maybeSingle(),
    ]);
    const bad = res.find(r => r.error);
    if (bad?.error) { setErr(bad.error.message); setD(null); return; }
    setErr('');
    const [co, info, exp, lunch, tours, duty, routes, plan] = res.map(r => r.data as any);
    const rows = Array.from({ length: days }, (_, i) => {
      const date = `${month}-${String(i + 1).padStart(2, '0')}`;
      const t = tours.filter((x: any) => x.tour_date === date);
      const logs = duty.filter((x: any) => x.duty_date === date);
      const on = logs.find((x: any) => x.status === 'ON');
      const off = [...logs].reverse().find((x: any) => x.status === 'OFF');
      const full = on && off && (Date.parse(off.recorded_at) - Date.parse(on.recorded_at)) / 3600000 >= num(co.lunch_min_hours);
      const open = t[0]?.start_odometer ?? on?.odometer ?? '';
      const close = t[t.length - 1]?.end_odometer ?? off?.odometer ?? '';
      const items = exp.filter((x: any) => x.exp_date === date);
      const used = items.filter((x: any) => x.status !== 'REJECTED');
      const sum = (c: string, f = 'amount') => used.filter((x: any) => x.category === c).reduce((a: number, x: any) => a + num(x[f]), 0);
      const lo = lunch.find((x: any) => x.exp_date === date);
      const lunchRs = lo ? num(lo.amount) : full ? num(co.lunch_rate) : 0;
      const names = t.map((x: any) => routes.find((r: any) => r.id === x.route_id)?.name).filter(Boolean);
      const route = [...new Set(names)].join(', ') || plan?.days?.[i + 1]?.route || (new Date(y, m - 1, i + 1).getDay() === 0 ? 'Sunday' : '');
      const money = CATS.map(c => sum(c));
      return {
        date, items, first: t[0], last: t[t.length - 1], route, open, close, lunchRs,
        km: open !== '' && close !== '' ? num(close) - num(open) : 0,
        liters: sum('FUEL', 'liters'), money,
        reason: used.filter((x: any) => x.category === 'OTHER').map((x: any) => x.reason).join(', '),
        total: lunchRs + money.reduce((a, b) => a + b, 0),
      };
    });
    setD({ co, info: info || {}, rows });
  }, [rep, month]);
  useEffect(() => { setD(null); load(); }, [load]);

  const run = async (q: PromiseLike<any>) => {
    const { data, error } = await q;
    if (error) setErr(error.message);
    else if (!data?.length) setErr('Not saved: no permission for this record');
    else await load();
  };

  const cells = (r: any) => [Number(r.date.slice(8)), r.route, r.open, r.close, r.km || '', r.liters || '', r.money[0] || '', r.lunchRs || '', ...r.money.slice(1).map((v: number) => v || ''), r.reason, r.total || ''];

  const summary = () => {
    const sum = (f: (r: any) => number) => d.rows.reduce((a: number, r: any) => a + f(r), 0);
    const opens = d.rows.filter((r: any) => r.open !== '').map((r: any) => num(r.open));
    const closes = d.rows.filter((r: any) => r.close !== '').map((r: any) => num(r.close));
    const first = opens.length ? opens[0] : 0, last = closes.length ? closes[closes.length - 1] : 0;
    const official = sum(r => r.km), all = first && last ? last - first : official, liters = sum(r => r.liters);
    return {
      totals: ['', 'TOTAL', '', '', official, liters, sum(r => r.money[0]), sum(r => r.lunchRs), ...[1, 2, 3, 4, 5].map(i => sum(r => r.money[i])), '', sum(r => r.total)],
      perf: [['Opening KM', first], ['Closing KM', last], ['Total KM', all], ['Official KM', official], ['Private KM', all - official], ['Fuel pumped (Ltr)', liters], ['KM per litre', liters ? (all / liters).toFixed(2) : '-']],
    };
  };

  const header = () => [
    [d.co.name], [[d.co.address, d.co.phone].filter(Boolean).join(' | ')],
    [`MONTHLY EXPENSES SHEET - ${month}`],
    ['Name', rep.full_name], ...INFO.map(([k, l]) => [l, d.info[k] || '']),
  ];
  const signs = ['Signature', 'Checked by', 'Head of Sales'];

  const excel = () => {
    const s = summary();
    const ws = XLSX.utils.aoa_to_sheet([...header(), [], HEAD, ...d.rows.map(cells), s.totals, [], ['Vehicle Performance'], ...s.perf, [], ...signs.map(x => [x, '....................'])]);
    ws['!cols'] = HEAD.map((_, i) => ({ wch: i === 1 ? 30 : 13 }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Expenses Claim');
    XLSX.writeFile(wb, `Expenses_${rep.full_name}_${month}.xlsx`);
  };

  const print = () => {
    const w = window.open('', '_blank');
    if (!w) { setErr('Allow pop-ups to print'); return; }
    const s = summary();
    const tr = (a: unknown[], t = 'td') => `<tr>${a.map(v => `<${t}>${esc(v)}</${t}>`).join('')}</tr>`;
    const h = header();
    w.document.write(`<style>@page{size:A4 landscape;margin:8mm}body{font:10px Arial}table{border-collapse:collapse;width:100%}td,th{border:1px solid #000;padding:1px 3px}h2,p{margin:2px}</style>
      ${d.co.logo_url ? `<img src="${esc(d.co.logo_url)}" style="height:40px;float:right">` : ''}<h2>${esc(h[0][0])}</h2><p>${esc(h[1][0])}</p><p><b>${esc(h[2][0])}</b></p>
      <p>${h.slice(3).map(x => `${esc(x[0])}: <b>${esc(x[1])}</b>`).join(' &nbsp; ')}</p>
      <table>${tr(HEAD, 'th')}${d.rows.map((r: any) => tr(cells(r))).join('')}${tr(s.totals, 'th')}</table>
      <p>${s.perf.map(x => `${x[0]}: <b>${esc(x[1])}</b>`).join(' &nbsp; ')}</p><br><p>${signs.map(x => `${x}: ....................`).join(' &nbsp;&nbsp; ')}</p>`);
    w.document.close();
    w.focus();
    w.print();
  };

  const openBill = async (path: string) => {
    const w = window.open('', '_blank');
    const { data } = await supabase.storage.from('expense-bills').createSignedUrl(path, 120);
    if (data && w) w.location.href = data.signedUrl; else { w?.close(); setErr('Cannot open the bill'); }
  };

  const addExpense = () => {
    if (!add.exp_date.startsWith(month) || !num(add.amount)) { setErr('Pick a date in this month and enter the amount'); return; }
    run(supabase.from('rep_expenses').insert({ ...add, amount: num(add.amount), liters: num(add.liters) || null, sales_rep_id: rep.id, company_id: rep.company_id, status: 'APPROVED' }).select());
    setAdd({ ...add, amount: '', liters: '', reason: '' });
  };

  const box = 'border rounded p-1';
  const edit = (key: string, value: unknown, save: (v: string) => void, w = 'w-20') => (
    <input key={key + value} type="number" className={`${box} ${w}`} defaultValue={String(value)}
      onBlur={e => e.target.value !== String(value) && e.target.value !== '' && save(e.target.value)} />
  );

  return (
    <div className="p-4 space-y-4">
      <h1 className="text-2xl font-bold">Rep expense claims</h1>
      <div className="flex flex-wrap gap-2">
        <select className={box} value={repId} onChange={e => setRepId(e.target.value)}>
          <option value="">Select rep</option>
          {reps.map(r => <option key={r.id} value={r.id}>{r.full_name}</option>)}
        </select>
        <input type="month" className={box} value={month} onChange={e => e.target.value && setMonth(e.target.value)} />
        {d && <button className="px-4 py-1 rounded bg-slate-900 text-white" onClick={print}>Print</button>}
        {d && <button className="px-4 py-1 rounded bg-green-700 text-white" onClick={excel}>Excel</button>}
      </div>
      {err && <p className="text-red-600 text-sm">{err}</p>}
      {d && <>
        <div className="flex flex-wrap gap-2">
          {INFO.map(([k, l]) => <input key={repId + k} className={box} placeholder={l} defaultValue={d.info[k] || ''}
            onBlur={e => e.target.value !== (d.info[k] || '') && run(supabase.from('rep_claim_info').upsert({ sales_rep_id: repId, company_id: rep.company_id, [k]: e.target.value }).select())} />)}
        </div>
        <div className="flex flex-wrap gap-2 text-sm">
          <input type="date" className={box} value={add.exp_date} onChange={e => setAdd({ ...add, exp_date: e.target.value })} />
          <select className={box} value={add.category} onChange={e => setAdd({ ...add, category: e.target.value })}>{CATS.map(c => <option key={c}>{c}</option>)}</select>
          <input type="number" className={`${box} w-24`} placeholder="Rs." value={add.amount} onChange={e => setAdd({ ...add, amount: e.target.value })} />
          {add.category === 'FUEL' && <input type="number" className={`${box} w-20`} placeholder="Litres" value={add.liters} onChange={e => setAdd({ ...add, liters: e.target.value })} />}
          <input className={box} placeholder="Reason" value={add.reason} onChange={e => setAdd({ ...add, reason: e.target.value })} />
          <button className="px-3 rounded bg-blue-600 text-white" onClick={addExpense}>Add</button>
        </div>
        <div className="overflow-x-auto bg-white border rounded">
          <table className="text-sm w-full whitespace-nowrap">
            <thead><tr>{['Date', 'Route', 'Opening', 'Closing', 'Lunch', 'Expenses', 'Total'].map(h => <th key={h} className="p-2 text-left">{h}</th>)}</tr></thead>
            <tbody>{d.rows.map((r: any) => (
              <tr key={repId + r.date} className="border-t align-top">
                <td className="p-2">{r.date.slice(8)}</td><td className="p-2">{r.route}</td>
                <td className="p-2">{r.first ? edit('o' + r.date, r.open, v => run(supabase.from('sfa_tours').update({ start_odometer: num(v) }).eq('id', r.first.id).select())) : r.open}</td>
                <td className="p-2">{r.last ? edit('c' + r.date, r.close, v => run(supabase.from('sfa_tours').update({ end_odometer: num(v) }).eq('id', r.last.id).select())) : r.close}</td>
                <td className="p-2">{edit('l' + r.date, r.lunchRs, v => run(supabase.from('rep_lunch_override').upsert({ sales_rep_id: repId, company_id: rep.company_id, exp_date: r.date, amount: num(v) }).select()))}</td>
                <td className="p-2 space-y-1">{r.items.map((x: any) => (
                  <div key={x.id} className="flex gap-1 items-center">
                    <span>{x.category}{x.reason ? ` (${x.reason})` : ''}</span>
                    {edit(x.id, x.amount, v => run(supabase.from('rep_expenses').update({ amount: num(v) }).eq('id', x.id).select()))}
                    <select className={box} value={x.status} onChange={e => run(supabase.from('rep_expenses').update({ status: e.target.value }).eq('id', x.id).select())}>
                      {['PENDING', 'APPROVED', 'REJECTED'].map(s => <option key={s}>{s}</option>)}
                    </select>
                    {x.bill_path && <button className="text-blue-700 underline" onClick={() => openBill(x.bill_path)}>Bill</button>}
                  </div>
                ))}</td>
                <td className="p-2 font-semibold">{r.total || ''}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      </>}
    </div>
  );
};

export default RepExpenseReport;
