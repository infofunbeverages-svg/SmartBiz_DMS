import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { UserCog, Plus, Trash2, X, AlertCircle, CheckCircle2 } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { createAccount } from '../../lib/userAccounts';
import { displayLogin } from '../../lib/loginName';

interface Adm { id: string; full_name: string | null; email: string | null; phone: string | null; status: string | null; company_id: string | null; company_name: string | null }

const inputCls = 'w-full h-11 px-3 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500 bg-white';
const labelCls = 'block text-sm font-medium text-slate-800 mb-1';

const CompanyAdmins: React.FC = () => {
  const [params] = useSearchParams();
  const [admins, setAdmins] = useState<Adm[]>([]);
  const [companies, setCompanies] = useState<{ id: string; name: string }[]>([]);
  const [company, setCompany] = useState(params.get('company') || '');
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ company_id: '', full_name: '', email: '', password: '', phone: '' });
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const [a, c] = await Promise.all([supabase.rpc('list_company_admins'), supabase.from('companies').select('id, name').order('name')]);
    if (a.error) setMsg({ type: 'err', text: a.error.message + ' (did you run step30_super_admin_panel.sql?)' });
    setAdmins((a.data as Adm[]) || []);
    setCompanies((c.data as any[]) || []);
    setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);

  const shown = admins.filter(a => !company || a.company_id === company);

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.company_id) return setMsg({ type: 'err', text: 'Select the company' });
    if (!form.full_name.trim()) return setMsg({ type: 'err', text: 'Enter the admin\'s name' });
    setBusy(true); setMsg(null);
    const err = await createAccount({ email: form.email, password: form.password, full_name: form.full_name.trim(), role: 'ADMIN', company_id: form.company_id, agency_id: null, phone: form.phone });
    setBusy(false);
    if (err) return setMsg({ type: 'err', text: err });
    setOpen(false); setForm({ company_id: form.company_id, full_name: '', email: '', password: '', phone: '' });
    setMsg({ type: 'ok', text: 'Admin created. Share the username and password with them.' });
    load();
  };

  const remove = async (a: Adm) => {
    if (!window.confirm(`Delete admin "${a.full_name || displayLogin(a.email)}" of ${a.company_name || 'this company'}? They will no longer be able to log in.`)) return;
    setBusy(true); setMsg(null);
    const { data, error } = await supabase.rpc('delete_company_admin', { p_user: a.id });
    setBusy(false);
    if (error) return setMsg({ type: 'err', text: error.message });
    setMsg({ type: 'ok', text: data === 'DELETED' ? 'Admin deleted.' : 'This admin already has records, so the login was deactivated and banned instead of deleted.' });
    load();
  };

  return (
    <div className="p-4 md:p-6 max-w-3xl mx-auto space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="h-11 w-11 rounded-xl bg-slate-900 text-white flex items-center justify-center"><UserCog size={22} /></div>
          <div><h1 className="text-2xl font-bold text-slate-900">Company admins</h1><p className="text-sm text-slate-500">Each company is run by its Admin(s).</p></div>
        </div>
        <button onClick={() => { setOpen(true); setForm(f => ({ ...f, company_id: company || f.company_id })); }} className="h-11 px-4 rounded-xl bg-indigo-600 text-white font-semibold flex items-center gap-1 text-sm"><Plus size={16} /> Add admin</button>
      </div>

      {msg && (
        <div className={`flex items-start gap-2 rounded-xl px-4 py-3 text-sm ${msg.type === 'ok' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-red-50 text-red-700 border border-red-200'}`}>
          {msg.type === 'ok' ? <CheckCircle2 size={18} /> : <AlertCircle size={18} />} {msg.text}
        </div>
      )}

      <select value={company} onChange={e => setCompany(e.target.value)} className={inputCls}>
        <option value="">All companies</option>
        {companies.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
      </select>

      {loading ? <p className="text-slate-500">Loading…</p> : shown.length === 0 ? (
        <p className="text-slate-500 text-sm">No admins{company ? ' for this company' : ''} yet.</p>
      ) : shown.map(a => (
        <div key={a.id} className="card p-4 flex items-center gap-3">
          <div className="h-10 w-10 rounded-full bg-indigo-50 text-indigo-600 flex items-center justify-center font-bold shrink-0">{(a.full_name || '?')[0]?.toUpperCase()}</div>
          <div className="min-w-0 flex-1">
            <div className="font-semibold text-slate-900 truncate">{a.full_name || '—'}</div>
            <div className="text-xs text-slate-500 truncate">{a.company_name || 'No company'} · {displayLogin(a.email)}{a.phone ? ` · ${a.phone}` : ''}</div>
          </div>
          {a.status === 'INACTIVE' && <span className="px-2 py-0.5 text-xs rounded-full bg-red-100 text-red-700 font-semibold">Inactive</span>}
          <button disabled={busy} onClick={() => remove(a)} aria-label="Delete admin" className="h-10 w-10 rounded-lg border border-red-200 text-red-600 flex items-center justify-center disabled:opacity-60"><Trash2 size={16} /></button>
        </div>
      ))}

      {open && (
        <div className="fixed inset-0 bg-black/40 flex items-end md:items-center justify-center md:p-4 z-50">
          <div className="bg-white rounded-t-2xl md:rounded-xl w-full max-w-md max-h-[95vh] overflow-y-auto">
            <div className="flex justify-between items-center p-4 border-b sticky top-0 bg-white"><h2 className="font-bold">Add company admin</h2><button onClick={() => setOpen(false)}><X size={20} /></button></div>
            <form onSubmit={add} className="p-4 space-y-3">
              <div><label className={labelCls}>Company *</label>
                <select required className={inputCls} value={form.company_id} onChange={e => setForm({ ...form, company_id: e.target.value })}>
                  <option value="">-- Select company --</option>
                  {companies.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select></div>
              <div><label className={labelCls}>Full name *</label><input required className={inputCls} value={form.full_name} onChange={e => setForm({ ...form, full_name: e.target.value })} /></div>
              <div><label className={labelCls}>Username or email *</label><input required className={inputCls} value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} autoCapitalize="none" /></div>
              <div><label className={labelCls}>Password * (min 6)</label><input required type="text" minLength={6} className={inputCls} value={form.password} onChange={e => setForm({ ...form, password: e.target.value })} /></div>
              <div><label className={labelCls}>Phone</label><input type="tel" className={inputCls} value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })} /></div>
              <button disabled={busy} className="w-full h-12 rounded-xl bg-indigo-600 text-white font-bold disabled:opacity-60">{busy ? 'Creating…' : 'Create admin'}</button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default CompanyAdmins;
