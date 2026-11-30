import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, ArrowLeft, Ban, AlertCircle, CheckCircle2, Trash2, Download } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useAuthStore } from '../../lib/auth';
import { UserRole } from '../../types/user';
import ShopPicker, { PickerShop } from '../../components/ShopPicker';

type Cat = 'GOODS' | 'SHORT_EXPIRY' | 'EXPIRED';
const CAT_LABEL: Record<Cat, string> = { GOODS: 'Goods (back to stock)', SHORT_EXPIRY: 'Short expiry', EXPIRED: 'Expired' };
const CAT_SHORT: Record<Cat, string> = { GOODS: 'Goods', SHORT_EXPIRY: 'Short expiry', EXPIRED: 'Expired' };
const CAT_CHIP: Record<Cat, string> = { GOODS: 'bg-emerald-50 text-emerald-700', SHORT_EXPIRY: 'bg-amber-50 text-amber-700', EXPIRED: 'bg-red-50 text-red-700' };

interface Agency { id: string; name: string; return_deduction_pct: number | null; track_stock: boolean | null }
interface Product { id: string; name: string; code: string | null; price: number | null }
interface Ret { id: string; return_no: string; shop_id: string; invoice_id: string | null; return_kind: string; return_date: string; total_amount: number; status: string; deduction_pct: number }
interface Inv { id: string; invoice_no: string; date: string; net_amount: number }
interface Line { product_id: string; name: string; base: number; maxQty: number | null; quantity: number; override: string; category: Cat; reason: string }

