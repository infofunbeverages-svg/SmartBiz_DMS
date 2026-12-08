import React, { useCallback, useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';

interface K {
  target: number; sales: number; gross: number; discount: number; bills: number; cancelled: number; lines: number; visits: number;
  asset_outlets?: number; asset_checked?: number; productive_calls: number; visit_shops: number; productive_shops: number; total_shops: number; items_sold: number; total_items: number;
}
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const money = (n: number) => Number(n || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const Ring: React.FC<{ pct: number }> = ({ pct }) => {
  const r = 70, c = 2 * Math.PI * r, p = Math.max(0, Math.min(pct, 100));
  return (
    <svg viewBox="0 0 180 180" className="w-44 h-44 mx-auto">
      <circle cx="90" cy="90" r={r} fill="none" stroke="#e5e7eb" strokeWidth="14" />
      <circle cx="90" cy="90" r={r} fill="none" stroke="#00bfa5" strokeWidth="14" strokeLinecap="round" strokeDasharray={`${(c * p) / 100} ${c}`} transform="rotate(-90 90 90)" />
      <text x="90" y="100" textAnchor="middle" fontSize="30" fontWeight="700" fill="#475569">{Math.round(pct)}%</text>
    </svg>
  );
};

const Tile: React.FC<{ label: string; value: string; bg: string }> = ({ label, value, bg }) => (
  <div className={`${bg} text-white p-2 min-h-[92px] flex flex-col`}>
    <div className="text-[11px] text-center border-b border-white/70 pb-1">{label}</div>
    <div className="flex-1 flex items-center justify-center text-xl font-semibold">{value}</div>
  </div>
);

const RepDashboard: React.FC = () => {
  const [tab, setTab] = useState<'DAY' | 'MONTH'>('DAY');
  const [k, setK] = useState<K | null>(null);
  const [err, setErr] = useState('');

  const load = useCallback(async () => {
    const now = new Date();
    const from = tab === 'DAY' ? iso(now) : iso(new Date(now.getFullYear(), now.getMonth(), 1));
    const { data, error } = await supabase.rpc('rep_dashboard', { p_from: from, p_to: iso(now) });
    if (error) { setErr(error.message + ' (did you run step25_sfa_round1.sql?)'); setK(null); } else { setErr(''); setK(data as K); }
  }, [tab]);
  useEffect(() => { load(); }, [load]);

  const pct = k && k.target > 0 ? (k.sales / k.target) * 100 : 0;
  const skuPerCall = k && k.productive_calls > 0 ? (k.lines / k.productive_calls).toFixed(1) : '0.0';
  const discUtil = k && k.gross > 0 ? ((k.discount / k.gross) * 100).toFixed(1) : '0.0';
  const bills = k ? k.bills + k.cancelled : 0;
  const cancelRatio = bills > 0 ? ((k!.cancelled / bills) * 100).toFixed(1) : '0.0';

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 bg-white rounded-xl overflow-hidden border border-slate-200">
        {([['DAY', 'DAILY ACHIEVEMENTS'], ['MONTH', 'MONTHLY ACHIEVEMENTS']] as const).map(([v, l]) => (
          <button key={v} onClick={() => setTab(v)} className={`py-3 text-xs font-semibold ${tab === v ? 'text-slate-900 border-b-2 border-teal-500' : 'text-slate-500'}`}>{l}</button>
        ))}
      </div>
      {err && <div className="rounded-xl px-4 py-3 text-sm bg-red-50 text-red-700 border border-red-200">{err}</div>}
      <div className="rounded-xl overflow-hidden bg-white shadow-sm border border-slate-200">
        <div className="bg-teal-500 text-white text-center py-2 text-sm font-medium">Target vs Achievement</div>
        <div className="py-4"><Ring pct={pct} /></div>
        <div className="grid grid-cols-3 text-sm items-center">
          <div className="bg-slate-100 py-2 text-center text-slate-600">{money(k?.target || 0)}</div>
          <div className="text-center text-slate-500">Target Vs Achievement</div>
          <div className="bg-teal-500 py-2 text-center text-white">{money(k?.sales || 0)}</div>
        </div>
      </div>
      <div className="bg-white rounded-lg border border-slate-200 text-center py-2 font-semibold text-slate-600">Net sales value Rs. {money(k?.sales || 0)}</div>
      <div className="text-sm font-semibold text-slate-500">{tab === 'DAY' ? `Today KPI (${iso(new Date())})` : 'This month KPI'}</div>
      <div className="grid grid-cols-3 gap-px bg-white">
        <Tile label="Productive Call" value={`${k?.productive_calls ?? 0}/${k?.visits ?? 0}`} bg="bg-teal-700" />
        <Tile label="SKU Per Productive Call" value={`${skuPerCall}`} bg="bg-yellow-700" />
        <Tile label="Effective Coverage" value={`${k?.productive_shops ?? 0}/${k?.total_shops ?? 0}`} bg="bg-red-700/80" />
        <Tile label="Discount Utilization" value={`${discUtil} %`} bg="bg-emerald-600/80" />
        <Tile label="Outlet Visit" value={`${k?.visit_shops ?? 0}/${k?.total_shops ?? 0}`} bg="bg-lime-800" />
        <Tile label="Item Reach" value={`${k?.items_sold ?? 0}/${k?.total_items ?? 0}`} bg="bg-gray-500" />
        <Tile label="Productive Outlet" value={`${k?.productive_shops ?? 0}`} bg="bg-slate-700" />
        <Tile label="Asset Outlet Coverage" value={`${k?.asset_checked ?? 0}/${k?.asset_outlets ?? 0}`} bg="bg-green-600" />
        <Tile label="Cancellation Ratio" value={`${cancelRatio} %`} bg="bg-teal-500" />
      </div>
      <p className="text-[11px] text-slate-400">Daily target = monthly sales target ÷ 26 working days.</p>
    </div>
  );
};

export default RepDashboard;
