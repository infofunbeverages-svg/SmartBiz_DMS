import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { BarChart3 } from 'lucide-react';
import { supabase } from '../../lib/supabase';

interface D { date: string; bills: number; gross: number; discount: number; sale: number; returns: number; net: number; free: number; orders: number; order_value: number; collected: number; visits: number; productive: number }
const money = (n: number) => Number(n || 0).toLocaleString(undefined, { maximumFractionDigits: 0 });
const month = () => new Date().toISOString().slice(0, 7);

const RepSummary: React.FC = () => {
  const [m, setM] = useState(month());
  const [rows, setRows] = useState<D[]>([]);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');

  const load = useCallback(async () => {
    setLoading(true); setErr('');
    const [y, mo] = m.split('-').map(Number);
    const last = new Date(y, mo, 0).getDate();
    const { data, error } = await supabase.rpc('rep_summary', { p_from: `${m}-01`, p_to: `${m}-${String(last).padStart(2, '0')}`, p_rep: null });
    if (error) setErr(error.message + ' (did you run step24_audits_summary_warehouse.sql?)');
    setRows((data as D[]) || []); setLoading(false);
  }, [m]);
  useEffect(() => { load(); }, [load]);

  const t = useMemo(() => rows.reduce((a, r) => ({
    bills: a.bills + r.bills, gross: a.gross + r.gross, discount: a.discount + r.discount, sale: a.sale + r.sale, returns: a.returns + r.returns,
    net: a.net + r.net, free: a.free + r.free, orders: a.orders + r.orders, order_value: a.order_value + r.order_value, collected: a.collected + r.collected, visits: a.visits + r.visits, productive: a.productive + r.productive,
  }), { bills: 0, gross: 0, discount: 0, sale: 0, returns: 0, net: 0, free: 0, orders: 0, order_value: 0, collected: 0, visits: 0, productive: 0 }), [rows]);

  return (
    <div className="p-4 max-w-xl mx-auto space-y-4">
      <div className="flex items-center gap-3">
        <div className="h-11 w-11 rounded-xl bg-slate-900 text-white flex items-center justify-center"><BarChart3 size={22} /></div>
        <div><h1 className="text-xl font-bold text-slate-900">My summary</h1><p className="text-sm text-slate-500">Day-wise sales, returns and collections</p></div>
      </div>
      <input type="month" className="w-full h-11 px-3 border border-slate-300 rounded-lg bg-white" value={m} onChange={e => setM(e.target.value || month())} />
      {err && <div className="rounded-xl px-4 py-3 text-sm bg-red-50 text-red-700 border border-red-200">{err}</div>}

      <div className="grid grid-cols-2 gap-3">
        {[['Nett sale', t.net], ['Gross', t.gross], ['Discount', t.discount], ['Returns', t.returns], ['Free issue', t.free], ['Collected', t.collected]].map(([k, v]) => (
          <div key={k as string} className="card p-3"><div className="text-xs text-slate-500">{k}</div><div className="text-lg font-bold">Rs. {money(v as number)}</div></div>
        ))}
        <div className="card p-3"><div className="text-xs text-slate-500">Orders booked</div><div className="text-lg font-bold">{t.orders}</div></div>
        <div className="card p-3"><div className="text-xs text-slate-500">Visits / productive</div><div className="text-lg font-bold">{t.visits} / {t.productive}</div></div>
      </div>

      {loading ? <p className="text-slate-500">Loading…</p> : rows.length === 0 ? <p className="text-slate-500">No activity this month.</p> : (
        <div className="card p-2 overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs text-slate-500 uppercase"><th className="p-2">Day</th><th className="p-2 text-right">Gross</th><th className="p-2 text-right">Disc</th><th className="p-2 text-right">Ret</th><th className="p-2 text-right">Nett</th><th className="p-2 text-right">Free</th></tr></thead>
            <tbody>
              {rows.map(r => (
                <tr key={r.date} className="border-t border-slate-100">
                  <td className="p-2 whitespace-nowrap">{r.date.slice(5)}<div className="text-[10px] text-slate-400">{r.bills} bills · {r.visits} visits</div></td>
                  <td className="p-2 text-right">{money(r.gross)}</td><td className="p-2 text-right">{money(r.discount)}</td><td className="p-2 text-right">{money(r.returns)}</td>
                  <td className="p-2 text-right font-semibold">{money(r.net)}</td><td className="p-2 text-right">{money(r.free)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

export default RepSummary;
