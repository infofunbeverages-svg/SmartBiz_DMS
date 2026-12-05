import React, { useCallback, useEffect, useState } from 'react';
import { Target, X, AlertCircle, CheckCircle2, Pencil } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useAuthStore } from '../../lib/auth';
import { UserRole } from '../../types/user';

interface Row {
  rep_id: string; name: string; sales_target: number; visit_target: number; productive_target: number; new_shop_target: number;
  sales: number; bills: number; lines_per_bill: number; visits: number; productive: number; productive_pct: number; coverage_pct: number; new_shops: number;
}
const SETTERS: string[] = [UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.SALES_MANAGER, UserRole.SALES_ADMIN, UserRole.AREA_SALES_MANAGER, UserRole.REGIONAL_MANAGER, UserRole.AGENCY_OWNER];
const COMPANY: string[] = [UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.SALES_MANAGER, UserRole.SALES_ADMIN, UserRole.AREA_SALES_MANAGER, UserRole.REGIONAL_MANAGER];
const inputCls = 'w-full h-11 px-3 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500 bg-white';
const money = (n: number) => Number(n || 0).toLocaleString(undefined, { maximumFractionDigits: 0 });
const thisMonth = () => new Date().toISOString().slice(0, 7);

const Bar: React.FC<{ label: string; value: number; target: number; money?: boolean }> = ({ label, value, target, money: isMoney }) => {
  const pct = target > 0 ? Math.round((value / target) * 100) : 0;
  const color = target <= 0 ? 'bg-slate-300' : pct >= 100 ? 'bg-emerald-500' : pct >= 60 ? 'bg-amber-500' : 'bg-red-500';
  const f = (n: number) => (isMoney ? `Rs. ${money(n)}` : String(n));
  return (
    <div>
      <div className="flex justify-between text-sm"><span className="text-slate-700">{label}</span>
        <span className="font-semibold text-slate-900">{f(value)}{target > 0 ? <span className="font-normal text-slate-500"> / {f(target)} · {pct}%</span> : <span className="font-normal text-slate-400"> (no target)</span>}</span></div>
      <div className="h-2 rounded-full bg-slate-200 mt-1 overflow-hidden"><div className={`h-full ${color}`} style={{ width: `${Math.min(pct, 100)}%` }} /></div>
    </div>
  );
};

