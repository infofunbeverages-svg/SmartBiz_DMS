import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, Camera, Video, ArrowLeft, X, AlertCircle, CheckCircle2, Image as ImageIcon } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useAuthStore } from '../../lib/auth';
import { UserRole } from '../../types/user';
import { useLookups } from '../../lib/lookups';
import ShopPicker, { PickerShop } from '../../components/ShopPicker';

interface Product { id: string; name: string; code: string | null }
interface Complaint {
  id: string; complaint_no: string; shop_id: string | null; product_id: string | null; quantity: number | null; batch_no: string | null;
  complaint_type: string | null; reason: string | null; recommended_action: string | null; description: string | null;
  complaint_date: string; status: string; resolution_note: string | null; sales_rep_id: string; created_at: string;
}
interface Media { id: string; kind: string; path: string }

const MANAGERS: string[] = [UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.SALES_MANAGER, UserRole.AREA_SALES_MANAGER, UserRole.REGIONAL_MANAGER, UserRole.AGENCY_OWNER];
const STATUSES = ['OPEN', 'IN_REVIEW', 'RESOLVED', 'REJECTED'];
const CHIP: Record<string, string> = { OPEN: 'bg-amber-50 text-amber-700', IN_REVIEW: 'bg-sky-50 text-blue-700', RESOLVED: 'bg-emerald-50 text-emerald-700', REJECTED: 'bg-red-50 text-red-700' };
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const monthStart = () => today().slice(0, 8) + '01';
const MAX_IMAGES = 6;

const shrink = (file: File, max = 1280): Promise<Blob> => new Promise(res => {
  const img = new Image(); const url = URL.createObjectURL(file);
  img.onload = () => {
    const s = Math.min(1, max / Math.max(img.width, img.height));
    const c = document.createElement('canvas'); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    c.toBlob(b => { URL.revokeObjectURL(url); res(b || file); }, 'image/jpeg', 0.8);
  };
  img.onerror = () => res(file); img.src = url;
});

