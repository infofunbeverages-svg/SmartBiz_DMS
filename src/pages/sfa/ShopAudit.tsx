import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Camera, X, Plus, Trash2, AlertCircle, ClipboardList } from 'lucide-react';
import SelfieCapture from '../../components/SelfieCapture';
import { supabase } from '../../lib/supabase';
import { useAuthStore } from '../../lib/auth';

type Kind = 'survey' | 'stock' | 'competitor' | 'merch' | 'images';
const MERCH_CHECKS = ['Our products are on the shelf', 'Planogram / shelf layout followed', 'POSM / posters displayed', 'Price tags visible', 'Cooler stocked and clean', 'Products at eye level'];
interface Q { id: string; question: string; answer_type: 'YESNO' | 'TEXT' | 'NUMBER' | 'CHOICE'; choices: string[] | null }
interface Prod { id: string; name: string }
interface Comp { competitor: string; product: string; price: string; qty: string }

const TITLE: Record<Kind, string> = { survey: 'Shop survey', stock: 'Stock taking', competitor: 'Competitor check', merch: 'Merchandising', images: 'Image upload' };
const DB_KIND: Record<Kind, string> = { survey: 'SURVEY', stock: 'STOCK_TAKE', competitor: 'COMPETITOR', merch: 'MERCHANDISING', images: 'IMAGES' };
const inputCls = 'w-full h-11 px-3 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500 bg-white';

