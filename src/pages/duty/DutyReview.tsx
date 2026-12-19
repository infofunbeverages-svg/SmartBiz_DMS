import React, { useCallback, useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';

const today = () => new Date().toISOString().slice(0, 10);

/** Admin view of Duty ON/OFF with the selfie and location of each entry. */
const DutyReview: React.FC = () => {
  const [from, setFrom] = useState(today());
  const [to, setTo] = useState(today());
  const [rows, setRows] = useState<any[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [err, setErr] = useState('');

  const load = useCallback(async () => {
    setErr('');
    const [logs, profs] = await Promise.all([
      supabase.from('duty_logs').select('id, sales_rep_id, duty_date, status, recorded_at, verification_type, verification_url, gps_lat, gps_lng')
        .gte('duty_date', from).lte('duty_date', to).order('recorded_at', { ascending: false }).limit(500),
      supabase.from('profiles').select('id, full_name').eq('role', 'SALES_REP'),
    ]);
    if (logs.error) { setErr(logs.error.message); return; }
    setNames(Object.fromEntries((profs.data || []).map((p: any) => [p.id, p.full_name])));
    const list = logs.data || [];
    setRows(list);
    const paths = list.filter((r: any) => r.verification_type === 'SELFIE' && r.verification_url).map((r: any) => r.verification_url as string);
    if (paths.length) {
      const { data } = await supabase.storage.from('duty-selfies').createSignedUrls(paths, 600);
      setUrls(Object.fromEntries((data || []).filter((d: any) => d.signedUrl).map((d: any) => [d.path, d.signedUrl])));
    } else setUrls({});
  }, [from, to]);
  useEffect(() => { load(); }, [load]);

  const box = 'border rounded p-1';
  return (
    <div className="p-4 space-y-4">
      <h1 className="text-2xl font-bold">Duty ON / OFF review</h1>
      <div className="flex flex-wrap gap-2 items-center">
        <input type="date" className={box} value={from} onChange={e => e.target.value && setFrom(e.target.value)} />
        <input type="date" className={box} value={to} onChange={e => e.target.value && setTo(e.target.value)} />
        <button className="px-4 py-1 rounded bg-slate-900 text-white" onClick={load}>Refresh</button>
      </div>
      {err && <p className="text-red-600 text-sm">{err}</p>}
      <div className="overflow-x-auto bg-white border rounded">
        <table className="text-sm w-full whitespace-nowrap">
          <thead><tr>{['Date', 'Time', 'Rep', 'Duty', 'Verified by', 'Selfie', 'Location'].map(h => <th key={h} className="p-2 text-left">{h}</th>)}</tr></thead>
          <tbody>
            {rows.map(r => (
              <tr key={r.id} className="border-t">
                <td className="p-2">{r.duty_date}</td>
                <td className="p-2">{new Date(r.recorded_at).toLocaleTimeString()}</td>
                <td className="p-2">{names[r.sales_rep_id] || '-'}</td>
                <td className="p-2 font-semibold">{r.status}</td>
                <td className="p-2">{r.verification_type === 'QR' ? 'QR code' : r.verification_type === 'SELFIE' ? 'Selfie' : '-'}</td>
                <td className="p-2">
                  {urls[r.verification_url] ? <a href={urls[r.verification_url]} target="_blank" rel="noreferrer"><img src={urls[r.verification_url]} alt="Duty selfie" className="h-16 rounded" /></a> : r.verification_type === 'SELFIE' ? 'Not available' : ''}
                </td>
                <td className="p-2">
                  {r.gps_lat != null && r.gps_lng != null
                    ? <a className="text-blue-700 underline" target="_blank" rel="noreferrer" href={`https://www.google.com/maps?q=${r.gps_lat},${r.gps_lng}`}>Map</a> : '-'}
                </td>
              </tr>
            ))}
            {!rows.length && <tr><td className="p-4 text-slate-500" colSpan={7}>No entries for these dates.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export default DutyReview;
