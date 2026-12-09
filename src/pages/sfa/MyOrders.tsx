import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ClipboardList, Printer, FileCheck2, Ban, Clock } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useAuthStore } from '../../lib/auth';
import { useI18n } from '../../lib/i18n';

const money = (n: number) => `Rs. ${Number(n || 0).toLocaleString(undefined, { maximumFractionDigits: 2 })}`;

/** Rep: my orders of the last 14 days and where each one is (not printed / printed / billed). */
const MyOrders: React.FC = () => {
  const { t } = useI18n();
  const { user } = useAuthStore();
  const [rows, setRows] = useState<any[]>([]);
  const [inv, setInv] = useState<Record<string, any>>({});
  const [filter, setFilter] = useState<'ALL' | 'NOT_PRINTED'>('ALL');
  const [err, setErr] = useState('');

  const load = useCallback(async () => {
    if (!user) return;
    const from = new Date(); from.setDate(from.getDate() - 14);
    const { data, error } = await supabase.from('bookings')
      .select('id, booking_number, booking_date, total_amount, status, invoice_id, printed_at, print_count, order_kind, approval_status, approval_note, shops(name)')
      .eq('sales_rep_id', user.id).gte('booking_date', from.toISOString().slice(0, 10)).order('created_at', { ascending: false }).limit(200);
    if (error) return setErr(error.message);
    const list = data || [];
    setRows(list);
    const ids = list.map((b: any) => b.invoice_id).filter(Boolean);
    if (ids.length) {
      const { data: iv } = await supabase.from('invoices').select('id, invoice_no, net_amount, status').in('id', ids);
      setInv(Object.fromEntries((iv || []).map((i: any) => [i.id, i])));
    }
  }, [user]);
  useEffect(() => { load(); }, [load]);

  const state = (b: any): 'CANCELLED' | 'BILLED' | 'PRINTED' | 'NOT_PRINTED' =>
    b.status === 'CANCELLED' ? 'CANCELLED' : b.invoice_id ? 'BILLED' : b.printed_at ? 'PRINTED' : 'NOT_PRINTED';

  const list = rows.filter(b => filter === 'ALL' || state(b) === 'NOT_PRINTED');
  const notPrinted = rows.filter(b => state(b) === 'NOT_PRINTED').length;

  const chip = (s: ReturnType<typeof state>, b: any) => {
    if (s === 'CANCELLED') return <span className="inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600"><Ban size={12} /> {t('Cancelled')}</span>;
    if (s === 'BILLED') return <span className="inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800"><FileCheck2 size={12} /> {t('Billed')} {inv[b.invoice_id]?.invoice_no || ''}</span>;
    if (s === 'PRINTED') return <span className="inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-full bg-sky-100 text-sky-800"><Printer size={12} /> {t('Printed — out for delivery')}</span>;
    return <span className="inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800"><Clock size={12} /> {t('Not printed yet')}</span>;
  };

  return (
    <div className="p-4 md:p-6 max-w-2xl mx-auto space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2"><ClipboardList /> {t('My orders')}</h1>
        <Link to="/sfa/shops" className="text-sm underline text-blue-700">{t('Back to shops')}</Link>
      </div>
      {err && <div className="rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3">{err}</div>}
      {notPrinted > 0 && (
        <div className="rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-sm px-4 py-3 flex items-center gap-2">
          <Clock size={16} /> {t('{n} orders are not printed yet', { n: notPrinted })}
        </div>
      )}
      <div className="grid grid-cols-2 gap-2">
        {(['ALL', 'NOT_PRINTED'] as const).map(f => (
          <button key={f} onClick={() => setFilter(f)} className={`h-10 rounded-xl text-sm font-semibold border ${filter === f ? 'bg-slate-900 text-white border-slate-900' : 'bg-white border-slate-200 text-slate-600'}`}>
            {f === 'ALL' ? t('All orders') : t('Not printed')}
          </button>
        ))}
      </div>
      {list.length === 0 ? <p className="text-center text-slate-500 py-10 text-sm">{t('No orders.')}</p> : (
        <ul className="space-y-2">
          {list.map(b => {
            const s = state(b);
            const tone = s === 'NOT_PRINTED' ? 'bg-amber-50 border-amber-200' : s === 'PRINTED' ? 'bg-sky-50 border-sky-200' : s === 'BILLED' ? 'bg-emerald-50 border-emerald-200' : 'bg-slate-50 border-slate-200 opacity-70';
            return (
              <li key={b.id} className={`rounded-2xl border p-3 ${tone}`}>
                <div className="flex justify-between gap-2">
                  <div className="font-bold text-slate-900 truncate">{b.shops?.name || '-'}</div>
                  <div className="font-bold">{money(b.total_amount)}</div>
                </div>
                <div className="text-xs text-slate-500">{b.booking_number} · {b.booking_date}</div>
                <div className="mt-1 flex flex-wrap items-center gap-1">{chip(s, b)}
                  {b.approval_status === 'PENDING' && <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-violet-100 text-violet-800">Special · waiting approval</span>}
                  {b.approval_status === 'APPROVED' && <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">Special · approved</span>}
                  {b.approval_status === 'REJECTED' && <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-red-100 text-red-700">Special · rejected{b.approval_note ? `: ${b.approval_note}` : ''}</span>}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};

export default MyOrders;
