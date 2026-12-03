import React, { useCallback, useEffect, useState } from 'react';
import { TrendingUp, AlertCircle, Download } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useAuthStore } from '../../lib/auth';
import { UserRole } from '../../types/user';

interface Profit {
  bills: number; sales: number; returns: number; net_sales: number; cogs: number; gross_profit: number;
  free_issue_cost: number; free_issue_value: number; expiry_returns_value: number;
  expenses_by_kind: Record<string, number>; expenses_by_category: { category: string; amount: number }[]; expenses_total: number;
  net_profit: number; lines_missing_cost: number;
  products: { product_id: string; name: string; qty: number; sales: number; cost: number; margin: number }[];
}

const inputCls = 'w-full h-11 px-3 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500 bg-white';
const money = (n: number) => Number(n || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pad = (n: number) => String(n).padStart(2, '0');
const fmt = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const monthStart = (back = 0) => fmt(new Date(new Date().getFullYear(), new Date().getMonth() - back, 1));
const monthEnd = (back = 0) => fmt(new Date(new Date().getFullYear(), new Date().getMonth() - back + 1, 0));

const Row: React.FC<{ label: string; value: number; bold?: boolean; indent?: boolean; neg?: boolean; hint?: string }> = ({ label, value, bold, indent, neg, hint }) => (
  <div className={`flex items-start justify-between gap-3 py-1.5 ${bold ? 'font-bold text-slate-900 border-t border-slate-200 mt-1 pt-2' : 'text-slate-700'} ${indent ? 'pl-4 text-sm' : ''}`}>
    <div>{label}{hint && <div className="text-xs font-normal text-slate-400">{hint}</div>}</div>
    <div className={`whitespace-nowrap ${bold && value < 0 ? 'text-red-600' : ''}`}>{neg && value ? '− ' : ''}Rs. {money(Math.abs(value))}{bold && value < 0 ? ' (loss)' : ''}</div>
  </div>
);

const ProfitLoss: React.FC = () => {
  const { user } = useAuthStore();
  const pickAgency = !!user && [UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.ACCOUNTANT].includes(user.role as UserRole);
  const [agencies, setAgencies] = useState<{ id: string; name: string }[]>([]);
  const [agencyId, setAgencyId] = useState('');
  const [from, setFrom] = useState(monthStart());
  const [to, setTo] = useState(fmt(new Date()));
  const [data, setData] = useState<Profit | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => { supabase.from('agencies').select('id, name').order('name').then(({ data: d }) => setAgencies((d as any[]) || [])); }, []);

  const run = useCallback(async () => {
    setLoading(true); setErr('');
    const { data: d, error } = await supabase.rpc('report_profit', { p_from: from, p_to: to, p_agency: agencyId || null });
    if (error) { setErr(error.message + ' (did you run step19_expenses_profit.sql?)'); setData(null); }
    else setData(d as Profit);
    setLoading(false);
  }, [from, to, agencyId]);
  useEffect(() => { run(); }, [run]);

  const csv = () => {
    if (!data) return;
    const rows: (string | number)[][] = [['Product', 'Qty', 'Sales', 'Cost', 'Margin'], ...data.products.map(p => [p.name, p.qty, p.sales, p.cost, p.margin])];
    const text = rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
    const url = URL.createObjectURL(new Blob([text], { type: 'text/csv' }));
    const a = document.createElement('a'); a.href = url; a.download = `product-margin-${from}-${to}.csv`; a.click(); URL.revokeObjectURL(url);
  };

  const exp = data?.expenses_by_kind || {};
  const preset = (a: string, b: string) => () => { setFrom(a); setTo(b); };

  return (
    <div className="p-4 md:p-6 max-w-4xl mx-auto space-y-5">
      <div className="flex items-center gap-3">
        <div className="h-11 w-11 rounded-xl bg-slate-900 text-white flex items-center justify-center"><TrendingUp size={22} /></div>
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Profit & Loss</h1>
          <p className="text-sm text-slate-500">Sales, cost of goods, expenses and net profit</p>
        </div>
      </div>

      <div className="card p-4 space-y-3">
        <div className="flex gap-2 overflow-x-auto">
          <button onClick={preset(fmt(new Date()), fmt(new Date()))} className="h-9 px-3 rounded-full border border-slate-300 text-sm font-semibold whitespace-nowrap">Today</button>
          <button onClick={preset(monthStart(), fmt(new Date()))} className="h-9 px-3 rounded-full border border-slate-300 text-sm font-semibold whitespace-nowrap">This month</button>
          <button onClick={preset(monthStart(1), monthEnd(1))} className="h-9 px-3 rounded-full border border-slate-300 text-sm font-semibold whitespace-nowrap">Last month</button>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <label className="block"><span className="block text-sm font-medium mb-1">From</span><input type="date" className={inputCls} value={from} onChange={e => setFrom(e.target.value)} /></label>
          <label className="block"><span className="block text-sm font-medium mb-1">To</span><input type="date" className={inputCls} value={to} onChange={e => setTo(e.target.value)} /></label>
        </div>
        {pickAgency && (
          <select className={inputCls} value={agencyId} onChange={e => setAgencyId(e.target.value)}>
            <option value="">All agencies</option>
            {agencies.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        )}
      </div>

      {err && <div className="flex items-start gap-2 rounded-xl px-4 py-3 text-sm bg-red-50 text-red-700 border border-red-200"><AlertCircle size={18} /> {err}</div>}
      {loading && <p className="text-slate-500">Calculating…</p>}

      {data && !loading && (
        <>
          {data.lines_missing_cost > 0 && (
            <div className="flex items-start gap-2 rounded-xl px-4 py-3 text-sm bg-amber-50 text-amber-800 border border-amber-200">
              <AlertCircle size={18} className="shrink-0 mt-0.5" />
              <span>{data.lines_missing_cost} bill line(s) have no cost price, so profit looks higher than it really is. Set the cost price in Master Inventory.</span>
            </div>
          )}

          <div className="card p-4">
            <h3 className="font-bold text-slate-900 mb-1">Statement ({data.bills} bills)</h3>
            <Row label="Sales (excluding VAT)" value={data.sales} hint="Bills after discounts, cancelled bills left out" />
            <Row label="Sales returns" value={data.returns} neg indent />
            <Row label="Net sales" value={data.net_sales} bold />
            <Row label="Cost of goods sold" value={data.cogs} neg indent hint="Includes free-issue items; goods returned to stock are taken back out" />
            <Row label="Gross profit" value={data.gross_profit} bold />
            <Row label="Operating expenses" value={exp.EXPENSE || 0} neg indent />
            <Row label="Salaries" value={exp.SALARY || 0} neg indent />
            <Row label="Wages" value={exp.WAGE || 0} neg indent />
            <Row label="Net profit" value={data.net_profit} bold />
            <p className="text-xs text-slate-400 mt-2">Only approved expenses are counted.</p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="card p-4">
              <div className="text-sm font-semibold text-slate-800">Free issues</div>
              <div className="text-lg font-bold">Rs. {money(data.free_issue_cost)} <span className="text-xs font-normal text-slate-400">at cost</span></div>
              <div className="text-xs text-slate-500">Selling value Rs. {money(data.free_issue_value)}. Already inside the cost of goods.</div>
            </div>
            <div className="card p-4">
              <div className="text-sm font-semibold text-slate-800">Expired / short-expiry returns</div>
              <div className="text-lg font-bold">Rs. {money(data.expiry_returns_value)}</div>
              <div className="text-xs text-slate-500">Credit given to shops for stock you cannot resell. Already reflected above.</div>
            </div>
          </div>

          {data.expenses_by_category.length > 0 && (
            <div className="card p-4">
              <h3 className="font-bold text-slate-900 mb-1">Expenses by category</h3>
              {data.expenses_by_category.map(c => <Row key={c.category} label={c.category} value={c.amount} indent />)}
            </div>
          )}

          <div className="card p-4">
            <div className="flex items-center justify-between mb-2">
              <h3 className="font-bold text-slate-900">Profit by product</h3>
              {data.products.length > 0 && <button onClick={csv} className="text-sm font-semibold text-sky-700 flex items-center gap-1"><Download size={14} /> CSV</button>}
            </div>
            {data.products.length === 0 ? <p className="text-sm text-slate-500">No sales in this period.</p> : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead><tr className="text-left text-xs text-slate-500 uppercase"><th className="py-2 pr-3">Product</th><th className="py-2 pr-3 text-right">Qty</th><th className="py-2 pr-3 text-right">Sales</th><th className="py-2 pr-3 text-right">Cost</th><th className="py-2 text-right">Margin</th></tr></thead>
                  <tbody>
                    {data.products.map(p => (
                      <tr key={p.product_id} className="border-t border-slate-100">
                        <td className="py-2 pr-3">{p.name}</td>
                        <td className="py-2 pr-3 text-right">{p.qty}</td>
                        <td className="py-2 pr-3 text-right">{money(p.sales)}</td>
                        <td className="py-2 pr-3 text-right">{money(p.cost)}</td>
                        <td className={`py-2 text-right font-semibold ${p.margin < 0 ? 'text-red-600' : ''}`}>{money(p.margin)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
};

export default ProfitLoss;
