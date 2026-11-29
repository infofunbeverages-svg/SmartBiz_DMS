import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, Search } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useAuthStore } from '../../lib/auth';
import { UserRole } from '../../types/user';

interface Agency { id: string; name: string; track_stock: boolean | null; allow_out_of_stock: boolean | null }
interface Product { id: string; name: string; code: string | null }
interface StockRow { product_id: string; qty_on_hand: number; qty_reserved: number }

const AgencyStock: React.FC = () => {
  const { user } = useAuthStore();
  const isAdmin = !!user && ([UserRole.SUPER_ADMIN, UserRole.ADMIN] as string[]).includes(user.role);
  const [agencies, setAgencies] = useState<Agency[]>([]);
  const [agencyId, setAgencyId] = useState(user?.agencyId || '');
  const [products, setProducts] = useState<Product[]>([]);
  const [stock, setStock] = useState<Record<string, StockRow>>({});
  const [edit, setEdit] = useState<Record<string, string>>({});
  const [search, setSearch] = useState('');
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const load = useCallback(async () => {
    const [a, p] = await Promise.all([
      supabase.from('agencies').select('id, name, track_stock, allow_out_of_stock').order('name'),
      supabase.from('products').select('id, name, code').order('name'),
    ]);
    const ags = (a.data as Agency[]) || [];
    setAgencies(ags); setProducts((p.data as Product[]) || []);
    if (!agencyId && ags.length) setAgencyId(ags[0].id);
  }, [agencyId]);
  useEffect(() => { load(); }, [load]);

  const loadStock = useCallback(async () => {
    if (!agencyId) return;
    const { data, error } = await supabase.from('agency_stock').select('product_id, qty_on_hand, qty_reserved').eq('agency_id', agencyId);
    if (error) setMsg({ type: 'err', text: error.message });
    setStock(Object.fromEntries(((data as StockRow[]) || []).map(r => [r.product_id, r]))); setEdit({});
  }, [agencyId]);
  useEffect(() => { loadStock(); }, [loadStock]);

  const agency = agencies.find(a => a.id === agencyId);
  const list = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter(p => !q || p.name.toLowerCase().includes(q) || p.code?.toLowerCase().includes(q));
  }, [products, search]);

  const save = async (p: Product) => {
    const v = Number(edit[p.id]);
    if (isNaN(v) || v < 0) return setMsg({ type: 'err', text: 'Enter a valid quantity' });
    const { error } = await supabase.rpc('adjust_agency_stock', { p_agency_id: agencyId, p_product_id: p.id, p_new_on_hand: v, p_reason: 'Manual stock entry' });
    if (error) return setMsg({ type: 'err', text: error.message });
    setMsg({ type: 'ok', text: `${p.name} updated` }); loadStock();
  };

  const toggleTrack = async () => {
    if (!agency) return;
    const { error } = await supabase.rpc('set_track_stock', { p_agency_id: agency.id, p_on: !agency.track_stock });
    if (error) return setMsg({ type: 'err', text: error.message });
    setAgencies(agencies.map(a => (a.id === agency.id ? { ...a, track_stock: !agency.track_stock } : a)));
  };

  const toggleOos = async () => {
    if (!agency) return;
    const { error } = await supabase.rpc('set_allow_out_of_stock', { p_agency_id: agency.id, p_on: !agency.allow_out_of_stock });
    if (error) return setMsg({ type: 'err', text: error.message });
    setAgencies(agencies.map(a => (a.id === agency.id ? { ...a, allow_out_of_stock: !agency.allow_out_of_stock } : a)));
  };

  return (
    <div className="space-y-5 max-w-3xl">
      <div><h1 className="text-2xl font-bold text-slate-900">Agency Stock</h1>
        <p className="text-sm text-slate-500">Bookings reserve stock. Bills deduct it. Removed bill items go back to stock.</p></div>

      <div className="card p-4 grid gap-3 sm:grid-cols-2 items-center">
        <select value={agencyId} disabled={!!user?.agencyId} onChange={e => setAgencyId(e.target.value)} className="h-11 rounded-xl border border-slate-200 px-3 bg-white">
          {agencies.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
        <button disabled={!isAdmin} onClick={toggleTrack}
          className={`h-11 rounded-xl font-semibold border ${agency?.track_stock ? 'bg-emerald-50 border-emerald-300 text-emerald-800' : 'bg-white border-slate-200 text-slate-700'} disabled:opacity-60`}>
          Stock tracking: {agency?.track_stock ? 'ON' : 'OFF'}{isAdmin ? ' (tap to change)' : ''}
        </button>
      </div>
      <div className="card p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="text-sm text-slate-600 max-w-md"><b>Bill / book items that are out of stock</b><br />When OFF, a booking or bill for more than the available stock is refused. When ON, it is allowed and the stock goes negative.</div>
        <button disabled={!isAdmin} onClick={toggleOos}
          className={`h-11 px-5 rounded-xl font-semibold border ${agency?.allow_out_of_stock ? 'bg-amber-50 border-amber-300 text-amber-800' : 'bg-white border-slate-200 text-slate-700'} disabled:opacity-60`}>
          {agency?.allow_out_of_stock ? 'Allowed (tap to block)' : 'Blocked (tap to allow)'}
        </button>
      </div>
      {!agency?.track_stock && <div className="text-sm rounded-xl bg-amber-50 border border-amber-200 text-amber-800 px-4 py-3">Stock tracking is OFF for this agency. Enter opening stock below, then switch it ON so bookings and bills use it.</div>}

      {msg && <div className={`flex items-start gap-2 rounded-xl px-4 py-3 text-sm ${msg.type === 'ok' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-red-50 text-red-700 border border-red-200'}`}>
        {msg.type === 'ok' ? <CheckCircle2 size={18} /> : <AlertCircle size={18} />} {msg.text}</div>}

      <div className="relative"><Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
        <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search product" className="w-full h-11 rounded-xl border border-slate-200 pl-9 pr-3" /></div>

      <div className="space-y-2">
        {list.map(p => {
          const s = stock[p.id];
          const hand = Number(s?.qty_on_hand || 0), res = Number(s?.qty_reserved || 0);
          return (
            <div key={p.id} className="card p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0"><div className="font-semibold text-slate-900 truncate">{p.name}</div><div className="text-xs text-slate-500">{p.code}</div></div>
              <div className="text-sm text-slate-600 flex gap-4">
                <span>On hand <b>{hand}</b></span><span>Reserved <b>{res}</b></span><span>Available <b className={hand - res <= 0 ? 'text-red-600' : 'text-emerald-600'}>{hand - res}</b></span>
              </div>
              <div className="flex gap-2">
                <input type="number" min={0} placeholder="Set qty" value={edit[p.id] ?? ''} onChange={e => setEdit({ ...edit, [p.id]: e.target.value })} className="h-10 w-24 rounded-xl border border-slate-200 px-3" />
                <button onClick={() => save(p)} disabled={edit[p.id] === undefined || edit[p.id] === ''} className="h-10 px-4 rounded-xl bg-slate-900 text-white text-sm font-semibold disabled:opacity-40">Save</button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default AgencyStock;
