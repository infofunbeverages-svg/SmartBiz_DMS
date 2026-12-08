import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Camera, X, AlertCircle, CheckCircle2 } from 'lucide-react';
import SelfieCapture from '../../components/SelfieCapture';
import { supabase } from '../../lib/supabase';
import { useAuthStore } from '../../lib/auth';
import { useLookups } from '../../lib/lookups';

interface Req { id: string; quantity: number; category: string; status: string; decision_note: string | null; created_at: string; products?: { name: string } | null; shops?: { name: string } | null }
const STATUS_CLS: Record<string, string> = { PENDING: 'bg-amber-100 text-amber-800', APPROVED: 'bg-emerald-100 text-emerald-800', REJECTED: 'bg-red-100 text-red-700', CANCELLED: 'bg-slate-200 text-slate-600' };
const inputCls = 'w-full h-11 px-3 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500 bg-white';

const ReturnRequest: React.FC = () => {
  const [params] = useSearchParams();
  const shopId = params.get('shop') || '';
  const navigate = useNavigate();
  const { user } = useAuthStore();
  const reasons = useLookups('COMPLAINT_REASON');
  const [shopName, setShopName] = useState('');
  const [products, setProducts] = useState<{ id: string; name: string }[]>([]);
  const [rows, setRows] = useState<Req[]>([]);
  const [f, setF] = useState({ product: '', qty: '', category: 'GOODS', batch: '', reason: '' });
  const [photos, setPhotos] = useState<File[]>([]);
  const [showCam, setShowCam] = useState(false);
  const [pending, setPending] = useState<File | null>(null);
  const [camKey, setCamKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const urls = useMemo(() => photos.map(p => URL.createObjectURL(p)), [photos]);
  useEffect(() => () => urls.forEach(u => URL.revokeObjectURL(u)), [urls]);

  const load = useCallback(async () => {
    const { data } = await supabase.from('return_requests').select('id, quantity, category, status, decision_note, created_at, products(name), shops(name)')
      .eq('shop_id', shopId).order('created_at', { ascending: false }).limit(20);
    setRows((data as any[]) || []);
  }, [shopId]);
  useEffect(() => {
    supabase.from('shops').select('name').eq('id', shopId).maybeSingle().then(({ data }) => setShopName((data as any)?.name || ''));
    supabase.from('products').select('id, name').order('name').limit(500).then(({ data }) => setProducts((data as any[]) || []));
    load();
  }, [shopId, load]);

  const closeCam = () => { setShowCam(false); setPending(null); setCamKey(k => k + 1); };
  const submit = async () => {
    setMsg(null);
    if (!f.product) return setMsg({ type: 'err', text: 'Select a product' });
    if (!(Number(f.qty) > 0)) return setMsg({ type: 'err', text: 'Enter the quantity' });
    setBusy(true);
    try {
      const paths: string[] = [];
      for (const p of photos) {
        const path = `${user?.id}/${crypto.randomUUID()}.jpg`;
        const { error: upErr } = await supabase.storage.from('shop-photos').upload(path, p, { contentType: 'image/jpeg' });
        if (upErr) throw upErr;
        paths.push(path);
      }
      const { error } = await supabase.rpc('request_return', { p_shop: shopId, p_product: f.product, p_qty: Number(f.qty), p_category: f.category, p_batch: f.batch || null, p_reason: f.reason || null, p_photos: paths });
      if (error) throw error;
      setF({ product: '', qty: '', category: 'GOODS', batch: '', reason: '' }); setPhotos([]);
      setMsg({ type: 'ok', text: 'Return request sent. The agency will review it.' }); load();
    } catch (e: any) { setMsg({ type: 'err', text: (e.message || 'Could not send') + (String(e.message).includes('request_return') ? ' (did you run step27_returns_assets.sql?)' : '') }); }
    finally { setBusy(false); }
  };

  return (
    <div className="p-4 max-w-xl mx-auto space-y-4">
      <button onClick={() => navigate(`/sfa/shop/${shopId}`)} className="text-sm font-semibold text-sky-700 flex items-center gap-1"><ArrowLeft size={14} /> Back</button>
      <div><h1 className="text-xl font-bold text-slate-900">Return request</h1><p className="text-sm text-slate-500">{shopName}</p></div>
      {msg && <div className={`flex items-start gap-2 rounded-xl px-4 py-3 text-sm ${msg.type === 'ok' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-red-50 text-red-700 border border-red-200'}`}>{msg.type === 'ok' ? <CheckCircle2 size={18} /> : <AlertCircle size={18} />} {msg.text}</div>}
      <div className="card p-4 space-y-3">
        <select className={inputCls} value={f.product} onChange={e => setF({ ...f, product: e.target.value })}><option value="">-- Product --</option>{products.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
        <div className="grid grid-cols-2 gap-3">
          <input type="number" inputMode="numeric" min="1" className={inputCls} placeholder="Qty" value={f.qty} onChange={e => setF({ ...f, qty: e.target.value })} />
          <input className={inputCls} placeholder="Batch number" value={f.batch} onChange={e => setF({ ...f, batch: e.target.value })} />
        </div>
        <div className="grid grid-cols-3 gap-2">
          {([['GOODS', 'Good stock'], ['SHORT_EXPIRY', 'Short expiry'], ['EXPIRED', 'Expired']] as const).map(([v, l]) => (
            <button key={v} onClick={() => setF({ ...f, category: v })} className={`h-10 rounded-lg text-xs font-semibold ${f.category === v ? 'bg-slate-900 text-white' : 'border border-slate-300 text-slate-700'}`}>{l}</button>
          ))}
        </div>
        <select className={inputCls} value={f.reason} onChange={e => setF({ ...f, reason: e.target.value })}><option value="">-- Reason --</option>{reasons.map(r => <option key={r}>{r}</option>)}</select>
        <div className="space-y-2">
          {photos.length > 0 && <div className="grid grid-cols-4 gap-2">{photos.map((_p, i) => <div key={i} className="relative aspect-square rounded-lg overflow-hidden bg-slate-100"><img src={urls[i]} alt="" className="h-full w-full object-cover" /><button onClick={() => setPhotos(a => a.filter((_, n) => n !== i))} className="absolute top-0.5 right-0.5 h-6 w-6 rounded-full bg-black/60 text-white flex items-center justify-center"><X size={12} /></button></div>)}</div>}
          {showCam ? (
            <div className="space-y-2">
              <SelfieCapture key={camKey} facing="environment" onCapture={setPending} />
              <div className="flex gap-2">
                <button disabled={!pending} onClick={() => { if (pending) setPhotos(a => [...a, pending]); closeCam(); }} className="flex-1 h-11 rounded-xl bg-emerald-600 text-white font-semibold disabled:opacity-40">Use this photo</button>
                <button onClick={closeCam} className="h-11 px-4 rounded-xl border border-slate-300 font-semibold text-slate-700">Cancel</button>
              </div>
            </div>
          ) : photos.length < 3 && <button onClick={() => { setPending(null); setShowCam(true); }} className="w-full h-11 rounded-xl border border-slate-300 font-semibold text-slate-700 flex items-center justify-center gap-2"><Camera size={18} /> Add photo (optional)</button>}
        </div>
        <button onClick={submit} disabled={busy} className="w-full h-12 rounded-xl bg-slate-900 text-white font-semibold disabled:opacity-60">{busy ? 'Sending…' : 'Send return request'}</button>
      </div>
      {rows.length > 0 && <div className="space-y-2"><div className="text-sm font-semibold text-slate-600">Earlier requests for this shop</div>
        {rows.map(r => <div key={r.id} className="card p-3 flex items-center justify-between gap-3"><div className="min-w-0"><div className="text-sm font-semibold truncate">{r.products?.name} × {Number(r.quantity)}</div><div className="text-xs text-slate-500">{r.category.replace('_', ' ').toLowerCase()} · {r.created_at.slice(0, 10)}{r.decision_note ? ` · ${r.decision_note}` : ''}</div></div><span className={`px-2 py-0.5 text-xs rounded-full font-semibold ${STATUS_CLS[r.status]}`}>{r.status[0] + r.status.slice(1).toLowerCase()}</span></div>)}</div>}
    </div>
  );
};

export default ReturnRequest;
