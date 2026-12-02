import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Printer, CheckSquare, Square, Truck, AlertCircle, CheckCircle2, ReceiptText } from 'lucide-react';
import { jsPDF } from 'jspdf';
import { supabase } from '../../lib/supabase';
import { useAuthStore } from '../../lib/auth';
import { useI18n } from '../../lib/i18n';

interface Agency { id: string; name: string }
interface Row {
  id: string; booking_number: string; booking_date: string; total_amount: number; shop_id: string | null;
  sales_rep_id: string | null; printed_at: string | null; print_count: number; agency_id: string;
}

const money = (n: number) => `Rs. ${Number(n || 0).toLocaleString(undefined, { maximumFractionDigits: 2 })}`;

/** Owner / Clerk: tick many booked orders -> print all delivery bills in one go -> deliver & make the actual bill. */
const Deliveries: React.FC = () => {
  const { t } = useI18n();
  const { user } = useAuthStore();
  const navigate = useNavigate();
  const [agencies, setAgencies] = useState<Agency[]>([]);
  const [agencyId, setAgencyId] = useState(user?.agencyId || '');
  const [rows, setRows] = useState<Row[]>([]);
  const [shops, setShops] = useState<Record<string, any>>({});
  const [reps, setReps] = useState<Record<string, string>>({});
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState<'ALL' | 'NOT_PRINTED' | 'PRINTED'>('ALL');
  const [repFilter, setRepFilter] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    supabase.from('agencies').select('id, name').order('name').then(({ data }) => {
      setAgencies((data as Agency[]) || []);
      if (!agencyId && data?.length) setAgencyId(user?.agencyId || data[0].id);
    });
  }, []); // eslint-disable-line

  const load = useCallback(async () => {
    if (!agencyId) return;
    const { data, error } = await supabase.from('bookings')
      .select('id, booking_number, booking_date, total_amount, shop_id, sales_rep_id, printed_at, print_count, agency_id')
      .eq('agency_id', agencyId).is('invoice_id', null).neq('status', 'CANCELLED')
      .or('stock_status.is.null,stock_status.eq.RESERVED').order('created_at', { ascending: false }).limit(300);
    if (error) return setMsg({ type: 'err', text: error.message });
    const list = (data as Row[]) || [];
    setRows(list); setSel(new Set());
    const shopIds = [...new Set(list.map(r => r.shop_id).filter(Boolean))] as string[];
    const repIds = [...new Set(list.map(r => r.sales_rep_id).filter(Boolean))] as string[];
    const [sh, rp] = await Promise.all([
      shopIds.length ? supabase.from('shops').select('id, name, address, area, phone, owner_name').in('id', shopIds) : Promise.resolve({ data: [] as any[] }),
      repIds.length ? supabase.from('profiles').select('id, full_name').in('id', repIds) : Promise.resolve({ data: [] as any[] }),
    ]);
    setShops(Object.fromEntries((sh.data || []).map((s: any) => [s.id, s])));
    setReps(Object.fromEntries((rp.data || []).map((r: any) => [r.id, r.full_name])));
  }, [agencyId]);
  useEffect(() => { load(); }, [load]);

  const view = useMemo(() => rows.filter(r =>
    (filter === 'ALL' || (filter === 'PRINTED' ? !!r.printed_at : !r.printed_at)) && (!repFilter || r.sales_rep_id === repFilter)), [rows, filter, repFilter]);
  const repList = useMemo(() => [...new Set(rows.map(r => r.sales_rep_id).filter(Boolean))] as string[], [rows]);

  const toggle = (id: string) => setSel(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const allSelected = view.length > 0 && view.every(r => sel.has(r.id));
  const toggleAll = () => setSel(allSelected ? new Set() : new Set(view.map(r => r.id)));
  const selectUnprinted = () => setSel(new Set(view.filter(r => !r.printed_at).map(r => r.id)));

  const printSelected = async () => {
    const chosen = view.filter(r => sel.has(r.id));
    if (!chosen.length) return setMsg({ type: 'err', text: t('Select at least one order') });
    setBusy(true); setMsg(null);
    try {
      const { data: items, error } = await supabase.from('booking_items').select('*').in('booking_id', chosen.map(c => c.id));
      if (error) throw error;
      const agencyName = agencies.find(a => a.id === agencyId)?.name || '';
      const doc = new jsPDF({ unit: 'mm', format: 'a4' });
      chosen.forEach((b, idx) => {
        if (idx > 0) doc.addPage();
        const sh = b.shop_id ? shops[b.shop_id] : null;
        doc.setFontSize(18); doc.setTextColor(20); doc.text('DELIVERY BILL', 14, 18);
        doc.setFontSize(10); doc.setTextColor(90);
        doc.text(`Order No: ${b.booking_number}`, 14, 26); doc.text(`Date: ${b.booking_date}`, 14, 31);
        doc.text(`Agency: ${agencyName}`, 14, 36);
        doc.text(`Customer: ${sh?.name || '-'}`, 14, 41);
        doc.text(`${[sh?.address, sh?.area].filter(Boolean).join(', ')}${sh?.phone ? '  Tel: ' + sh.phone : ''}`, 14, 46);
        doc.text(`Sales rep: ${b.sales_rep_id ? reps[b.sales_rep_id] || '-' : '-'}`, 14, 51);
        doc.setTextColor(20); let y = 62;
        doc.setFont('helvetica', 'bold'); doc.text('Item', 14, y); doc.text('Qty', 112, y); doc.text('Price', 132, y); doc.text('Total', 196, y, { align: 'right' });
        doc.setFont('helvetica', 'normal'); doc.line(14, y + 2, 196, y + 2); y += 8;
        let sum = 0;
        ((items as any[]) || []).filter(i => i.booking_id === b.id).forEach(it => {
          if (y > 255) { doc.addPage(); y = 20; }
          const total = it.is_free ? 0 : Math.max(Number(it.quantity) * Number(it.unit_price) - Number(it.discount || 0), 0);
          sum += total;
          doc.text(String(it.product_name || 'Item').slice(0, 52) + (it.is_free ? ' (FREE)' : ''), 14, y);
          doc.text(String(it.quantity), 112, y); doc.text(Number(it.unit_price).toFixed(2), 132, y);
          doc.text(total.toFixed(2), 196, y, { align: 'right' }); y += 7;
        });
        doc.line(14, y, 196, y); y += 8;
        doc.setFont('helvetica', 'bold'); doc.text('ORDER TOTAL', 132, y); doc.text(sum.toFixed(2), 196, y, { align: 'right' });
        doc.setFont('helvetica', 'normal'); y += 22;
        doc.text('Delivered by: ______________________', 14, y); doc.text('Received by: ______________________', 110, y);
        y += 10; doc.setFontSize(8); doc.setTextColor(120);
        doc.text('Quantities may change at delivery; the final bill is issued after delivery.', 14, y);
      });
      doc.save(`Delivery-bills-${new Date().toISOString().slice(0, 10)}.pdf`);
      const { error: mErr } = await supabase.rpc('mark_printed', { p_kind: 'booking', p_ids: chosen.map(c => c.id) });
      if (mErr) throw mErr;
      setMsg({ type: 'ok', text: t('{n} delivery bills printed', { n: chosen.length }) });
      await load();
    } catch (e: any) { setMsg({ type: 'err', text: e.message }); }
    setBusy(false);
  };

  const field = 'h-11 rounded-xl border border-slate-200 px-3 bg-white';
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2"><Truck /> {t('Deliveries & Print')}</h1>
        <p className="text-sm text-slate-500">{t('Tick the booked orders, print all delivery bills at once, then bill after delivery.')}</p>
      </div>

      {msg && (
        <div className={`flex items-start gap-2 rounded-xl px-4 py-3 text-sm ${msg.type === 'ok' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-red-50 text-red-700 border border-red-200'}`}>
          {msg.type === 'ok' ? <CheckCircle2 size={18} /> : <AlertCircle size={18} />} {msg.text}
        </div>
      )}

      <div className="card p-4 space-y-3">
        <div className="grid sm:grid-cols-3 gap-2">
          {!user?.agencyId && (
            <select value={agencyId} onChange={e => setAgencyId(e.target.value)} className={field}>
              {agencies.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          )}
          <select value={repFilter} onChange={e => setRepFilter(e.target.value)} className={field}>
            <option value="">{t('All reps')}</option>
            {repList.map(id => <option key={id} value={id}>{reps[id] || id}</option>)}
          </select>
          <select value={filter} onChange={e => setFilter(e.target.value as any)} className={field}>
            <option value="ALL">{t('All orders')}</option>
            <option value="NOT_PRINTED">{t('Not printed')}</option>
            <option value="PRINTED">{t('Printed')}</option>
          </select>
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={toggleAll} className="h-10 px-3 rounded-xl border border-slate-300 text-sm font-semibold flex items-center gap-2">
            {allSelected ? <CheckSquare size={16} /> : <Square size={16} />} {t('Select all')}
          </button>
          <button onClick={selectUnprinted} className="h-10 px-3 rounded-xl border border-slate-300 text-sm font-semibold">{t('Select not printed')}</button>
          <button disabled={busy || sel.size === 0} onClick={printSelected} className="h-10 px-4 rounded-xl bg-slate-900 text-white text-sm font-semibold flex items-center gap-2 disabled:opacity-50 ml-auto">
            <Printer size={16} /> {busy ? t('Please wait…') : t('Print selected ({n})', { n: sel.size })}
          </button>
        </div>
      </div>

      <div className="space-y-2">
        {view.length === 0 && <div className="card p-8 text-center text-slate-500">{t('No open orders.')}</div>}
        {view.map(r => {
          const printed = !!r.printed_at;
          const sh = r.shop_id ? shops[r.shop_id] : null;
          return (
            <div key={r.id} className={`rounded-2xl border p-3 flex items-center gap-3 ${printed ? 'bg-sky-50 border-sky-200' : 'bg-amber-50 border-amber-200'}`}>
              <button onClick={() => toggle(r.id)} className="text-slate-700">{sel.has(r.id) ? <CheckSquare size={22} /> : <Square size={22} />}</button>
              <div className="flex-1 min-w-0">
                <div className="font-bold text-slate-900 truncate">{sh?.name || '-'} <span className="text-xs font-normal text-slate-500">· {r.booking_number}</span></div>
                <div className="text-xs text-slate-500">{r.booking_date} · {r.sales_rep_id ? reps[r.sales_rep_id] || '' : ''} · {money(r.total_amount)}</div>
                <span className={`inline-block mt-1 text-xs font-semibold px-2 py-0.5 rounded-full ${printed ? 'bg-sky-100 text-sky-800' : 'bg-amber-100 text-amber-800'}`}>
                  {printed ? t('Printed ×{n}', { n: r.print_count }) : t('Not printed')}
                </span>
              </div>
              <button onClick={() => navigate(`/billing?booking=${r.id}&agency=${r.agency_id}`)} className="h-10 px-3 rounded-xl bg-emerald-600 text-white text-sm font-semibold flex items-center gap-1 shrink-0">
                <ReceiptText size={16} /> {t('Deliver & bill')}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default Deliveries;
