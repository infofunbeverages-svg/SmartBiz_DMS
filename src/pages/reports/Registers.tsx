import React, { useCallback, useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';

type F = [string, string, string]; // column, label, input type
const TABS: Record<string, { label: string; table: string; fields: F[] }> = {
  po: { label: 'Purchase orders', table: 'purchase_orders', fields: [['po_date', 'Date', 'date'], ['supplier', 'Supplier', 'text'], ['product_id', 'Product', 'product'], ['qty', 'Qty', 'number'], ['unit_cost', 'Unit cost', 'number'], ['status', 'Status', 'status']] },
  batch: { label: 'Batch / expiry', table: 'product_batches', fields: [['product_id', 'Product', 'product'], ['batch_no', 'Batch no', 'text'], ['expiry_date', 'Expiry', 'date'], ['qty', 'Qty', 'number']] },
  scheme: { label: 'Discount schemes', table: 'schemes', fields: [['product_id', 'Product', 'product'], ['buy_qty', 'Buy qty', 'number'], ['free_qty', 'Free qty', 'number'], ['discount_pct', 'Discount %', 'number'], ['from_date', 'From', 'date'], ['to_date', 'To', 'date']] },
};
const box = 'border rounded px-2 py-1 bg-white text-sm';

const Registers: React.FC = () => {
  const [co, setCo] = useState('');
  const [tab, setTab] = useState('po');
  const [products, setProducts] = useState<any[]>([]);
  const [rows, setRows] = useState<any[]>([]);
  const [gps, setGps] = useState<any[]>([]);
  const [pos, setPos] = useState('');
  const [f, setF] = useState<Record<string, string>>({});
  const [err, setErr] = useState('');
  const t = TABS[tab];
  const [auto, setAuto] = useState(false);
  useEffect(() => { if (co) supabase.from('companies').select('schemes_auto').eq('id', co).maybeSingle().then(({ data }) => setAuto(!!data?.schemes_auto)); }, [co]);
  const toggleAuto = async (v: boolean) => {
    if (v && !window.confirm('Apply schemes to all new bills of this company?')) return;
    const { error } = await supabase.from('companies').update({ schemes_auto: v }).eq('id', co);
    setErr(error?.message || ''); if (!error) setAuto(v);
  };

  useEffect(() => {
    supabase.rpc('get_my_company_id').then(({ data }) => setCo(data || ''));
    supabase.from('products').select('id, name').order('name').limit(5000).then(({ data }) => setProducts(data || []));
  }, []);
  const load = useCallback(async () => {
    if (!co) return;
    const r = t ? await supabase.from(t.table).select('*').eq('company_id', co).order(tab === 'batch' ? 'expiry_date' : t.fields[0][0]).limit(1000)
      : await supabase.rpc('rep_locations', { p_company: co });
    setErr(r.error?.message || '');
    if (t) setRows(r.data || []); else setGps((r.data as any[]) || []);
  }, [co, tab]);
  useEffect(() => { setRows([]); setF({}); load(); }, [load]);
  useEffect(() => { if (tab !== 'gps') return; const i = setInterval(load, 60000); return () => clearInterval(i); }, [tab, load]);

  const done = async (q: PromiseLike<{ error: any }>) => { const { error } = await q; setErr(error?.message || ''); if (!error) { setF({}); load(); } };
  const soon = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
  const show = (k: string, v: any) => k === 'product_id' ? products.find(p => p.id === v)?.name || '' : String(v ?? '');

  return (
    <div className="p-4 space-y-3">
      <div className="flex flex-wrap gap-2">
        {[...Object.entries(TABS).map(([k, v]) => [k, v.label]), ['gps', 'Live GPS']].map(([k, l]) => <button key={k} className={`${box} ${tab === k ? 'font-bold border-blue-700' : ''}`} onClick={() => setTab(k)}>{l}</button>)}
      </div>
      {err && <p className="text-red-600">{err}</p>}
      {t ? <>
        {tab === 'scheme' && <label className="flex gap-2 text-sm"><input type="checkbox" checked={auto} onChange={e => toggleAuto(e.target.checked)} />Apply schemes to new bills automatically</label>}
        <div className="flex flex-wrap gap-2 items-end">
          {t.fields.filter(x => x[2] !== 'status').map(([k, l, type]) => <label key={k} className="text-xs">{l}<br />
            {type === 'product'
              ? <select className={box} value={f[k] || ''} onChange={e => setF({ ...f, [k]: e.target.value })}><option value="">Select</option>{products.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
              : <input type={type} className={box} value={f[k] || ''} onChange={e => setF({ ...f, [k]: e.target.value })} />}
          </label>)}
          <button className={box} onClick={() => done(supabase.from(t.table).insert({ ...Object.fromEntries(Object.entries(f).filter(([, v]) => v !== '')), company_id: co }))}>Add</button>
        </div>
        <div className="overflow-x-auto bg-white border rounded"><table className="w-full text-sm">
          <thead><tr>{t.fields.map(x => <th key={x[0]} className="border p-1 text-left">{x[1]}</th>)}<th className="border" /></tr></thead>
          <tbody>{rows.map(r => <tr key={r.id} className={tab === 'batch' && r.expiry_date <= soon ? 'bg-red-50' : ''}>
            {t.fields.map(([k, , type]) => <td key={k} className="border p-1">{type === 'status'
              ? <select value={r[k]} onChange={e => done(supabase.from(t.table).update({ status: e.target.value }).eq('id', r.id))}>{['ORDERED', 'RECEIVED', 'CANCELLED'].map(s => <option key={s}>{s}</option>)}</select>
              : show(k, r[k])}</td>)}
            <td className="border p-1"><button className="text-red-600" onClick={() => window.confirm('Delete this row?') && done(supabase.from(t.table).delete().eq('id', r.id))}>Delete</button></td>
          </tr>)}</tbody>
        </table></div>
      </> : <div className="space-y-2">
        <p className="text-sm text-gray-500">Last known position today. Refreshes every minute.</p>
        {!gps.length && <p>No locations yet today.</p>}
        {gps.map(g => <button key={g.rep + g.at} className={`${box} block w-full text-left`} onClick={() => setPos(`${g.lat},${g.lng}`)}>{g.rep}: {g.source}, {new Date(g.at).toLocaleTimeString()}</button>)}
        {pos && <iframe title="map" className="w-full h-96 border rounded" src={`https://maps.google.com/maps?q=${encodeURIComponent(pos)}&z=15&output=embed`} />}
      </div>}
    </div>
  );
};

export default Registers;
