import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Route as RouteIcon, Check, Ban, AlertCircle, CheckCircle2 } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { withProfiles } from '../../lib/withProfiles';
import { useAuthStore } from '../../lib/auth';
import { UserRole } from '../../types/user';

interface Req { id: string; rep_id: string; kind: 'ADD' | 'CHANGE'; plan_date: string; route_id: string; reason: string | null; status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED'; decision_note: string | null; profiles?: { full_name: string } | null }
const STATUS_CLS = { PENDING: 'bg-amber-100 text-amber-800', APPROVED: 'bg-emerald-100 text-emerald-800', REJECTED: 'bg-red-100 text-red-700', CANCELLED: 'bg-slate-200 text-slate-600' };
const inputCls = 'w-full h-11 px-3 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500 bg-white';
const today = () => new Date().toISOString().slice(0, 10);

const RouteRequest: React.FC = () => {
  const { user } = useAuthStore();
  const [params] = useSearchParams();
  const isRep = user?.role === UserRole.SALES_REP;
  const [kind, setKind] = useState<'ADD' | 'CHANGE'>(params.get('kind') === 'ADD' ? 'ADD' : 'CHANGE');
  const [routes, setRoutes] = useState<{ id: string; name: string }[]>([]);
  const [rows, setRows] = useState<Req[]>([]);
  const [date, setDate] = useState(today());
  const [routeId, setRouteId] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const load = useCallback(async () => {
    const [r, q] = await Promise.all([
      supabase.from('routes').select('id, name').order('name'),
      supabase.from('route_date_requests').select('*').order('created_at', { ascending: false }).limit(100),
    ]);
    setRoutes((r.data as any[]) || []);
    if (q.error) setMsg({ type: 'err', text: q.error.message + ' (did you run step25_sfa_round1.sql?)' });
    setRows((await withProfiles(q.data as any[], 'rep_id')) as Req[]);
  }, []);
  useEffect(() => { load(); }, [load]);
  const routeName = (id: string) => routes.find(r => r.id === id)?.name || '—';

  const submit = async () => {
    setMsg(null);
    if (!routeId) return setMsg({ type: 'err', text: 'Select a route' });
    setBusy(true);
    const { error } = await supabase.rpc('request_route_date', { p_kind: kind, p_date: date, p_route: routeId, p_reason: reason || null });
    setBusy(false);
    if (error) return setMsg({ type: 'err', text: error.message });
    setReason(''); setMsg({ type: 'ok', text: 'Request sent. You can use the route once it is approved.' }); load();
  };
  const decide = async (r: Req, status: 'APPROVED' | 'REJECTED' | 'CANCELLED') => {
    let note: string | null = null;
    if (status === 'REJECTED') { note = window.prompt('Reason (optional):'); if (note === null) return; }
    const { error } = await supabase.rpc('decide_route_date', { p_id: r.id, p_status: status, p_note: note || null });
    if (error) return setMsg({ type: 'err', text: error.message });
    load();
  };

  return (
    <div className="p-4 md:p-6 max-w-xl mx-auto space-y-4">
      <div className="flex items-center gap-3">
        <div className="h-11 w-11 rounded-xl bg-slate-900 text-white flex items-center justify-center"><RouteIcon size={22} /></div>
        <div><h1 className="text-2xl font-bold text-slate-900">Route requests</h1><p className="text-sm text-slate-500">{isRep ? 'Ask to add or change the route for a day' : 'Approve route requests from your reps'}</p></div>
      </div>
      {msg && <div className={`flex items-start gap-2 rounded-xl px-4 py-3 text-sm ${msg.type === 'ok' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-red-50 text-red-700 border border-red-200'}`}>{msg.type === 'ok' ? <CheckCircle2 size={18} /> : <AlertCircle size={18} />} {msg.text}</div>}

      {isRep && (
        <div className="card p-4 space-y-3">
          <div className="grid grid-cols-2 gap-2">
            {(['CHANGE', 'ADD'] as const).map(k => <button key={k} onClick={() => setKind(k)} className={`h-10 rounded-lg text-sm font-semibold ${kind === k ? 'bg-slate-900 text-white' : 'border border-slate-300 text-slate-700'}`}>{k === 'CHANGE' ? 'Change plan route' : 'Add plan route'}</button>)}
          </div>
          <label className="block"><span className="block text-sm font-medium mb-1">Date</span><input type="date" min={today()} className={inputCls} value={date} onChange={e => setDate(e.target.value)} /></label>
          <label className="block"><span className="block text-sm font-medium mb-1">Route</span>
            <select className={inputCls} value={routeId} onChange={e => setRouteId(e.target.value)}><option value="">-- Select route --</option>{routes.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
          <label className="block"><span className="block text-sm font-medium mb-1">Reason</span><input className={inputCls} value={reason} onChange={e => setReason(e.target.value)} /></label>
          <button onClick={submit} disabled={busy} className="w-full h-12 rounded-xl bg-slate-900 text-white font-semibold disabled:opacity-60">{busy ? 'Sending…' : 'REQUEST'}</button>
        </div>
      )}

      {rows.length === 0 ? <p className="text-slate-500">No requests.</p> : rows.map(r => (
        <div key={r.id} className="card p-3 space-y-2">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="font-semibold text-slate-900">{!isRep && r.profiles?.full_name ? `${r.profiles.full_name} · ` : ''}{routeName(r.route_id)}</div>
              <div className="text-sm text-slate-600">{r.kind === 'ADD' ? 'Add' : 'Change'} · {r.plan_date}</div>
              {r.reason && <div className="text-sm text-slate-500">{r.reason}</div>}
              {r.decision_note && <div className="text-xs text-slate-400">Note: {r.decision_note}</div>}
            </div>
            <span className={`px-2 py-0.5 text-xs rounded-full font-semibold ${STATUS_CLS[r.status]}`}>{r.status[0] + r.status.slice(1).toLowerCase()}</span>
          </div>
          {r.status === 'PENDING' && (
            <div className="flex gap-2">
              {r.rep_id === user?.id
                ? <button onClick={() => decide(r, 'CANCELLED')} className="h-9 px-3 rounded-lg border border-slate-300 text-sm font-semibold text-slate-700">Cancel request</button>
                : <>
                    <button onClick={() => decide(r, 'APPROVED')} className="h-9 px-3 rounded-lg bg-emerald-600 text-white text-sm font-semibold flex items-center gap-1"><Check size={14} /> Approve</button>
                    <button onClick={() => decide(r, 'REJECTED')} className="h-9 px-3 rounded-lg border border-red-300 text-red-700 text-sm font-semibold flex items-center gap-1"><Ban size={14} /> Reject</button>
                  </>}
            </div>
          )}
        </div>
      ))}
    </div>
  );
};

export default RouteRequest;
