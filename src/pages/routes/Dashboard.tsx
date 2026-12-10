import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Map as MapIcon, Plus, Pencil, Trash2, X, AlertCircle, CheckCircle2, Search } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useAuthStore } from '../../lib/auth';

interface RouteRow { id: string; name: string | null; agency_id: string | null; sales_rep_id: string | null; day_of_week: string | null; is_active: boolean | null; notes: string | null }
interface Agency { id: string; name: string }
interface Rep { id: string; full_name: string | null; agency_id: string | null }

const DAYS = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY'];
const inputCls = 'w-full h-11 px-3 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500 bg-white';
const labelCls = 'block text-sm font-medium text-slate-800 mb-1';
const empty = { name: '', agency_id: '', sales_rep_id: '', day_of_week: '', is_active: true, notes: '' };

const RoutesDashboard: React.FC = () => {
  const { user } = useAuthStore();
  const [routes, setRoutes] = useState<RouteRow[]>([]);
  const [agencies, setAgencies] = useState<Agency[]>([]);
  const [reps, setReps] = useState<Rep[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [q, setQ] = useState('');
  const [agencyFilter, setAgencyFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [open, setOpen] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [f, setF] = useState({ ...empty });
  const [busy, setBusy] = useState(false);
  const lockedAgency = user?.role === 'AGENCY_OWNER' ? user.agencyId : undefined;

  const load = useCallback(async () => {
    setLoading(true);
    const [r, a, p, s] = await Promise.all([
      supabase.from('routes').select('*').order('name'),
      supabase.from('agencies').select('id, name').order('name'),
      supabase.from('profiles').select('id, full_name, agency_id').eq('role', 'SALES_REP').order('full_name'),
      supabase.from('shops').select('route_id').not('route_id', 'is', null).limit(20000),
    ]);
    if (r.error) setMsg({ type: 'err', text: r.error.message });
    setRoutes((r.data as RouteRow[]) || []);
    setAgencies((a.data as Agency[]) || []);
    setReps((p.data as Rep[]) || []);
    const c: Record<string, number> = {};
    ((s.data as any[]) || []).forEach(x => { c[x.route_id] = (c[x.route_id] || 0) + 1; });
    setCounts(c);
    setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);

  const agencyName = (id: string | null) => agencies.find(a => a.id === id)?.name || '';
  const repName = (id: string | null) => reps.find(p => p.id === id)?.full_name || '';
  const shown = useMemo(() => routes.filter(r =>
    (!agencyFilter || r.agency_id === agencyFilter) && (!q || `${r.name || ''} ${repName(r.sales_rep_id)} ${agencyName(r.agency_id)}`.toLowerCase().includes(q.toLowerCase()))
  // eslint-disable-next-line
  ), [routes, q, agencyFilter, reps, agencies]);
  const repsOfAgency = reps.filter(p => !f.agency_id || p.agency_id === f.agency_id);

  const openNew = () => {
    setEditId(null);
    setF({ ...empty, agency_id: lockedAgency || (agencies.length === 1 ? agencies[0].id : agencyFilter) });
    setMsg(null); setOpen(true);
  };
  const openEdit = (r: RouteRow) => {
    setEditId(r.id);
    setF({ name: r.name || '', agency_id: r.agency_id || '', sales_rep_id: r.sales_rep_id || '', day_of_week: (r.day_of_week || '').toUpperCase(), is_active: r.is_active !== false, notes: r.notes || '' });
    setMsg(null); setOpen(true);
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!f.name.trim()) return setMsg({ type: 'err', text: 'Enter the route name' });
    if (!f.agency_id) return setMsg({ type: 'err', text: 'Select the agency this route belongs to' });
    setBusy(true); setMsg(null);
    const row = { name: f.name.trim(), agency_id: f.agency_id, sales_rep_id: f.sales_rep_id || null, day_of_week: f.day_of_week || null, is_active: f.is_active, notes: f.notes.trim() || null };
    const { error } = editId ? await supabase.from('routes').update(row).eq('id', editId) : await supabase.from('routes').insert(row);
    setBusy(false);
    if (error) return setMsg({ type: 'err', text: error.message + ' (did you run step31_grn_loads_routes.sql?)' });
    setOpen(false); setMsg({ type: 'ok', text: editId ? 'Route updated.' : 'Route added.' }); load();
  };

  const remove = async (r: RouteRow) => {
    const n = counts[r.id] || 0;
    if (!window.confirm(`Delete route "${r.name}"?${n ? ` ${n} shop${n === 1 ? '' : 's'} on it will become unassigned.` : ''}`)) return;
    if (n) await supabase.from('shops').update({ route_id: null }).eq('route_id', r.id);
    const { error } = await supabase.from('routes').delete().eq('id', r.id);
    if (error) return setMsg({ type: 'err', text: `${error.message}. If route plans use this route, mark it inactive instead of deleting.` });
    setMsg({ type: 'ok', text: 'Route deleted.' }); load();
  };

  return (
    <div className="p-4 md:p-6 max-w-3xl mx-auto space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="h-11 w-11 rounded-xl bg-indigo-600 text-white flex items-center justify-center"><MapIcon size={22} /></div>
          <div><h1 className="text-2xl font-bold text-slate-900">Routes ({routes.length})</h1><p className="text-sm text-slate-500">Create routes for an agency and give each one a rep. Shops are put on a route in the shop form.</p></div>
        </div>
        <button onClick={openNew} className="h-11 px-4 rounded-xl bg-indigo-600 text-white font-semibold flex items-center gap-1 text-sm shrink-0"><Plus size={16} /> Add route</button>
      </div>

      {msg && !open && (
        <div className={`flex items-start gap-2 rounded-xl px-4 py-3 text-sm ${msg.type === 'ok' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-red-50 text-red-700 border border-red-200'}`}>
          {msg.type === 'ok' ? <CheckCircle2 size={18} /> : <AlertCircle size={18} />} {msg.text}
        </div>
      )}

      <div className="grid sm:grid-cols-2 gap-2">
        <select className={inputCls} value={agencyFilter} onChange={e => setAgencyFilter(e.target.value)}>
          <option value="">All agencies</option>{agencies.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
        <div className="relative"><Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input className="w-full h-11 rounded-lg border border-slate-300 pl-10 pr-3 text-sm bg-white" placeholder="Search route, rep, agency" value={q} onChange={e => setQ(e.target.value)} /></div>
      </div>

      {loading ? <p className="text-slate-500">Loading…</p> : shown.length === 0 ? (
        <div className="card p-8 text-center text-slate-500">No routes yet. Tap “Add route”.</div>
      ) : shown.map(r => (
        <div key={r.id} className="card p-4 flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <div className="font-bold text-slate-900 truncate">{r.name || r.id}{r.is_active === false && <span className="ml-2 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-200 text-slate-600">Inactive</span>}</div>
            <div className="text-xs text-slate-500 truncate">{agencyName(r.agency_id) || 'No agency'}{r.sales_rep_id ? ` · Rep: ${repName(r.sales_rep_id) || '—'}` : ' · No rep'}{r.day_of_week ? ` · ${r.day_of_week}` : ''}</div>
            <div className="text-xs text-slate-400">{counts[r.id] || 0} shop{(counts[r.id] || 0) === 1 ? '' : 's'}</div>
          </div>
          <button onClick={() => openEdit(r)} aria-label="Edit" className="h-10 w-10 rounded-lg border border-slate-300 text-slate-600 flex items-center justify-center"><Pencil size={15} /></button>
          <button onClick={() => remove(r)} aria-label="Delete" className="h-10 w-10 rounded-lg border border-red-200 text-red-600 flex items-center justify-center"><Trash2 size={15} /></button>
        </div>
      ))}

      {open && (
        <div className="fixed inset-0 bg-black/40 flex items-end md:items-center justify-center md:p-4 z-50">
          <div className="bg-white rounded-t-2xl md:rounded-xl w-full max-w-md max-h-[95vh] overflow-y-auto">
            <div className="flex justify-between items-center p-4 border-b sticky top-0 bg-white"><h2 className="font-bold">{editId ? 'Edit route' : 'Add route'}</h2><button onClick={() => setOpen(false)}><X size={20} /></button></div>
            <form onSubmit={save} className="p-4 space-y-3">
              <div><label className={labelCls}>Route name *</label><input required className={inputCls} value={f.name} onChange={e => setF({ ...f, name: e.target.value })} /></div>
              <div><label className={labelCls}>Agency *</label>
                <select required disabled={!!lockedAgency} className={inputCls} value={f.agency_id} onChange={e => setF({ ...f, agency_id: e.target.value, sales_rep_id: '' })}>
                  <option value="">-- Select agency --</option>{agencies.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
                </select></div>
              <div><label className={labelCls}>Sales rep</label>
                <select className={inputCls} value={f.sales_rep_id} onChange={e => setF({ ...f, sales_rep_id: e.target.value })}>
                  <option value="">-- No rep yet --</option>{repsOfAgency.map(p => <option key={p.id} value={p.id}>{p.full_name || p.id}</option>)}
                </select>
                {f.agency_id && repsOfAgency.length === 0 && <p className="text-xs text-amber-700 mt-1">This agency has no reps yet. Add one in Users.</p>}</div>
              <div><label className={labelCls}>Visit day (optional)</label>
                <select className={inputCls} value={f.day_of_week} onChange={e => setF({ ...f, day_of_week: e.target.value })}>
                  <option value="">-- Any day --</option>{DAYS.map(d => <option key={d} value={d}>{d[0] + d.slice(1).toLowerCase()}</option>)}
                </select></div>
              <div><label className={labelCls}>Notes</label><input className={inputCls} value={f.notes} onChange={e => setF({ ...f, notes: e.target.value })} /></div>
              <label className="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" checked={f.is_active} onChange={e => setF({ ...f, is_active: e.target.checked })} /> Active</label>
              {msg && <div className="rounded-xl px-3 py-2 text-sm bg-red-50 text-red-700 border border-red-200">{msg.text}</div>}
              <button disabled={busy} className="w-full h-12 rounded-xl bg-indigo-600 text-white font-bold disabled:opacity-60">{busy ? 'Saving…' : 'Save route'}</button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default RoutesDashboard;