const Complaints: React.FC = () => {
  const { user } = useAuthStore();
  const isManager = !!user && MANAGERS.includes(user.role);
  const types = useLookups('COMPLAINT_TYPE');
  const reasons = useLookups('COMPLAINT_REASON');
  const actions = useLookups('RECOMMENDED_ACTION');

  const [tab, setTab] = useState<'LIST' | 'NEW'>(new URLSearchParams(window.location.search).get('shop') ? 'NEW' : 'LIST');
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [shopNames, setShopNames] = useState<Record<string, string>>({});
  const [rows, setRows] = useState<Complaint[]>([]);
  const [from, setFrom] = useState(monthStart());
  const [to, setTo] = useState(today());
  const [fType, setFType] = useState('');
  const [fReason, setFReason] = useState('');
  const [fStatus, setFStatus] = useState('');
  const [detail, setDetail] = useState<Complaint | null>(null);
  const [media, setMedia] = useState<{ kind: string; url: string }[]>([]);
  const [newStatus, setNewStatus] = useState('');
  const [note, setNote] = useState('');
  const [resAction, setResAction] = useState('');
  const [openReturns, setOpenReturns] = useState(0);
  const [coNote, setCoNote] = useState('');
  const isCompany = !!user && ['ADMIN', 'SUPER_ADMIN'].includes(String(user.role));

  // form
  const [shop, setShop] = useState<PickerShop | null>(null);
  const [date, setDate] = useState(today());
  const [type, setType] = useState('');
  const [productId, setProductId] = useState('');
  const [qty, setQty] = useState('');
  const [batch, setBatch] = useState('');
  const [action, setAction] = useState('');
  const [reason, setReason] = useState('');
  const [desc, setDesc] = useState('');
  const [images, setImages] = useState<(File | null)[]>(Array(MAX_IMAGES).fill(null));
  const [video, setVideo] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!user) return;
    let q = supabase.from('complaints').select('*').gte('complaint_date', from).lte('complaint_date', to).order('created_at', { ascending: false }).limit(300);
    if (!isManager) q = q.eq('sales_rep_id', user.id);
    if (fType) q = q.eq('complaint_type', fType);
    if (fReason) q = q.eq('reason', fReason);
    if (fStatus) q = q.eq('status', fStatus);
    const [c, p] = await Promise.all([q, supabase.from('products').select('id, name, code').order('name')]);
    if (c.error) setMsg({ type: 'err', text: c.error.message });
    const list = (c.data as Complaint[]) || [];
    setRows(list); setProducts((p.data as Product[]) || []);
    const ids = [...new Set(list.map(x => x.shop_id).filter(Boolean))] as string[];
    if (ids.length) {
      const { data } = await supabase.from('shops').select('id, name').in('id', ids);
      setShopNames(Object.fromEntries((data || []).map((s: any) => [s.id, s.name])));
    }
  }, [user, isManager, from, to, fType, fReason, fStatus]);
  useEffect(() => { load(); }, [load]);

  const productName = (id: string | null) => products.find(p => p.id === id)?.name || '—';
  const resetForm = () => { setShop(null); setDate(today()); setType(''); setProductId(''); setQty(''); setBatch(''); setAction(''); setReason(''); setDesc(''); setImages(Array(MAX_IMAGES).fill(null)); setVideo(null); };

  const openDetail = async (c: Complaint) => {
    setDetail(c); setNewStatus(c.status); setNote(c.resolution_note || ''); setResAction((c as any).resolution_action || ''); setCoNote(''); setMedia([]);
    const { data } = await supabase.from('complaint_media').select('*').eq('complaint_id', c.id);
    const list = (data as Media[]) || [];
    if (!list.length) return;
    const { data: signed } = await supabase.storage.from('complaint-media').createSignedUrls(list.map(m => m.path), 3600);
    setMedia(list.map((m, i) => ({ kind: m.kind, url: signed?.[i]?.signedUrl || '' })).filter(m => m.url));
  };

  const submit = async () => {
    setMsg(null);
    if (!user) return;
    const files = images.filter((f): f is File => !!f);
    if (!shop) return setMsg({ type: 'err', text: 'Select a customer (shop)' });
    if (!productId) return setMsg({ type: 'err', text: 'Select the product' });
    if (!Number(qty) || Number(qty) <= 0) return setMsg({ type: 'err', text: 'Enter the quantity' });
    if (!batch.trim()) return setMsg({ type: 'err', text: 'Enter the batch number' });
    if (!reason) return setMsg({ type: 'err', text: 'Select the complaint reason' });
    if (!action) return setMsg({ type: 'err', text: 'Select the recommended action' });
    if (!files.length) return setMsg({ type: 'err', text: 'Attach at least 1 image' });
    if (video && video.size > 50 * 1024 * 1024) return setMsg({ type: 'err', text: 'Video must be under 50 MB' });

    setBusy(true);
    const { data: c, error } = await supabase.from('complaints').insert({
      company_id: shop.company_id || user.companyId, agency_id: shop.agency_id || user.agencyId || null, sales_rep_id: user.id,
      shop_id: shop.id, product_id: productId, quantity: Number(qty), batch_no: batch.trim(), complaint_type: type || null,
      reason, recommended_action: action, description: desc.trim() || null, complaint_date: date,
    }).select('id').single();
    if (error || !c) { setBusy(false); return setMsg({ type: 'err', text: error?.message || 'Could not save' }); }

    let failed = 0;
    const upload = async (blob: Blob | File, name: string, kind: 'IMAGE' | 'VIDEO', ct: string) => {
      const path = `${user.id}/${c.id}/${name}`;
      const up = await supabase.storage.from('complaint-media').upload(path, blob, { contentType: ct });
      if (up.error) { failed++; return; }
      const ins = await supabase.from('complaint_media').insert({ complaint_id: c.id, kind, path });
      if (ins.error) failed++;
    };
    for (let i = 0; i < files.length; i++) await upload(await shrink(files[i]), `img${i + 1}.jpg`, 'IMAGE', 'image/jpeg');
    if (video) await upload(video, `video_${Date.now()}.${video.name.split('.').pop() || 'mp4'}`, 'VIDEO', video.type || 'video/mp4');
    setBusy(false);

    setMsg(failed ? { type: 'err', text: `Complaint saved, but ${failed} file(s) failed to upload.` } : { type: 'ok', text: 'Complaint submitted' });
    resetForm(); setTab('LIST'); load();
  };

  const saveStatus = async () => {
    if (!detail) return;
    const { error } = await supabase.rpc('resolve_complaint', { p_id: detail.id, p_status: newStatus, p_action: resAction || null, p_note: note.trim() || null });
    if (error) return setMsg({ type: 'err', text: error.message });
    setMsg({ type: 'ok', text: 'Complaint updated' }); setDetail(null); load();
  };

  const decide = async (approve: boolean) => {
    if (!detail) return;
    const { error } = await supabase.rpc('company_decide_complaint', { p_id: detail.id, p_approve: approve, p_note: coNote.trim() || null });
    if (error) return setMsg({ type: 'err', text: error.message });
    setMsg({ type: 'ok', text: approve ? 'Approved by the company' : 'Rejected by the company' }); setDetail(null); load();
  };
  useEffect(() => {
    supabase.from('complaint_return_tasks').select('id', { count: 'exact', head: true }).eq('status', 'OPEN').then(({ count }) => setOpenReturns(count || 0));
  }, [rows]);

  const field = 'w-full h-11 rounded-xl border border-slate-200 px-3 bg-white focus:outline-none focus:ring-2 focus:ring-sky-500';
  const ReturnsBanner = openReturns > 0 && (
    <div className="rounded-xl px-4 py-3 text-sm bg-amber-50 text-amber-800 border border-amber-200">{openReturns} return(s) are waiting to be collected from shops by reps.</div>
  );
  const Banner = msg && (
    <div className={`flex items-start gap-2 rounded-xl px-4 py-3 text-sm ${msg.type === 'ok' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-red-50 text-red-700 border border-red-200'}`}>
      {msg.type === 'ok' ? <CheckCircle2 size={18} /> : <AlertCircle size={18} />} {msg.text}
    </div>
  );
  const counts = useMemo(() => ({ open: rows.filter(r => r.status === 'OPEN').length, res: rows.filter(r => r.status === 'RESOLVED').length }), [rows]);

  return (
    <div className="space-y-5 max-w-3xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h1 className="text-2xl font-bold text-slate-900">Complaints</h1>
          <p className="text-sm text-slate-500">{isManager ? 'All complaints in your scope.' : 'Your complaints.'}</p></div>
        {tab === 'LIST' && <button onClick={() => { resetForm(); setMsg(null); setTab('NEW'); }} className="h-11 px-5 rounded-xl bg-slate-900 text-white font-semibold flex items-center gap-2"><Plus size={18} /> New complaint</button>}
      </div>
      {Banner}
      {ReturnsBanner}

      {tab === 'LIST' && (
        <>
          <div className="card p-4 grid gap-3 grid-cols-2 sm:grid-cols-5">
            <div><label className="text-xs text-slate-500">From</label><input type="date" value={from} onChange={e => setFrom(e.target.value)} className={field} /></div>
            <div><label className="text-xs text-slate-500">To</label><input type="date" value={to} onChange={e => setTo(e.target.value)} className={field} /></div>
            <div><label className="text-xs text-slate-500">Type</label><select value={fType} onChange={e => setFType(e.target.value)} className={field}><option value="">All</option>{types.map(t => <option key={t}>{t}</option>)}</select></div>
            <div><label className="text-xs text-slate-500">Reason</label><select value={fReason} onChange={e => setFReason(e.target.value)} className={field}><option value="">All</option>{reasons.map(t => <option key={t}>{t}</option>)}</select></div>
            <div><label className="text-xs text-slate-500">Status</label><select value={fStatus} onChange={e => setFStatus(e.target.value)} className={field}><option value="">All</option>{STATUSES.map(t => <option key={t}>{t}</option>)}</select></div>
          </div>
          <div className="text-sm text-slate-500">{rows.length} complaints · {counts.open} open · {counts.res} resolved</div>
          <div className="space-y-3">
            {rows.length === 0 && <div className="card p-8 text-center text-slate-500">No complaints found.</div>}
            {rows.map(r => (
              <button key={r.id} onClick={() => openDetail(r)} className="card p-4 w-full text-left">
                <div className="flex justify-between gap-2">
                  <div><div className="font-bold text-slate-900">{r.complaint_no}</div>
                    <div className="text-sm text-slate-500">{(r.shop_id && shopNames[r.shop_id]) || '—'} · {r.complaint_date}</div></div>
                  <span className={`self-start text-xs font-semibold rounded-full px-3 py-1 ${CHIP[r.status] || ''}`}>{r.status.replace('_', ' ')}</span>
                </div>
                <div className="mt-2 text-sm text-slate-700">{productName(r.product_id)} · {r.quantity} units · Batch {r.batch_no}</div>
                <div className="text-xs text-slate-500">{[r.complaint_type, r.reason].filter(Boolean).join(' · ')}</div>
              </button>
            ))}
          </div>
        </>
      )}

      {tab === 'NEW' && (
        <div className="space-y-4">
          <button onClick={() => setTab('LIST')} className="text-sm text-slate-600 flex items-center gap-1"><ArrowLeft size={16} /> Back</button>
          <div className="card p-5 space-y-3">
            <div><label className="text-sm font-medium">Date</label><input type="date" value={date} onChange={e => setDate(e.target.value)} className={field} /></div>
            <div><label className="text-sm font-medium">Complaint type</label><select value={type} onChange={e => setType(e.target.value)} className={field}><option value="">Select complaint type</option>{types.map(t => <option key={t}>{t}</option>)}</select></div>
            {!shop ? <ShopPicker onSelect={setShop} /> : (
              <div className="rounded-xl border border-slate-200 p-3 flex justify-between text-sm"><b>{shop.name}</b><button onClick={() => setShop(null)} className="text-slate-500 underline">Change</button></div>
            )}
            <div><label className="text-sm font-medium">Product *</label><select value={productId} onChange={e => setProductId(e.target.value)} className={field}><option value="">Select product</option>{products.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
            <div className="grid grid-cols-2 gap-3">
              <div><label className="text-sm font-medium">Qty *</label><input type="number" min={1} value={qty} onChange={e => setQty(e.target.value)} className={field} /></div>
              <div><label className="text-sm font-medium">Batch number *</label><input value={batch} onChange={e => setBatch(e.target.value)} className={field} /></div>
            </div>
            <div><label className="text-sm font-medium">Recommended action *</label><select value={action} onChange={e => setAction(e.target.value)} className={field}><option value="">Select recommended action</option>{actions.map(t => <option key={t}>{t}</option>)}</select></div>
            <div><label className="text-sm font-medium">Complaint reason *</label><select value={reason} onChange={e => setReason(e.target.value)} className={field}><option value="">Select complaint reason</option>{reasons.map(t => <option key={t}>{t}</option>)}</select></div>
            <div><label className="text-sm font-medium">Describe the complaint</label><textarea value={desc} onChange={e => setDesc(e.target.value)} rows={3} className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500" /></div>

            <div>
              <div className="text-sm font-medium mb-2">Attach images (at least 1 required)</div>
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                {images.map((f, i) => (
                  <div key={i} className="relative aspect-square">
                    {f ? (
                      <>
                        <img src={URL.createObjectURL(f)} alt="" className="h-full w-full object-cover rounded-xl border" />
                        <button onClick={() => setImages(images.map((x, k) => (k === i ? null : x)))} className="absolute -top-2 -right-2 h-6 w-6 rounded-full bg-red-600 text-white flex items-center justify-center"><X size={14} /></button>
                      </>
                    ) : (
                      <label className="h-full w-full rounded-xl border border-dashed border-slate-300 bg-slate-50 flex items-center justify-center text-slate-500 cursor-pointer">
                        <Camera size={22} />
                        <input type="file" accept="image/*" capture="environment" className="hidden" onChange={e => { const file = e.target.files?.[0]; if (file) setImages(images.map((x, k) => (k === i ? file : x))); }} />
                      </label>
                    )}
                  </div>
                ))}
              </div>
            </div>
            <div>
              <div className="text-sm font-medium mb-2">Attach video (optional, max 50 MB)</div>
              {video ? (
                <div className="flex items-center justify-between rounded-xl border border-slate-200 p-3 text-sm"><span className="truncate">{video.name}</span><button onClick={() => setVideo(null)} className="text-red-600"><X size={16} /></button></div>
              ) : (
                <label className="h-14 w-full rounded-xl border border-dashed border-slate-300 bg-slate-50 flex items-center justify-center gap-2 text-slate-500 cursor-pointer"><Video size={20} /> Add video
                  <input type="file" accept="video/*" capture="environment" className="hidden" onChange={e => setVideo(e.target.files?.[0] || null)} /></label>
              )}
            </div>
            <button disabled={busy} onClick={submit} className="w-full h-12 rounded-xl bg-slate-900 text-white font-semibold disabled:opacity-60">{busy ? 'Uploading…' : 'Add complaint'}</button>
          </div>
        </div>
      )}

      {detail && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center p-4">
          <div className="bg-white rounded-3xl p-5 w-full max-w-lg space-y-3 max-h-[90vh] overflow-auto">
            <div className="flex justify-between"><h3 className="font-bold text-lg">{detail.complaint_no}</h3><button onClick={() => setDetail(null)}><X size={20} /></button></div>
            <div className="text-sm text-slate-600 space-y-1">
              <div><b>{(detail.shop_id && shopNames[detail.shop_id]) || '—'}</b> · {detail.complaint_date}</div>
              <div>{productName(detail.product_id)} · {detail.quantity} units · Batch {detail.batch_no}</div>
              <div>{[detail.complaint_type, detail.reason].filter(Boolean).join(' · ')}</div>
              <div>Recommended action: <b>{detail.recommended_action}</b></div>
              {detail.description && <div className="text-slate-500">“{detail.description}”</div>}
            </div>
            {media.length > 0 ? (
              <div className="grid grid-cols-3 gap-2">
                {media.map((m, i) => m.kind === 'VIDEO'
                  ? <video key={i} src={m.url} controls className="col-span-3 w-full rounded-xl bg-black" />
                  : <a key={i} href={m.url} target="_blank" rel="noreferrer"><img src={m.url} alt="" className="aspect-square w-full object-cover rounded-xl border" /></a>)}
              </div>
            ) : <div className="text-xs text-slate-400 flex items-center gap-1"><ImageIcon size={14} /> Loading attachments…</div>}
            {(detail as any).resolution_action && (
              <div className="rounded-xl bg-slate-50 p-3 text-sm">
                Goods: <b>{({ RETURN: 'Take back', DISPOSE: 'Dispose', CREDIT_NOTE: 'Credit note' } as Record<string, string>)[(detail as any).resolution_action] || (detail as any).resolution_action}</b>
                {(detail as any).company_status && (detail as any).company_status !== 'NA' && <> · Company: <b>{(detail as any).company_status}</b></>}
              </div>
            )}
            {isCompany && (detail as any).company_status === 'PENDING' && (
              <div className="space-y-2 border-t pt-3">
                <p className="text-sm font-semibold">The agency resolved this. The company must approve.</p>
                <input value={coNote} onChange={e => setCoNote(e.target.value)} placeholder="Note (optional)" className={field} />
                <div className="flex gap-2">
                  <button onClick={() => decide(true)} className="flex-1 h-11 rounded-xl bg-emerald-600 text-white font-semibold">Approve</button>
                  <button onClick={() => decide(false)} className="flex-1 h-11 rounded-xl bg-red-600 text-white font-semibold">Reject</button>
                </div>
              </div>
            )}
            {detail.resolution_note && !isManager && <div className="rounded-xl bg-slate-50 p-3 text-sm">Response: {detail.resolution_note}</div>}
            {isManager && (
              <div className="space-y-2 border-t pt-3">
                <select value={newStatus} onChange={e => setNewStatus(e.target.value)} className={field}>{STATUSES.map(s => <option key={s}>{s}</option>)}</select>
                {newStatus === 'RESOLVED' && (
                  <select value={resAction} onChange={e => setResAction(e.target.value)} className={field}>
                    <option value="">What happens to the goods?</option>
                    <option value="RETURN">Take back (rep collects from the shop)</option>
                    <option value="DISPOSE">Dispose at the shop</option>
                    <option value="CREDIT_NOTE">Credit note only</option>
                  </select>
                )}
                <textarea value={note} onChange={e => setNote(e.target.value)} rows={2} placeholder={newStatus === 'RESOLVED' && (resAction === 'RETURN' || resAction === 'DISPOSE') ? 'Reason (required)' : 'Resolution note'} className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm" />
                <button onClick={saveStatus} className="w-full h-11 rounded-xl bg-slate-900 text-white font-semibold">Save</button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default Complaints;
