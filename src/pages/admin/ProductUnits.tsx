import React, { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';

const UOMS = ['PCS', 'KG', 'G', 'NOS', 'BAG', 'BOX', 'L', 'ML'];

/** Category, unit and box size of each product (used by the SFA app order screen). */
const ProductUnits: React.FC = () => {
  const [rows, setRows] = useState<any[]>([]);
  const [q, setQ] = useState('');
  const [err, setErr] = useState('');

  const load = async () => {
    const { data, error } = await supabase.from('products').select('id, name, code, category, uom, box_qty').order('name').limit(2000);
    if (error) setErr(error.message); else { setErr(''); setRows(data || []); }
  };
  useEffect(() => { load(); }, []);

  const save = async (id: string, patch: Record<string, unknown>) => {
    const { data, error } = await supabase.from('products').update(patch).eq('id', id).select('id');
    if (error || !data?.length) setErr(error?.message || 'Not saved: no permission'); else { setErr(''); setRows(rs => rs.map(r => r.id === id ? { ...r, ...patch } : r)); }
  };

  const box = 'border rounded p-1';
  const shown = rows.filter(r => !q || `${r.name} ${r.code || ''} ${r.category || ''}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="p-4 space-y-4">
      <h1 className="text-2xl font-bold">Product units and categories</h1>
      <p className="text-sm text-slate-600">Reps pick products by category. Box size is how many units are in one box; leave empty if the product has no box.</p>
      <input className={`${box} w-64`} placeholder="Search" value={q} onChange={e => setQ(e.target.value)} />
      {err && <p className="text-red-600 text-sm">{err}</p>}
      <div className="overflow-x-auto bg-white border rounded">
        <table className="text-sm w-full whitespace-nowrap">
          <thead><tr>{['Product', 'Category', 'Unit', 'Box size'].map(h => <th key={h} className="p-2 text-left">{h}</th>)}</tr></thead>
          <tbody>{shown.map(r => (
            <tr key={r.id} className="border-t">
              <td className="p-2">{r.name}<span className="text-slate-500"> {r.code}</span></td>
              <td className="p-2"><input className={`${box} w-40`} defaultValue={r.category || ''} onBlur={e => e.target.value.trim() !== (r.category || '') && save(r.id, { category: e.target.value.trim() || null })} /></td>
              <td className="p-2"><select className={box} value={r.uom || 'PCS'} onChange={e => save(r.id, { uom: e.target.value })}>{UOMS.map(u => <option key={u}>{u}</option>)}</select></td>
              <td className="p-2"><input type="number" className={`${box} w-24`} defaultValue={r.box_qty ?? ''} onBlur={e => { const v = e.target.value === '' ? null : Number(e.target.value); if (v !== (r.box_qty ?? null)) save(r.id, { box_qty: v }); }} /></td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </div>
  );
};

export default ProductUnits;
