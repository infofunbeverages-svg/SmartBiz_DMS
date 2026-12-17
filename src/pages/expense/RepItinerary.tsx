import React, { useCallback, useEffect, useState } from 'react';
import * as XLSX from 'xlsx';
import { supabase } from '../../lib/supabase';

type Day = { route?: string; visits?: number; kg?: number; actualKg?: number };
type Target = { name: string; target: number };
const headFor = (u: string) => ['DATE', 'DAY', 'ROUTE PLAN', 'VISIT PLAN', `${u} PLAN`, 'VISIT ACTUAL', 'PC ACT', `${u} ACTUAL`, `CUMULATIVE ${u} ACTUAL`, 'TG BALANCE', `TG - AV/PER DAY ${u}`];
const total = (p: any) => (p.targets || []).reduce((a: number, t: Target) => a + num(t.target), 0) || num(p.target_kg);
const num = (v: unknown) => Number(v) || 0;
const esc = (v: unknown) => String(v ?? '').replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);

const RepItinerary: React.FC = () => {
  const [reps, setReps] = useState<any[]>([]);
  const [repId, setRepId] = useState('');
  const next = new Date(); next.setDate(1); next.setMonth(next.getMonth() + 1);
  const [month, setMonth] = useState(`${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}`);
  const [d, setD] = useState<any>(null);
  const [err, setErr] = useState('');
  const [cats, setCats] = useState<string[]>([]);
  const [cat, setCat] = useState('');

  useEffect(() => {
    supabase.from('profiles').select('id, full_name, company_id').eq('role', 'SALES_REP').order('full_name')
      .then(({ data }) => setReps(data || []));
  }, []);
  const rep = reps.find(r => r.id === repId);
  const HEAD = headFor(d?.plan.unit || 'KG');

  useEffect(() => {
    if (!rep) return;
    supabase.from('products').select('*').then(({ data }) => setCats([...new Set((data || [])
      .filter((p: any) => !p.company_id || p.company_id === rep.company_id)
      .map((p: any) => String(p.category || '').trim()).filter(Boolean))] as string[]));
  }, [rep]);
  const [y, m] = month.split('-').map(Number);
  const count = new Date(y, m, 0).getDate();

  const load = useCallback(async () => {
    if (!rep) return;
    const res = await Promise.all([
      supabase.from('rep_itinerary').select('*').eq('sales_rep_id', rep.id).eq('month', month).maybeSingle(),
      supabase.from('sfa_visits').select('visit_date, shop_id, status').eq('sales_rep_id', rep.id).gte('visit_date', `${month}-01`).lte('visit_date', `${month}-${count}`),
      supabase.from('companies').select('name').eq('id', rep.company_id).single(),
    ]);
    const bad = res.find(r => r.error);
    if (bad?.error) { setErr(bad.error.message); setD(null); return; }
    setErr('');
    setD({ plan: res[0].data || { days: {}, target_kg: 0, asm_name: '' }, visits: res[1].data || [], company: (res[2].data as any)?.name });
  }, [rep, month, count]);
  useEffect(() => { setD(null); load(); }, [load]);

  const save = async (patch: any) => {
    const { data, error } = await supabase.from('rep_itinerary')
      .upsert({ sales_rep_id: rep.id, company_id: rep.company_id, month, days: d.plan.days, target_kg: d.plan.target_kg, asm_name: d.plan.asm_name, targets: d.plan.targets || [], unit: d.plan.unit || 'KG', ...patch }).select();
    if (error || !data?.length) setErr(error?.message || 'Not saved');
    else await load();
  };
  const setDay = (n: number, k: keyof Day, v: string) =>
    save({ days: { ...d.plan.days, [n]: { ...d.plan.days[n], [k]: k === 'route' ? v : num(v) } } });

  const upload = async (file?: File) => {
    if (!file || !d) return;
    try {
      const wb = XLSX.read(await file.arrayBuffer());
      const rows = XLSX.utils.sheet_to_json<any[]>(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '' });
      const days: Record<number, Day> = {};
      let target = 0, asm = '';
      let targets: Target[] = [];
      rows.forEach((r, i) => {
        const n = Number(r[0]);
        if (Number.isInteger(n) && n >= 1 && n <= count) days[n] = { route: String(r[2]).trim(), visits: num(r[3]), kg: num(r[4]), actualKg: d.plan.days[n]?.actualKg };
        const col = r.findIndex((c: any) => String(c).trim().toUpperCase() === 'TOTAL TG');
        if (col >= 0) {
          target = num(rows[i + 1]?.[col]);
          const start = (rows[i - 1] || []).findIndex((c: any) => String(c).trim().toUpperCase().startsWith('TARGETS'));
          if (start >= 0) targets = r.slice(start, col).map((c: any, j: number) => ({ name: String(c).trim(), target: num(rows[i + 1]?.[start + j]) })).filter((t: Target) => t.name);
        }
        if (String(r[0]).toUpperCase().startsWith('A.S.M NAME')) asm = String(r[1]).replace(/[.…]+$/, '');
      });
      if (!Object.keys(days).length) { setErr('No day rows found. Use the itinerary plan format.'); return; }
      if (Object.keys(d.plan.days).length && !window.confirm(`Replace the plan of ${rep.full_name} for ${month}?`)) return;
      await save({ days, target_kg: target, asm_name: asm, targets });
    } catch (e: any) { setErr('Cannot read the file: ' + e.message); }
  };

  const table = () => {
    let cum = 0;
    return Array.from({ length: count }, (_, i) => {
      const n = i + 1, p: Day = d.plan.days[n] || {};
      const v = d.visits.filter((x: any) => x.visit_date === `${month}-${String(n).padStart(2, '0')}`);
      cum += num(p.actualKg);
      const left = Object.entries(d.plan.days as Record<string, Day>).filter(([k, x]) => Number(k) > n && num(x.kg) > 0).length;
      const balance = total(d.plan) - cum;
      return [n, new Date(y, m - 1, n).toLocaleDateString('en-GB', { weekday: 'short' }), p.route || '', p.visits || '', p.kg || '',
        new Set(v.map((x: any) => x.shop_id)).size || '', new Set(v.filter((x: any) => x.status === 'PRODUCTIVE').map((x: any) => x.shop_id)).size || '',
        p.actualKg || '', cum, balance, left ? Math.round(Math.max(0, balance) / left) : ''];
    });
  };
  const top = () => [[d.company], [`MONTHLY ITINERARY PLAN - ${month}`], ['ME NAME', rep.full_name], ['A.S.M NAME', d.plan.asm_name || ''], ...(d.plan.targets || []).map((t: Target) => [`TARGET - ${t.name}`, t.target]), [`TOTAL TG (${d.plan.unit || 'KG'})`, total(d.plan)]];
  const totals = (rows: any[][]) => ['TOTAL', '', '', ...[3, 4, 5, 6, 7].map(c => rows.reduce((a, r) => a + num(r[c]), 0)), '', '', ''];

  const excel = () => {
    const rows = table();
    const ws = XLSX.utils.aoa_to_sheet([...top(), [], HEAD, ...rows, totals(rows), [], ['ME SIGNATURE', '', 'A.S.M SIGNATURE']]);
    ws['!cols'] = HEAD.map((_, i) => ({ wch: i === 2 ? 36 : 12 }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Itinerary');
    XLSX.writeFile(wb, `Itinerary_${rep.full_name}_${month}.xlsx`);
  };
  const print = () => {
    const w = window.open('', '_blank');
    if (!w) { setErr('Allow pop-ups to print'); return; }
    const rows = table();
    const tr = (a: unknown[], t = 'td') => `<tr>${a.map(v => `<${t}>${esc(v)}</${t}>`).join('')}</tr>`;
    w.document.write(`<style>@page{size:A4 landscape;margin:8mm}body{font:10px Arial}table{border-collapse:collapse;width:100%}td,th{border:1px solid #000;padding:1px 3px}p{margin:2px}</style>
      ${top().map(r => `<p><b>${r.map(esc).join(': ')}</b></p>`).join('')}<table>${tr(HEAD, 'th')}${rows.map(r => tr(r)).join('')}${tr(totals(rows), 'th')}</table>
      <br><br><p>ME SIGNATURE: .................... &nbsp;&nbsp; A.S.M SIGNATURE: ....................</p>`);
    w.document.close(); w.focus(); w.print();
  };

  const box = 'border rounded p-1';
  const edit = (n: number, k: keyof Day, type = 'number', w = 'w-20') => {
    const value = String(d.plan.days[n]?.[k] ?? '');
    return <input key={repId + month + n + k + value} type={type} className={`${box} ${w}`} defaultValue={value} onBlur={e => e.target.value !== value && setDay(n, k, e.target.value)} />;
  };

  return (
    <div className="p-4 space-y-4">
      <h1 className="text-2xl font-bold">Itinerary plan</h1>
      <div className="flex flex-wrap gap-2 items-center">
        <select className={box} value={repId} onChange={e => setRepId(e.target.value)}>
          <option value="">Select rep</option>
          {reps.map(r => <option key={r.id} value={r.id}>{r.full_name}</option>)}
        </select>
        <input type="month" className={box} value={month} onChange={e => e.target.value && setMonth(e.target.value)} />
        {d && <>
          <label className="text-sm">Upload Excel <input type="file" accept=".xlsx,.xls" onChange={e => { upload(e.target.files?.[0]); e.target.value = ''; }} /></label>
          <label className="text-sm">Unit <input key={repId + month + d.plan.unit} className={`${box} w-20`} defaultValue={d.plan.unit || 'KG'} onBlur={e => { const u = e.target.value.trim().toUpperCase(); if (u && u !== (d.plan.unit || 'KG')) save({ unit: u }); }} /></label>
          {!(d.plan.targets || []).length && <label className="text-sm">Total target <input key={repId + month + d.plan.target_kg} type="number" className={`${box} w-28`} defaultValue={d.plan.target_kg} onBlur={e => num(e.target.value) !== num(d.plan.target_kg) && save({ target_kg: num(e.target.value) })} /></label>}
          <button className="px-4 py-1 rounded bg-slate-900 text-white" onClick={print}>Print</button>
          <button className="px-4 py-1 rounded bg-green-700 text-white" onClick={excel}>Excel</button>
        </>}
      </div>
      {err && <p className="text-red-600 text-sm">{err}</p>}
      {d && (
        <div className="space-y-2 text-sm">
          <p className="font-semibold">Category targets (total {total(d.plan)} {d.plan.unit || 'KG'})</p>
          {(d.plan.targets || []).map((t: Target, i: number) => (
            <div key={repId + month + t.name + i + t.target} className="flex gap-2 items-center">
              <span className="w-40">{t.name}</span>
              <input type="number" className={`${box} w-28`} defaultValue={t.target} onBlur={e => num(e.target.value) !== num(t.target) && save({ targets: d.plan.targets.map((x: Target, j: number) => j === i ? { ...x, target: num(e.target.value) } : x) })} />
              <button className="text-red-600" onClick={() => save({ targets: d.plan.targets.filter((_: Target, j: number) => j !== i) })}>Remove</button>
            </div>
          ))}
          <div className="flex gap-2">
            <input list="itinerary-cats" className={box} placeholder="Category" value={cat} onChange={e => setCat(e.target.value)} />
            <datalist id="itinerary-cats">{cats.map(c => <option key={c} value={c} />)}</datalist>
            <button className="px-3 rounded bg-blue-600 text-white" onClick={() => { if (!cat.trim()) return; save({ targets: [...(d.plan.targets || []), { name: cat.trim(), target: 0 }] }); setCat(''); }}>Add category</button>
          </div>
        </div>
      )}
      {d && (
        <div className="overflow-x-auto bg-white border rounded">
          <table className="text-sm w-full whitespace-nowrap">
            <thead><tr>{HEAD.map(h => <th key={h} className="p-2 text-left">{h}</th>)}</tr></thead>
            <tbody>{table().map(r => {
              const n = r[0] as number;
              return (
                <tr key={n} className="border-t">
                  {r.map((c, i) => <td key={i} className="p-1">
                    {i === 2 ? edit(n, 'route', 'text', 'w-56') : i === 3 ? edit(n, 'visits') : i === 4 ? edit(n, 'kg') : i === 7 ? edit(n, 'actualKg') : c}
                  </td>)}
                </tr>
              );
            })}</tbody>
          </table>
        </div>
      )}
    </div>
  );
};

export default RepItinerary;
