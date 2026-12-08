import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, QrCode, CheckCircle2, AlertCircle } from 'lucide-react';
import QrScanner from '../../components/QrScanner';
import { supabase } from '../../lib/supabase';

interface A { id: string; asset_code: string; name: string; asset_type: string | null; shop_id: string | null; status: string }
const inputCls = 'w-full h-11 px-3 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500 bg-white';

const AssetEye: React.FC = () => {
  const [params] = useSearchParams();
  const shopId = params.get('shop') || '';
  const navigate = useNavigate();
  const [shopName, setShopName] = useState('');
  const [here, setHere] = useState<A[]>([]);
  const [store, setStore] = useState<A[]>([]);
  const [tab, setTab] = useState<'EYE' | 'TRANSFER'>('EYE');
  const [scan, setScan] = useState(false);
  const [code, setCode] = useState('');
  const [checked, setChecked] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const load = useCallback(async () => {
    const [h, s] = await Promise.all([
      supabase.from('assets').select('id, asset_code, name, asset_type, shop_id, status').eq('shop_id', shopId).order('asset_code'),
      supabase.from('assets').select('id, asset_code, name, asset_type, shop_id, status').is('shop_id', null).order('asset_code'),
    ]);
    if (h.error) setMsg({ type: 'err', text: h.error.message + ' (did you run step27_returns_assets.sql?)' });
    setHere((h.data as A[]) || []); setStore((s.data as A[]) || []);
  }, [shopId]);
  useEffect(() => { supabase.from('shops').select('name').eq('id', shopId).maybeSingle().then(({ data }) => setShopName((data as any)?.name || '')); load(); }, [shopId, load]);

  const check = async (a: A, c: 'OK' | 'DAMAGED' | 'MISSING') => {
    const { error } = await supabase.rpc('check_asset', { p_asset: a.id, p_shop: shopId, p_condition: c, p_note: null });
    if (error) return setMsg({ type: 'err', text: error.message });
    setChecked(x => ({ ...x, [a.id]: c })); load();
  };
  const transfer = async (a: A, toShop: string | null) => {
    const { error } = await supabase.rpc('transfer_asset', { p_asset: a.id, p_to_shop: toShop, p_note: null });
    if (error) return setMsg({ type: 'err', text: error.message });
    setMsg({ type: 'ok', text: toShop ? `${a.name} placed at this shop` : `${a.name} taken back to the store` }); load();
  };
  const byCode = async (c: string) => {
    setScan(false); setMsg(null);
    const text = c.trim().toUpperCase(); if (!text) return;
    const { data } = await supabase.from('assets').select('id, asset_code, name, asset_type, shop_id, status').eq('asset_code', text).maybeSingle();
    if (!data) return setMsg({ type: 'err', text: `No asset with code ${text}` });
    const a = data as A;
    if (a.shop_id === shopId) { setTab('EYE'); return setMsg({ type: 'ok', text: `${a.name} is already at this shop. Check it below.` }); }
    if (window.confirm(`Place ${a.name} (${a.asset_code}) at this shop?`)) transfer(a, shopId);
  };

  const Row: React.FC<{ a: A; children: React.ReactNode }> = ({ a, children }) => (
    <div className="card p-3 space-y-2">
      <div className="flex justify-between gap-3"><div className="min-w-0"><div className="font-semibold text-slate-900">{a.name}</div><div className="text-xs text-slate-500">{a.asset_code}{a.asset_type ? ` · ${a.asset_type}` : ''}</div></div>
        <span className="text-xs font-semibold text-slate-500">{a.status.replace('_', ' ').toLowerCase()}</span></div>
      {children}
    </div>
  );

  return (
    <div className="p-4 max-w-xl mx-auto space-y-4">
      <button onClick={() => navigate(`/sfa/shop/${shopId}`)} className="text-sm font-semibold text-sky-700 flex items-center gap-1"><ArrowLeft size={14} /> Back</button>
      <div><h1 className="text-xl font-bold text-slate-900">Assets</h1><p className="text-sm text-slate-500">{shopName}</p></div>
      <div className="grid grid-cols-2 gap-2">{([['EYE', 'Asset Eye'], ['TRANSFER', 'Transfer']] as const).map(([k, l]) => <button key={k} onClick={() => setTab(k)} className={`h-10 rounded-lg text-sm font-semibold ${tab === k ? 'bg-slate-900 text-white' : 'border border-slate-300 text-slate-700'}`}>{l}</button>)}</div>
      {msg && <div className={`flex items-start gap-2 rounded-xl px-4 py-3 text-sm ${msg.type === 'ok' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-red-50 text-red-700 border border-red-200'}`}>{msg.type === 'ok' ? <CheckCircle2 size={18} /> : <AlertCircle size={18} />} {msg.text}</div>}

      {tab === 'EYE' && (here.length === 0 ? <p className="text-slate-500">No assets placed at this shop.</p> : here.map(a => (
        <Row key={a.id} a={a}>
          <div className="grid grid-cols-3 gap-2">
            {([['OK', 'Present · OK', 'bg-emerald-600'], ['DAMAGED', 'Damaged', 'bg-amber-500'], ['MISSING', 'Missing', 'bg-red-600']] as const).map(([c, l, bg]) => (
              <button key={c} onClick={() => check(a, c)} className={`h-10 rounded-lg text-xs font-semibold ${checked[a.id] === c ? `${bg} text-white` : 'border border-slate-300 text-slate-700'}`}>{l}</button>
            ))}
          </div>
          <button onClick={() => window.confirm(`Take ${a.name} back to the store?`) && transfer(a, null)} className="text-xs font-semibold text-slate-500 underline">Take back to store</button>
        </Row>
      )))}

      {tab === 'TRANSFER' && (
        <div className="space-y-3">
          {scan ? <QrScanner onResult={byCode} onClose={() => setScan(false)} /> : (
            <button onClick={() => setScan(true)} className="w-full h-11 rounded-xl bg-slate-900 text-white font-semibold flex items-center justify-center gap-2"><QrCode size={18} /> Scan asset QR</button>
          )}
          <div className="flex gap-2"><input className={inputCls} placeholder="or type asset code" value={code} onChange={e => setCode(e.target.value)} /><button onClick={() => byCode(code)} className="h-11 px-4 rounded-xl border border-slate-300 font-semibold text-slate-700">Find</button></div>
          <div className="text-sm font-semibold text-slate-600">Available in agency store</div>
          {store.length === 0 ? <p className="text-sm text-slate-500">No free assets in the store.</p> : store.map(a => (
            <Row key={a.id} a={a}><button onClick={() => transfer(a, shopId)} className="h-10 rounded-lg bg-emerald-600 text-white text-sm font-semibold">Place at this shop</button></Row>
          ))}
        </div>
      )}
    </div>
  );
};

export default AssetEye;
