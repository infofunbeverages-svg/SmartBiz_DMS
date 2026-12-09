import React, { useCallback, useEffect, useState } from 'react';
import { CreditCard, X, AlertCircle, CheckCircle2, PauseCircle, PlayCircle, Plus, Pencil, Trash2 } from 'lucide-react';
import { supabase } from '../../lib/supabase';

interface Row {
  company_id: string; name: string; plan: string; price_per_month: number; status: 'TRIAL' | 'ACTIVE' | 'SUSPENDED' | 'CANCELLED';
  period_end: string; grace_days: number; notes: string | null;
}
interface Plan { id: string; name: string; price_per_month: number; description: string | null; is_active: boolean }
interface Pay { id: string; amount: number; months: number; paid_on: string; period_from: string; period_to: string; method: string | null; reference: string | null }

const inputCls = 'w-full h-11 px-3 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500 bg-white';
const labelCls = 'block text-sm font-medium text-slate-800 mb-1';
const money = (n: number) => Number(n || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const daysLeft = (d: string) => Math.round((new Date(d + 'T00:00:00').getTime() - new Date(new Date().toDateString()).getTime()) / 86400000);

const stateOf = (r: Row) => {
  if (r.status === 'SUSPENDED' || r.status === 'CANCELLED') return { label: 'Blocked (suspended)', cls: 'bg-red-100 text-red-700' };
  const d = daysLeft(r.period_end);
  if (d >= 0) return { label: d <= 7 ? `Active · ${d}d left` : `Active · ${d}d left`, cls: d <= 7 ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800' };
  if (d >= -r.grace_days) return { label: `Grace · blocks in ${r.grace_days + d}d`, cls: 'bg-orange-100 text-orange-800' };
  return { label: 'Blocked (expired)', cls: 'bg-red-100 text-red-700' };
};

const SubscriptionManagement: React.FC = () => {
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [payFor, setPayFor] = useState<Row | null>(null);
  const [editFor, setEditFor] = useState<Row | null>(null);
  const [history, setHistory] = useState<Pay[]>([]);
  const [pay, setPay] = useState({ amount: '', months: '1', method: 'Bank transfer', reference: '', note: '' });
  const [edit, setEdit] = useState({ plan: 'Standard', price: '0', grace: '7', period_end: '', notes: '' });
  const [busy, setBusy] = useState(false);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [planForm, setPlanForm] = useState<{ id?: string; name: string; price: string; description: string; is_active: boolean } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const [c, s, pl] = await Promise.all([supabase.from('companies').select('id, name').order('name'), supabase.from('subscriptions').select('*'), supabase.from('subscription_plans').select('*').order('price_per_month')]);
    setPlans(((pl.data as Plan[]) || []));
    if (s.error) setMsg({ type: 'err', text: s.error.message + ' (did you run step22_activation_subscription.sql?)' });
    const map = Object.fromEntries(((s.data as any[]) || []).map(x => [x.company_id, x]));
    setRows(((c.data as any[]) || []).map(co => {
      const x = map[co.id];
      return { company_id: co.id, name: co.name, plan: x?.plan || 'Standard', price_per_month: Number(x?.price_per_month || 0), status: x?.status || 'ACTIVE',
        period_end: x?.period_end || new Date().toISOString().slice(0, 10), grace_days: x?.grace_days ?? 7, notes: x?.notes || null };
    }));
    setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);

  const openPay = async (r: Row) => {
    setPayFor(r); setMsg(null);
    setPay({ amount: String(r.price_per_month || ''), months: '1', method: 'Bank transfer', reference: '', note: '' });
    const { data } = await supabase.from('subscription_payments').select('*').eq('company_id', r.company_id).order('created_at', { ascending: false }).limit(6);
    setHistory((data as Pay[]) || []);
  };
  const openEdit = (r: Row) => { setEditFor(r); setMsg(null); setEdit({ plan: r.plan, price: String(r.price_per_month), grace: String(r.grace_days), period_end: r.period_end, notes: r.notes || '' }); };

  const savePay = async (e: React.FormEvent) => {
    e.preventDefault(); if (!payFor) return;
    setBusy(true);
    const { error } = await supabase.rpc('record_subscription_payment', {
      p_company: payFor.company_id, p_amount: Number(pay.amount) || 0, p_months: Number(pay.months) || 1,
      p_method: pay.method || null, p_reference: pay.reference || null, p_note: pay.note || null });
    setBusy(false);
    if (error) return setMsg({ type: 'err', text: error.message });
    setPayFor(null); setMsg({ type: 'ok', text: 'Payment recorded and the subscription extended.' }); load();
  };

  const saveEdit = async (e: React.FormEvent) => {
    e.preventDefault(); if (!editFor) return;
    setBusy(true);
    const { error } = await supabase.from('subscriptions').upsert({
      company_id: editFor.company_id, plan: edit.plan, price_per_month: Number(edit.price) || 0, grace_days: Math.max(0, Number(edit.grace) || 0),
      period_end: edit.period_end, notes: edit.notes || null, status: editFor.status === 'TRIAL' ? 'TRIAL' : editFor.status, updated_at: new Date().toISOString() });
    setBusy(false);
    if (error) return setMsg({ type: 'err', text: error.message });
    setEditFor(null); setMsg({ type: 'ok', text: 'Saved.' }); load();
  };

  const savePlan = async (e: React.FormEvent) => {
    e.preventDefault(); if (!planForm) return;
    const name = planForm.name.trim();
    if (!name) return setMsg({ type: 'err', text: 'Enter the plan name' });
    setBusy(true);
    const row = { name, price_per_month: Number(planForm.price) || 0, description: planForm.description.trim() || null, is_active: planForm.is_active };
    const { error } = planForm.id ? await supabase.from('subscription_plans').update(row).eq('id', planForm.id) : await supabase.from('subscription_plans').insert(row);
    setBusy(false);
    if (error) return setMsg({ type: 'err', text: error.message + ' (did you run step30_super_admin_panel.sql?)' });
    setPlanForm(null); setMsg({ type: 'ok', text: 'Plan saved. Companies already on this plan keep the price they have until you edit them.' }); load();
  };
  const deletePlan = async (pl: Plan) => {
    if (!window.confirm(`Delete the plan "${pl.name}"? Companies already on it are not changed.`)) return;
    const { error } = await supabase.from('subscription_plans').delete().eq('id', pl.id);
    if (error) return setMsg({ type: 'err', text: error.message });
    load();
  };

  const setStatus = async (r: Row, status: 'ACTIVE' | 'SUSPENDED') => {
    if (status === 'SUSPENDED' && !window.confirm(`Suspend ${r.name}? All its users will be blocked immediately.`)) return;
    const { error } = await supabase.from('subscriptions').upsert({ company_id: r.company_id, plan: r.plan, price_per_month: r.price_per_month, grace_days: r.grace_days, period_end: r.period_end, status, updated_at: new Date().toISOString() });
    if (error) return setMsg({ type: 'err', text: error.message });
    load();
  };

  return (
    <div className="p-4 md:p-6 max-w-4xl mx-auto space-y-5">
      <div className="flex items-center gap-3">
        <div className="h-11 w-11 rounded-xl bg-slate-900 text-white flex items-center justify-center"><CreditCard size={22} /></div>
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Subscriptions</h1>
          <p className="text-sm text-slate-500">When a company's period and grace days run out, its users are blocked automatically.</p>
        </div>
      </div>

      {msg && (
        <div className={`flex items-start gap-2 rounded-xl px-4 py-3 text-sm ${msg.type === 'ok' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-red-50 text-red-700 border border-red-200'}`}>
          {msg.type === 'ok' ? <CheckCircle2 size={18} /> : <AlertCircle size={18} />} {msg.text}
        </div>
      )}

      <div className="card p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-bold text-slate-900">Plans</h2>
          <button onClick={() => setPlanForm({ name: '', price: '', description: '', is_active: true })} className="h-9 px-3 rounded-lg bg-indigo-600 text-white text-sm font-semibold flex items-center gap-1"><Plus size={15} /> Add plan</button>
        </div>
        {plans.length === 0 ? <p className="text-sm text-slate-500">No plans yet.</p> : plans.map(pl => (
          <div key={pl.id} className="flex items-center gap-3 border-t border-slate-100 pt-2">
            <div className="min-w-0 flex-1">
              <div className="font-semibold text-slate-900">{pl.name}{!pl.is_active && <span className="ml-2 text-[11px] text-slate-400">(inactive)</span>}</div>
              <div className="text-xs text-slate-500">Rs. {money(pl.price_per_month)} / month{pl.description ? ` · ${pl.description}` : ''}</div>
            </div>
            <button onClick={() => setPlanForm({ id: pl.id, name: pl.name, price: String(pl.price_per_month), description: pl.description || '', is_active: pl.is_active })} aria-label="Edit plan" className="h-9 w-9 rounded-lg border border-slate-300 text-slate-600 flex items-center justify-center"><Pencil size={14} /></button>
            <button onClick={() => deletePlan(pl)} aria-label="Delete plan" className="h-9 w-9 rounded-lg border border-red-200 text-red-600 flex items-center justify-center"><Trash2 size={14} /></button>
          </div>
        ))}
      </div>

      {loading ? <p className="text-slate-500">Loading…</p> : rows.map(r => {
        const st = stateOf(r);
        return (
          <div key={r.company_id} className="card p-4 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="font-bold text-slate-900 truncate">{r.name}</div>
                <div className="text-sm text-slate-500">{r.plan} · Rs. {money(r.price_per_month)} / month</div>
                <div className="text-xs text-slate-400">Paid until {r.period_end} · grace {r.grace_days} days</div>
              </div>
              <span className={`px-2.5 py-1 text-xs rounded-full font-semibold whitespace-nowrap ${st.cls}`}>{st.label}</span>
            </div>
            <div className="flex flex-wrap gap-2">
              <button onClick={() => openPay(r)} className="h-10 px-4 rounded-lg bg-slate-900 text-white text-sm font-semibold">Record payment</button>
              <button onClick={() => openEdit(r)} className="h-10 px-4 rounded-lg border border-slate-300 text-sm font-semibold text-slate-700">Edit plan</button>
              {r.status === 'SUSPENDED'
                ? <button onClick={() => setStatus(r, 'ACTIVE')} className="h-10 px-4 rounded-lg border border-emerald-300 text-emerald-700 text-sm font-semibold flex items-center gap-1 ml-auto"><PlayCircle size={16} /> Resume</button>
                : <button onClick={() => setStatus(r, 'SUSPENDED')} className="h-10 px-4 rounded-lg border border-red-300 text-red-700 text-sm font-semibold flex items-center gap-1 ml-auto"><PauseCircle size={16} /> Suspend</button>}
            </div>
          </div>
        );
      })}

      {payFor && (
        <div className="fixed inset-0 bg-black/40 flex items-end md:items-center justify-center md:p-4 z-50">
          <div className="bg-white rounded-t-2xl md:rounded-xl w-full max-w-md max-h-[95vh] overflow-y-auto">
            <div className="flex justify-between items-center p-4 border-b sticky top-0 bg-white"><h2 className="font-bold">Payment · {payFor.name}</h2><button onClick={() => setPayFor(null)}><X size={20} /></button></div>
            <form onSubmit={savePay} className="p-4 space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div><label className={labelCls}>Amount (Rs.)</label><input type="number" min="0" step="0.01" className={inputCls} value={pay.amount} onChange={e => setPay({ ...pay, amount: e.target.value })} /></div>
                <div><label className={labelCls}>Months paid</label><input type="number" min="1" max="36" className={inputCls} value={pay.months} onChange={e => setPay({ ...pay, months: e.target.value })} /></div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div><label className={labelCls}>Method</label><input className={inputCls} value={pay.method} onChange={e => setPay({ ...pay, method: e.target.value })} /></div>
                <div><label className={labelCls}>Reference</label><input className={inputCls} value={pay.reference} onChange={e => setPay({ ...pay, reference: e.target.value })} /></div>
              </div>
              <div><label className={labelCls}>Note</label><input className={inputCls} value={pay.note} onChange={e => setPay({ ...pay, note: e.target.value })} /></div>
              <p className="text-xs text-slate-500">The paid period starts after the current end date (or today if it has already expired).</p>
              <button disabled={busy} className="w-full h-12 rounded-xl bg-emerald-600 text-white font-semibold disabled:opacity-60">{busy ? 'Saving…' : 'Save payment'}</button>
              {history.length > 0 && (
                <div className="pt-2 border-t">
                  <div className="text-sm font-semibold text-slate-700 mb-1">Recent payments</div>
                  {history.map(h => <div key={h.id} className="text-xs text-slate-500 flex justify-between py-0.5"><span>{h.paid_on} · {h.months}m · until {h.period_to}</span><span>Rs. {money(h.amount)}</span></div>)}
                </div>
              )}
            </form>
          </div>
        </div>
      )}

      {editFor && (
        <div className="fixed inset-0 bg-black/40 flex items-end md:items-center justify-center md:p-4 z-50">
          <div className="bg-white rounded-t-2xl md:rounded-xl w-full max-w-md">
            <div className="flex justify-between items-center p-4 border-b"><h2 className="font-bold">Plan · {editFor.name}</h2><button onClick={() => setEditFor(null)}><X size={20} /></button></div>
            <form onSubmit={saveEdit} className="p-4 space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div><label className={labelCls}>Plan</label>
                  <select className={inputCls} value={edit.plan} onChange={e => { const p = plans.find(x => x.name === e.target.value); setEdit({ ...edit, plan: e.target.value, price: p ? String(p.price_per_month) : edit.price }); }}>
                    {!plans.some(p => p.name === edit.plan) && <option value={edit.plan}>{edit.plan}</option>}
                    {plans.filter(p => p.is_active || p.name === edit.plan).map(p => <option key={p.id} value={p.name}>{p.name}</option>)}
                  </select></div>
                <div><label className={labelCls}>Price / month</label><input type="number" min="0" className={inputCls} value={edit.price} onChange={e => setEdit({ ...edit, price: e.target.value })} /></div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div><label className={labelCls}>Paid until</label><input type="date" className={inputCls} value={edit.period_end} onChange={e => setEdit({ ...edit, period_end: e.target.value })} /></div>
                <div><label className={labelCls}>Grace days</label><input type="number" min="0" max="60" className={inputCls} value={edit.grace} onChange={e => setEdit({ ...edit, grace: e.target.value })} /></div>
              </div>
              <div><label className={labelCls}>Notes</label><input className={inputCls} value={edit.notes} onChange={e => setEdit({ ...edit, notes: e.target.value })} /></div>
              <button disabled={busy} className="w-full h-12 rounded-xl bg-slate-900 text-white font-semibold disabled:opacity-60">{busy ? 'Saving…' : 'Save'}</button>
            </form>
          </div>
        </div>
      )}

      {planForm && (
        <div className="fixed inset-0 bg-black/40 flex items-end md:items-center justify-center md:p-4 z-50">
          <div className="bg-white rounded-t-2xl md:rounded-xl w-full max-w-md">
            <div className="flex justify-between items-center p-4 border-b"><h2 className="font-bold">{planForm.id ? 'Edit plan' : 'New plan'}</h2><button onClick={() => setPlanForm(null)}><X size={20} /></button></div>
            <form onSubmit={savePlan} className="p-4 space-y-3">
              <div><label className={labelCls}>Plan name *</label><input required className={inputCls} value={planForm.name} onChange={e => setPlanForm({ ...planForm, name: e.target.value })} /></div>
              <div><label className={labelCls}>Price / month (Rs.)</label><input type="number" min="0" className={inputCls} value={planForm.price} onChange={e => setPlanForm({ ...planForm, price: e.target.value })} /></div>
              <div><label className={labelCls}>Description</label><input className={inputCls} value={planForm.description} onChange={e => setPlanForm({ ...planForm, description: e.target.value })} /></div>
              <label className="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" checked={planForm.is_active} onChange={e => setPlanForm({ ...planForm, is_active: e.target.checked })} /> Available for new subscriptions</label>
              <button disabled={busy} className="w-full h-12 rounded-xl bg-indigo-600 text-white font-semibold disabled:opacity-60">{busy ? 'Saving…' : 'Save plan'}</button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default SubscriptionManagement;
