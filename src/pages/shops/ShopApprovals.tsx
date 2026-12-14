import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Store, MapPin, CheckCircle2, XCircle, AlertCircle, FileText, Phone } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useI18n } from '../../lib/i18n';

interface ShopRow {
  id: string; name: string; customer_code: string | null; agency_id: string | null; registered_by: string | null; created_at: string;
  owner_name: string | null; purchasing_person: string | null; nic_number: string | null; br_number: string | null;
  phone: string | null; mobile_numbers: string[] | null; land_numbers: string[] | null; address: string | null; address_line2: string | null;
  town: string | null; area: string | null; shop_type: string | null; credit_limit: number | null; credit_days: number | null;
  lat: number | null; lng: number | null; photo_paths: string[] | null; document_paths: string[] | null; activation_status: string; activation_note: string | null;
  special_notes: string | null;
}

interface ChangeReq {
  id: string; shop_id: string; kind: 'EDIT' | 'CLOSE' | 'ISSUE'; changes: Record<string, any>; reason: string | null; note: string | null;
  requested_by: string; created_at: string;
}
const FIELD_LABELS: Record<string, string> = {
  name: 'Shop name', owner_name: 'Owner', purchasing_person: 'Purchasing person', purchasing_person_phone: 'Purchasing phone', mobile_numbers: 'Mobile numbers',
  address: 'Address', address_line2: 'Address line 2', town: 'Town', area: 'Area', br_number: 'BR number', nic_number: 'NIC', route_id: 'Route',
  shop_type: 'Shop type', credit_limit: 'Credit limit', credit_days: 'Credit days', special_notes: 'Special notes',
};
const showVal = (v: any) => (Array.isArray(v) ? v.join(' · ') : v === null || v === undefined || v === '' ? '—' : String(v));