const ShopAudit: React.FC = () => {
  const { kind } = useParams();
  const k = (kind as Kind) in TITLE ? (kind as Kind) : 'survey';
  const [params] = useSearchParams();
  const shopId = params.get('shop') || '';
  const navigate = useNavigate();
  const { user } = useAuthStore();

  const [shopName, setShopName] = useState('');
  const [questions, setQuestions] = useState<Q[]>([]);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [products, setProducts] = useState<Prod[]>([]);
  const [qty, setQty] = useState<Record<string, string>>({});
  const [racks, setRacks] = useState('');
  const [search, setSearch] = useState('');
  const [comps, setComps] = useState<Comp[]>([{ competitor: '', product: '', price: '', qty: '' }]);
  const [notes, setNotes] = useState('');
  const [checks, setChecks] = useState<Record<string, string>>({});
  const [photos, setPhotos] = useState<File[]>([]);
  const [showCam, setShowCam] = useState(false);
  const [pending, setPending] = useState<File | null>(null);
  const [camKey, setCamKey] = useState(0);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  const urls = useMemo(() => photos.map(f => URL.createObjectURL(f)), [photos]);
  useEffect(() => () => urls.forEach(u => URL.revokeObjectURL(u)), [urls]);

  useEffect(() => {
    if (shopId) supabase.from('shops').select('name').eq('id', shopId).maybeSingle().then(({ data }) => setShopName((data as any)?.name || ''));
    if (k === 'survey') supabase.from('survey_questions').select('id, question, answer_type, choices').eq('active', true).order('sort_order').then(({ data, error }) => {
      if (error) setErr(error.message + ' (did you run step24_audits_summary_warehouse.sql?)');
      setQuestions((data as Q[]) || []);
    });
    if (k === 'stock') supabase.from('products').select('id, name').order('name').limit(500).then(({ data }) => setProducts((data as Prod[]) || []));
  }, [k, shopId]);

  const closeCam = () => { setShowCam(false); setPending(null); setCamKey(x => x + 1); };

  const save = async () => {
    setErr('');
    let data: any = {};
    if (k === 'survey') {
      Object.entries(answers).forEach(([id, v]) => { if (String(v).trim() !== '') data[id] = v; });
      if (Object.keys(data).length === 0) return setErr('Answer at least one question');
    } else if (k === 'stock') {
      const items = products.filter(p => qty[p.id] !== undefined && qty[p.id] !== '').map(p => ({ product_id: p.id, name: p.name, qty: Number(qty[p.id]) || 0 }));
      if (items.length === 0) return setErr('Enter the stock quantity of at least one product');
      data = { items, racks: Number(racks) || 0 };
    } else if (k === 'merch') {
      if (Object.keys(checks).length === 0) return setErr('Answer at least one check');
      data = { checks };
    } else if (k === 'images') {
      if (photos.length === 0) return setErr('Take at least one photo');
    } else {
      const items = comps.filter(c => c.competitor.trim() || c.product.trim()).map(c => ({ competitor: c.competitor.trim(), product: c.product.trim(), price: Number(c.price) || 0, qty: Number(c.qty) || 0 }));
      if (items.length === 0) return setErr('Enter at least one competitor product');
      data = { items };
    }
    setSaving(true);
    try {
      const paths: string[] = [];
      for (const f of photos) {
        const path = `${user?.id}/${crypto.randomUUID()}.jpg`;
        const { error: upErr } = await supabase.storage.from('shop-photos').upload(path, f, { contentType: 'image/jpeg' });
        if (upErr) throw upErr;
        paths.push(path);
      }
      const { error } = await supabase.rpc('save_shop_audit', { p_shop: shopId, p_kind: DB_KIND[k], p_data: data, p_photos: paths, p_notes: notes || null });
      if (error) throw error;
      navigate(`/sfa/shop/${shopId}`);
    } catch (e: any) { setErr(e.message || 'Could not save'); }
    finally { setSaving(false); }
  };

  const shownProducts = products.filter(p => !search.trim() || p.name.toLowerCase().includes(search.trim().toLowerCase()));
  const setComp = (i: number, key: keyof Comp, v: string) => setComps(a => a.map((c, n) => (n === i ? { ...c, [key]: v } : c)));

  return (
    <div className="p-4 max-w-xl mx-auto space-y-4">
      <div>
        <button onClick={() => navigate(shopId ? `/sfa/shop/${shopId}` : '/sfa')} className="text-sm font-semibold text-sky-700 flex items-center gap-1"><ArrowLeft size={14} /> Back</button>
        <h1 className="text-xl font-bold text-slate-900 mt-1 flex items-center gap-2"><ClipboardList size={20} /> {TITLE[k]}</h1>
        <p className="text-sm text-slate-500">{shopName}</p>
      </div>

      {k === 'survey' && questions.map(q => (
        <div key={q.id} className="card p-3 space-y-2">
          <div className="text-sm font-medium text-slate-800">{q.question}</div>
          {q.answer_type === 'YESNO' && (
            <div className="grid grid-cols-2 gap-2">
              {['Yes', 'No'].map(v => <button key={v} onClick={() => setAnswers(a => ({ ...a, [q.id]: v }))} className={`h-11 rounded-lg font-semibold ${answers[q.id] === v ? 'bg-slate-900 text-white' : 'border border-slate-300 text-slate-700'}`}>{v}</button>)}
            </div>
          )}
          {q.answer_type === 'CHOICE' && (
            <select className={inputCls} value={answers[q.id] || ''} onChange={e => setAnswers(a => ({ ...a, [q.id]: e.target.value }))}>
              <option value="">-- Select --</option>{(q.choices || []).map(c => <option key={c}>{c}</option>)}
            </select>
          )}
          {q.answer_type === 'NUMBER' && <input type="number" inputMode="decimal" className={inputCls} value={answers[q.id] || ''} onChange={e => setAnswers(a => ({ ...a, [q.id]: e.target.value }))} />}
          {q.answer_type === 'TEXT' && <input className={inputCls} value={answers[q.id] || ''} onChange={e => setAnswers(a => ({ ...a, [q.id]: e.target.value }))} />}
        </div>
      ))}

      {k === 'stock' && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <label className="block"><span className="block text-sm font-medium mb-1">Racks / shelves for our products</span><input type="number" min="0" className={inputCls} value={racks} onChange={e => setRacks(e.target.value)} /></label>
            <label className="block"><span className="block text-sm font-medium mb-1">Search product</span><input className={inputCls} value={search} onChange={e => setSearch(e.target.value)} /></label>
          </div>
          <div className="card divide-y divide-slate-100">
            {shownProducts.map(p => (
              <div key={p.id} className="flex items-center justify-between gap-3 p-2">
                <span className="text-sm text-slate-800 min-w-0 truncate">{p.name}</span>
                <input type="number" inputMode="numeric" min="0" placeholder="Qty" className="w-24 h-10 px-2 border border-slate-300 rounded-lg text-right" value={qty[p.id] ?? ''} onChange={e => setQty(q => ({ ...q, [p.id]: e.target.value }))} />
              </div>
            ))}
            {shownProducts.length === 0 && <div className="p-3 text-sm text-slate-500">No products.</div>}
          </div>
        </div>
      )}

      {k === 'merch' && MERCH_CHECKS.map(c => (
        <div key={c} className="card p-3 space-y-2">
          <div className="text-sm font-medium text-slate-800">{c}</div>
          <div className="grid grid-cols-2 gap-2">
            {['Yes', 'No'].map(v => <button key={v} onClick={() => setChecks(a => ({ ...a, [c]: v }))} className={`h-11 rounded-lg font-semibold ${checks[c] === v ? (v === 'Yes' ? 'bg-emerald-600 text-white' : 'bg-red-600 text-white') : 'border border-slate-300 text-slate-700'}`}>{v}</button>)}
          </div>
        </div>
      ))}

      {k === 'competitor' && (
        <div className="space-y-3">
          {comps.map((c, i) => (
            <div key={i} className="card p-3 space-y-2">
              <div className="grid grid-cols-2 gap-2">
                <input className={inputCls} placeholder="Competitor / brand" value={c.competitor} onChange={e => setComp(i, 'competitor', e.target.value)} />
                <input className={inputCls} placeholder="Product" value={c.product} onChange={e => setComp(i, 'product', e.target.value)} />
                <input type="number" inputMode="decimal" className={inputCls} placeholder="Shelf price (Rs.)" value={c.price} onChange={e => setComp(i, 'price', e.target.value)} />
                <input type="number" inputMode="numeric" className={inputCls} placeholder="Units on shelf" value={c.qty} onChange={e => setComp(i, 'qty', e.target.value)} />
              </div>
              {comps.length > 1 && <button onClick={() => setComps(a => a.filter((_, n) => n !== i))} className="text-xs font-semibold text-red-600 flex items-center gap-1"><Trash2 size={12} /> Remove</button>}
            </div>
          ))}
          <button onClick={() => setComps(a => [...a, { competitor: '', product: '', price: '', qty: '' }])} className="text-sm font-semibold text-sky-700 flex items-center gap-1"><Plus size={14} /> Add another</button>
        </div>
      )}

      <label className="block"><span className="block text-sm font-medium mb-1">Notes</span><input className={inputCls} value={notes} onChange={e => setNotes(e.target.value)} /></label>

      <div className="rounded-xl border border-slate-200 p-3 space-y-3 bg-white">
        <div className="flex items-center justify-between"><span className="text-sm font-medium flex items-center gap-2"><Camera size={16} /> Photos</span><span className="text-xs text-slate-500">{photos.length}/{k === 'images' ? 6 : 3}</span></div>
        {photos.length > 0 && (
          <div className="grid grid-cols-4 gap-2">
            {photos.map((_f, i) => (
              <div key={i} className="relative aspect-square rounded-lg overflow-hidden bg-slate-100">
                <img src={urls[i]} alt="" className="h-full w-full object-cover" />
                <button onClick={() => setPhotos(a => a.filter((_, n) => n !== i))} className="absolute top-0.5 right-0.5 h-6 w-6 rounded-full bg-black/60 text-white flex items-center justify-center"><X size={12} /></button>
              </div>
            ))}
          </div>
        )}
        {showCam ? (
          <div className="space-y-2">
            <SelfieCapture key={camKey} facing="environment" onCapture={setPending} />
            <div className="flex gap-2">
              <button disabled={!pending} onClick={() => { if (pending) setPhotos(a => [...a, pending]); closeCam(); }} className="flex-1 h-11 rounded-xl bg-emerald-600 text-white font-semibold disabled:opacity-40">Use this photo</button>
              <button onClick={closeCam} className="h-11 px-4 rounded-xl border border-slate-300 font-semibold text-slate-700">Cancel</button>
            </div>
          </div>
        ) : photos.length < (k === 'images' ? 6 : 3) && (
          <button onClick={() => { setPending(null); setShowCam(true); }} className="w-full h-11 rounded-xl bg-slate-900 text-white font-semibold flex items-center justify-center gap-2"><Camera size={18} /> Take photo</button>
        )}
      </div>

      {err && <div className="flex items-start gap-2 rounded-xl px-4 py-3 text-sm bg-red-50 text-red-700 border border-red-200"><AlertCircle size={18} /> {err}</div>}
      <button onClick={save} disabled={saving || !shopId} className="w-full h-12 rounded-xl bg-emerald-600 text-white font-semibold disabled:opacity-60">{saving ? 'Saving…' : 'Save'}</button>
    </div>
  );
};

export default ShopAudit;
