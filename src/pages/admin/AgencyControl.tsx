import React, { useCallback, useEffect, useState } from 'react';
import { Store, Search, Ban, PlayCircle, X, AlertCircle, CheckCircle2 } from 'lucide-react';
import { supabase } from '../../lib/supabase';

interface Ag { id: string; name: string; code: string | null; area: string | null; company_id: string; company_name: string | null; is_blocked: boolean; blocked_reason: string | null; blocked_at: string | null; users: number }

const inputCls = 'w-full h-11 px-3 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500 bg-white';

/** Super Admin: block / unblock agencies (the agencies themselves are created and managed by each company's Admin). */
const AgencyControl: React.FC = () => {
  const [rows, setRows] = useState<Ag[]>([]);
  const [companies, setCompanies] = useState<{ id: string; name: string }[]>([]);
  const [company, setCompany] = useState('');
  const [q, setQ] = useState('');
  const [onlyBlocked, setOnlyBlocked] = useState(false);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [target, setTarget] = useState<Ag | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const [a, c] = await Promise.all([supabase.rpc('super_agencies', { p_company: company || null }), supabase.from('companies').select('id, name').order('name')]);
    if (a.error) setMsg({ type: 'err', text: a.error.message + ' (did you run step30_super_admin_panel.sql?)' });
    setRows((a.data as Ag[]) || []);
    setCompanies((c.data as any[]) || []);
    setLoading(false);
  }, [company]);
  useEffect(() => { load(); }, [load]);

  const shown = rows.filter(r => (!onlyBlocked || r.is_blocked) && (!q || `${r.name} ${r.code || ''} ${r.area || ''}`.toLowerCase().includes(q.toLowerCase())));

  const apply = async (a: Ag, blocked: boolean, why: string) => {
    setBusy(true); setMsg(null);
    const { error } = await supabase.rpc('set_agency_blocked', { p_agency: a.id, p_blocked: blocked, p_reason: why || null });
    setBusy(false);
    if (error) return setMsg({ type: 'err', text: error.message });
    setTarget(null); setReason('');
    setMsg({ type: 'ok', text: blocked ? `${a.name} blocked.` : `${a.name} unblocked.` });
    load();
  };

  return (
    <div className="p-4 md:p-6 max-w-3xl mx-auto space-y-4">
      <div className="flex items-center gap-3">
        <div className="h-11 w-11 rounded-xl bg-slate-900 text-white flex items-center justify-center"><Store size={22} /></div>
        <div><h1 className="text-2xl font-bold text-slate-900">Agencies</h1>
          <p className="text-sm text-slate-500">A blocked agency's owner, clerks and reps cannot create anything and see a blocked screen.</p></div>
      </div>

      {msg && (
        <div className={`flex items-start gap-2 rounded-xl px-4 py-3 text-sm ${msg.type === 'ok' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-red-50 text-red-700 border border-red-200'}`}>
          {msg.type === 'ok' ? <CheckCircle2 size={18} /> : <AlertCircle size={18} />} {msg.text}
        </div>
      )}

      <div className="grid sm:grid-cols-3 gap-2">
        <select value={company} onChange={e => setCompany(e.target.value)} className={inputCls}>
          <option value="">All companies</option>
          {companies.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <div className="relative sm:col-span-1">
          <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search agency" className="w-full h-11 rounded-lg border border-slate-300 pl-10 pr-3 text-sm bg-white" />
        </div>
        <button onClick={() => setOnlyBlocked(v => !v)} className={`h-11 rounded-lg border text-sm font-semibold ${onlyBlocked ? 'bg-red-50 border-red-300 text-red-700' : 'border-slate-300 text-slate-700 bg-white'}`}>Blocked only</button>
      </div>

      {loading ? <p className="text-slate-500">Loading…</p> : shown.length === 0 ? <p className="text-slate-500 text-sm">No agencies found.</p> : shown.map(a => (
        <div key={a.id} className="card p-4 space-y-2">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="font-bold text-slate-900 truncate">{a.name}</div>
              <div className="text-xs text-slate-500">{a.company_name || '—'}{a.code ? ` · ${a.code}` : ''}{a.area ? ` · ${a.area}` : ''} · {a.users} user{a.users === 1 ? '' : 's'}</div>
            </div>
            {a.is_blocked
              ? <span className="px-2.5 py-1 text-xs rounded-full font-semibold bg-red-100 text-red-700">Blocked</span>
              : <span className="px-2.5 py-1 text-xs rounded-full font-semibold bg-emerald-100 text-emerald-800">Active</span>}
          </div>
          {a.is_blocked && (a.blocked_reason || a.blocked_at) && (
            <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{a.blocked_reason || 'No reason given'}{a.blocked_at ? ` · ${new Date(a.blocked_at).toLocaleDateString()}` : ''}</div>
          )}
          {a.is_blocked
            ? <button disabled={busy} onClick={() => apply(a, false, '')} className="h-10 px-4 rounded-lg border border-emerald-300 text-emerald-700 text-sm font-semibold flex items-center gap-1 disabled:opacity-60"><PlayCircle size={15} /> Unblock agency</button>
            : <button onClick={() => { setTarget(a); setReason(''); }} className="h-10 px-4 rounded-lg border border-red-300 text-red-700 text-sm font-semibold flex items-center gap-1"><Ban size={15} /> Block agency</button>}
        </div>
      ))}

      {target && (
        <div className="fixed inset-0 bg-black/40 flex items-end md:items-center justify-center md:p-4 z-50">
          <div className="bg-white rounded-t-2xl md:rounded-xl w-full max-w-md">
            <div className="flex justify-between items-center p-4 border-b"><h2 className="font-bold">Block {target.name}</h2><button onClick={() => setTarget(null)}><X size={20} /></button></div>
            <div className="p-4 space-y-3">
              <p className="text-sm text-slate-600">All {target.users} user{target.users === 1 ? '' : 's'} of this agency will be blocked immediately.</p>
              <input className={inputCls} placeholder="Reason (e.g. payment overdue)" value={reason} onChange={e => setReason(e.target.value)} />
              <button disabled={busy} onClick={() => apply(target, true, reason)} className="w-full h-12 rounded-xl bg-red-600 text-white font-bold disabled:opacity-60">{busy ? 'Blocking…' : 'Block agency'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default AgencyControl;
