import React, { useCallback, useEffect, useState } from 'react';
import { Package, Plus, X, QrCode, AlertCircle, CheckCircle2 } from 'lucide-react';
import qrcode from '../../lib/vendor/qrcode';
import { supabase } from '../../lib/supabase';
import { useAuthStore } from '../../lib/auth';
import { UserRole } from '../../types/user';

interface A { id: string; agency_id: string; asset_code: string; name: string; asset_type: string | null; serial_no: string | null; shop_id: string | null; status: 'IN_STORE' | 'AT_SHOP' | 'DAMAGED' | 'MISSING'; shops?: { name: string } | null }
const STATUS_CLS = { IN_STORE: 'bg-slate-200 text-slate-700', AT_SHOP: 'bg-emerald-100 text-emerald-800', DAMAGED: 'bg-amber-100 text-amber-800', MISSING: 'bg-red-100 text-red-700' };
const inputCls = 'w-full h-11 px-3 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500 bg-white';
const qrSvg = (text: string) => { const q = qrcode(0, 'M'); q.addData(text); q.make(); return q.createSvgTag({ cellSize: 4, margin: 2, scalable: true }); };

const Assets: React.FC = () => {
  const { user } = useAuthStore();
  const pickAgency = user?.role === UserRole.SUPER_ADMIN || user?.role === UserRole.ADMIN;
  const [agencies, setAgencies] = useState<{ id: string; name: string }[]>([]);
  const [agencyId, setAgencyId] = useState('');
  const [rows, setRows] = useState<A[]>([]);
  const [shops, setShops] = useState<{ id: string; name: string }[]>([]);
  const [filter, setFilter] = useState<'ALL' | A['status']>('ALL');
  const [open, setOpen] = useState(false);
  const [qr, setQr] = useState<A | null>(null);
  const [f, setF] = useState({ code: '', name: '', type: '', serial: '', notes: '' });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => { supabase.from('agencies').select('id, name').order('name').then(({ data }) => { setAgencies((data as any[]) || []); if (pickAgency && data?.length === 1) setAgencyId(data[0].id); }); }, [pickAgency]);
  const load = useCallback(async () => {
    let q = supabase.from('assets').select('*, shops(name)').order('asset_code').limit(500);
    if (agencyId) q = q.eq('agency_id', agencyId);
    const { data, error } = await q;
    if (error) setMsg({ type: 'err', text: error.message + ' (did you run step27_returns_assets.sql?)' });
    setRows((data as any[]) || []);
    let sq = supabase.from('shops').select('id, name').order('name').limit(1000);
    if (agencyId) sq = sq.eq('agency_id', agencyId);
    const s = await sq; setShops((s.data as any[]) || []);
  }, [agencyId]);
  useEffect(() => { load(); }, [load]);

  const add = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setMsg(null);
    const { error } = await supabase.rpc('register_asset', { p_agency: agencyId || null, p_code: f.code, p_name: f.name, p_type: f.type || null, p_serial: f.serial || null, p_notes: f.notes || null });
    setBusy(false);
    if (error) return setMsg({ type: 'err', text: error.message });
    setOpen(false); setF({ code: '', name: '', type: '', serial: '', notes: '' }); setMsg({ type: 'ok', text: 'Asset registered.' }); load();
  };
  const move = async (a: A, shopId: string) => {
    const { error } = await supabase.rpc('transfer_asset', { p_asset: a.id, p_to_shop: shopId || null, p_note: null });
    if (error) return setMsg({ type: 'err', text: error.message });
    load();
  };
  const shown = rows.filter(r => filter === 'ALL' || r.status === filter);

  return (
    <div className="p-4 md:p-6 max-w-3xl mx-auto space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="h-11 w-11 rounded-xl bg-slate-900 text-white flex items-center justify-center"><Package size={22} /></div>
          <div><h1 className="text-2xl font-bold text-slate-900">Assets</h1><p className="text-sm text-slate-500">Coolers, racks, signboards placed in shops</p></div>
        </div>
        <button onClick={() => { setOpen(true); setMsg(null); }} className="h-11 px-4 rounded-xl bg-slate-900 text-white font-semibold flex items-center gap-2"><Plus size={18} /> Add</button>
      </div>
      {pickAgency && <select className={inputCls} value={agencyId} onChange={e => setAgencyId(e.target.value)}><option value="">All agencies</option>{agencies.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select>}
      <div className="flex gap-2 overflow-x-auto">{(['ALL', 'IN_STORE', 'AT_SHOP', 'DAMAGED', 'MISSING'] as const).map(k => <button key={k} onClick={() => setFilter(k)} className={`h-9 px-4 rounded-full text-sm font-semibold whitespace-nowrap ${filter === k ? 'bg-slate-900 text-white' : 'bg-white border border-slate-300 text-slate-700'}`}>{k === 'ALL' ? 'All' : k.replace('_', ' ').toLowerCase()}</button>)}</div>
      {msg && <div className={`flex items-start gap-2 rounded-xl px-4 py-3 text-sm ${msg.type === 'ok' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-red-50 text-red-700 border border-red-200'}`}>{msg.type === 'ok' ? <CheckCircle2 size={18} /> : <AlertCircle size={18} />} {msg.text}</div>}
      {shown.length === 0 ? <p className="text-slate-500">No assets.</p> : shown.map(a => (
        <div key={a.id} className="card p-3 space-y-2">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0"><div className="font-bold text-slate-900">{a.name} <span className="text-xs font-normal text-slate-400">{a.asset_code}</span></div>
              <div className="text-xs text-slate-500">{[a.asset_type, a.serial_no && `S/N ${a.serial_no}`].filter(Boolean).join(' · ')}</div>
              <div className="text-sm text-slate-700">{a.shops?.name ? `At: ${a.shops.name}` : 'In agency store'}</div></div>
            <span className={`px-2 py-0.5 text-xs rounded-full font-semibold whitespace-nowrap ${STATUS_CLS[a.status]}`}>{a.status.replace('_', ' ').toLowerCase()}</span>
          </div>
          <div className="flex gap-2">
            <select className="flex-1 h-10 px-2 border border-slate-300 rounded-lg bg-white text-sm" value={a.shop_id || ''} onChange={e => move(a, e.target.value)}>
              <option value="">In agency store</option>{shops.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
            <button onClick={() => setQr(a)} className="h-10 w-10 rounded-lg border border-slate-300 text-slate-600 flex items-center justify-center" aria-label="QR"><QrCode size={18} /></button>
          </div>
        </div>
      ))}
      {open && (
        <div className="fixed inset-0 bg-black/40 flex items-end md:items-center justify-center md:p-4 z-50">
          <div className="bg-white rounded-t-2xl md:rounded-xl w-full max-w-md">
            <div className="flex justify-between items-center p-4 border-b"><h2 className="font-bold">New asset</h2><button onClick={() => setOpen(false)}><X size={20} /></button></div>
            <form onSubmit={add} className="p-4 space-y-3">
              {pickAgency && <select required className={inputCls} value={agencyId} onChange={e => setAgencyId(e.target.value)}><option value="">-- Agency --</option>{agencies.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select>}
              <div className="grid grid-cols-2 gap-3"><input required className={inputCls} placeholder="Asset code *" value={f.code} onChange={e => setF({ ...f, code: e.target.value })} /><input className={inputCls} placeholder="Type (cooler, rack…)" value={f.type} onChange={e => setF({ ...f, type: e.target.value })} /></div>
              <input required className={inputCls} placeholder="Name *" value={f.name} onChange={e => setF({ ...f, name: e.target.value })} />
              <input className={inputCls} placeholder="Serial number" value={f.serial} onChange={e => setF({ ...f, serial: e.target.value })} />
              <input className={inputCls} placeholder="Notes" value={f.notes} onChange={e => setF({ ...f, notes: e.target.value })} />
              <button disabled={busy} className="w-full h-12 rounded-xl bg-slate-900 text-white font-semibold disabled:opacity-60">{busy ? 'Saving…' : 'Save asset'}</button>
            </form>
          </div>
        </div>
      )}
      {qr && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4" onClick={() => setQr(null)}>
          <div className="bg-white rounded-2xl p-5 text-center w-64" onClick={e => e.stopPropagation()}>
            <div className="w-full" dangerouslySetInnerHTML={{ __html: qrSvg(qr.asset_code) }} />
            <div className="font-bold mt-2">{qr.asset_code}</div><div className="text-xs text-slate-500">{qr.name}</div>
            <button onClick={() => window.print()} className="mt-3 h-10 px-4 rounded-lg border border-slate-300 text-sm font-semibold">Print</button>
          </div>
        </div>
      )}
    </div>
  );
};

export default Assets;
