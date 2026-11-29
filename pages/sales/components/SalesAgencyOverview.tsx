import React, { useEffect, useState } from 'react';
import { supabase } from '../../../lib/supabase';

interface Row { id: string; name: string; sales: number; bills: number; }

const firstOfMonth = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1).toISOString().slice(0, 10); };
const today = () => new Date().toISOString().slice(0, 10);

/** Real, per-agency sales for the current month (replaces the old mock manager views). */
const SalesAgencyOverview: React.FC = () => {
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      const [{ data: ags }, { data: inv }] = await Promise.all([
        supabase.from('agencies').select('id, name').order('name'),
        supabase.from('invoices').select('agency_id, net_amount, status').gte('date', firstOfMonth()).lte('date', today()),
      ]);
      const map = new Map<string, Row>();
      (ags || []).forEach((a: any) => map.set(a.id, { id: a.id, name: a.name, sales: 0, bills: 0 }));
      (inv || []).forEach((i: any) => {
        if (i.status === 'CANCELLED') return;
        const r = map.get(i.agency_id);
        if (r) { r.sales += Number(i.net_amount || 0); r.bills += 1; }
      });
      setRows([...map.values()].sort((a, b) => b.sales - a.sales));
      setLoading(false);
    })();
  }, []);

  const total = rows.reduce((s, r) => s + r.sales, 0);

  return (
    <div className="bg-white rounded-xl border p-4 space-y-3">
      <div className="flex justify-between items-baseline">
        <h2 className="font-semibold text-gray-900">Agency sales — this month</h2>
        <span className="font-bold">Rs. {total.toLocaleString()}</span>
      </div>
      {loading ? <p className="text-sm text-gray-500">Loading...</p> : rows.length === 0 ? (
        <p className="text-sm text-gray-500">No agencies yet.</p>
      ) : rows.map(r => (
        <div key={r.id} className="flex justify-between items-center py-2 border-t first:border-t-0">
          <div><p className="font-medium">{r.name}</p><p className="text-xs text-gray-500">{r.bills} bills</p></div>
          <p className="font-semibold">Rs. {r.sales.toLocaleString()}</p>
        </div>
      ))}
    </div>
  );
};

export default SalesAgencyOverview;
