import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Truck, Plus, Trash2, X, AlertCircle, CheckCircle2 } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useAuthStore } from '../../lib/auth';
import { qty } from '../../lib/printHtml';

interface Agency { id: string; name: string }
interface Product { id: string; name: string; sku?: string | null }
interface Vehicle { id: string; plate_number: string; assigned_driver: string | null }
interface Load { id: string; agency_id: string; load_no: string; load_date: string; vehicle_plate: string; driver_name: string | null; helper_name: string | null; status: 'LOADED' | 'UNLOADED' | 'CANCELLED' }
interface Line { product_id: string; quantity: string }

const inputCls = 'w-full h-11 px-3 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500 bg-white';
const labelCls = 'block text-xs font-medium text-slate-600 mb-1';
const badge = (s: string) => s === 'LOADED' ? 'bg-amber-100 text-amber-800' : s === 'UNLOADED' ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600';

const VehicleLoads: React.FC = () => {
  const navigate = useNavigate();
  const { user } = useAuthStore();
  const [agencies, setAgencies] = useState<Agency[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [stock, setStock] = useState<Record<string, number>>({});
  const [rows, setRows] = useState<Load[]>([]);
  const [totals, setTotals] = useState<Record<string, number>>({});
  const [agencyId, setAgencyId] = useState(user?.agencyId || '');
  const [status, setStatus] = useState<'ALL' | 'LOADED' | 'UNLOADED'>('ALL');
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ vehicle: '', plate: '', driver: '', helper: '', date: new Date().toISOString().slice(0, 10), notes: '' });
  const [lines, setLines] = useState<Line[]>([{ product_id: '', quantity: '' }]);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const since = new Date(Date.now() - 60 * 86400000).toISOString().slice(0, 10);
    let qb = supabase.from('vehicle_loads').select('id, agency_id, load_no, load_date, vehicle_plate, driver_name, helper_name, status').gte('load_date', since).order('created_at', { ascending: false }).limit(200);
    if (agencyId) qb = qb.eq('agency_id', agencyId);
    const { data, error } = await qb;
    if (error) setMsg({ type: 'err', text: error.message + ' (did you run step31_grn_loads_routes.sql?)' });
    const list = (data as Load[]) || [];
    setRows(list);
    if (list.length) {
      const { data: it } = await supabase.from('vehicle_load_items').select('load_id, qty_loaded').in('load_id', list.map(l => l.id));
      const t: Record<string, number> = {};
      ((it as any[]) || []).forEach(x => { t[x.load_id] = (t[x.load_id] || 0) + Number(x.qty_loaded || 0); });
      setTotals(t);
    }
    setLoading(false);
  }, [agencyId]);

  useEffect(() => {
    supabase.from('agencies').select('id, name').order('name').then(({ data }) => {
      const l = (data as Agency[]) || []; setAgencies(l);
      if (!agencyId && l.length === 1) setAgencyId(l[0].id);
    });
    supabase.from('products').select('id, name, sku').order('name').limit(2000).then(({ data }) => setProducts((data as Product[]) || []));
    supabase.from('vehicles').select('id, plate_number, assigned_driver').order('plate_number').then(({ data }) => setVehicles((data as Vehicle[]) || []));
    // eslint-disable-next-line
  }, []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!agencyId) { setStock({}); return; }
    supabase.from('agency_stock').select('product_id, qty_on_hand, qty_reserved').eq('agency_id', agencyId).then(({ data }) =>
      setStock(Object.fromEntries(((data as any[]) || []).map(s => [s.product_id, Number(s.qty_on_hand) - Number(s.qty_reserved)]))));
  }, [agencyId]);

  const agencyName = (id: string) => agencies.find(a => a.id === id)?.name || '';
  const shown = rows.filter(r => status === 'ALL' || r.status === status);
  const setLine = (i: number, p: Partial<Line>) => setLines(ls => ls.map((l, k) => (k === i ? { ...l, ...p } : l)));
  const sum = useMemo(() => lines.reduce((s, l) => s + (Number(l.quantity) || 0), 0), [lines]);

  const openNew = () => {
    if (!agencyId) { setMsg({ type: 'err', text: 'Select the agency first' }); return; }
    setF({ vehicle: '', plate: '', driver: '', helper: '', date: new Date().toISOString().slice(0, 10), notes: '' });
    setLines([{ product_id: '', quantity: '' }]); setMsg(null); setOpen(true);
  };
  const pickVehicle = (id: string) => {
    const v = vehicles.find(x => x.id === id);
    setF(s => ({ ...s, vehicle: id, plate: v?.plate_number || s.plate, driver: s.driver || v?.assigned_driver || '' }));
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = lines.filter(l => l.product_id && Number(l.quantity) > 0);
    if (!f.plate.trim()) return setMsg({ type: 'err', text: 'Enter the vehicle number' });
    if (clean.length === 0) return setMsg({ type: 'err', text: 'Add at least one product with a quantity' });
    setBusy(true); setMsg(null);
    const { data, error } = await supabase.rpc('create_vehicle_load', {
      p_agency: agencyId, p_vehicle: f.vehicle || null, p_plate: f.plate, p_driver: f.driver, p_helper: f.helper, p_date: f.date, p_notes: f.notes,
      p_items: clean.map(l => ({ product_id: l.product_id, quantity: Number(l.quantity) })),
    });
    setBusy(false);
    if (error) return setMsg({ type: 'err', text: error.message });
    setOpen(false);
    navigate(`/vehicle-loads/${data as string}`);
  };

  return (
    <div className="p-4 md:p-6 max-w-4xl mx-auto space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="h-11 w-11 rounded-xl bg-sky-600 text-white flex items-center justify-center"><Truck size={22} /></div>
          <div><h1 className="text-2xl font-bold text-slate-900">Lorry loading / unloading</h1><p className="text-sm text-slate-500">Load the delivery lorry in the morning, unload in the evening and get the lorry & cash balance.</p></div>
        </div>
        <button onClick={openNew} className="h-11 px-4 rounded-xl bg-sky-600 text-white font-semibold flex items-center gap-1 text-sm shrink-0"><Plus size={16} /> New load</button>
      </div>

      {msg && !open && (
        <div className={`flex items-start gap-2 rounded-xl px-4 py-3 text-sm ${msg.type === 'ok' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-red-50 text-red-700 border border-red-200'}`}>
          {msg.type === 'ok' ? <CheckCircle2 size={18} /> : <AlertCircle size={18} />} {msg.text}
        </div>
      )}

      <div className="grid sm:grid-cols-2 gap-2">
        {agencies.length !== 1 && (
          <select className={inputCls} value={agencyId} onChange={e => setAgencyId(e.target.value)}>
            <option value="">All agencies</option>
            {agencies.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        )}
        <div className="flex bg-slate-100 rounded-full p-1">
          {([['ALL', 'All'], ['LOADED', 'On the road'], ['UNLOADED', 'Unloaded']] as const).map(([v, l]) => (
            <button key={v} onClick={() => setStatus(v)} className={`flex-1 py-2 rounded-full text-sm font-semibold ${status === v ? 'bg-sky-600 text-white shadow' : 'text-slate-500'}`}>{l}</button>
          ))}
        </div>
      </div>

      {loading ? <p className="text-slate-500">Loading…</p> : shown.length === 0 ? <div className="card p-8 text-center text-slate-500">No loads in the last 60 days.</div> : shown.map(l => (
        <button key={l.id} onClick={() => navigate(`/vehicle-loads/${l.id}`)} className="card p-4 w-full text-left flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="font-bold text-slate-900">{l.vehicle_plate} <span className="text-sm font-normal text-slate-500">· {l.load_no}</span></div>
            <div className="text-xs text-slate-500 truncate">{l.load_date} · {agencyName(l.agency_id)}{l.driver_name ? ` · ${l.driver_name}` : ''}</div>
          </div>
          <div className="text-right shrink-0">
            <div className="text-sm font-semibold text-slate-900">{qty(totals[l.id] || 0)} units</div>
            <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${badge(l.status)}`}>{l.status === 'LOADED' ? 'ON THE ROAD' : l.status}</span>
          </div>
        </button>
      ))}

      {open && (
        <div className="fixed inset-0 bg-black/40 flex items-end md:items-center justify-center md:p-4 z-50">
          <div className="bg-white rounded-t-2xl md:rounded-xl w-full max-w-2xl max-h-[96vh] overflow-y-auto">
            <div className="flex justify-between items-center p-4 border-b sticky top-0 bg-white z-10"><h2 className="font-bold">New lorry load · {agencyName(agencyId)}</h2><button onClick={() => setOpen(false)}><X size={20} /></button></div>
            <form onSubmit={save} className="p-4 space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div className="col-span-2"><label className={labelCls}>Vehicle</label>
                  <select className={inputCls} value={f.vehicle} onChange={e => pickVehicle(e.target.value)}>
                    <option value="">-- Select from vehicles, or type the number below --</option>
                    {vehicles.map(v => <option key={v.id} value={v.id}>{v.plate_number}</option>)}
                  </select></div>
                <div><label className={labelCls}>Vehicle number *</label><input required className={inputCls} value={f.plate} onChange={e => setF({ ...f, plate: e.target.value })} /></div>
                <div><label className={labelCls}>Date *</label><input required type="date" className={inputCls} value={f.date} onChange={e => setF({ ...f, date: e.target.value })} /></div>
                <div><label className={labelCls}>Driver</label><input className={inputCls} value={f.driver} onChange={e => setF({ ...f, driver: e.target.value })} /></div>
                <div><label className={labelCls}>Helper</label><input className={inputCls} value={f.helper} onChange={e => setF({ ...f, helper: e.target.value })} /></div>
              </div>

              <div className="space-y-2">
                <div className="text-sm font-semibold text-slate-800">Stock loaded on the lorry</div>
                {lines.map((l, i) => {
                  const avail = l.product_id ? stock[l.product_id] : undefined;
                  const over = avail !== undefined && Number(l.quantity) > avail;
                  return (
                    <div key={i} className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-1">
                      <div className="flex gap-2">
                        <select className={inputCls} value={l.product_id} onChange={e => setLine(i, { product_id: e.target.value })}>
                          <option value="">-- Product --</option>
                          {products.map(p => <option key={p.id} value={p.id}>{p.name}{p.sku ? ` (${p.sku})` : ''}</option>)}
                        </select>
                        <input type="number" min="0" step="any" inputMode="decimal" placeholder="Qty" className={inputCls + ' max-w-[110px]'} value={l.quantity} onChange={e => setLine(i, { quantity: e.target.value })} />
                        {lines.length > 1 && <button type="button" onClick={() => setLines(ls => ls.filter((_, k) => k !== i))} className="h-11 w-11 shrink-0 rounded-lg border border-slate-300 text-slate-500 flex items-center justify-center" aria-label="Remove"><Trash2 size={16} /></button>}
                      </div>
                      {avail !== undefined && <div className={`text-xs ${over ? 'text-red-600 font-semibold' : 'text-slate-500'}`}>In stock: {qty(avail)}{over ? ' — more than the stock on hand' : ''}</div>}
                    </div>
                  );
                })}
                <button type="button" onClick={() => setLines(ls => [...ls, { product_id: '', quantity: '' }])} className="text-sm font-semibold text-sky-700 flex items-center gap-1"><Plus size={14} /> Add another product</button>
              </div>
              <div><label className={labelCls}>Notes</label><input className={inputCls} value={f.notes} onChange={e => setF({ ...f, notes: e.target.value })} /></div>
              <div className="flex justify-between text-sm"><span className="text-slate-500">Total units</span><span className="font-bold text-slate-900">{qty(sum)}</span></div>
              {msg && <div className="rounded-xl px-3 py-2 text-sm bg-red-50 text-red-700 border border-red-200">{msg.text}</div>}
              <button disabled={busy} className="w-full h-12 rounded-xl bg-sky-600 text-white font-bold disabled:opacity-60">{busy ? 'Saving…' : 'Save load'}</button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default VehicleLoads;