const ShopApprovals: React.FC = () => {
  const { t } = useI18n();
  const [tab, setTab] = useState<'PENDING' | 'REJECTED' | 'CHANGES'>('PENDING');
  const [reqs, setReqs] = useState<ChangeReq[]>([]);
  const [shopMap, setShopMap] = useState<Record<string, any>>({});
  const [chNote, setChNote] = useState<Record<string, string>>({});
  const [appr, setAppr] = useState<Record<string, { limit: string; days: string; notes: string }>>({});
  const [rows, setRows] = useState<ShopRow[]>([]);
  const [reps, setReps] = useState<Record<string, string>>({});
  const [agencies, setAgencies] = useState<Record<string, string>>({});
  const [photos, setPhotos] = useState<Record<string, string[]>>({});
  const [docs, setDocs] = useState<Record<string, string[]>>({});
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    if (tab === 'CHANGES') {
      const { data: rq, error: re } = await supabase.from('shop_change_requests').select('*').eq('status', 'PENDING').order('created_at', { ascending: false });
      if (re) { setMsg({ type: 'err', text: re.message + ' (did you run step33_shop_changes.sql?)' }); setReqs([]); setLoading(false); return; }
      const list = (rq as ChangeReq[]) || [];
      setReqs(list);
      const ids = [...new Set(list.map(r => r.shop_id))];
      const uids = [...new Set(list.map(r => r.requested_by))];
      const [sh, pr] = await Promise.all([
        ids.length ? supabase.from('shops').select('*').in('id', ids) : Promise.resolve({ data: [] as any[] }),
        uids.length ? supabase.from('profiles').select('id, full_name').in('id', uids) : Promise.resolve({ data: [] as any[] }),
      ]);
      setShopMap(Object.fromEntries(((sh.data as any[]) || []).map(x => [x.id, x])));
      setReps(Object.fromEntries(((pr.data as any[]) || []).map(x => [x.id, x.full_name])));
      setLoading(false);
      return;
    }
    const { data, error } = await supabase.from('shops').select('*').eq('activation_status', tab).order('created_at', { ascending: false });
    if (error) { setMsg({ type: 'err', text: error.message }); setRows([]); setLoading(false); return; }
    const list = (data as ShopRow[]) || [];
    setRows(list);
    const repIds = [...new Set(list.map(s => s.registered_by).filter(Boolean))] as string[];
    const agIds = [...new Set(list.map(s => s.agency_id).filter(Boolean))] as string[];
    const [pr, ag] = await Promise.all([
      repIds.length ? supabase.from('profiles').select('id, full_name').in('id', repIds) : Promise.resolve({ data: [] as any[] }),
      agIds.length ? supabase.from('agencies').select('id, name').in('id', agIds) : Promise.resolve({ data: [] as any[] }),
    ]);
    setReps(Object.fromEntries(((pr.data as any[]) || []).map(p => [p.id, p.full_name])));
    setAgencies(Object.fromEntries(((ag.data as any[]) || []).map(a => [a.id, a.name])));
    // signed links for the photos / documents the rep uploaded
    const ph: Record<string, string[]> = {}, dc: Record<string, string[]> = {};
    await Promise.all(list.map(async s => {
      const sign = async (paths: string[] | null) => {
        if (!paths?.length) return [];
        const { data: d } = await supabase.storage.from('shop-photos').createSignedUrls(paths.slice(0, 6), 3600);
        return (d || []).map(x => x.signedUrl).filter(Boolean) as string[];
      };
      ph[s.id] = await sign(s.photo_paths); dc[s.id] = await sign(s.document_paths);
    }));
    setPhotos(ph); setDocs(dc);
    setLoading(false);
  }, [tab]);
  useEffect(() => { load(); }, [load]);

  const decide = async (s: ShopRow, status: 'ACTIVE' | 'REJECTED', why?: string) => {
    setBusy(s.id); setMsg(null);
    const { error } = await supabase.rpc('set_shop_activation', { p_id: s.id, p_status: status, p_note: why || null });
    setBusy(null);
    if (error) return setMsg({ type: 'err', text: error.message });
    setRejecting(null); setNote('');
    setMsg({ type: 'ok', text: status === 'ACTIVE' ? `${s.name} approved. The rep can bill it now.` : `${s.name} rejected.` });
    window.dispatchEvent(new Event('sb-approvals-changed'));
    load();
  };

  const approveNew = async (s: ShopRow) => {
    const f = appr[s.id] || { limit: String(s.credit_limit ?? 0), days: String(s.credit_days ?? 0), notes: s.special_notes || '' };
    setBusy(s.id); setMsg(null);
    const { error } = await supabase.rpc('approve_shop', { p_id: s.id, p_credit_limit: Number(f.limit) || 0, p_credit_days: Math.round(Number(f.days) || 0), p_special_notes: f.notes, p_note: null });
    setBusy(null);
    if (error) return setMsg({ type: 'err', text: error.message + ' (did you run step33_shop_changes.sql?)' });
    setMsg({ type: 'ok', text: `${s.name} approved. The rep can bill it now.` });
    window.dispatchEvent(new Event('sb-approvals-changed'));
    load();
  };

  const decideChange = async (r: ChangeReq, approve: boolean) => {
    const n = (chNote[r.id] || '').trim();
    if (!approve && !n) return setMsg({ type: 'err', text: 'Write a reason for rejecting' });
    setBusy(r.id); setMsg(null);
    const { error } = await supabase.rpc('decide_shop_change', { p_id: r.id, p_approve: approve, p_note: n || null });
    setBusy(null);
    if (error) return setMsg({ type: 'err', text: error.message });
    setMsg({ type: 'ok', text: approve ? (r.kind === 'CLOSE' ? 'Shop closed (history kept).' : r.kind === 'EDIT' ? 'Changes applied.' : 'Marked as seen.') : 'Request rejected.' });
    window.dispatchEvent(new Event('sb-approvals-changed'));
    load();
  };

  const info = (label: string, v?: string | null) => v ? <div><span className="text-slate-400">{label}: </span><span className="text-slate-800">{v}</span></div> : null;

  return (
    <div className="p-4 md:p-6 max-w-3xl mx-auto space-y-4">
      <div className="flex items-center gap-3">
        <div className="h-11 w-11 rounded-xl bg-amber-500 text-white flex items-center justify-center"><Store size={22} /></div>
        <div><h1 className="text-2xl font-bold text-slate-900">{t('Shop approvals')}</h1>
          <p className="text-sm text-slate-500">{t('Shops registered by reps wait here. Reps can take orders, but cannot bill a shop until you approve it.')}</p></div>
      </div>

      <div className="flex bg-slate-100 rounded-full p-1">
        {([['PENDING', t('Waiting')], ['CHANGES', t('Changes')], ['REJECTED', t('Rejected')]] as const).map(([v, l]) => (
          <button key={v} onClick={() => setTab(v)} className={`flex-1 py-2 rounded-full text-sm font-semibold ${tab === v ? 'bg-amber-500 text-white shadow' : 'text-slate-500'}`}>{l}</button>
        ))}
      </div>

      {msg && (
        <div className={`flex items-start gap-2 rounded-xl px-4 py-3 text-sm ${msg.type === 'ok' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-red-50 text-red-700 border border-red-200'}`}>
          {msg.type === 'ok' ? <CheckCircle2 size={18} /> : <AlertCircle size={18} />} {msg.text}
        </div>
      )}

      {loading ? <p className="text-slate-500">Loading…</p> : tab === 'CHANGES' ? (
        reqs.length === 0 ? <div className="card p-8 text-center text-slate-500">No change requests are waiting.</div> : reqs.map(r => {
          const sh = shopMap[r.shop_id] || {};
          return (
            <div key={r.id} className="card p-4 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="font-bold text-slate-900 text-lg truncate">{sh.name || 'Shop'}</div>
                  <div className="text-xs text-slate-400">Requested by {reps[r.requested_by] || '—'} · {new Date(r.created_at).toLocaleString()}</div>
                </div>
                <span className={`px-2.5 py-1 text-xs rounded-full font-semibold ${r.kind === 'CLOSE' ? 'bg-red-100 text-red-700' : r.kind === 'EDIT' ? 'bg-sky-100 text-sky-800' : 'bg-amber-100 text-amber-800'}`}>
                  {r.kind === 'CLOSE' ? 'REMOVE SHOP' : r.kind === 'EDIT' ? 'EDIT DETAILS' : 'PROBLEM'}
                </span>
              </div>
              {r.kind === 'EDIT' && (
                <div className="text-sm space-y-1">
                  {Object.entries(r.changes).map(([k, v]) => (
                    <div key={k} className="flex flex-wrap gap-x-2"><span className="text-slate-400 w-36">{FIELD_LABELS[k] || k}</span>
                      <span className="text-slate-500 line-through">{showVal(sh[k])}</span><span className="font-semibold text-slate-900">→ {showVal(v)}</span></div>
                  ))}
                </div>
              )}
              {r.reason && <div className="text-sm"><span className="text-slate-400">Reason: </span><b>{r.reason}</b></div>}
              {r.note && <div className="text-sm text-slate-700 bg-slate-50 rounded-lg px-3 py-2">{r.note}</div>}
              {r.kind === 'CLOSE' && <div className="text-xs text-amber-700">Approving only CLOSES the shop. Bills, payments and history stay. Only the Super Admin can delete a shop permanently.</div>}
              <input className="w-full h-11 px-3 border border-slate-300 rounded-lg bg-white" placeholder="Note to the rep (required when rejecting)" value={chNote[r.id] || ''} onChange={e => setChNote(m => ({ ...m, [r.id]: e.target.value }))} />
              <div className="flex gap-2">
                <button disabled={busy === r.id} onClick={() => decideChange(r, true)} className="flex-1 h-12 rounded-xl bg-emerald-600 text-white font-bold flex items-center justify-center gap-2 disabled:opacity-60"><CheckCircle2 size={18} /> {r.kind === 'ISSUE' ? 'Mark as seen' : 'Approve'}</button>
                <button disabled={busy === r.id} onClick={() => decideChange(r, false)} className="h-12 px-4 rounded-xl border border-red-300 text-red-700 font-semibold flex items-center gap-1"><XCircle size={18} /> Reject</button>
              </div>
            </div>
          );
        })
      ) : rows.length === 0 ? (
        <div className="card p-8 text-center text-slate-500">{tab === 'PENDING' ? t('No shops are waiting for approval.') : t('No rejected shops.')}</div>
      ) : rows.map(s => {
        const mobiles = (s.mobile_numbers?.length ? s.mobile_numbers : s.phone ? [s.phone] : []);
        return (
          <div key={s.id} className="card p-4 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="font-bold text-slate-900 text-lg truncate">{s.name}</div>
                <div className="text-xs text-slate-500">{s.customer_code || ''}{s.shop_type ? ` · ${s.shop_type}` : ''}</div>
                <div className="text-xs text-slate-400 mt-0.5">{t('Registered by')} {s.registered_by ? (reps[s.registered_by] || '—') : '—'} · {agencies[s.agency_id || ''] || ''} · {new Date(s.created_at).toLocaleDateString()}</div>
              </div>
              <span className={`px-2.5 py-1 text-xs rounded-full font-semibold ${tab === 'PENDING' ? 'bg-amber-100 text-amber-800' : 'bg-red-100 text-red-700'}`}>{tab === 'PENDING' ? 'PENDING' : 'REJECTED'}</span>
            </div>

            {(photos[s.id]?.length || 0) > 0 && (
              <div className="flex gap-2 overflow-x-auto">
                {photos[s.id].map((u, i) => <a key={i} href={u} target="_blank" rel="noreferrer"><img src={u} alt="" className="h-24 w-24 rounded-xl object-cover border border-slate-200" /></a>)}
              </div>
            )}

            <div className="grid sm:grid-cols-2 gap-x-4 gap-y-1 text-sm">
              {info(t('Owner'), s.owner_name)}{info(t('Purchasing person'), s.purchasing_person)}
              {info('NIC', s.nic_number)}{info('BR', s.br_number)}
              {mobiles.length > 0 && <div className="flex items-center gap-1"><Phone size={13} className="text-slate-400" /> {mobiles.join(' · ')}</div>}
              {info(t('Land'), (s.land_numbers || []).join(' · '))}
              {info(t('Address'), [s.address, s.address_line2, s.town].filter(Boolean).join(', '))}
              {info(t('Area'), s.area)}
              {info(t('Credit'), (s.credit_limit || s.credit_days) ? `Rs. ${Number(s.credit_limit || 0).toLocaleString()} · ${s.credit_days || 0} ${t('days')}` : '')}
            </div>

            <div className="flex flex-wrap gap-3 text-sm">
              {s.lat != null && s.lng != null
                ? <a href={`https://www.google.com/maps?q=${s.lat},${s.lng}`} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-sky-700 font-semibold"><MapPin size={15} /> {t('View location')}</a>
                : <span className="flex items-center gap-1 text-amber-700"><MapPin size={15} /> {t('No GPS')}</span>}
              {(docs[s.id]?.length || 0) > 0 && docs[s.id].map((u, i) => (
                <a key={i} href={u} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-sky-700 font-semibold"><FileText size={15} /> {t('Document')} {i + 1}</a>
              ))}
              <Link to={`/shops?edit=${s.id}`} className="ml-auto text-slate-500 underline">{t('Edit details')}</Link>
            </div>

            {s.activation_note && tab === 'REJECTED' && <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{s.activation_note}</div>}

            {rejecting !== s.id && (
              <div className="grid grid-cols-2 gap-2 border border-slate-200 rounded-xl p-3 bg-slate-50">
                <label className="block text-xs text-slate-500">Credit limit (Rs.)
                  <input type="number" min={0} className="w-full h-10 px-3 border border-slate-300 rounded-lg bg-white text-sm text-slate-900 mt-1"
                    value={(appr[s.id] || { limit: String(s.credit_limit ?? 0) }).limit}
                    onChange={e => setAppr(m => ({ ...m, [s.id]: { ...(m[s.id] || { limit: String(s.credit_limit ?? 0), days: String(s.credit_days ?? 0), notes: s.special_notes || '' }), limit: e.target.value } }))} /></label>
                <label className="block text-xs text-slate-500">Credit days
                  <input type="number" min={0} className="w-full h-10 px-3 border border-slate-300 rounded-lg bg-white text-sm text-slate-900 mt-1"
                    value={(appr[s.id] || { days: String(s.credit_days ?? 0) }).days}
                    onChange={e => setAppr(m => ({ ...m, [s.id]: { ...(m[s.id] || { limit: String(s.credit_limit ?? 0), days: String(s.credit_days ?? 0), notes: s.special_notes || '' }), days: e.target.value } }))} /></label>
                <label className="block text-xs text-slate-500 col-span-2">Special notes (delivery time, closed days, non-purchase days…)
                  <textarea rows={2} className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white text-sm text-slate-900 mt-1"
                    value={(appr[s.id] || { notes: s.special_notes || '' }).notes}
                    onChange={e => setAppr(m => ({ ...m, [s.id]: { ...(m[s.id] || { limit: String(s.credit_limit ?? 0), days: String(s.credit_days ?? 0), notes: s.special_notes || '' }), notes: e.target.value } }))} /></label>
              </div>
            )}

            {rejecting === s.id ? (
              <div className="space-y-2">
                <input autoFocus className="w-full h-11 px-3 border border-slate-300 rounded-lg bg-white" placeholder={t('Reason for rejecting')} value={note} onChange={e => setNote(e.target.value)} />
                <div className="flex gap-2">
                  <button disabled={busy === s.id || !note.trim()} onClick={() => decide(s, 'REJECTED', note.trim())} className="flex-1 h-11 rounded-xl bg-red-600 text-white font-semibold disabled:opacity-50">{t('Confirm reject')}</button>
                  <button onClick={() => { setRejecting(null); setNote(''); }} className="h-11 px-4 rounded-xl border border-slate-300 text-slate-700">{t('Cancel')}</button>
                </div>
              </div>
            ) : (
              <div className="flex gap-2">
                <button disabled={busy === s.id} onClick={() => approveNew(s)} className="flex-1 h-12 rounded-xl bg-emerald-600 text-white font-bold flex items-center justify-center gap-2 disabled:opacity-60"><CheckCircle2 size={18} /> {tab === 'REJECTED' ? t('Approve anyway') : t('Approve')}</button>
                {tab === 'PENDING' && <button onClick={() => { setRejecting(s.id); setNote(''); }} className="h-12 px-4 rounded-xl border border-red-300 text-red-700 font-semibold flex items-center gap-1"><XCircle size={18} /> {t('Reject')}</button>}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};

export default ShopApprovals;