const Targets: React.FC = () => {
  const { user } = useAuthStore();
  const role = user?.role as string;
  const canSet = SETTERS.includes(role);
  const showAgency = COMPANY.includes(role);
  const [month, setMonth] = useState(thisMonth());
  const [agencies, setAgencies] = useState<{ id: string; name: string }[]>([]);
  const [agencyId, setAgencyId] = useState('');
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [edit, setEdit] = useState<Row | null>(null);
  const [f, setF] = useState({ sales: '', visits: '', productive: '', newShops: '' });
  const [busy, setBusy] = useState(false);

  useEffect(() => { if (showAgency) supabase.from('agencies').select('id, name').order('name').then(({ data }) => setAgencies((data as any[]) || [])); }, [showAgency]);

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase.rpc('report_targets', { p_month: `${month}-01`, p_agency: agencyId || null });
    if (error) setMsg({ type: 'err', text: error.message + ' (did you run step23_targets_leave.sql?)' });
    setRows((data as Row[]) || []);
    setLoading(false);
  }, [month, agencyId]);
  useEffect(() => { load(); }, [load]);

  const openEdit = (r: Row) => { setEdit(r); setMsg(null); setF({ sales: String(r.sales_target || ''), visits: String(r.visit_target || ''), productive: String(r.productive_target || ''), newShops: String(r.new_shop_target || '') }); };
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); if (!edit) return;
    setBusy(true);
    const { error } = await supabase.rpc('set_rep_target', { p_rep: edit.rep_id, p_month: `${month}-01`, p_sales: Number(f.sales) || 0, p_visits: Number(f.visits) || 0, p_productive: Number(f.productive) || 0, p_new_shops: Number(f.newShops) || 0 });
    setBusy(false);
    if (error) return setMsg({ type: 'err', text: error.message });
    setEdit(null); setMsg({ type: 'ok', text: 'Target saved' }); load();
  };

  return (
    <div className="p-4 md:p-6 max-w-3xl mx-auto space-y-5">
      <div className="flex items-center gap-3">
        <div className="h-11 w-11 rounded-xl bg-slate-900 text-white flex items-center justify-center"><Target size={22} /></div>
        <div><h1 className="text-2xl font-bold text-slate-900">Targets vs Achievement</h1><p className="text-sm text-slate-500">Monthly targets and KPIs per rep</p></div>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="block"><span className="block text-sm font-medium mb-1">Month</span><input type="month" className={inputCls} value={month} onChange={e => setMonth(e.target.value || thisMonth())} /></label>
        {showAgency && (
          <label className="block"><span className="block text-sm font-medium mb-1">Agency</span>
            <select className={inputCls} value={agencyId} onChange={e => setAgencyId(e.target.value)}><option value="">All agencies</option>{agencies.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
          </label>
        )}
      </div>
      {msg && <div className={`flex items-start gap-2 rounded-xl px-4 py-3 text-sm ${msg.type === 'ok' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-red-50 text-red-700 border border-red-200'}`}>{msg.type === 'ok' ? <CheckCircle2 size={18} /> : <AlertCircle size={18} />} {msg.text}</div>}
      {loading ? <p className="text-slate-500">Loading…</p> : rows.length === 0 ? <p className="text-slate-500">No reps found.</p> : rows.map(r => (
        <div key={r.rep_id} className="card p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="font-bold text-slate-900">{r.name}</div>
            {canSet && <button onClick={() => openEdit(r)} className="h-9 px-3 rounded-lg border border-slate-300 text-sm font-semibold text-slate-700 flex items-center gap-1"><Pencil size={14} /> Set target</button>}
          </div>
          <Bar label="Sales (ex-VAT)" value={r.sales} target={r.sales_target} money />
          <Bar label="Productive calls" value={r.productive} target={r.productive_target} />
          <Bar label="Visits" value={r.visits} target={r.visit_target} />
          <Bar label="New shops" value={r.new_shops} target={r.new_shop_target} />
          <div className="grid grid-cols-4 gap-2 pt-1 text-center">
            {[['Productive %', `${r.productive_pct}%`], ['Lines / bill', String(r.lines_per_bill)], ['Coverage', `${r.coverage_pct}%`], ['Bills', String(r.bills)]].map(([k, v]) => (
              <div key={k} className="rounded-lg bg-slate-50 py-2"><div className="text-[11px] text-slate-500">{k}</div><div className="font-bold text-slate-900">{v}</div></div>
            ))}
          </div>
        </div>
      ))}
      {edit && (
        <div className="fixed inset-0 bg-black/40 flex items-end md:items-center justify-center md:p-4 z-50">
          <div className="bg-white rounded-t-2xl md:rounded-xl w-full max-w-md">
            <div className="flex justify-between items-center p-4 border-b"><h2 className="font-bold">{edit.name} · {month}</h2><button onClick={() => setEdit(null)}><X size={20} /></button></div>
            <form onSubmit={save} className="p-4 space-y-3">
              {([['Sales target (Rs.)', 'sales'], ['Visit target', 'visits'], ['Productive call target', 'productive'], ['New shop target', 'newShops']] as const).map(([l, k]) => (
                <label key={k} className="block"><span className="block text-sm font-medium mb-1">{l}</span><input type="number" min="0" className={inputCls} value={f[k]} onChange={e => setF({ ...f, [k]: e.target.value })} /></label>
              ))}
              <button disabled={busy} className="w-full h-12 rounded-xl bg-slate-900 text-white font-semibold disabled:opacity-60">{busy ? 'Saving…' : 'Save target'}</button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default Targets;
