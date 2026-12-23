import React, { useCallback, useEffect, useState } from 'react';
import * as XLSX from 'xlsx';
import { supabase } from '../../lib/supabase';
import Attendance from './Attendance';

const COLS: [string, string][] = [['basic', 'Basic'], ['nopay', 'No pay (-)'], ['allowance', 'Allowance'], ['lunch', 'Lunch'], ['expenses', 'Expenses'], ['recovery', 'Shortage (-)'], ['epf8', 'EPF 8% (-)'], ['net', 'Net salary'], ['epf12', 'EPF 12%'], ['etf3', 'ETF 3%']];
const money = (v: unknown) => (Number(v) || 0).toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const esc = (v: unknown) => String(v ?? '').replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
const box = 'border rounded px-2 py-1';
const btn = 'px-3 py-1.5 rounded border bg-white text-sm disabled:opacity-50';

const HRDashboard: React.FC = () => {
  const [cos, setCos] = useState<any[]>([]);
  const [co, setCo] = useState('');
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const [rows, setRows] = useState<any[]>([]);
  const [emps, setEmps] = useState<any[]>([]);
  const [recs, setRecs] = useState<any[]>([]);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<'pay' | 'att'>('pay');

  useEffect(() => {
    Promise.all([supabase.from('companies').select('id, name').order('name'), supabase.rpc('get_my_company_id')]).then(([c, mine]) => {
      setCos(c.data || []);
      setCo(mine.data || c.data?.[0]?.id || '');
    });
  }, []);

  const load = useCallback(async () => {
    if (!co || !month) return;
    const [s, e, r] = await Promise.all([
      supabase.rpc('payroll_sheet', { p_company: co, p_month: month }),
      supabase.from('hr_employees').select('*').eq('company_id', co).order('name'),
      supabase.from('load_recoveries').select('id, responsible_name, amount, employee_id, created_at').eq('company_id', co).eq('decision', 'RECOVER').eq('deduction_status', 'PENDING'),
    ]);
    const bad = s.error || e.error || r.error;
    setErr(bad?.message || '');
    setRows(s.data || []); setEmps(e.data || []); setRecs(r.data || []);
  }, [co, month]);
  useEffect(() => { setRows([]); load(); }, [load]);

  const run = async (q: () => PromiseLike<{ error: any }>) => {
    setBusy(true);
    const { error } = await q();
    if (!error) await load();
    setErr(error?.message || '');
    setBusy(false);
  };

  const importStaff = () => run(async () => {
    const ag = await supabase.from('agencies').select('id').eq('company_id', co);
    if (ag.error) return { error: ag.error };
    const ids = ag.data.map(a => a.id).join(',');
    const { data, error } = await supabase.from('profiles').select('id, full_name, role').or(ids ? `company_id.eq.${co},and(company_id.is.null,agency_id.in.(${ids}))` : `company_id.eq.${co}`).neq('role', 'SUPER_ADMIN');
    if (error) return { error };
    const have = new Set(emps.flatMap(e => [e.profile_id, e.name.trim().toLowerCase()]));
    const add: any[] = [];
    (data || []).forEach(p => {
      const name = (p.full_name || '').trim();
      if (!name || have.has(p.id) || have.has(name.toLowerCase())) return;
      have.add(name.toLowerCase());
      add.push({ company_id: co, profile_id: p.id, name, designation: p.role });
    });
    return add.length ? supabase.from('hr_employees').insert(add) : { error: null };
  });

  const addOne = () => {
    const name = window.prompt('Employee name (driver / helper etc.)')?.trim();
    if (name) run(() => supabase.from('hr_employees').insert({ company_id: co, name }));
  };
  const save = (id: string, patch: object) => run(() => supabase.from('hr_employees').update(patch).eq('id', id));

  const final = rows.some(r => r.final);
  const total = (k: string) => rows.reduce((a, r) => a + (Number(r[k]) || 0), 0);
  const unmatched = recs.filter(r => !r.employee_id && !emps.some(e => e.active && e.name.trim().toLowerCase() === (r.responsible_name || '').trim().toLowerCase()));
  const coName = cos.find(c => c.id === co)?.name || '';

  const excel = () => {
    const ws = XLSX.utils.aoa_to_sheet([[coName], [`SALARY SHEET - ${month}`], [], ['Name', ...COLS.map(c => c[1])],
      ...rows.map(r => [r.name, ...COLS.map(([k]) => Number(r[k]) || 0)]), ['TOTAL', ...COLS.map(([k]) => total(k))]]);
    ws['!cols'] = [{ wch: 28 }, ...COLS.map(() => ({ wch: 14 }))];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Salary');
    XLSX.writeFile(wb, `Salary_${month}.xlsx`);
  };
  const print = () => {
    const w = window.open('', '_blank');
    if (!w) return;
    const tr = (name: string, get: (k: string) => unknown, sign = '') => `<tr><td>${esc(name)}</td>${COLS.map(([k]) => `<td align="right">${money(get(k))}</td>`).join('')}<td style="width:90px">${sign}</td></tr>`;
    w.document.write(`<style>body{font:11px sans-serif}table{border-collapse:collapse;width:100%}td,th{border:1px solid #000;padding:5px}@page{size:A4 landscape}</style><h3>${esc(coName)} - Salary sheet ${esc(month)}${final ? '' : ' (DRAFT)'}</h3><table><tr><th>Name</th>${COLS.map(c => `<th>${c[1]}</th>`).join('')}<th>Signature</th></tr>${rows.map(r => tr(r.name, k => r[k])).join('')}${tr('TOTAL', total)}</table>`);
    w.document.close(); w.print();
  };

  return (
    <div className="p-4 space-y-4">
      <div className="flex flex-wrap gap-2 items-center">
        <h1 className="text-xl font-bold">Human Resources</h1>
        <div className="flex gap-1 mr-auto">{([['pay', 'Payroll'], ['att', 'Leave & attendance']] as const).map(([k, l]) => <button key={k} className={`${btn} ${tab === k ? 'font-bold border-blue-700' : ''}`} onClick={() => setTab(k)}>{l}</button>)}</div>
        {cos.length > 1 && <select className={box} value={co} onChange={e => setCo(e.target.value)}>{cos.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select>}
        <input type="month" className={box} value={month} onChange={e => setMonth(e.target.value)} />
        {tab === 'pay' && <button className={btn} disabled={!rows.length} onClick={excel}>Excel</button>}
        {tab === 'pay' && <button className={btn} disabled={!rows.length} onClick={print}>Print</button>}
        {tab === 'pay' && <button className={btn} disabled={busy || !rows.length} onClick={() => window.confirm(final ? `Reopen ${month}?` : `Finalise ${month}? Shortages will be marked deducted.`) && run(() => supabase.rpc('set_payroll', { p_company: co, p_month: month, p_final: !final }))}>{final ? 'Reopen month' : 'Finalise month'}</button>}
      </div>
      {tab === 'att' ? <Attendance co={co} coName={coName} month={month} /> : <>
      {err && <p className="text-red-600">{err}</p>}

      <div className="overflow-x-auto bg-white border rounded">
        <table className="w-full text-sm whitespace-nowrap">
          <thead><tr className="border-b text-left"><th className="p-2">Name</th>{COLS.map(c => <th key={c[0]} className="p-2 text-right">{c[1]}</th>)}</tr></thead>
          <tbody>
            {rows.map(r => <tr key={r.employee_id} className={`border-b ${r.net < 0 ? 'bg-red-50' : ''}`}><td className="p-2">{r.name}</td>{COLS.map(([k]) => <td key={k} className={`p-2 text-right ${k === 'net' ? 'font-bold' : ''}`}>{money(r[k])}</td>)}</tr>)}
            <tr className="font-bold"><td className="p-2">Total</td>{COLS.map(([k]) => <td key={k} className="p-2 text-right">{money(total(k))}</td>)}</tr>
          </tbody>
        </table>
      </div>

      {unmatched.length > 0 && <div className="bg-amber-50 border rounded p-3 space-y-2 text-sm">
        <p className="font-bold">Shortages not linked to an employee</p>
        {unmatched.map(r => <div key={r.id} className="flex flex-wrap gap-2 items-center">
          <span>{r.created_at.slice(0, 10)}, {r.responsible_name || 'no name'}, Rs {money(r.amount)}</span>
          <select className={box} value="" onChange={e => run(() => supabase.rpc('assign_recovery', { p_id: r.id, p_employee: e.target.value }))}>
            <option value="">Select employee</option>{emps.filter(e => e.active).map(e => <option key={e.id} value={e.id}>{e.name}</option>)}
          </select>
        </div>)}
      </div>}

      <div className="flex gap-2 items-center"><h2 className="font-bold mr-auto">Employees</h2><button className={btn} disabled={busy} onClick={importStaff}>Import system users</button><button className={btn} disabled={busy} onClick={addOne}>Add employee</button></div>
      <div className="overflow-x-auto bg-white border rounded">
        <table className="w-full text-sm">
          <thead><tr className="border-b text-left">{['Name', 'Basic', 'Allowance / commission', 'EPF/ETF', 'Active'].map(h => <th key={h} className="p-2">{h}</th>)}</tr></thead>
          <tbody>{emps.map(e => <tr key={e.id} className="border-b">
            <td className="p-2">{e.name}</td>
            {['basic', 'allowance'].map(k => <td key={k} className="p-2"><input type="number" min="0" className={`${box} w-32`} defaultValue={e[k]} key={`${e.id}-${e[k]}`} onBlur={ev => Number(ev.target.value) !== Number(e[k]) && save(e.id, { [k]: Number(ev.target.value) || 0 })} /></td>)}
            {['epf', 'active'].map(k => <td key={k} className="p-2"><input type="checkbox" checked={e[k]} onChange={ev => save(e.id, { [k]: ev.target.checked })} /></td>)}
          </tr>)}</tbody>
        </table>
      </div>
      </>}
    </div>
  );
};

export default HRDashboard;
