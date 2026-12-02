import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { Plus, FileDown, Ban, Trash2, AlertCircle, CheckCircle2, ArrowLeft, Receipt } from 'lucide-react';
import { jsPDF } from 'jspdf';
import { supabase } from '../../lib/supabase';
import { useAuthStore } from '../../lib/auth';
import { UserRole } from '../../types/user';
import ShopPicker, { PickerShop } from '../../components/ShopPicker';

interface Agency { id: string; name: string; order_type: string | null; track_stock: boolean | null; allow_out_of_stock: boolean | null }
interface Product { id: string; name: string; code: string | null; price: number | null }
interface StockRow { product_id: string; qty_on_hand: number; qty_reserved: number }
interface Invoice {
  id: string; invoice_no: string; customer_id: string; agency_id: string | null; date: string;
  total_amount: number; discount: number; tax: number; net_amount: number; payment_method: string;
  payment_status: string; printed_at?: string | null; print_count?: number | null; sales_rep_id?: string | null; channel?: string | null; created_by_role?: string | null; returned_amount?: number | null; status: string | null; vat_applied: boolean | null; vat_rate: number | null; created_at: string;
}
interface BookingRow { id: string; booking_number: string; shop_id: string | null; booking_date: string; total_amount: number; sales_rep_id?: string | null }
interface Line { product_id: string; name: string; code: string; quantity: number; price: number; discount: number; is_free: boolean; booked: number; disc_pct: boolean }