const money = (n: number) => `Rs. ${Number(n || 0).toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const monthStart = () => today().slice(0, 8) + '01';
const CANCELLERS: string[] = [UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.AGENCY_OWNER];

const Returns: React.FC = () => {
  const { user } = useAuthStore();
  const isAdmin = !!user && ([UserRole.SUPER_ADMIN, UserRole.ADMIN] as string[]).includes(user.role);
  const canCancel = !!user && CANCELLERS.includes(user.role);
  const [tab, setTab] = useState<'LIST' | 'NEW' | 'REPORT'>(new URLSearchParams(window.location.search).get('shop') ? 'NEW' : 'LIST');
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [agencies, setAgencies] = useState<Agency[]>([]);
  const [agencyId, setAgencyId] = useState(user?.agencyId || '');
  const [products, setProducts] = useState<Product[]>([]);
  const [returns, setReturns] = useState<Ret[]>([]);
  const [shopNames, setShopNames] = useState<Record<string, string>>({});

  // new return
  const [shop, setShop] = useState<PickerShop | null>(null);
  const [bills, setBills] = useState<Inv[]>([]);
  const [invoiceId, setInvoiceId] = useState<string>('');
  const [lines, setLines] = useState<Line[]>([]);
  const [pct, setPct] = useState('0');
  const [notes, setNotes] = useState('');
  const [addProduct, setAddProduct] = useState('');
  const [busy, setBusy] = useState(false);

  // report
  const [from, setFrom] = useState(monthStart());
  const [to, setTo] = useState(today());
  const [rows, setRows] = useState<any[]>([]);

  const agency = agencies.find(a => a.id === agencyId);

  const load = useCallback(async () => {
    const [a, p, r] = await Promise.all([
      supabase.from('agencies').select('id, name, return_deduction_pct, track_stock').order('name'),
      supabase.from('products').select('id, name, code, price').order('name'),
      supabase.from('sales_returns').select('*').order('created_at', { ascending: false }).limit(100),
    ]);
    if (a.error || r.error) setMsg({ type: 'err', text: (a.error || r.error)!.message });
    const ags = (a.data as Agency[]) || [];
    setAgencies(ags); if (!agencyId && ags.length) setAgencyId(ags[0].id);
    setProducts((p.data as Product[]) || []);
    const rs = (r.data as Ret[]) || []; setReturns(rs);
    const ids = [...new Set(rs.map(x => x.shop_id))];
    if (ids.length) {
      const { data } = await supabase.from('shops').select('id, name').in('id', ids);
      setShopNames(Object.fromEntries((data || []).map((s: any) => [s.id, s.name])));
    }
  }, [agencyId]);
  useEffect(() => { load(); }, [load]);

  const price = (l: Line) => (l.override !== '' ? Number(l.override) : Math.round(l.base * (1 - (Number(pct) || 0) / 100) * 100) / 100);
  const total = lines.reduce((s, l) => s + l.quantity * price(l), 0);

  const resetNew = () => { setShop(null); setBills([]); setInvoiceId(''); setLines([]); setNotes(''); setAddProduct(''); setPct(String(agency?.return_deduction_pct ?? 0)); };

  const pickShop = async (s: PickerShop) => {
    setShop(s); setInvoiceId(''); setLines([]);
    const { data } = await supabase.from('invoices').select('id, invoice_no, date, net_amount')
      .eq('customer_id', s.id).neq('status', 'CANCELLED').order('created_at', { ascending: false }).limit(50);
    setBills((data as Inv[]) || []);
  };

  const pickBill = async (id: string) => {
    setInvoiceId(id); setLines([]);
    if (!id) return;
    const [it, rt] = await Promise.all([
      supabase.from('invoice_items').select('inventory_id, quantity, total_amount, is_free').eq('invoice_id', id),
      supabase.from('sales_return_items').select('product_id, quantity, sales_returns!inner(invoice_id, status)').eq('sales_returns.invoice_id', id).eq('sales_returns.status', 'ACTIVE'),
    ]);
    const returned: Record<string, number> = {};
    ((rt.data as any[]) || []).forEach(r => { returned[r.product_id] = (returned[r.product_id] || 0) + Number(r.quantity); });
    const agg: Record<string, { qty: number; paidQty: number; value: number }> = {};
    ((it.data as any[]) || []).forEach(r => {
      const a = (agg[r.inventory_id] ||= { qty: 0, paidQty: 0, value: 0 });
      a.qty += Number(r.quantity);
      if (!r.is_free) { a.paidQty += Number(r.quantity); a.value += Number(r.total_amount); }
    });
    setLines(Object.entries(agg).map(([pid, a]) => ({
      product_id: pid, name: products.find(p => p.id === pid)?.name || 'Product',
      base: a.paidQty > 0 ? a.value / a.paidQty : 0, maxQty: Math.max(a.qty - (returned[pid] || 0), 0),
      quantity: 0, override: '', category: 'GOODS' as Cat, reason: '',
    })));
  };

  const addMarketLine = () => {
    const p = products.find(x => x.id === addProduct); if (!p) return;
    if (lines.some(l => l.product_id === p.id)) return setAddProduct('');
    setLines([...lines, { product_id: p.id, name: p.name, base: Number(p.price || 0), maxQty: null, quantity: 1, override: '', category: 'GOODS', reason: '' }]);
    setAddProduct('');
  };
  const upd = (i: number, patch: Partial<Line>) => setLines(lines.map((l, k) => (k === i ? { ...l, ...patch } : l)));

  const submit = async () => {
    setMsg(null);
    if (!shop) return setMsg({ type: 'err', text: 'Select a shop' });
    const items = lines.filter(l => l.quantity > 0);
    if (!items.length) return setMsg({ type: 'err', text: 'Enter a return quantity for at least one item' });
    if (items.some(l => l.maxQty !== null && l.quantity > l.maxQty)) return setMsg({ type: 'err', text: 'A return quantity is more than what is left on the bill' });
    setBusy(true);
    const { error } = await supabase.rpc('create_sales_return', {
      p_agency_id: agencyId, p_shop_id: shop.id, p_invoice_id: invoiceId || null,
      p_items: items.map(l => ({ product_id: l.product_id, quantity: l.quantity, return_price: price(l), category: l.category, reason: l.reason || null })),
      p_deduction_pct: Number(pct) || 0, p_notes: notes.trim() || null,
    });
    setBusy(false);
    if (error) return setMsg({ type: 'err', text: error.message });
    setMsg({ type: 'ok', text: 'Return recorded' }); resetNew(); setTab('LIST'); load();
  };

  const cancelReturn = async (r: Ret) => {
    if (!window.confirm(`Cancel ${r.return_no}? Stock and the shop balance will be reversed.`)) return;
    const { error } = await supabase.rpc('cancel_sales_return', { p_return_id: r.id });
    if (error) return setMsg({ type: 'err', text: error.message });
    setMsg({ type: 'ok', text: 'Return cancelled' }); load();
  };

  const saveDeduction = async () => {
    const { error } = await supabase.rpc('set_return_deduction', { p_agency_id: agencyId, p_pct: Number(pct) || 0 });
    if (error) return setMsg({ type: 'err', text: error.message });
    setAgencies(agencies.map(a => (a.id === agencyId ? { ...a, return_deduction_pct: Number(pct) || 0 } : a)));
    setMsg({ type: 'ok', text: 'Default deduction saved for this agency' });
  };

  // ----- report -----
  const loadReport = useCallback(async () => {
    const { data, error } = await supabase.from('sales_return_items')
      .select('product_id, quantity, total_amount, category, sales_returns!inner(return_date, agency_id, status)')
      .eq('sales_returns.status', 'ACTIVE').gte('sales_returns.return_date', from).lte('sales_returns.return_date', to);
    if (error) setMsg({ type: 'err', text: error.message });
    setRows(((data as any[]) || []).filter(r => !agencyId || r.sales_returns.agency_id === agencyId));
  }, [from, to, agencyId]);
  useEffect(() => { if (tab === 'REPORT') loadReport(); }, [tab, loadReport]);

  const byCat = useMemo(() => {
    const o: Record<Cat, { qty: number; value: number }> = { GOODS: { qty: 0, value: 0 }, SHORT_EXPIRY: { qty: 0, value: 0 }, EXPIRED: { qty: 0, value: 0 } };
    rows.forEach(r => { const c = (r.category as Cat) in o ? (r.category as Cat) : 'GOODS'; o[c].qty += Number(r.quantity); o[c].value += Number(r.total_amount); });
    return o;
  }, [rows]);
  const byProduct = useMemo(() => {
    const m = new Map<string, Record<Cat, number>>();
    rows.forEach(r => { const e = m.get(r.product_id) || { GOODS: 0, SHORT_EXPIRY: 0, EXPIRED: 0 }; e[r.category as Cat] = (e[r.category as Cat] || 0) + Number(r.quantity); m.set(r.product_id, e); });
    return [...m.entries()].map(([pid, c]) => ({ name: products.find(p => p.id === pid)?.name || 'Product', ...c }))
      .sort((a, b) => b.EXPIRED + b.SHORT_EXPIRY + b.GOODS - (a.EXPIRED + a.SHORT_EXPIRY + a.GOODS));
  }, [rows, products]);

  const exportCsv = () => {
    const lines = ['Product,Goods qty,Short expiry qty,Expired qty', ...byProduct.map(r => `"${r.name.replace(/"/g, '""')}",${r.GOODS},${r.SHORT_EXPIRY},${r.EXPIRED}`)];
    const url = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv' }));
    const a = document.createElement('a'); a.href = url; a.download = `returns_${from}_${to}.csv`; a.click(); URL.revokeObjectURL(url);
  };

  const field = 'h-11 rounded-xl border border-slate-200 px-3 bg-white focus:outline-none focus:ring-2 focus:ring-sky-500';
  const Banner = msg && (
    <div className={`flex items-start gap-2 rounded-xl px-4 py-3 text-sm ${msg.type === 'ok' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-red-50 text-red-700 border border-red-200'}`}>
      {msg.type === 'ok' ? <CheckCircle2 size={18} /> : <AlertCircle size={18} />} {msg.text}
    </div>
  );

  return (
    <div className="space-y-5 max-w-3xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h1 className="text-2xl font-bold text-slate-900">Returns</h1><p className="text-sm text-slate-500">Market and bill returns, with goods / short-expiry / expired tracking.</p></div>
        {tab !== 'NEW' && <button onClick={() => { resetNew(); setMsg(null); setTab('NEW'); }} className="h-11 px-5 rounded-xl bg-slate-900 text-white font-semibold flex items-center gap-2"><Plus size={18} /> New return</button>}
      </div>

      {tab !== 'NEW' && (
        <div className="flex gap-2">
          {([['LIST', 'Returns'], ['REPORT', 'Report']] as const).map(([k, l]) => (
            <button key={k} onClick={() => setTab(k)} className={`h-10 px-4 rounded-xl text-sm font-semibold border ${tab === k ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-600 border-slate-200'}`}>{l}</button>
          ))}
        </div>
      )}
      {Banner}

      {tab === 'LIST' && (
        <div className="space-y-3">
          {returns.length === 0 && <div className="card p-8 text-center text-slate-500">No returns yet.</div>}
          {returns.map(r => (
            <div key={r.id} className={`card p-4 ${r.status === 'CANCELLED' ? 'opacity-60' : ''}`}>
              <div className="flex flex-wrap justify-between gap-2">
                <div><div className="font-bold text-slate-900">{r.return_no}</div>
                  <div className="text-sm text-slate-500">{shopNames[r.shop_id] || '—'} · {r.return_date} · {r.return_kind === 'BILL_RETURN' ? 'Bill return' : 'Market return'}</div></div>
                <div className="text-right"><div className="text-lg font-extrabold">{money(r.total_amount)}</div>
                  {r.status === 'CANCELLED' && <span className="text-xs font-semibold text-red-700 bg-red-50 rounded-full px-3 py-1">CANCELLED</span>}</div>
              </div>
              {canCancel && r.status !== 'CANCELLED' && <button onClick={() => cancelReturn(r)} className="mt-3 h-9 px-3 rounded-xl border border-red-300 text-red-700 text-sm font-semibold flex items-center gap-1"><Ban size={15} /> Cancel return</button>}
            </div>
          ))}
        </div>
      )}

      {tab === 'REPORT' && (
        <div className="space-y-4">
          <div className="card p-4 grid gap-3 sm:grid-cols-3">
            <select value={agencyId} disabled={!!user?.agencyId} onChange={e => setAgencyId(e.target.value)} className={field}>{agencies.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
            <input type="date" value={from} onChange={e => setFrom(e.target.value)} className={field} />
            <input type="date" value={to} onChange={e => setTo(e.target.value)} className={field} />
          </div>
          <div className="grid grid-cols-3 gap-3">
            {(['GOODS', 'SHORT_EXPIRY', 'EXPIRED'] as Cat[]).map(c => (
              <div key={c} className="card p-4">
                <span className={`text-xs font-semibold rounded-full px-3 py-1 ${CAT_CHIP[c]}`}>{CAT_SHORT[c]}</span>
                <div className="mt-3 text-2xl font-extrabold text-slate-900">{byCat[c].qty}</div>
                <div className="text-xs text-slate-500">units · {money(byCat[c].value)}</div>
              </div>
            ))}
          </div>
          <div className="card p-4">
            <div className="flex items-center justify-between mb-3"><div className="font-bold text-slate-900">By product</div>
              <button onClick={exportCsv} className="h-9 px-3 rounded-xl border border-slate-300 text-sm font-semibold flex items-center gap-1"><Download size={15} /> CSV</button></div>
            {byProduct.length === 0 ? <div className="text-sm text-slate-500 py-4 text-center">No returns in this period.</div> : (
              <div className="overflow-x-auto"><table className="w-full text-sm">
                <thead><tr className="text-left text-slate-500"><th className="py-2">Product</th><th>Goods</th><th>Short exp.</th><th>Expired</th></tr></thead>
                <tbody>{byProduct.map(r => <tr key={r.name} className="border-t border-slate-100"><td className="py-2 font-medium">{r.name}</td><td>{r.GOODS}</td><td>{r.SHORT_EXPIRY}</td><td className={r.EXPIRED ? 'text-red-600 font-semibold' : ''}>{r.EXPIRED}</td></tr>)}</tbody>
              </table></div>)}
          </div>
        </div>
      )}

      {tab === 'NEW' && (
        <div className="space-y-4">
          <button onClick={() => setTab('LIST')} className="text-sm text-slate-600 flex items-center gap-1"><ArrowLeft size={16} /> Back</button>
          <div className="card p-5 space-y-3">
            <select value={agencyId} disabled={!!user?.agencyId} onChange={e => { setAgencyId(e.target.value); resetNew(); }} className={field + ' w-full'}>{agencies.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
            {!shop ? <ShopPicker onSelect={pickShop} /> : (
              <>
                <div className="rounded-xl border border-slate-200 p-3 flex justify-between text-sm"><b>{shop.name}</b><button onClick={resetNew} className="text-slate-500 underline">Change</button></div>
                <div><label className="text-sm font-medium">Return against bill</label>
                  <select value={invoiceId} onChange={e => pickBill(e.target.value)} className={field + ' w-full'}>
                    <option value="">No bill — market return</option>
                    {bills.map(b => <option key={b.id} value={b.id}>{b.invoice_no} · {b.date} · {money(b.net_amount)}</option>)}
                  </select></div>
              </>
            )}
          </div>

          {shop && (
            <div className="card p-5 space-y-3">
              <div className="flex items-end gap-3">
                <div><label className="text-xs text-slate-500">Price deduction %</label>
                  <input type="number" min={0} max={100} value={pct} onChange={e => setPct(e.target.value)} className={field + ' w-28'} /></div>
                {isAdmin && <button onClick={saveDeduction} className="h-11 px-3 rounded-xl border border-slate-300 text-sm font-semibold">Save as agency default</button>}
                <p className="text-xs text-slate-500 flex-1">Return price = bill price − this %. You can still edit each price.</p>
              </div>

              {lines.map((l, i) => (
                <div key={l.product_id} className="rounded-xl border border-slate-100 p-3 space-y-2">
                  <div className="flex justify-between"><div className="font-semibold text-slate-900">{l.name}</div>
                    {l.maxQty === null && <button onClick={() => setLines(lines.filter((_, k) => k !== i))} className="text-red-600"><Trash2 size={16} /></button>}</div>
                  <div className="grid grid-cols-3 gap-2 text-sm">
                    <div><label className="text-xs text-slate-500">Qty{l.maxQty !== null ? ` (max ${l.maxQty})` : ''}</label>
                      <input type="number" min={0} value={l.quantity} onChange={e => upd(i, { quantity: Number(e.target.value) })} className={field + ' w-full'} /></div>
                    <div><label className="text-xs text-slate-500">Return price</label>
                      <input type="number" min={0} value={l.override !== '' ? l.override : price(l)} onChange={e => upd(i, { override: e.target.value })} className={field + ' w-full'} /></div>
                    <div><label className="text-xs text-slate-500">Bill price</label><div className="h-11 flex items-center font-semibold">{money(Math.round(l.base * 100) / 100)}</div></div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <select value={l.category} onChange={e => upd(i, { category: e.target.value as Cat })} className={field}>{(Object.keys(CAT_LABEL) as Cat[]).map(c => <option key={c} value={c}>{CAT_LABEL[c]}</option>)}</select>
                    <input value={l.reason} onChange={e => upd(i, { reason: e.target.value })} placeholder="Reason (optional)" className={field} />
                  </div>
                </div>
              ))}

              {!invoiceId && (
                <div className="flex gap-2">
                  <select value={addProduct} onChange={e => setAddProduct(e.target.value)} className={field + ' flex-1 min-w-0'}><option value="">Add product…</option>{products.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
                  <button onClick={addMarketLine} className="h-11 px-4 rounded-xl bg-slate-900 text-white font-semibold">Add</button>
                </div>
              )}
              {invoiceId && lines.length === 0 && <div className="text-sm text-slate-500">Nothing left to return on this bill.</div>}

              <textarea value={notes} onChange={e => setNotes(e.target.value)} rows={2} placeholder="Notes (optional)" className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm" />
              <div className="rounded-xl bg-slate-50 p-4 flex justify-between text-lg font-extrabold"><span>Return value</span><span>{money(total)}</span></div>
              <p className="text-xs text-slate-500">This amount is credited to the shop's account. Only “Goods” returns go back into stock; short-expiry and expired are counted separately.</p>
              <button disabled={busy || total <= 0} onClick={submit} className="w-full h-12 rounded-xl bg-slate-900 text-white font-semibold disabled:opacity-50">{busy ? 'Saving…' : 'Save return'}</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default Returns;
