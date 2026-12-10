import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { PackagePlus, Plus, Trash2, X, Search, AlertCircle, CheckCircle2, Printer, Ban } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useAuthStore } from '../../lib/auth';
import { printHtml, esc, fmt, qty } from '../../lib/printHtml';

interface Agency { id: string; name: string; track_stock?: boolean }
interface Product { id: string; name: string; sku?: string | null; cost_price?: number | null }
interface GrnRow { id: string; agency_id: string; grn_no: string; grn_date: string; supplier: string | null; reference: string | null; vehicle_no: string | null; notes: string | null; status: string; total_cost: number; cancel_reason: string | null; created_at: string }
interface Line { product_id: string; quantity: string; free_qty: string; cost_price: string; batch_no: string; expiry_date: string }
interface Item { product_id: string; quantity: number; free_qty: number; cost_price: number; batch_no: string | null; expiry_date: string | null }

const inputCls = 'w-full h-11 px-3 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500 bg-white';
const labelCls = 'block text-xs font-medium text-slate-600 mb-1';
const emptyLine = (): Line => ({ product_id: '', quantity: '', free_qty: '', cost_price: '', batch_no: '', expiry_date: '' });

const Grn: React.FC = () => {
  const { user } = useAuthStore();
  const [agencies, setAgencies] = useState<Agency[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [rows, setRows] = useState<GrnRow[]>([]);
  const [agencyId, setAgencyId] = useState(user?.agencyId || '');
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [open, setOpen] = useState(false);
  const [hdr, setHdr] = useState({ date: new Date().toISOString().slice(0, 10), supplier: '', reference: '', vehicle: '', notes: '' });
  const [lines, setLines] = useState<Line[]>([emptyLine()]);
  const [updateCost, setUpdateCost] = useState(false);
  const [busy, setBusy] = useState(false);

  const [detail, setDetail] = useState<GrnRow | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [cancelReason, setCancelReason] = useState('');
  const canSetCost = user?.role === 'ADMIN' || user?.role === 'SUPER_ADMIN';

  const load = useCallback(async () => {
    setLoading(true);
    let qb = supabase.from('grns').select('*').order('created_at', { ascending: false }).limit(150);
    if (agencyId) qb = qb.eq('agency_id', agencyId);
    const { data, error } = await qb;
    if (error) setMsg({ type: 'err', text: error.message + ' (did you run step31_grn_loads_routes.sql?)' });
    setRows((data as GrnRow[]) || []);
    setLoading(false);
  }, [agencyId]);

  useEffect(() => {
    supabase.from('agencies').select('id, name, track_stock').order('name').then(({ data }) => {
      const list = (data as Agency[]) || [];
      setAgencies(list);
      if (!agencyId && list.length === 1) setAgencyId(list[0].id);
    });
    supabase.from('products').select('id, name, sku, cost_price').order('name').limit(2000).then(({ data }) => setProducts((data as Product[]) || []));
    // eslint-disable-next-line
  }, []);
  useEffect(() => { load(); }, [load]);

  const agencyName = (id: string) => agencies.find(a => a.id === id)?.name || '';
  const prodName = (id: string) => products.find(p => p.id === id)?.name || '';
  const selAgency = agencies.find(a => a.id === agencyId);
  const shown = rows.filter(r => !q || `${r.grn_no} ${r.supplier || ''} ${r.reference || ''}`.toLowerCase().includes(q.toLowerCase()));
  const total = useMemo(() => lines.reduce((s, l) => s + (Number(l.quantity) || 0) * (Number(l.cost_price) || 0), 0), [lines]);

  const setLine = (i: number, patch: Partial<Line>) => setLines(ls => ls.map((l, k) => (k === i ? { ...l, ...patch } : l)));
  const pickProduct = (i: number, id: string) => {
    const p = products.find(x => x.id === id);
    setLine(i, { product_id: id, cost_price: p?.cost_price ? String(p.cost_price) : lines[i].cost_price });
  };

  const openNew = () => {
    if (!agencyId) { setMsg({ type: 'err', text: 'Select the agency first' }); return; }
    setHdr({ date: new Date().toISOString().slice(0, 10), supplier: '', reference: '', vehicle: '', notes: '' });
    setLines([emptyLine()]); setUpdateCost(false); setMsg(null); setOpen(true);
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = lines.filter(l => l.product_id);
    if (clean.length === 0) return setMsg({ type: 'err', text: 'Add at least one product' });
    if (clean.some(l => (Number(l.quantity) || 0) + (Number(l.free_qty) || 0) <= 0)) return setMsg({ type: 'err', text: 'Enter a quantity for every product line' });
    setBusy(true); setMsg(null);
    const { error } = await supabase.rpc('create_grn', {
      p_agency: agencyId, p_date: hdr.date, p_supplier: hdr.supplier, p_reference: hdr.reference, p_vehicle: hdr.vehicle, p_notes: hdr.notes,
      p_update_cost: updateCost,
      p_items: clean.map(l => ({ product_id: l.product_id, quantity: Number(l.quantity) || 0, free_qty: Number(l.free_qty) || 0, cost_price: Number(l.cost_price) || 0, batch_no: l.batch_no || null, expiry_date: l.expiry_date || null })),
    });
    setBusy(false);
    if (error) return setMsg({ type: 'err', text: error.message });
    setOpen(false); setMsg({ type: 'ok', text: 'GRN saved and the stock was added.' }); load();
  };

  const openDetail = async (g: GrnRow) => {
    setDetail(g); setCancelReason('');
    const { data } = await supabase.from('grn_items').select('product_id, quantity, free_qty, cost_price, batch_no, expiry_date').eq('grn_id', g.id);
    setItems((data as Item[]) || []);
  };

  const cancel = async () => {
    if (!detail) return;
    if (!window.confirm(`Cancel ${detail.grn_no}? The received quantities will be taken out of stock again.`)) return;
    setBusy(true);
    const { error } = await supabase.rpc('cancel_grn', { p_id: detail.id, p_reason: cancelReason });
    setBusy(false);
    if (error) { setMsg({ type: 'err', text: error.message }); return; }
    setDetail(null); setMsg({ type: 'ok', text: 'GRN cancelled and stock reversed.' }); load();
  };

  const print = () => {
    if (!detail) return;
    const rowsHtml = items.map((it, i) => `<tr><td>${i + 1}</td><td>${esc(prodName(it.product_id))}</td><td class="n">${qty(it.quantity)}</td><td class="n">${qty(it.free_qty)}</td><td class="n">${fmt(it.cost_price)}</td><td>${esc(it.batch_no)}</td><td>${esc(it.expiry_date)}</td></tr>`).join('');
    printHtml(detail.grn_no, `<h1>Goods Received Note ${esc(detail.grn_no)}</h1>
      <div class="muted">${esc(agencyName(detail.agency_id))} · ${esc(detail.grn_date)}${detail.status === 'CANCELLED' ? ' · <span class="bad">CANCELLED</span>' : ''}</div>
      <p>Supplier: <b>${esc(detail.supplier)}</b> &nbsp; Reference: <b>${esc(detail.reference)}</b> &nbsp; Vehicle: <b>${esc(detail.vehicle_no)}</b></p>
      <table><tr><th>#</th><th>Product</th><th class="n">Qty</th><th class="n">Free</th><th class="n">Cost</th><th>Batch</th><th>Expiry</th></tr>${rowsHtml}</table>
      <p>Total cost: <b>Rs. ${fmt(detail.total_cost)}</b></p><p>${esc(detail.notes)}</p>
      <div class="sign"><div>Received by</div><div>Checked by</div><div>Driver</div></div>`);
  };

  return (
    <div className="p-4 md:p-6 max-w-4xl mx-auto space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="h-11 w-11 rounded-xl bg-emerald-600 text-white flex items-center justify-center"><PackagePlus size={22} /></div>
          <div><h1 className="text-2xl font-bold text-slate-900">GRN</h1><p className="text-sm text-slate-500">Goods received from the company / supplier. Saving adds the stock.</p></div>
        </div>
        <button onClick={openNew} className="h-11 px-4 rounded-xl bg-emerald-600 text-white font-semibold flex items-center gap-1 text-sm"><Plus size={16} /> New GRN</button>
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
        <div className="relative">
          <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input className="w-full h-11 rounded-lg border border-slate-300 pl-10 pr-3 text-sm bg-white" placeholder="Search GRN no, supplier, reference" value={q} onChange={e => setQ(e.target.value)} />
        </div>
      </div>

      {loading ? <p className="text-slate-500">Loading…</p> : shown.length === 0 ? <div className="card p-8 text-center text-slate-500">No GRNs yet.</div> : shown.map(g => (
        <button key={g.id} onClick={() => openDetail(g)} className="card p-4 w-full text-left flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="font-bold text-slate-900">{g.grn_no} <span className="text-sm font-normal text-slate-500">· {g.grn_date}</span></div>
            <div className="text-xs text-slate-500 truncate">{agencyName(g.agency_id)}{g.supplier ? ` · ${g.supplier}` : ''}{g.reference ? ` · Ref ${g.reference}` : ''}</div>
          </div>
          <div className="text-right shrink-0">
            <div className="font-semibold text-slate-900">Rs. {fmt(g.total_cost)}</div>
            <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${g.status === 'RECEIVED' ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-700'}`}>{g.status}</span>
          </div>
        </button>
      ))}

      {open && (
        <div className="fixed inset-0 bg-black/40 flex items-end md:items-center justify-center md:p-4 z-50">
          <div className="bg-white rounded-t-2xl md:rounded-xl w-full max-w-2xl max-h-[96vh] overflow-y-auto">
            <div className="flex justify-between items-center p-4 border-b sticky top-0 bg-white z-10"><h2 className="font-bold">New GRN · {agencyName(agencyId)}</h2><button onClick={() => setOpen(false)}><X size={20} /></button></div>
            <form onSubmit={save} className="p-4 space-y-3">
              {selAgency && selAgency.track_stock === false && (
                <div className="rounded-xl px-3 py-2 text-sm bg-amber-50 text-amber-800 border border-amber-200">Stock tracking is OFF for this agency. The stock will be recorded, but billing will not deduct it until you switch tracking on in Agencies.</div>
              )}
              <div className="grid grid-cols-2 gap-3">
                <div><label className={labelCls}>GRN date *</label><input required type="date" className={inputCls} value={hdr.date} onChange={e => setHdr({ ...hdr, date: e.target.value })} /></div>
                <div><label className={labelCls}>Supplier / from</label><input className={inputCls} placeholder="e.g. Company warehouse" value={hdr.supplier} onChange={e => setHdr({ ...hdr, supplier: e.target.value })} /></div>
                <div><label className={labelCls}>Delivery note / invoice no</label><input className={inputCls} value={hdr.reference} onChange={e => setHdr({ ...hdr, reference: e.target.value })} /></div>
                <div><label className={labelCls}>Vehicle no</label><input className={inputCls} value={hdr.vehicle} onChange={e => setHdr({ ...hdr, vehicle: e.target.value })} /></div>
              </div>

              <div className="space-y-3">
                {lines.map((l, i) => (
                  <div key={i} className="rounded-xl border border-slate-200 p-3 space-y-2 bg-slate-50">
                    <div className="flex gap-2">
                      <select required className={inputCls} value={l.product_id} onChange={e => pickProduct(i, e.target.value)}>
                        <option value="">-- Product --</option>
                        {products.map(p => <option key={p.id} value={p.id}>{p.name}{p.sku ? ` (${p.sku})` : ''}</option>)}
                      </select>
                      {lines.length > 1 && <button type="button" onClick={() => setLines(ls => ls.filter((_, k) => k !== i))} className="h-11 w-11 shrink-0 rounded-lg border border-slate-300 text-slate-500 flex items-center justify-center" aria-label="Remove"><Trash2 size={16} /></button>}
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      <div><label className={labelCls}>Qty *</label><input type="number" min="0" step="any" inputMode="decimal" className={inputCls} value={l.quantity} onChange={e => setLine(i, { quantity: e.target.value })} /></div>
                      <div><label className={labelCls}>Free qty</label><input type="number" min="0" step="any" inputMode="decimal" className={inputCls} value={l.free_qty} onChange={e => setLine(i, { free_qty: e.target.value })} /></div>
                      <div><label className={labelCls}>Cost price</label><input type="number" min="0" step="any" inputMode="decimal" className={inputCls} value={l.cost_price} onChange={e => setLine(i, { cost_price: e.target.value })} /></div>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div><label className={labelCls}>Batch no</label><input className={inputCls} value={l.batch_no} onChange={e => setLine(i, { batch_no: e.target.value })} /></div>
                      <div><label className={labelCls}>Expiry date</label><input type="date" className={inputCls} value={l.expiry_date} onChange={e => setLine(i, { expiry_date: e.target.value })} /></div>
                    </div>
                  </div>
                ))}
                <button type="button" onClick={() => setLines(ls => [...ls, emptyLine()])} className="text-sm font-semibold text-sky-700 flex items-center gap-1"><Plus size={14} /> Add another product</button>
              </div>

              <div><label className={labelCls}>Notes</label><input className={inputCls} value={hdr.notes} onChange={e => setHdr({ ...hdr, notes: e.target.value })} /></div>
              {canSetCost && <label className="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" checked={updateCost} onChange={e => setUpdateCost(e.target.checked)} /> Also update the product cost prices from this GRN (used for profit reports)</label>}
              <div className="flex items-center justify-between text-sm"><span className="text-slate-500">Total cost</span><span className="text-lg font-bold text-slate-900">Rs. {fmt(total)}</span></div>
              {msg && <div className="rounded-xl px-3 py-2 text-sm bg-red-50 text-red-700 border border-red-200">{msg.text}</div>}
              <button disabled={busy} className="w-full h-12 rounded-xl bg-emerald-600 text-white font-bold disabled:opacity-60">{busy ? 'Saving…' : 'Save GRN & add stock'}</button>
            </form>
          </div>
        </div>
      )}

      {detail && (
        <div className="fixed inset-0 bg-black/40 flex items-end md:items-center justify-center md:p-4 z-50">
          <div className="bg-white rounded-t-2xl md:rounded-xl w-full max-w-xl max-h-[92vh] overflow-y-auto">
            <div className="flex justify-between items-center p-4 border-b sticky top-0 bg-white"><h2 className="font-bold">{detail.grn_no}</h2><button onClick={() => setDetail(null)}><X size={20} /></button></div>
            <div className="p-4 space-y-3 text-sm">
              <div className="text-slate-500">{agencyName(detail.agency_id)} · {detail.grn_date}{detail.supplier ? ` · ${detail.supplier}` : ''}{detail.reference ? ` · Ref ${detail.reference}` : ''}{detail.vehicle_no ? ` · ${detail.vehicle_no}` : ''}</div>
              <div className="divide-y divide-slate-100">
                {items.map((it, i) => (
                  <div key={i} className="py-2 flex items-center justify-between gap-3">
                    <div className="min-w-0"><div className="font-semibold text-slate-900 truncate">{prodName(it.product_id)}</div><div className="text-xs text-slate-500">{it.batch_no ? `Batch ${it.batch_no}` : ''}{it.expiry_date ? ` · Exp ${it.expiry_date}` : ''} · cost {fmt(it.cost_price)}</div></div>
                    <div className="text-right font-semibold">{qty(it.quantity)}{it.free_qty ? <span className="text-emerald-600"> +{qty(it.free_qty)} free</span> : null}</div>
                  </div>
                ))}
              </div>
              <div className="flex justify-between font-bold"><span>Total cost</span><span>Rs. {fmt(detail.total_cost)}</span></div>
              {detail.notes && <div className="text-slate-500">{detail.notes}</div>}
              {detail.status === 'CANCELLED' && <div className="rounded-lg bg-red-50 border border-red-200 text-red-700 px-3 py-2">Cancelled{detail.cancel_reason ? `: ${detail.cancel_reason}` : ''}</div>}
              <div className="flex gap-2">
                <button onClick={print} className="flex-1 h-11 rounded-xl border border-slate-300 text-slate-800 font-semibold flex items-center justify-center gap-2"><Printer size={16} /> Print</button>
              </div>
              {detail.status === 'RECEIVED' && (
                <div className="pt-2 border-t border-slate-100 space-y-2">
                  <input className={inputCls} placeholder="Reason for cancelling (optional)" value={cancelReason} onChange={e => setCancelReason(e.target.value)} />
                  <button disabled={busy} onClick={cancel} className="w-full h-11 rounded-xl border border-red-300 text-red-700 font-semibold flex items-center justify-center gap-2 disabled:opacity-60"><Ban size={16} /> Cancel this GRN</button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Grn;
