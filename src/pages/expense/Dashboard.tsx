import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, X, Camera, CheckCircle2, AlertCircle, Trash2, Check, Ban, Image as ImageIcon, Wallet } from 'lucide-react';
import SelfieCapture from '../../components/SelfieCapture';
import { supabase } from '../../lib/supabase';
import { useAuthStore } from '../../lib/auth';
import { useLookups } from '../../lib/lookups';
import { UserRole } from '../../types/user';

type Kind = 'EXPENSE' | 'SALARY' | 'WAGE';
interface Exp {
  id: string; agency_id: string; expense_date: string; kind: Kind; category: string | null; payee: string | null; period_month: string | null;
  description: string | null; ref_no: string | null; amount: number; image_path: string | null; status: 'PENDING' | 'APPROVED' | 'REJECTED'; status_note: string | null;
}

const APPROVERS: string[] = [UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.ACCOUNTANT, UserRole.AGENCY_OWNER];
const NEEDS_AGENCY_PICK: string[] = [UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.ACCOUNTANT];
const inputCls = 'w-full h-11 px-3 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500 bg-white';
const labelCls = 'block text-sm font-medium text-slate-800 mb-1';
const money = (n: number) => Number(n || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pad = (n: number) => String(n).padStart(2, '0');
const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const thisMonth = () => todayStr().slice(0, 7);
const lastDay = (ym: string) => { const [y, m] = ym.split('-').map(Number); return `${ym}-${pad(new Date(y, m, 0).getDate())}`; };
const KIND_LABEL: Record<Kind, string> = { EXPENSE: 'Expense', SALARY: 'Salary', WAGE: 'Wage' };
const KIND_CLS: Record<Kind, string> = { EXPENSE: 'bg-sky-100 text-sky-800', SALARY: 'bg-violet-100 text-violet-800', WAGE: 'bg-indigo-100 text-indigo-800' };
const STATUS_CLS = { PENDING: 'bg-amber-100 text-amber-800', APPROVED: 'bg-emerald-100 text-emerald-800', REJECTED: 'bg-red-100 text-red-700' };

const emptyForm = { kind: 'EXPENSE' as Kind, date: todayStr(), category: '', payee: '', month: thisMonth(), description: '', ref: '', amount: '' };

const ExpenseDashboard: React.FC = () => {
  const { user } = useAuthStore();
  const role = user?.role as string;
  const canApprove = APPROVERS.includes(role);
  const pickAgency = NEEDS_AGENCY_PICK.includes(role);
  const categories = useLookups('EXPENSE_CATEGORY');

  const [agencies, setAgencies] = useState<{ id: string; name: string }[]>([]);
  const [agencyId, setAgencyId] = useState('');
  const [month, setMonth] = useState(thisMonth());
  const [tab, setTab] = useState<'ALL' | 'PENDING' | 'APPROVED' | 'REJECTED'>('ALL');
  const [rows, setRows] = useState<Exp[]>([]);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ ...emptyForm });
  const [photo, setPhoto] = useState<File | null>(null);
  const [showCam, setShowCam] = useState(false);
  const [pending, setPending] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [viewUrl, setViewUrl] = useState<string | null>(null);

  useEffect(() => {
    supabase.from('agencies').select('id, name').order('name').then(({ data }) => {
      setAgencies((data as any[]) || []);
      if (pickAgency && data?.length === 1) setAgencyId(data[0].id);
    });
  }, [pickAgency]);

  const load = useCallback(async () => {
    setLoading(true);
    let q = supabase.from('agency_expenses').select('*').gte('expense_date', `${month}-01`).lte('expense_date', lastDay(month))
      .order('expense_date', { ascending: false }).order('created_at', { ascending: false }).limit(500);
    if (agencyId) q = q.eq('agency_id', agencyId);
    const { data, error } = await q;
    if (error) setMsg({ type: 'err', text: error.message + ' (did you run step19_expenses_profit.sql?)' });
    setRows((data as Exp[]) || []);
    setLoading(false);
  }, [month, agencyId]);
  useEffect(() => { load(); }, [load]);

  const shown = useMemo(() => rows.filter(r => tab === 'ALL' || r.status === tab), [rows, tab]);
  const totals = useMemo(() => {
    const t = { approved: 0, pending: 0, pendingCount: 0, EXPENSE: 0, SALARY: 0, WAGE: 0 };
    rows.forEach(r => {
      if (r.status === 'APPROVED') { t.approved += Number(r.amount); t[r.kind] += Number(r.amount); }
      if (r.status === 'PENDING') { t.pending += Number(r.amount); t.pendingCount++; }
    });
    return t;
  }, [rows]);
  const agencyName = (id: string) => agencies.find(a => a.id === id)?.name || '';

  const openNew = () => {
    setForm({ ...emptyForm, date: todayStr(), month: thisMonth() }); setPhoto(null); setShowCam(false); setPending(null); setMsg(null); setOpen(true);
  };
  const set = (k: keyof typeof emptyForm, v: any) => setForm(f => ({ ...f, [k]: v }));

  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setMsg(null);
    const amount = Number(form.amount);
    if (!(amount > 0)) return setMsg({ type: 'err', text: 'Enter an amount' });
    if (pickAgency && !agencyId) return setMsg({ type: 'err', text: 'Select an agency first (top of the page)' });
    if (form.kind === 'EXPENSE' && !form.category) return setMsg({ type: 'err', text: 'Select a category' });
    if (form.kind !== 'EXPENSE' && !form.payee.trim()) return setMsg({ type: 'err', text: 'Enter the employee name' });
    setSaving(true);
    try {
      let path: string | null = null;
      if (photo) {
        path = `${user?.id}/${crypto.randomUUID()}.jpg`;
        const { error: upErr } = await supabase.storage.from('expense-photos').upload(path, photo, { contentType: 'image/jpeg' });
        if (upErr) throw upErr;
      }
      const { error } = await supabase.rpc('add_expense', {
        p_agency: agencyId || null, p_date: form.date, p_kind: form.kind, p_category: form.kind === 'EXPENSE' ? form.category : null,
        p_payee: form.kind === 'EXPENSE' ? null : form.payee.trim(), p_period_month: form.kind === 'EXPENSE' ? null : form.month,
        p_description: form.description, p_ref: form.ref, p_amount: amount, p_image: path,
      });
      if (error) throw error;
      setOpen(false);
      setMsg({ type: 'ok', text: canApprove ? 'Saved and approved' : 'Saved. Waiting for the owner to approve.' });
      load();
    } catch (err: any) { setMsg({ type: 'err', text: err.message || 'Could not save' }); }
    finally { setSaving(false); }
  };

  const setStatus = async (r: Exp, status: 'APPROVED' | 'REJECTED') => {
    let note: string | null = null;
    if (status === 'REJECTED') { note = window.prompt('Reason for rejecting (optional):'); if (note === null) return; }
    const { error } = await supabase.rpc('set_expense_status', { p_id: r.id, p_status: status, p_note: note || null });
    if (error) return setMsg({ type: 'err', text: error.message });
    load();
  };
  const del = async (r: Exp) => {
    if (!window.confirm('Delete this entry?')) return;
    const { error } = await supabase.rpc('delete_expense', { p_id: r.id });
    if (error) return setMsg({ type: 'err', text: error.message });
    load();
  };
  const viewPhoto = async (path: string) => {
    const { data } = await supabase.storage.from('expense-photos').createSignedUrl(path, 600);
    if (data?.signedUrl) setViewUrl(data.signedUrl); else setMsg({ type: 'err', text: 'Could not open the photo' });
  };

  return (
    <div className="p-4 md:p-6 max-w-5xl mx-auto space-y-5">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="h-11 w-11 rounded-xl bg-slate-900 text-white flex items-center justify-center"><Wallet size={22} /></div>
          <div>
            <h1 className="text-2xl font-bold text-slate-900">Expenses</h1>
            <p className="text-sm text-slate-500">Expenses, salaries and wages</p>
          </div>
        </div>
        <button onClick={openNew} className="h-11 px-4 rounded-xl bg-slate-900 text-white font-semibold flex items-center gap-2"><Plus size={18} /> Add</button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {pickAgency && (
          <div>
            <label className={labelCls}>Agency</label>
            <select className={inputCls} value={agencyId} onChange={e => setAgencyId(e.target.value)}>
              <option value="">All agencies</option>
              {agencies.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </div>
        )}
        <div>
          <label className={labelCls}>Month</label>
          <input type="month" className={inputCls} value={month} onChange={e => setMonth(e.target.value || thisMonth())} />
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="card p-3"><div className="text-xs text-slate-500">Approved total</div><div className="text-lg font-bold">Rs. {money(totals.approved)}</div></div>
        <div className="card p-3"><div className="text-xs text-slate-500">Expenses</div><div className="text-lg font-bold">Rs. {money(totals.EXPENSE)}</div></div>
        <div className="card p-3"><div className="text-xs text-slate-500">Salary + Wages</div><div className="text-lg font-bold">Rs. {money(totals.SALARY + totals.WAGE)}</div></div>
        <div className="card p-3"><div className="text-xs text-amber-700">Pending ({totals.pendingCount})</div><div className="text-lg font-bold">Rs. {money(totals.pending)}</div></div>
      </div>

      {msg && (
        <div className={`flex items-start gap-2 rounded-xl px-4 py-3 text-sm ${msg.type === 'ok' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-red-50 text-red-700 border border-red-200'}`}>
          {msg.type === 'ok' ? <CheckCircle2 size={18} /> : <AlertCircle size={18} />} {msg.text}
        </div>
      )}

      <div className="flex gap-2 overflow-x-auto">
        {(['ALL', 'PENDING', 'APPROVED', 'REJECTED'] as const).map(k => (
          <button key={k} onClick={() => setTab(k)} className={`h-9 px-4 rounded-full text-sm font-semibold whitespace-nowrap ${tab === k ? 'bg-slate-900 text-white' : 'bg-white border border-slate-300 text-slate-700'}`}>{k === 'ALL' ? 'All' : k[0] + k.slice(1).toLowerCase()}</button>
        ))}
      </div>

      <div className="space-y-2">
        {loading ? <p className="text-slate-500">Loading…</p> : shown.length === 0 ? <p className="text-slate-500">Nothing here for this month.</p> : shown.map(r => (
          <div key={r.id} className="card p-3 flex flex-col gap-2">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`px-2 py-0.5 text-xs rounded-full font-semibold ${KIND_CLS[r.kind]}`}>{KIND_LABEL[r.kind]}</span>
                  <span className={`px-2 py-0.5 text-xs rounded-full font-semibold ${STATUS_CLS[r.status]}`}>{r.status[0] + r.status.slice(1).toLowerCase()}</span>
                  <span className="text-xs text-slate-500">{r.expense_date}</span>
                </div>
                <div className="mt-1 font-semibold text-slate-900 truncate">{r.kind === 'EXPENSE' ? r.category : `${r.payee} · ${r.period_month}`}</div>
                {r.description && <div className="text-sm text-slate-600">{r.description}</div>}
                <div className="text-xs text-slate-400">{[r.ref_no && `Ref ${r.ref_no}`, pickAgency && agencyName(r.agency_id), r.status_note && `Note: ${r.status_note}`].filter(Boolean).join(' · ')}</div>
              </div>
              <div className="text-right shrink-0 font-bold text-slate-900">Rs. {money(r.amount)}</div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {r.image_path && <button onClick={() => viewPhoto(r.image_path!)} className="h-9 px-3 rounded-lg border border-slate-300 text-sm font-semibold text-slate-700 flex items-center gap-1"><ImageIcon size={14} /> Receipt</button>}
              {canApprove && r.status !== 'APPROVED' && <button onClick={() => setStatus(r, 'APPROVED')} className="h-9 px-3 rounded-lg bg-emerald-600 text-white text-sm font-semibold flex items-center gap-1"><Check size={14} /> Approve</button>}
              {canApprove && r.status === 'PENDING' && <button onClick={() => setStatus(r, 'REJECTED')} className="h-9 px-3 rounded-lg border border-red-300 text-red-700 text-sm font-semibold flex items-center gap-1"><Ban size={14} /> Reject</button>}
              {(canApprove || r.status === 'PENDING') && <button onClick={() => del(r)} className="h-9 w-9 rounded-lg border border-slate-300 text-slate-500 flex items-center justify-center ml-auto" aria-label="Delete"><Trash2 size={14} /></button>}
            </div>
          </div>
        ))}
      </div>

      {viewUrl && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4" onClick={() => setViewUrl(null)}>
          <img src={viewUrl} alt="Receipt" className="max-h-full max-w-full rounded-lg" />
        </div>
      )}

      {open && (
        <div className="fixed inset-0 bg-black/40 flex items-end md:items-center justify-center md:p-4 z-50">
          <div className="bg-white rounded-t-2xl md:rounded-xl w-full max-w-md max-h-[95vh] overflow-y-auto">
            <div className="flex justify-between items-center p-4 border-b sticky top-0 bg-white z-10">
              <h2 className="font-bold text-lg">New entry</h2>
              <button onClick={() => setOpen(false)} aria-label="Close"><X size={20} /></button>
            </div>
            <form onSubmit={save} className="p-4 space-y-4">
              {pickAgency && (
                <div>
                  <label className={labelCls}>Agency *</label>
                  <select required className={inputCls} value={agencyId} onChange={e => setAgencyId(e.target.value)}>
                    <option value="">-- Select agency --</option>
                    {agencies.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
                  </select>
                </div>
              )}
              {canApprove && (
                <div className="grid grid-cols-3 gap-2">
                  {(['EXPENSE', 'SALARY', 'WAGE'] as Kind[]).map(k => (
                    <button type="button" key={k} onClick={() => set('kind', k)} className={`h-10 rounded-lg text-sm font-semibold ${form.kind === k ? 'bg-slate-900 text-white' : 'border border-slate-300 text-slate-700'}`}>{KIND_LABEL[k]}</button>
                  ))}
                </div>
              )}
              {form.kind === 'EXPENSE' ? (
                <>
                  <div><label className={labelCls}>Date</label><input type="date" className={inputCls} value={form.date} max={todayStr()} onChange={e => set('date', e.target.value)} /></div>
                  <div>
                    <label className={labelCls}>Category *</label>
                    <select className={inputCls} value={form.category} onChange={e => set('category', e.target.value)}>
                      <option value="">-- Select --</option>
                      {categories.map(c => <option key={c}>{c}</option>)}
                    </select>
                  </div>
                </>
              ) : (
                <>
                  <div><label className={labelCls}>Employee name *</label><input className={inputCls} value={form.payee} onChange={e => set('payee', e.target.value)} /></div>
                  <div className="grid grid-cols-2 gap-3">
                    <div><label className={labelCls}>For month</label><input type="month" className={inputCls} value={form.month} onChange={e => set('month', e.target.value)} /></div>
                    <div><label className={labelCls}>Paid on</label><input type="date" className={inputCls} value={form.date} max={todayStr()} onChange={e => set('date', e.target.value)} /></div>
                  </div>
                </>
              )}
              <div><label className={labelCls}>Description</label><input className={inputCls} value={form.description} onChange={e => set('description', e.target.value)} /></div>
              <div className="grid grid-cols-2 gap-3">
                <div><label className={labelCls}>Reference no.</label><input className={inputCls} value={form.ref} onChange={e => set('ref', e.target.value)} /></div>
                <div><label className={labelCls}>Amount (Rs.) *</label><input type="number" inputMode="decimal" min="0" step="0.01" className={inputCls} value={form.amount} onChange={e => set('amount', e.target.value)} /></div>
              </div>

              <div className="rounded-xl border border-slate-200 p-3 space-y-2">
                <div className="text-sm font-medium text-slate-800 flex items-center gap-2"><Camera size={16} /> Receipt photo (optional)</div>
                {photo && !showCam && (
                  <div className="flex items-center gap-3">
                    <img src={URL.createObjectURL(photo)} alt="" className="h-16 w-16 rounded-lg object-cover" />
                    <button type="button" onClick={() => setPhoto(null)} className="text-sm font-semibold text-red-600">Remove</button>
                  </div>
                )}
                {showCam ? (
                  <div className="space-y-2">
                    <SelfieCapture facing="environment" onCapture={setPending} />
                    <div className="flex gap-2">
                      <button type="button" disabled={!pending} onClick={() => { setPhoto(pending); setShowCam(false); setPending(null); }} className="flex-1 h-11 rounded-xl bg-emerald-600 text-white font-semibold disabled:opacity-40">Use this photo</button>
                      <button type="button" onClick={() => { setShowCam(false); setPending(null); }} className="h-11 px-4 rounded-xl border border-slate-300 font-semibold text-slate-700">Cancel</button>
                    </div>
                  </div>
                ) : (
                  <button type="button" onClick={() => setShowCam(true)} className="w-full h-11 rounded-xl bg-slate-900 text-white font-semibold flex items-center justify-center gap-2"><Camera size={18} /> {photo ? 'Retake photo' : 'Take photo'}</button>
                )}
              </div>

              {msg?.type === 'err' && <div className="flex items-start gap-2 rounded-xl px-4 py-3 text-sm bg-red-50 text-red-700 border border-red-200"><AlertCircle size={18} /> {msg.text}</div>}
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setOpen(false)} className="px-4 py-2 text-slate-600">Cancel</button>
                <button type="submit" disabled={saving} className="px-6 h-11 bg-slate-900 text-white rounded-xl font-semibold disabled:opacity-60">{saving ? 'Saving…' : 'Save'}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default ExpenseDashboard;
