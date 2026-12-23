import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Users as UsersIcon, Plus, Pencil, X, Search, AlertCircle, CheckCircle2 } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useAuthStore } from '../../lib/auth';
import { createAccount } from '../../lib/userAccounts';
import { displayLogin } from '../../lib/loginName';
import { getRoleLabel } from '../../lib/permissions';
import { UserRole } from '../../types/user';

interface Profile { id: string; full_name: string | null; email: string | null; phone: string | null; role: string; agency_id: string | null; company_id: string | null; status: string | null }
interface Agency { id: string; name: string; company_id: string | null }

const COMPANY_ROLES = [UserRole.AGENCY_OWNER, UserRole.AGENCY_CLERK, UserRole.SALES_REP, UserRole.CASH_COLLECTOR, UserRole.SALES_MANAGER, UserRole.SALES_ADMIN, UserRole.AREA_SALES_MANAGER, UserRole.REGIONAL_MANAGER, UserRole.ACCOUNTANT];
const NEEDS_AGENCY: string[] = [UserRole.AGENCY_OWNER, UserRole.AGENCY_CLERK, UserRole.SALES_REP, UserRole.CASH_COLLECTOR];

const inputCls = 'w-full h-11 px-3 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500 bg-white';
const labelCls = 'block text-sm font-medium text-slate-800 mb-1';

