import React, { useCallback, useEffect, useState } from 'react';
import * as XLSX from 'xlsx';
import { supabase } from '../../lib/supabase';
import { useAuthStore } from '../../lib/auth';

const num = (v: unknown) => Number(v) || 0;
const esc = (v: unknown) => String(v ?? '').replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
const addDay = (d: string) => { const x = new Date(d); x.setDate(x.getDate() + 1); return x.toISOString().slice(0, 10); };

/** What the open bookings of a day need, compared with what is loaded on the lorries. */
const LoadingSheet: React.FC = () => {
  const { user } = useAuthStore();
  const today = new Date().toISOString().slice(0, 10);
  const [agencies, setAgencies] = useState<any[]>([]);
  const [agencyId, setAgencyId] = useState(user?.agencyId || '');
  const [date, setDate] = useState(today);
  const [data, setData] = useState<any>(null);
  const [way, setWay] = useState<Record<string, number>>({});

  useEffect(() => {
    setWay({});
    if (!agencyId) return;
    supabase.from('company_orders').select('company_order_items(product_id, qty_dispatched)').eq('agency_id', agencyId).eq('status', 'IN_TRANSIT').then(({ data: o }) => {
      const m: Record<string, number> = {};
      (o || []).forEach((x: any) => x.company_order_items.forEach((i: any) => { m[i.product_id] = (m[i.product_id] || 0) + num(i.qty_dispatched); }));
      setWay(m);
    });
  }, [agencyId]);
  const [toDate, setToDate] = useState(addDay(today));
  const [reason, setReason] = useState('Not on the lorry');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    supabase.from('agencies').select('id, name').order('name').then(({ data: a }) => {
      setAgencies(a || []);
      if (!agencyId && a?.length) setAgencyId(a[0].id);
    });
  }, []); // eslint-disable-line

  const load = useCallback(async () => {
    if (!agencyId) return;
    const { data: d, error } = await supabase.rpc('loading_sheet', { p_agency: agencyId, p_date: date });
    if (error) { setMsg({ ok: false, text: error.message }); setData(null); } else setData(d);
  }, [agencyId, date]);
  useEffect(() => { load(); }, [load]);

  const rows: any[] = data?.rows || [];
  const need = (r: any) => num(r.need) + num(r.free) + num(r.sample);
  const short = (r: any) => Math.max(need(r) - num(r.loaded), 0);
  const shortRows = rows.filter(r => short(r) > 0);
  const agencyName = agencies.find(a => a.id === agencyId)?.name || '';
  const HEAD = ['Product', 'Code', 'Sale qty', 'Free', 'Sample', 'Total to load', 'Loaded', 'Shortage', 'GRN on the way'];
  const line = (r: any) => [r.name, r.code || '', num(r.need), num(r.free) || '', num(r.sample) || '', need(r), num(r.loaded), short(r) || '', way[r.product_id] || ''];

  const defer = async () => {
    if (!window.confirm(`Move ${shortRows.length} short item(s) to new bookings for ${toDate}?`)) return;
    const { data: n, error } = await supabase.rpc('defer_shortages', { p_agency: agencyId, p_date: date, p_to: toDate, p_reason: reason });
    if (error) return setMsg({ ok: false, text: error.message });
    setMsg({ ok: true, text: `${n} item line(s) moved to ${toDate}` });
    await load();
  };
  const excel = () => {
    const ws = XLSX.utils.aoa_to_sheet([[agencyName], [`Loading sheet ${date}`], [], HEAD, ...rows.map(line)]);
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'Loading sheet');
    XLSX.writeFile(wb, `Loading_sheet_${date}.xlsx`);
  };
  const print = () => {
    const w = window.open('', '_blank');
    if (!w) return setMsg({ ok: false, text: 'Allow pop-ups to print' });
    w.document.write(`<style>body{font:12px Arial}table{border-collapse:collapse;width:100%}td,th{border:1px solid #000;padding:3px 6px;text-align:left}</style>
      <h2>${esc(agencyName)}</h2><p><b>Loading sheet ${esc(date)}</b> · ${num(data?.bookings)} bookings</p>
      <table><tr>${HEAD.map(h => `<th>${h}</th>`).join('')}</tr>${rows.map(r => `<tr>${line(r).map(c => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</table>
      <br><p>Loaded by: ................ &nbsp; Checked by: ................</p>`);
    w.document.close(); w.focus(); w.print();
  };

  const box = 'border rounded p-1';
  return (
    <div className="p-4 space-y-4">
      <h1 className="text-2xl font-bold">Loading sheet</h1>
      <div className="flex flex-wrap gap-2 items-center">
        {!user?.agencyId && <select className={box} value={agencyId} onChange={e => setAgencyId(e.target.value)}>{agencies.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select>}
        <input type="date" className={box} value={date} onChange={e => e.target.value && setDate(e.target.value)} />
        <button className="px-4 py-1 rounded bg-slate-900 text-white" onClick={print}>Print</button>
        <button className="px-4 py-1 rounded bg-green-700 text-white" onClick={excel}>Excel</button>
        {data && <span className="text-sm text-slate-600">{num(data.bookings)} bookings · {num(data.lorries)} lorry load(s)</span>}
      </div>
      {msg && <p className={`text-sm ${msg.ok ? 'text-green-700' : 'text-red-600'}`}>{msg.text}</p>}
      <div className="overflow-x-auto bg-white border rounded">
        <table className="text-sm w-full whitespace-nowrap">
          <thead><tr>{HEAD.map(h => <th key={h} className="p-2 text-left">{h}</th>)}</tr></thead>
          <tbody>
            {rows.map(r => <tr key={r.product_id} className={`border-t ${short(r) ? 'bg-red-50' : ''}`}>{line(r).map((c, i) => <td key={i} className="p-2">{c}</td>)}</tr>)}
            {!rows.length && <tr><td className="p-4 text-slate-500" colSpan={9}>No open bookings for this date.</td></tr>}
          </tbody>
        </table>
      </div>
      {shortRows.length > 0 && (
        <div className="bg-white border rounded p-3 space-y-2 text-sm">
          <p className="font-semibold text-red-700">{shortRows.length} item(s) are more than what is loaded.</p>
          <div className="flex flex-wrap gap-2 items-center">
            <label>Deliver on <input type="date" className={box} value={toDate} min={addDay(date)} onChange={e => setToDate(e.target.value)} /></label>
            <input className={`${box} w-56`} placeholder="Reason" value={reason} onChange={e => setReason(e.target.value)} />
            <button className="px-4 py-1 rounded bg-red-700 text-white" onClick={defer}>Move short items to that date</button>
          </div>
          <p className="text-slate-500">Older bookings are served first. The short quantity moves to a new pending booking for that date.</p>
        </div>
      )}
    </div>
  );
};

export default LoadingSheet;
