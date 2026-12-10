import React, { useCallback, useEffect, useState } from 'react';
import { Undo2, Check, Ban, AlertCircle, CheckCircle2, Image as ImageIcon } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { withProfiles } from '../../lib/withProfiles';

interface R { id: string; quantity: number; category: string; batch_no: string | null; reason: string | null; status: string; photo_paths: string[] | null; created_at: string; products?: { name: string } | null; shops?: { name: string } | null; profiles?: { full_name: string } | null }
const CAT: Record<string, string> = { GOODS: 'Good stock', SHORT_EXPIRY: 'Short expiry', EXPIRED: 'Expired' };

const ReturnRequests: React.FC = () => {
  const [rows, setRows] = useState<R[]>([]);
  const [tab, setTab] = useState<'PENDING' | 'APPROVED' | 'REJECTED'>('PENDING');
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [view, setView] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('return_requests').select('*, products(name), shops(name)').eq('status', tab).order('created_at', { ascending: false }).limit(100);
    if (error) setMsg({ type: 'err', text: error.message + ' (did you run step27_returns_assets.sql?)' });
    setRows(await withProfiles(data as any[], 'rep_id'));
  }, [tab]);
  useEffect(() => { load(); }, [load]);

  const decide = async (r: R, status: 'APPROVED' | 'REJECTED') => {
    let note: string | null = null;
    if (status === 'REJECTED') { note = window.prompt('Reason (the rep will see this):'); if (note === null) return; }
    else note = window.prompt('Note for the rep (optional, e.g. "collect on Friday"):') ?? null;
    const { error } = await supabase.rpc('decide_return_request', { p_id: r.id, p_status: status, p_note: note || null });
    if (error) return setMsg({ type: 'err', text: error.message });
    setMsg({ type: 'ok', text: status === 'APPROVED' ? 'Approved. Collect the goods, then record the return under Returns.' : 'Rejected.' }); load();
  };
  const photo = async (path: string) => {
    const { data } = await supabase.storage.from('shop-photos').createSignedUrl(path, 600);
    if (data?.signedUrl) setView(data.signedUrl);
  };

  return (
    <div className="p-4 md:p-6 max-w-2xl mx-auto space-y-4">
      <div className="flex items-center gap-3">
        <div className="h-11 w-11 rounded-xl bg-slate-900 text-white flex items-center justify-center"><Undo2 size={22} /></div>
        <div><h1 className="text-2xl font-bold text-slate-900">Return requests</h1><p className="text-sm text-slate-500">Requests raised by reps. Approve, collect the goods, then record the return.</p></div>
      </div>
      <div className="flex gap-2">{(['PENDING', 'APPROVED', 'REJECTED'] as const).map(k => <button key={k} onClick={() => setTab(k)} className={`h-9 px-4 rounded-full text-sm font-semibold ${tab === k ? 'bg-slate-900 text-white' : 'bg-white border border-slate-300 text-slate-700'}`}>{k[0] + k.slice(1).toLowerCase()}</button>)}</div>
      {msg && <div className={`flex items-start gap-2 rounded-xl px-4 py-3 text-sm ${msg.type === 'ok' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-red-50 text-red-700 border border-red-200'}`}>{msg.type === 'ok' ? <CheckCircle2 size={18} /> : <AlertCircle size={18} />} {msg.text}</div>}
      {rows.length === 0 ? <p className="text-slate-500">Nothing here.</p> : rows.map(r => (
        <div key={r.id} className="card p-4 space-y-2">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0"><div className="font-bold text-slate-900">{r.products?.name} × {Number(r.quantity)}</div>
              <div className="text-sm text-slate-600">{r.shops?.name} · {r.profiles?.full_name}</div>
              <div className="text-xs text-slate-500">{CAT[r.category]}{r.batch_no ? ` · batch ${r.batch_no}` : ''}{r.reason ? ` · ${r.reason}` : ''} · {r.created_at.slice(0, 10)}</div></div>
          </div>
          <div className="flex flex-wrap gap-2">
            {(r.photo_paths || []).map((p, i) => <button key={p} onClick={() => photo(p)} className="h-9 px-3 rounded-lg border border-slate-300 text-sm font-semibold text-slate-700 flex items-center gap-1"><ImageIcon size={14} /> Photo {i + 1}</button>)}
            {r.status === 'PENDING' && <>
              <button onClick={() => decide(r, 'APPROVED')} className="h-9 px-3 rounded-lg bg-emerald-600 text-white text-sm font-semibold flex items-center gap-1"><Check size={14} /> Approve</button>
              <button onClick={() => decide(r, 'REJECTED')} className="h-9 px-3 rounded-lg border border-red-300 text-red-700 text-sm font-semibold flex items-center gap-1"><Ban size={14} /> Reject</button>
            </>}
          </div>
        </div>
      ))}
      {view && <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4" onClick={() => setView(null)}><img src={view} alt="" className="max-h-full max-w-full rounded-lg" /></div>}
    </div>
  );
};

export default ReturnRequests;
