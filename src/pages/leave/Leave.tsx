import React, { useCallback, useEffect, useState } from 'react';
import { CalendarOff, Plus, X, Check, Ban, AlertCircle, CheckCircle2 } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { withProfiles } from '../../lib/withProfiles';
import { useAuthStore } from '../../lib/auth';

interface L { id: string; user_id: string; leave_type: string; from_date: string; to_date: string; days: number; reason: string | null; status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED'; decision_note: string | null; profiles?: { full_name: string } | null }
const TYPES = [['CASUAL', 'Casual'], ['SICK', 'Sick'], ['ANNUAL', 'Annual'], ['NO_PAY', 'No pay'], ['OTHER', 'Other']] as const;
const STATUS_CLS = { PENDING: 'bg-amber-100 text-amber-800', APPROVED: 'bg-emerald-100 text-emerald-800', REJECTED: 'bg-red-100 text-red-700', CANCELLED: 'bg-slate-200 text-slate-600' };
const inputCls = 'w-full h-11 px-3 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500 bg-white';
const today = () => new Date().toISOString().slice(0, 10);

const Leave: React.FC = () => {
  const { user } = useAuthStore();
  const [rows, setRows] = useState<L[]>([]);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ type: 'CASUAL', from: today(), to: today(), reason: '' });
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase.from('leave_requests').select('*').order('created_at', { ascending: false }).limit(200);
    if (error) setMsg({ type: 'err', text: error.message + ' (did you run step23_targets_leave.sql?)' });
    setRows(await withProfiles(data as any[], 'user_id'));
    setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setMsg(null);
    const { error } = await supabase.rpc('request_leave', { p_type: f.type, p_from: f.from, p_to: f.to, p_reason: f.reason || null });
    setBusy(false);
    if (error) return setMsg({ type: 'err', text: error.message });
    setOpen(false); setMsg({ type: 'ok', text: 'Leave request sent.' }); load();
  };
  const decide = async (l: L, status: 'APPROVED' | 'REJECTED' | 'CANCELLED') => {
    let note: string | null = null;
    if (status === 'REJECTED') { note = window.prompt('Reason (optional):'); if (note === null) return; }
    const { error } = await supabase.rpc('decide_leave', { p_id: l.id, p_status: status, p_note: note || null });
    if (error) return setMsg({ type: 'err', text: error.message });
    load();
  };

  return (
    <div className="p-4 md:p-6 max-w-3xl mx-auto space-y-5">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="h-11 w-11 rounded-xl bg-slate-900 text-white flex items-center justify-center"><CalendarOff size={22} /></div>
          <div><h1 className="text-2xl font-bold text-slate-900">Leave</h1><p className="text-sm text-slate-500">Request and approve leave</p></div>
        </div>
        <button onClick={() => { setOpen(true); setMsg(null); setF({ type: 'CASUAL', from: today(), to: today(), reason: '' }); }} className="h-11 px-4 rounded-xl bg-slate-900 text-white font-semibold flex items-center gap-2"><Plus size={18} /> Request</button>
      </div>
      {msg && <div className={`flex items-start gap-2 rounded-xl px-4 py-3 text-sm ${msg.type === 'ok' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-red-50 text-red-700 border border-red-200'}`}>{msg.type === 'ok' ? <CheckCircle2 size={18} /> : <AlertCircle size={18} />} {msg.text}</div>}
      {loading ? <p className="text-slate-500">Loading…</p> : rows.length === 0 ? <p className="text-slate-500">No leave requests.</p> : rows.map(l => {
        const mine = l.user_id === user?.id;
        return (
          <div key={l.id} className="card p-3 space-y-2">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="font-semibold text-slate-900">{mine ? 'My leave' : l.profiles?.full_name || 'Staff'} · {TYPES.find(t => t[0] === l.leave_type)?.[1]}</div>
                <div className="text-sm text-slate-600">{l.from_date}{l.to_date !== l.from_date ? ` → ${l.to_date}` : ''} · {l.days} day{l.days === 1 ? '' : 's'}</div>
                {l.reason && <div className="text-sm text-slate-500">{l.reason}</div>}
                {l.decision_note && <div className="text-xs text-slate-400">Note: {l.decision_note}</div>}
              </div>
              <span className={`px-2 py-0.5 text-xs rounded-full font-semibold ${STATUS_CLS[l.status]}`}>{l.status[0] + l.status.slice(1).toLowerCase()}</span>
            </div>
            {l.status === 'PENDING' && (
              <div className="flex gap-2">
                {mine
                  ? <button onClick={() => decide(l, 'CANCELLED')} className="h-9 px-3 rounded-lg border border-slate-300 text-sm font-semibold text-slate-700">Cancel request</button>
                  : <>
                      <button onClick={() => decide(l, 'APPROVED')} className="h-9 px-3 rounded-lg bg-emerald-600 text-white text-sm font-semibold flex items-center gap-1"><Check size={14} /> Approve</button>
                      <button onClick={() => decide(l, 'REJECTED')} className="h-9 px-3 rounded-lg border border-red-300 text-red-700 text-sm font-semibold flex items-center gap-1"><Ban size={14} /> Reject</button>
                    </>}
              </div>
            )}
          </div>
        );
      })}
      {open && (
        <div className="fixed inset-0 bg-black/40 flex items-end md:items-center justify-center md:p-4 z-50">
          <div className="bg-white rounded-t-2xl md:rounded-xl w-full max-w-md">
            <div className="flex justify-between items-center p-4 border-b"><h2 className="font-bold">Request leave</h2><button onClick={() => setOpen(false)}><X size={20} /></button></div>
            <form onSubmit={submit} className="p-4 space-y-3">
              <label className="block"><span className="block text-sm font-medium mb-1">Type</span>
                <select className={inputCls} value={f.type} onChange={e => setF({ ...f, type: e.target.value })}>{TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
              <div className="grid grid-cols-2 gap-3">
                <label className="block"><span className="block text-sm font-medium mb-1">From</span><input type="date" className={inputCls} value={f.from} onChange={e => setF({ ...f, from: e.target.value, to: e.target.value > f.to ? e.target.value : f.to })} /></label>
                <label className="block"><span className="block text-sm font-medium mb-1">To</span><input type="date" className={inputCls} min={f.from} value={f.to} onChange={e => setF({ ...f, to: e.target.value })} /></label>
              </div>
              <label className="block"><span className="block text-sm font-medium mb-1">Reason</span><input className={inputCls} value={f.reason} onChange={e => setF({ ...f, reason: e.target.value })} /></label>
              <button disabled={busy} className="w-full h-12 rounded-xl bg-slate-900 text-white font-semibold disabled:opacity-60">{busy ? 'Sending…' : 'Send request'}</button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default Leave;
