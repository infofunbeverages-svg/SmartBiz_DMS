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
}

const ShopApprovals: React.FC = () => {
  const { t } = useI18n();
  const [tab, setTab] = useState<'PENDING' | 'REJECTED'>('PENDING');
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

  const info = (label: string, v?: string | null) => v ? <div><span className="text-slate-400">{label}: </span><span className="text-slate-800">{v}</span></div> : null;

  return (
    <div className="p-4 md:p-6 max-w-3xl mx-auto space-y-4">
      <div className="flex items-center gap-3">
        <div className="h-11 w-11 rounded-xl bg-amber-500 text-white flex items-center justify-center"><Store size={22} /></div>
        <div><h1 className="text-2xl font-bold text-slate-900">{t('Shop approvals')}</h1>
          <p className="text-sm text-slate-500">{t('Shops registered by reps wait here. Reps can take orders, but cannot bill a shop until you approve it.')}</p></div>
      </div>

      <div className="flex bg-slate-100 rounded-full p-1">
        {([['PENDING', t('Waiting')], ['REJECTED', t('Rejected')]] as const).map(([v, l]) => (
          <button key={v} onClick={() => setTab(v)} className={`flex-1 py-2 rounded-full text-sm font-semibold ${tab === v ? 'bg-amber-500 text-white shadow' : 'text-slate-500'}`}>{l}</button>
        ))}
      </div>

      {msg && (
        <div className={`flex items-start gap-2 rounded-xl px-4 py-3 text-sm ${msg.type === 'ok' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-red-50 text-red-700 border border-red-200'}`}>
          {msg.type === 'ok' ? <CheckCircle2 size={18} /> : <AlertCircle size={18} />} {msg.text}
        </div>
      )}

      {loading ? <p className="text-slate-500">Loading…</p> : rows.length === 0 ? (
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
                <button disabled={busy === s.id} onClick={() => decide(s, 'ACTIVE')} className="flex-1 h-12 rounded-xl bg-emerald-600 text-white font-bold flex items-center justify-center gap-2 disabled:opacity-60"><CheckCircle2 size={18} /> {tab === 'REJECTED' ? t('Approve anyway') : t('Approve')}</button>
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