const CANCELLERS: string[] = [UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.AGENCY_OWNER];
const money = (n: number) => `Rs. ${Number(n || 0).toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
const lineDisc = (l: Line) => (l.disc_pct ? (l.quantity * l.price * (l.discount || 0)) / 100 : l.discount || 0);
const lineTotal = (l: Line) => (l.is_free ? 0 : Math.max(l.quantity * l.price - lineDisc(l), 0));

const Billing: React.FC = () => {
  const { user } = useAuthStore();
  const canCancel = !!user && CANCELLERS.includes(user.role);
  const [view, setView] = useState<'LIST' | 'NEW'>('LIST');
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [agencies, setAgencies] = useState<Agency[]>([]);
  const [bills, setBills] = useState<Invoice[]>([]);
  const [shopNames, setShopNames] = useState<Record<string, string>>({});
  const [products, setProducts] = useState<Product[]>([]);

  // new bill state
  const [agencyId, setAgencyId] = useState(user?.agencyId || '');
  const [stock, setStock] = useState<Record<string, StockRow>>({});
  const [bookings, setBookings] = useState<BookingRow[]>([]);
  const [booking, setBooking] = useState<BookingRow | null>(null);
  const [shop, setShop] = useState<PickerShop | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [addProduct, setAddProduct] = useState('');
  const [addQty, setAddQty] = useState('1');
  const [vat, setVat] = useState(false);
  const [vatRate, setVatRate] = useState('18');
  const [companyVat, setCompanyVat] = useState<{ enabled: boolean; rate: number }>({ enabled: false, rate: 18 });
  const [method, setMethod] = useState<'CASH' | 'CREDIT' | 'CHEQUE'>('CASH');
  const [billDiscount, setBillDiscount] = useState('');
  const [billDiscPct, setBillDiscPct] = useState(false);
  const [busy, setBusy] = useState(false);
  const [forceDirect, setForceDirect] = useState(false);
  const [attach, setAttach] = useState(false);
  const [attachRep, setAttachRep] = useState('');
  const [agencyReps, setAgencyReps] = useState<{ id: string; full_name: string }[]>([]);
  const [repNames, setRepNames] = useState<Record<string, string>>({});
  const [attrFor, setAttrFor] = useState<Invoice | null>(null);
  const [attrRep, setAttrRep] = useState('');
  const navigate = useNavigate();

  const agency = agencies.find(a => a.id === agencyId);
  const direct = agency?.order_type === 'DIRECT_DELIVERY' || forceDirect;
  const officeUser = !!user && user.role !== UserRole.SALES_REP;
  const sellerIsOffice = !!user && (user.role === UserRole.AGENCY_OWNER || user.role === UserRole.AGENCY_CLERK);
  const [params, setParams] = useSearchParams();
  const openedFromLink = useRef(false);

  const loadBase = useCallback(async () => {
    const [a, p, i] = await Promise.all([
      supabase.from('agencies').select('id, name, order_type, track_stock, allow_out_of_stock, company_id').order('name'),
      supabase.from('products').select('id, name, code, price').order('name'),
      supabase.from('invoices').select('*').order('created_at', { ascending: false }).limit(100),
    ]);
    if (a.error || i.error) setMsg({ type: 'err', text: (a.error || i.error)!.message });
    const ags = (a.data as Agency[]) || [];
    setAgencies(ags);
    if (!agencyId && ags.length) setAgencyId(user?.agencyId || ags[0].id);
    setProducts((p.data as Product[]) || []);
    const inv = (i.data as Invoice[]) || [];
    setBills(inv);
    const repIds = [...new Set(inv.map(x => x.sales_rep_id).filter(Boolean))] as string[];
    if (repIds.length) {
      const { data: rp } = await supabase.from('profiles').select('id, full_name').in('id', repIds);
      setRepNames(Object.fromEntries((rp || []).map((r: any) => [r.id, r.full_name])));
    }
    const ids = [...new Set(inv.map(x => x.customer_id).filter(Boolean))];
    if (ids.length) {
      const { data } = await supabase.from('shops').select('id, name').in('id', ids);
      setShopNames(Object.fromEntries((data || []).map((s: any) => [s.id, s.name])));
    }
  }, [agencyId, user?.agencyId]);
  useEffect(() => { loadBase(); }, [loadBase]);

  const loadAgencyData = useCallback(async () => {
    if (!agencyId) return;
    const [st, bk] = await Promise.all([
      supabase.from('agency_stock').select('product_id, qty_on_hand, qty_reserved').eq('agency_id', agencyId),
      supabase.from('bookings').select('id, booking_number, shop_id, booking_date, total_amount, sales_rep_id')
        .eq('agency_id', agencyId).is('invoice_id', null).neq('status', 'CANCELLED')
        .or('stock_status.is.null,stock_status.eq.RESERVED').order('created_at', { ascending: false }).limit(100),
    ]);
    setStock(Object.fromEntries(((st.data as StockRow[]) || []).map(r => [r.product_id, r])));
    setBookings((bk.data as BookingRow[]) || []);
  }, [agencyId]);
  useEffect(() => { if (view === 'NEW') loadAgencyData(); }, [view, loadAgencyData]);

  useEffect(() => {
    if (!agencyId) return;
    supabase.from('profiles').select('id, full_name').eq('agency_id', agencyId).eq('role', 'SALES_REP').order('full_name')
      .then(({ data }) => setAgencyReps((data as any[]) || []));
  }, [agencyId]);

  // VAT availability comes from the agency's company (Settings / Companies page)
  useEffect(() => {
    const cid = (agency as any)?.company_id;
    if (!cid) return;
    supabase.from('companies').select('vat_enabled, vat_rate').eq('id', cid).single().then(({ data }) => {
      const enabled = !!data?.vat_enabled;
      setCompanyVat({ enabled, rate: Number(data?.vat_rate ?? 18) });
      if (!enabled) setVat(false); else setVatRate(String(data?.vat_rate ?? 18));
    });
  }, [agency]);

  const bookingShopNames = useMemo(() => shopNames, [shopNames]);
  useEffect(() => {
    const need = bookings.map(b => b.shop_id).filter((x): x is string => !!x && !shopNames[x]);
    if (!need.length) return;
    supabase.from('shops').select('id, name').in('id', need).then(({ data }) =>
      setShopNames(prev => ({ ...prev, ...Object.fromEntries((data || []).map((s: any) => [s.id, s.name])) })));
  }, [bookings]); // eslint-disable-line

  const available = (pid: string) => {
    const s = stock[pid];
    return s ? Number(s.qty_on_hand) - Number(s.qty_reserved) : 0;
  };
  const maxFor = (l: Line) => (agency?.track_stock && !agency?.allow_out_of_stock ? available(l.product_id) + l.booked : Infinity);

  // opened from "Deliver & bill" on the Deliveries page: /billing?booking=ID&agency=ID
  useEffect(() => {
    const bid = params.get('booking');
    const sid = params.get('shop');
    if (sid && !openedFromLink.current && agencies.length) {
      openedFromLink.current = true;
      (async () => {
        const { data: sh } = await supabase.from('shops').select('*').eq('id', sid).maybeSingle();
        setParams({}, { replace: true });
        if (!sh) return;
        setAgencyId((sh as any).agency_id || user?.agencyId || agencies[0].id);
        resetNew(); setForceDirect(true); setShop(sh as PickerShop); setView('NEW');
      })();
      return;
    }
    if (!bid || openedFromLink.current || !agencies.length) return;
    openedFromLink.current = true;
    (async () => {
      const ag = params.get('agency'); if (ag) setAgencyId(ag);
      const { data } = await supabase.from('bookings').select('id, booking_number, shop_id, booking_date, total_amount, sales_rep_id').eq('id', bid).maybeSingle();
      setParams({}, { replace: true });
      if (data) { setView('NEW'); await pickBooking(data as BookingRow); }
    })();
  }, [agencies, params]); // eslint-disable-line

  const resetNew = () => { setAttach(false); setAttachRep(''); setForceDirect(false); setBooking(null); setShop(null); setLines([]); setVat(false); setMethod('CASH'); setBillDiscount(''); setBillDiscPct(false); setAddProduct(''); setAddQty('1'); };

  const pickBooking = async (b: BookingRow) => {
    const { data, error } = await supabase.from('booking_items').select('*').eq('booking_id', b.id);
    if (error) return setMsg({ type: 'err', text: error.message });
    const { data: sh } = await supabase.from('shops').select('*').eq('id', b.shop_id).maybeSingle();
    setShop(sh as PickerShop | null);
    setBooking(b);
    setAttach(!!b.sales_rep_id); setAttachRep(b.sales_rep_id || '');
    setLines(((data as any[]) || []).map(it => ({
      product_id: it.inventory_id, name: it.product_name, code: it.product_code || '',
      quantity: Number(it.quantity), price: Number(it.unit_price), discount: Number(it.discount || 0),
      is_free: !!it.is_free, booked: Number(it.quantity), disc_pct: false,
    })));
  };

  const addLine = () => {
    const p = products.find(x => x.id === addProduct);
    const q = Number(addQty);
    if (!p || !q || q <= 0) return;
    const existing = lines.find(l => l.product_id === p.id && !l.is_free);
    if (existing) setLines(lines.map(l => (l === existing ? { ...l, quantity: l.quantity + q } : l)));
    else setLines([...lines, { product_id: p.id, name: p.name, code: p.code || '', quantity: q, price: Number(p.price || 0), discount: 0, is_free: false, booked: 0, disc_pct: false }]);
    setAddProduct(''); setAddQty('1');
  };
  const upd = (i: number, patch: Partial<Line>) => setLines(lines.map((l, k) => (k === i ? { ...l, ...patch } : l)));

  const subtotal = lines.reduce((s, l) => s + lineTotal(l), 0);
  const disc = Math.min(billDiscPct ? (subtotal * (Number(billDiscount) || 0)) / 100 : Number(billDiscount) || 0, subtotal);
  const taxable = subtotal - disc;
  const tax = vat ? Math.round(taxable * (Number(vatRate) || 0)) / 100 : 0;
  const net = taxable + tax;
  const creditLimit = Number(shop?.credit_limit || 0), outstanding = Number(shop?.outstanding || 0);
  const creditExceeded = method !== 'CASH' && creditLimit > 0 && outstanding + net > creditLimit;
  const overStock = lines.some(l => l.quantity > maxFor(l));  // never true when the admin allows billing without stock

  const submit = async () => {
    setMsg(null);
    if (!agencyId) return setMsg({ type: 'err', text: 'Select an agency' });
    if (!shop) return setMsg({ type: 'err', text: direct ? 'Select a shop' : 'Select a booking' });
    const items = lines.filter(l => l.quantity > 0);
    if (!items.length) return setMsg({ type: 'err', text: 'Add at least one item' });
    if (overStock) return setMsg({ type: 'err', text: 'A quantity is more than the available stock' });
    if (creditExceeded) return setMsg({ type: 'err', text: 'Credit limit exceeded for this shop' });
    setBusy(true);
    const { data, error } = await supabase.rpc('create_invoice', {
      p_agency_id: agencyId, p_shop_id: shop.id, p_booking_id: booking?.id || null,
      p_items: items.map(l => ({ product_id: l.product_id, quantity: l.quantity, price: l.price, discount: Math.round(lineDisc(l) * 100) / 100, is_free: l.is_free })),
      p_vat_applied: vat, p_vat_rate: Number(vatRate) || 0, p_payment_method: method, p_discount: disc, p_notes: null,
    });
    setBusy(false);
    if (error) return setMsg({ type: 'err', text: error.message });
    if (officeUser && data) {
      const { error: aErr } = await supabase.rpc('set_invoice_attribution', { p_invoice_id: data, p_rep_id: attach && attachRep ? attachRep : null });
      if (aErr) { setMsg({ type: 'err', text: 'Bill created, but the sale attribution failed: ' + aErr.message }); }
      else setMsg({ type: 'ok', text: 'Bill created' });
    } else setMsg({ type: 'ok', text: 'Bill created' });
    resetNew(); setView('LIST'); await loadBase();
    const { data: inv } = await supabase.from('invoices').select('*').eq('id', data).maybeSingle();
    if (inv) billPdf(inv as Invoice);
  };

  const saveAttribution = async () => {
    if (!attrFor) return;
    const { error } = await supabase.rpc('set_invoice_attribution', { p_invoice_id: attrFor.id, p_rep_id: attrRep || null });
    if (error) return setMsg({ type: 'err', text: error.message });
    setAttrFor(null); setMsg({ type: 'ok', text: 'Sale attribution updated' }); loadBase();
  };

  const cancelBill = async (b: Invoice) => {
    const reason = window.prompt(`Cancel ${b.invoice_no}? Stock will return to the agency. Reason:`);
    if (reason === null) return;
    const { error } = await supabase.rpc('cancel_invoice', { p_invoice_id: b.id, p_reason: reason || null });
    if (error) return setMsg({ type: 'err', text: error.message });
    setMsg({ type: 'ok', text: 'Bill cancelled and stock restored' }); loadBase();
  };

  const billPdf = async (b: Invoice) => {
    const { data: items } = await supabase.from('invoice_items').select('*').eq('invoice_id', b.id);
    const names = Object.fromEntries(products.map(p => [p.id, p.name]));
    const doc = new jsPDF({ unit: 'mm', format: 'a4' });
    doc.setFontSize(18); doc.text('INVOICE', 14, 18);
    doc.setFontSize(10); doc.setTextColor(90);
    doc.text(`Invoice No: ${b.invoice_no}`, 14, 26); doc.text(`Date: ${b.date}`, 14, 31);
    doc.text(`Agency: ${agencies.find(a => a.id === b.agency_id)?.name || '—'}`, 14, 36);
    doc.text(`Customer: ${shopNames[b.customer_id] || '—'}`, 14, 41);
    doc.text(`Payment: ${b.payment_method} (${b.payment_status})`, 14, 46);
    doc.setTextColor(20); let y = 56;
    doc.setFont('helvetica', 'bold'); doc.text('Item', 14, y); doc.text('Qty', 110, y); doc.text('Price', 130, y); doc.text('Total', 196, y, { align: 'right' }); doc.setFont('helvetica', 'normal');
    doc.line(14, y + 2, 196, y + 2); y += 8;
    (items || []).forEach((it: any) => {
      if (y > 270) { doc.addPage(); y = 20; }
      doc.text(String(names[it.inventory_id] || 'Item').slice(0, 48) + (it.is_free ? ' (FREE)' : ''), 14, y);
      doc.text(String(it.quantity), 110, y); doc.text(Number(it.price).toFixed(2), 130, y);
      doc.text(Number(it.total_amount).toFixed(2), 196, y, { align: 'right' }); y += 7;
    });
    doc.line(14, y, 196, y); y += 8;
    const row = (k: string, v: string, bold = false) => { doc.setFont('helvetica', bold ? 'bold' : 'normal'); doc.text(k, 130, y); doc.text(v, 196, y, { align: 'right' }); y += 7; };
    row('Sub total', Number(b.total_amount).toFixed(2));
    if (Number(b.discount) > 0) row('Discount', `-${Number(b.discount).toFixed(2)}`);
    if (b.vat_applied) row(`VAT ${b.vat_rate}%`, Number(b.tax).toFixed(2));
    row('NET TOTAL', Number(b.net_amount).toFixed(2), true);
    doc.save(`${b.invoice_no}.pdf`);
    await supabase.rpc('mark_printed', { p_kind: 'invoice', p_ids: [b.id] });
    loadBase();
  };

  const field = 'h-11 rounded-xl border border-slate-200 px-3 bg-white focus:outline-none focus:ring-2 focus:ring-sky-500';

  const Banner = msg && (
    <div className={`flex items-start gap-2 rounded-xl px-4 py-3 text-sm ${msg.type === 'ok' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-red-50 text-red-700 border border-red-200'}`}>
      {msg.type === 'ok' ? <CheckCircle2 size={18} /> : <AlertCircle size={18} />} {msg.text}
    </div>
  );

  if (view === 'LIST') return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h1 className="text-2xl font-bold text-slate-900">Billing</h1><p className="text-sm text-slate-500">Invoices for deliveries and direct sales.</p></div>
        <button onClick={() => { if (sellerIsOffice) { navigate('/sfa'); return; } resetNew(); setMsg(null); setView('NEW'); }} className="h-11 px-5 rounded-xl bg-slate-900 text-white font-semibold flex items-center gap-2"><Plus size={18} /> New bill</button>
      </div>
      {Banner}
      <div className="space-y-3">
        {bills.length === 0 && <div className="card p-8 text-center text-slate-500">No bills yet.</div>}
        {bills.map(b => {
          const cancelled = b.status === 'CANCELLED';
          return (
            <div key={b.id} className={`card p-4 border-l-4 ${cancelled ? 'opacity-60 border-l-slate-300' : b.printed_at ? 'border-l-emerald-400' : 'border-l-amber-400'}`}>
              <div className="flex flex-wrap justify-between gap-2">
                <div>
                  <div className="font-bold text-slate-900 flex items-center gap-2"><Receipt size={16} /> {b.invoice_no}{!cancelled && <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${b.printed_at ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>{b.printed_at ? `Printed ×${b.print_count || 1}` : 'Not printed'}</span>}</div>
                  <div className="text-sm text-slate-500">{shopNames[b.customer_id] || '—'} · {b.date} · <span className={b.channel === 'REP' ? 'text-sky-700 font-semibold' : 'text-slate-700 font-semibold'}>{b.channel === 'REP' ? `Rep: ${repNames[b.sales_rep_id || ''] || '—'}` : 'Agency sale'}</span>{Number(b.returned_amount) > 0 && <span className="text-amber-700"> · Returned {money(Number(b.returned_amount))}</span>}</div>
                </div>
                <div className="text-right">
                  <div className="text-lg font-extrabold">{money(b.net_amount)}</div>
                  <span className={`inline-block text-xs font-semibold rounded-full px-3 py-1 ${cancelled ? 'bg-red-50 text-red-700' : b.payment_status === 'PAID' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>
                    {cancelled ? 'CANCELLED' : `${b.payment_method} · ${b.payment_status}`}
                  </span>
                </div>
              </div>
              <div className="mt-3 flex gap-2">
                <button onClick={() => billPdf(b)} className="h-9 px-3 rounded-xl border border-slate-300 text-sm font-semibold flex items-center gap-1"><FileDown size={15} /> PDF</button>
                {officeUser && !cancelled && <button onClick={() => { setAttrFor(b); setAttrRep(b.sales_rep_id || ''); }} className="h-9 px-3 rounded-xl border border-slate-300 text-sm font-semibold">Sale: rep / agency</button>}
                {canCancel && !cancelled && <button onClick={() => cancelBill(b)} className="h-9 px-3 rounded-xl border border-red-300 text-red-700 text-sm font-semibold flex items-center gap-1"><Ban size={15} /> Cancel bill</button>}
              </div>
            </div>
          );
        })}
      </div>
      {attrFor && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl p-5 space-y-3">
            <div className="font-bold text-slate-900">Sale attribution — {attrFor.invoice_no}</div>
            <select value={attrRep} onChange={e => setAttrRep(e.target.value)} className="w-full h-11 rounded-xl border border-slate-200 px-3 bg-white">
              <option value="">Agency sale (not counted for any rep)</option>
              {agencyReps.map(r => <option key={r.id} value={r.id}>Count for {r.full_name}</option>)}
            </select>
            <div className="flex gap-2">
              <button onClick={() => setAttrFor(null)} className="flex-1 h-11 rounded-xl border border-slate-300 font-semibold">Cancel</button>
              <button onClick={saveAttribution} className="flex-1 h-11 rounded-xl bg-slate-900 text-white font-semibold">Save</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );

  return (
    <div className="space-y-5 max-w-3xl">
      <button onClick={() => setView('LIST')} className="text-sm text-slate-600 flex items-center gap-1"><ArrowLeft size={16} /> Back to bills</button>
      <h1 className="text-2xl font-bold text-slate-900">New bill</h1>
      {Banner}

      <div className="card p-5 space-y-4">
        <div className="grid sm:grid-cols-2 gap-3">
          <div>
            <label className="text-sm font-medium">Agency</label>
            <select value={agencyId} disabled={!!user?.agencyId} onChange={e => { setAgencyId(e.target.value); resetNew(); }} className={field + ' w-full'}>
              {agencies.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </div>
          <div className="flex items-end">
            <span className={`text-xs font-semibold rounded-full px-3 py-2 ${direct ? 'bg-sky-50 text-blue-700' : 'bg-amber-50 text-amber-700'}`}>
              {direct ? 'Direct delivery — bill immediately' : 'Booking — bill on delivery'}
            </span>
          </div>
        </div>

        {/* Step: booking or shop */}
        {!direct && !booking && (
          <div className="space-y-2">
            <div className="text-sm font-medium">Select booking to bill</div>
            {bookings.length === 0 && <div className="text-sm text-slate-500">No open bookings for this agency.</div>}
            <ul className="divide-y divide-slate-100 rounded-xl border border-slate-100 max-h-72 overflow-auto">
              {bookings.map(b => (
                <li key={b.id}><button onClick={() => pickBooking(b)} className="w-full text-left px-3 py-2.5 hover:bg-slate-50 flex justify-between">
                  <span><b>{b.booking_number}</b><span className="text-slate-500"> · {b.shop_id ? bookingShopNames[b.shop_id] || '' : ''}</span></span>
                  <span className="text-sm text-slate-600">{money(b.total_amount)}</span></button></li>
              ))}
            </ul>
          </div>
        )}
        {direct && !shop && <ShopPicker onSelect={s => setShop(s)} />}

        {shop && (
          <div className="rounded-xl border border-slate-200 p-3 flex justify-between gap-3 text-sm">
            <div><div className="font-bold text-slate-900">{shop.name}</div><div className="text-slate-500">{booking ? `Booking ${booking.booking_number}` : shop.area || ''}</div></div>
            <button onClick={() => { setShop(null); setBooking(null); setLines([]); }} className="text-slate-500 underline">Change</button>
          </div>
        )}
      </div>

      {shop && (
        <>
          <div className="card p-5 space-y-3">
            <div className="font-bold text-slate-900">Items</div>
            {booking && <p className="text-xs text-slate-500">You can lower a quantity or remove an item — the difference goes back to the agency stock automatically.</p>}
            {lines.map((l, i) => (
              <div key={i} className="rounded-xl border border-slate-100 p-3 space-y-2">
                <div className="flex justify-between gap-2">
                  <div className="font-semibold text-slate-900">{l.name} <span className="text-xs text-slate-400">{l.code}</span>{agency?.track_stock && <span className={`ml-2 text-xs font-bold ${available(l.product_id) + l.booked <= 0 ? 'text-red-600' : 'text-emerald-600'}`}>STK {available(l.product_id) + l.booked}</span>}{l.is_free && <span className="ml-2 text-xs text-emerald-600 font-bold">FREE</span>}</div>
                  <button onClick={() => setLines(lines.filter((_, k) => k !== i))} className="text-red-600"><Trash2 size={16} /></button>
                </div>
                <div className="grid grid-cols-3 gap-2 text-sm">
                  <div><label className="text-xs text-slate-500">Qty{l.booked ? ` (booked ${l.booked})` : ''}</label>
                    <input type="number" min={0} value={l.quantity} onChange={e => upd(i, { quantity: Number(e.target.value) })} className={field + ' w-full'} /></div>
                  <div><label className="text-xs text-slate-500">Price</label><div className="h-11 flex items-center font-semibold">{money(l.price)}</div></div>
                  <div><label className="text-xs text-slate-500 flex items-center gap-1">Discount
                    <button type="button" onClick={() => upd(i, { disc_pct: !l.disc_pct })} className="ml-1 px-2 rounded-md bg-slate-100 font-semibold text-slate-700">{l.disc_pct ? '%' : 'Rs.'}</button></label>
                    <input type="number" min={0} value={l.discount || ''} onChange={e => upd(i, { discount: Number(e.target.value) })} className={field + ' w-full'} /></div>
                </div>
                <div className="flex justify-between text-xs text-slate-500">
                  <label className="flex items-center gap-2"><input type="checkbox" checked={l.is_free} onChange={e => upd(i, { is_free: e.target.checked })} /> Free issue</label>
                  <span>{agency?.track_stock ? `Max ${Number.isFinite(maxFor(l)) ? maxFor(l) : '—'}` : ''} · Line {money(lineTotal(l))}</span>
                </div>
                {l.quantity > maxFor(l) && <div className="text-xs text-red-600">More than available stock</div>}
                {agency?.track_stock && agency?.allow_out_of_stock && l.quantity > available(l.product_id) + l.booked && <div className="text-xs text-amber-600">Beyond stock — allowed by admin</div>}
              </div>
            ))}
            <div className="flex gap-2">
              <select value={addProduct} onChange={e => setAddProduct(e.target.value)} className={field + ' flex-1 min-w-0'}>
                <option value="">Add product…</option>
                {products.map(p => <option key={p.id} value={p.id}>{p.name}{agency?.track_stock ? ` · STK ${available(p.id)}` : ''}</option>)}
              </select>
              <input type="number" min={1} value={addQty} onChange={e => setAddQty(e.target.value)} className={field + ' w-20'} />
              <button onClick={addLine} className="h-11 px-4 rounded-xl bg-slate-900 text-white font-semibold">Add</button>
            </div>
          </div>

          <div className="card p-5 space-y-3">
            <div className="grid grid-cols-3 gap-2">
              {(['CASH', 'CREDIT', 'CHEQUE'] as const).map(m => (
                <button key={m} onClick={() => setMethod(m)} className={`h-11 rounded-xl text-sm font-semibold border ${method === m ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200'}`}>{m === 'CASH' ? 'Cash' : m === 'CREDIT' ? 'Credit' : 'Cheque'}</button>
              ))}
            </div>
            <div className="flex items-center gap-3">
              {companyVat.enabled ? <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" checked={vat} onChange={e => setVat(e.target.checked)} /> Add VAT</label> : <span className="text-xs text-gray-400">VAT is off for this company</span>}
              {vat && <div className="flex items-center gap-1"><input type="number" value={vatRate} onChange={e => setVatRate(e.target.value)} className={field + ' w-20'} /><span className="text-sm">%</span></div>}
            </div>
            <div><label className="text-xs text-slate-500 flex items-center gap-1">Bill discount
                <button type="button" onClick={() => setBillDiscPct(!billDiscPct)} className="ml-1 px-2 rounded-md bg-slate-100 font-semibold text-slate-700">{billDiscPct ? '%' : 'Rs.'}</button></label>
              <input type="number" min={0} value={billDiscount} onChange={e => setBillDiscount(e.target.value)} className={field + ' w-full'} /></div>

            {officeUser && (
              <div className="rounded-xl border border-slate-200 p-3 space-y-2">
                <label className="flex items-center justify-between text-sm font-medium">
                  <span>{attach ? 'Count this sale for a sales rep' : 'Agency sale (not counted for any rep)'}</span>
                  <input type="checkbox" className="h-5 w-5" checked={attach} onChange={e => setAttach(e.target.checked)} />
                </label>
                {attach && (
                  <select value={attachRep} onChange={e => setAttachRep(e.target.value)} className={field + ' w-full'}>
                    <option value="">Select rep…</option>
                    {agencyReps.map(r => <option key={r.id} value={r.id}>{r.full_name}</option>)}
                  </select>
                )}
                <p className="text-xs text-slate-500">You can change this later from the bill list.</p>
              </div>
            )}

            <div className="rounded-xl bg-slate-50 p-4 text-sm space-y-1">
              <div className="flex justify-between"><span>Sub total</span><span>{money(subtotal)}</span></div>
              {disc > 0 && <div className="flex justify-between"><span>Discount</span><span>-{money(disc)}</span></div>}
              {vat && <div className="flex justify-between"><span>VAT {vatRate}%</span><span>{money(tax)}</span></div>}
              <div className="flex justify-between text-lg font-extrabold"><span>Net total</span><span>{money(net)}</span></div>
            </div>

            {method !== 'CASH' && creditLimit > 0 && (
              <div className={`text-sm rounded-xl px-3 py-2 ${creditExceeded ? 'bg-red-50 text-red-700' : 'bg-slate-50 text-slate-600'}`}>
                Credit limit {money(creditLimit)} · Outstanding {money(outstanding)} · After this bill {money(outstanding + net)}
              </div>
            )}

            <button disabled={busy || !lines.length} onClick={submit} className="w-full h-12 rounded-xl bg-slate-900 text-white font-semibold disabled:opacity-50">{busy ? 'Saving…' : 'Create bill'}</button>
          </div>
        </>
      )}
    </div>
  );
};

export default Billing;
