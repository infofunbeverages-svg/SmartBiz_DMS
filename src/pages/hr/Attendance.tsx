import React, { useCallback, useEffect, useState } from 'react';
import * as XLSX from 'xlsx';
import { supabase } from '../../lib/supabase';

const TYPES: [string, string, string][] = [['ANNUAL', 'annual_days', 'Annual'], ['CASUAL', 'casual_days', 'Casual'], ['SICK', 'sick_days', 'Sick']];
const CODE: Record<string, string> = { P: 'P', ANNUAL: 'AL', CASUAL: 'CL', SICK: 'SL', NO_PAY: 'NP', OTHER: 'OL' };
const esc = (v: unknown) => String(v ?? '').replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
const btn = 'px-3 py-1.5 rounded border bg-white text-sm disabled:opacity-50';

const Attendance: React.FC<{ co: string; coName: string; month: string }> = ({ co, coName, month }) => {
  const [rows, setRows] = useState<any[]>([]);
  const [err, setErr] = useState('');

  const load = useCallback(async () => {
    if (!co || !month) return;
    const { data, error } = await supabase.rpc('attendance_sheet', { p_company: co, p_month: month });
    setErr(error?.message || '');
    setRows(data || []);
  }, [co, month]);
  useEffect(() => { setRows([]); load(); }, [load]);

  const [y, m] = month.split('-').map(Number);
  const days = Array.from({ length: new Date(y, m, 0).getDate() || 0 }, (_, i) => i + 1);
  const sunday = (d: number) => new Date(y, m - 1, d).getDay() === 0;
  const head = ['Name', ...days.map(String), 'Present', 'Leave', 'No pay'];
  const cells = (r: any) => {
    const marks = days.map(d => CODE[r.marks[d]] || '');
    const count = (f: (c: string) => boolean) => marks.filter(f).length;
    return [r.name, ...marks, count(c => c === 'P'), count(c => !!c && c !== 'P' && c !== 'NP'), count(c => c === 'NP')];
  };

  const excel = () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([[coName], [`ATTENDANCE - ${month}`], head, ...rows.map(cells)]), 'Attendance');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Name', ...TYPES.flatMap(t => [`${t[2]} allowed`, `${t[2]} used`, `${t[2]} balance`])],
      ...rows.map(r => [r.name, ...TYPES.flatMap(([type, k]) => [r[k], r.used[type] || 0, r[k] - (r.used[type] || 0)])])]), 'Leave balance');
    XLSX.writeFile(wb, `Attendance_${month}.xlsx`);
  };
  const print = () => {
    const w = window.open('', '_blank');
    if (!w) return;
    const tr = (c: unknown[], tag = 'td') => `<tr>${c.map(v => `<${tag}>${esc(v)}</${tag}>`).join('')}</tr>`;
    w.document.write(`<style>body{font:9px sans-serif}table{border-collapse:collapse;width:100%}td,th{border:1px solid #000;padding:2px;text-align:center}@page{size:A4 landscape}</style><h3>${esc(coName)} - Attendance ${esc(month)}</h3><table>${tr(head, 'th')}${rows.map(r => tr(cells(r))).join('')}</table>`);
    w.document.close(); w.print();
  };

  const save = async (id: string, k: string, v: number) => {
    const { error } = await supabase.from('hr_employees').update({ [k]: v }).eq('id', id);
    if (error) setErr(error.message); else load();
  };

  return (
    <div className="space-y-4">
      <div className="flex gap-2 items-center">
        <p className="text-sm text-gray-500 mr-auto">P = duty on, AL / CL / SL / NP / OL = approved leave</p>
        <button className={btn} disabled={!rows.length} onClick={excel}>Excel</button>
        <button className={btn} disabled={!rows.length} onClick={print}>Print</button>
      </div>
      {err && <p className="text-red-600">{err}</p>}
      <div className="overflow-x-auto bg-white border rounded">
        <table className="text-xs text-center whitespace-nowrap">
          <thead><tr>{head.map((h, i) => <th key={i} className={`border p-1 ${i > 0 && i <= days.length && sunday(i) ? 'bg-red-50' : ''}`}>{h}</th>)}</tr></thead>
          <tbody>{rows.map(r => <tr key={r.employee_id}>{cells(r).map((v, i) => <td key={i} className={`border p-1 ${i === 0 ? 'text-left' : ''} ${i > 0 && i <= days.length && sunday(i) ? 'bg-red-50' : ''}`}>{v}</td>)}</tr>)}</tbody>
        </table>
      </div>
      <h2 className="font-bold">Leave balance {y} (allowed days can be edited)</h2>
      <div className="overflow-x-auto bg-white border rounded">
        <table className="w-full text-sm">
          <thead><tr className="border-b text-left"><th className="p-2">Name</th>{TYPES.map(t => <th key={t[0]} className="p-2">{t[2]}: allowed, used, balance</th>)}</tr></thead>
          <tbody>{rows.map(r => <tr key={r.employee_id} className="border-b">
            <td className="p-2">{r.name}{!r.linked && <span className="text-gray-400"> (no login)</span>}</td>
            {TYPES.map(([type, k]) => { const used = r.used[type] || 0; return <td key={k} className="p-2 whitespace-nowrap">
              <input type="number" min="0" key={`${r.employee_id}-${r[k]}`} defaultValue={r[k]} className="border rounded px-1 w-16" onBlur={e => Number(e.target.value) !== Number(r[k]) && save(r.employee_id, k, Number(e.target.value) || 0)} />
              <span className="ml-2">{used}</span><b className={`ml-4 ${r[k] - used < 0 ? 'text-red-600' : ''}`}>{r[k] - used}</b></td>; })}
          </tr>)}</tbody>
        </table>
      </div>
    </div>
  );
};

export default Attendance;