const UsersDashboard: React.FC = () => {
  const { user } = useAuthStore();
  const isSuper = user?.role === UserRole.SUPER_ADMIN;
  const [users, setUsers] = useState<Profile[]>([]);
  const [agencies, setAgencies] = useState<Agency[]>([]);
  const [companies, setCompanies] = useState<{ id: string; name: string }[]>([]);
  const [q, setQ] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [mode, setMode] = useState<'add' | 'edit' | null>(null);
  const [editId, setEditId] = useState<string | null>(null);
  const [f, setF] = useState({ company_id: '', role: UserRole.SALES_REP as string, agency_id: '', full_name: '', email: '', password: '', phone: '', status: 'ACTIVE', rep_type: 'BOOKING' });
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const [u, a, c] = await Promise.all([
      supabase.from('profiles').select('id, full_name, email, phone, role, agency_id, company_id, status, rep_type').order('created_at', { ascending: false }),
      supabase.from('agencies').select('id, name, company_id').order('name'),
      isSuper ? supabase.from('companies').select('id, name').order('name') : Promise.resolve({ data: [] as any[] }),
    ]);
    if (u.error) setMsg({ type: 'err', text: u.error.message });
    setUsers((u.data as Profile[]) || []); setAgencies((a.data as Agency[]) || []); setCompanies((c.data as any[]) || []);
    setLoading(false);
  }, [isSuper]);
  useEffect(() => { load(); }, [load]);

  const agencyName = (id: string | null) => agencies.find(a => a.id === id)?.name || '';
  const list = useMemo(() => users.filter(u =>
    (!roleFilter || u.role === roleFilter) && `${u.full_name || ''} ${u.email || ''} ${u.role}`.toLowerCase().includes(q.toLowerCase())), [users, q, roleFilter]);
  const roleOptions: string[] = isSuper ? [UserRole.ADMIN, ...COMPANY_ROLES] : COMPANY_ROLES;
  const companyForForm = isSuper ? f.company_id : (user?.companyId || '');
  const agencyOptions = agencies.filter(a => !companyForForm || a.company_id === companyForForm);

  const openAdd = () => { setMode('add'); setEditId(null); setMsg(null); setF({ rep_type: 'BOOKING',  company_id: '', role: UserRole.SALES_REP, agency_id: user?.agencyId || (agencies.length === 1 ? agencies[0].id : ''), full_name: '', email: '', password: '', phone: '', status: 'ACTIVE' }); };
  const openEdit = (u: Profile) => { setMode('edit'); setEditId(u.id); setMsg(null); setF({ rep_type: (u as any).rep_type || 'BOOKING', company_id: u.company_id || '', role: u.role, agency_id: u.agency_id || '', full_name: u.full_name || '', email: u.email || '', password: '', phone: u.phone || '', status: (u.status || 'ACTIVE').toUpperCase() }); };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!f.full_name.trim()) return setMsg({ type: 'err', text: 'Enter the name' });
    if (NEEDS_AGENCY.includes(f.role) && !f.agency_id) return setMsg({ type: 'err', text: 'Select the agency for this user' });
    if (mode === 'add' && isSuper && !f.company_id) return setMsg({ type: 'err', text: 'Select the company' });
    setBusy(true); setMsg(null);
    if (mode === 'add') {
      const err = await createAccount({ email: f.email, password: f.password, full_name: f.full_name.trim(), role: f.role, company_id: companyForForm || null, agency_id: NEEDS_AGENCY.includes(f.role) ? f.agency_id : null, phone: f.phone });
      setBusy(false);
      if (err) return setMsg({ type: 'err', text: err });
      setMode(null); setMsg({ type: 'ok', text: 'User created. Share the username and password with them.' }); load();
    } else if (editId) {
      const { error } = await supabase.from('profiles').update({ full_name: f.full_name.trim(), phone: f.phone || null, role: f.role, agency_id: NEEDS_AGENCY.includes(f.role) ? f.agency_id : null, status: f.status, rep_type: f.rep_type }).eq('id', editId);
      setBusy(false);
      if (error) return setMsg({ type: 'err', text: error.message });
      setMode(null); setMsg({ type: 'ok', text: 'User updated.' }); load();
    }
  };

  const editingSelf = editId === user?.id;
  const editingTarget = users.find(u => u.id === editId);
  const roleLocked = mode === 'edit' && (editingSelf || editingTarget?.role === UserRole.SUPER_ADMIN || (editingTarget?.role === UserRole.ADMIN && !isSuper));

  return (
    <div className="p-4 md:p-6 max-w-3xl mx-auto space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="h-11 w-11 rounded-xl bg-slate-900 text-white flex items-center justify-center"><UsersIcon size={22} /></div>
          <div><h1 className="text-2xl font-bold text-slate-900">Users ({users.length})</h1><p className="text-sm text-slate-500">Add reps and staff, and give each one an agency.</p></div>
        </div>
        <button onClick={openAdd} className="h-11 px-4 rounded-xl bg-indigo-600 text-white font-semibold flex items-center gap-1 text-sm shrink-0"><Plus size={16} /> Add user</button>
      </div>

      {msg && !mode && (
        <div className={`flex items-start gap-2 rounded-xl px-4 py-3 text-sm ${msg.type === 'ok' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-red-50 text-red-700 border border-red-200'}`}>
          {msg.type === 'ok' ? <CheckCircle2 size={18} /> : <AlertCircle size={18} />} {msg.text}
        </div>
      )}

      <div className="grid sm:grid-cols-2 gap-2">
        <div className="relative"><Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input className="w-full h-11 rounded-lg border border-slate-300 pl-10 pr-3 text-sm bg-white" placeholder="Search name, login, role" value={q} onChange={e => setQ(e.target.value)} /></div>
        <select className={inputCls} value={roleFilter} onChange={e => setRoleFilter(e.target.value)}>
          <option value="">All roles</option>{[UserRole.ADMIN, ...COMPANY_ROLES].map(r => <option key={r} value={r}>{getRoleLabel(r)}</option>)}
        </select>
      </div>

      {loading ? <p className="text-slate-500">Loading…</p> : list.length === 0 ? <div className="card p-8 text-center text-slate-500">No users.</div> : list.map(u => (
        <div key={u.id} className="card p-4 flex items-center gap-3">
          <div className="h-10 w-10 rounded-full bg-indigo-50 text-indigo-600 flex items-center justify-center font-bold shrink-0">{(u.full_name || '?')[0]?.toUpperCase()}</div>
          <div className="min-w-0 flex-1">
            <div className="font-semibold text-slate-900 truncate">{u.full_name || '—'} {(u.status || '').toUpperCase() === 'INACTIVE' && <span className="ml-1 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-red-100 text-red-700">Inactive</span>}</div>
            <div className="text-xs text-slate-500 truncate">{displayLogin(u.email)}{u.phone ? ` · ${u.phone}` : ''}</div>
            <div className="text-xs mt-1"><span className="px-2 py-0.5 rounded-full bg-blue-100 text-blue-700">{getRoleLabel(u.role as UserRole)}</span>
              {u.agency_id ? <span className="ml-2 text-slate-500">{agencyName(u.agency_id)}</span> : NEEDS_AGENCY.includes(u.role) ? <span className="ml-2 text-red-600 font-semibold">No agency!</span> : null}</div>
          </div>
          <button onClick={() => openEdit(u)} aria-label="Edit" className="h-10 w-10 rounded-lg border border-slate-300 text-slate-600 flex items-center justify-center"><Pencil size={15} /></button>
        </div>
      ))}

      {mode && (
        <div className="fixed inset-0 bg-black/40 flex items-end md:items-center justify-center md:p-4 z-50">
          <div className="bg-white rounded-t-2xl md:rounded-xl w-full max-w-md max-h-[95vh] overflow-y-auto">
            <div className="flex justify-between items-center p-4 border-b sticky top-0 bg-white"><h2 className="font-bold">{mode === 'add' ? 'Add user' : 'Edit user'}</h2><button onClick={() => setMode(null)}><X size={20} /></button></div>
            <form onSubmit={save} className="p-4 space-y-3">
              {mode === 'add' && isSuper && (
                <div><label className={labelCls}>Company *</label>
                  <select required className={inputCls} value={f.company_id} onChange={e => setF({ ...f, company_id: e.target.value, agency_id: '' })}>
                    <option value="">-- Select company --</option>{companies.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select></div>
              )}
              <div><label className={labelCls}>Role *</label>
                <select disabled={roleLocked} className={inputCls} value={f.role} onChange={e => setF({ ...f, role: e.target.value })}>
                  {(roleLocked ? [f.role] : roleOptions).map(r => <option key={r} value={r}>{getRoleLabel(r as UserRole)}</option>)}
                </select></div>
              {NEEDS_AGENCY.includes(f.role) && (
                <div><label className={labelCls}>Agency * <span className="text-slate-400 font-normal">(the agency this {getRoleLabel(f.role as UserRole).toLowerCase()} works for)</span></label>
                  <select required className={inputCls} value={f.agency_id} onChange={e => setF({ ...f, agency_id: e.target.value })}>
                    <option value="">-- Select agency --</option>{agencyOptions.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
                  </select>
                  {agencyOptions.length === 0 && <p className="text-xs text-amber-700 mt-1">No agencies yet. Create one in Agencies first.</p>}</div>
              )}
              {mode === 'edit' && f.role === UserRole.SALES_REP && (
                <div><label className={labelCls}>Rep type</label>
                  <select className={inputCls} value={f.rep_type} onChange={e => setF({ ...f, rep_type: e.target.value })}>
                    <option value="BOOKING">Booking rep (delivers later)</option><option value="ON_DELIVERY">On-delivery rep (bills from lorry)</option>
                  </select></div>
              )}
              <div><label className={labelCls}>Full name *</label><input required className={inputCls} value={f.full_name} onChange={e => setF({ ...f, full_name: e.target.value })} /></div>
              {mode === 'add' && (<>
                <div><label className={labelCls}>Username or email *</label><input required className={inputCls} autoCapitalize="none" value={f.email} onChange={e => setF({ ...f, email: e.target.value })} /></div>
                <div><label className={labelCls}>Password * (min 6)</label><input required type="text" minLength={6} className={inputCls} value={f.password} onChange={e => setF({ ...f, password: e.target.value })} /></div>
              </>)}
              <div><label className={labelCls}>Phone</label><input type="tel" inputMode="tel" className={inputCls} value={f.phone} onChange={e => setF({ ...f, phone: e.target.value })} /></div>
              {mode === 'edit' && !editingSelf && (
                <div><label className={labelCls}>Status</label>
                  <select className={inputCls} value={f.status} onChange={e => setF({ ...f, status: e.target.value })}>
                    <option value="ACTIVE">Active</option><option value="INACTIVE">Inactive (cannot log in)</option>
                  </select></div>
              )}
              {msg && <div className="rounded-xl px-3 py-2 text-sm bg-red-50 text-red-700 border border-red-200">{msg.text}</div>}
              <button disabled={busy} className="w-full h-12 rounded-xl bg-indigo-600 text-white font-bold disabled:opacity-60">{busy ? 'Saving…' : mode === 'add' ? 'Create user' : 'Save changes'}</button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default UsersDashboard;
