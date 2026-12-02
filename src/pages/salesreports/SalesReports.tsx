import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, AlertCircle, Search } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useAuthStore } from '../../lib/auth';

interface Agency { id: string; name: string }
interface Summary {
  bills: number; item_total: number; item_discounts: number; bill_discounts: number; vat: number; net_sales: number;
  cash_sales: number; credit_sales: number; free_qty: number; free_value: number;
  returns: Record<string, { qty: number; value: number }>; return_kinds: Record<string, number>; return_total: number;
  cancelled_count: number; cancelled_value: number; daily: { date: string; net: number; bills: number }[];
}
interface Bill {
  id: string; invoice_no: string; customer_id: string; agency_id: string | null; date: string; total_amount: number; discount: number; tax: number;
  net_amount: number; payment_method: string; payment_status: string; status: string | null; returned_amount: number | null;
}

const money = (n: number) => Number(n || 0).toLocaleString(undefined, { maximumFractionDigits: 2, minimumFractionDigits: 2 });
const fmt = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const today = () => fmt(new Date());
const monthStart = (back = 0) => fmt(new Date(new Date().getFullYear(), new Date().getMonth() - back, 1));
const monthEnd = (back = 0) => fmt(new Date(new Date().getFullYear(), new Date().getMonth() - back + 1, 0));

const download = (name: string, rows: (string | number)[][]) => {
  const csv = rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  const a = document.createElement('a'); a.href = url; a.download = name; a.click(); URL.revokeObjectURL(url);
};

const SalesReports: React.FC = () => {
  const { user } = useAuthStore();
  const [tab, setTab] = useState<'SUMMARY' | 'BILLS' | 'LOST'>('SUMMARY');
  const [agencies, setAgencies] = useState<Agency[]>([]);
  const [agencyId, setAgencyId] = useState(user?.agencyId || '');
  const [from, setFrom] = useState(monthStart());
  const [to, setTo] = useState(today());
  const [err, setErr] = useState('');
  const [sum, setSum] = useState<Summary | null>(null);
  const [bills, setBills] = useState<Bill[]>([]);
  const [shopNames, setShopNames] = useState<Record<string, string>>({});
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [channel, setChannel] = useState('');
  const [lost, setLost] = useState<{ reason: string; n: number }[]>([]);
  const [visitTotals, setVisitTotals] = useState({ total: 0, productive: 0 });

  useEffect(() => { supabase.from('agencies').select('id, name').order('name').then(({ data }) => setAgencies((data as Agency[]) || [])); }, []);

  const load = useCallback(async () => {
    setErr('');
    if (tab === 'SUMMARY') {
      const { data, error } = await supabase.rpc('report_sales_summary', { p_from: from, p_to: to, p_agency: agencyId || null });
      if (error) setErr(error.message); else setSum(data as Summary);
    } else if (tab === 'BILLS') {
      let q = supabase.from('invoices').select('*').gte('date', from).lte('date', to).order('date', { ascending: false }).order('created_at', { ascending: false }).limit(1000);
      if (agencyId) q = q.eq('agency_id', agencyId);
      const { data, error } = await q;
      if (error) return setErr(error.message);
      const list = (data as Bill[]) || []; setBills(list);
      const ids = [...new Set(list.map(b => b.customer_id).filter(Boolean))];
      if (ids.length) {
        const { data: sh } = await supabase.from('shops').select('id, name').in('id', ids);
        setShopNames(Object.fromEntries((sh || []).map((s: any) => [s.id, s.name])));
      }
    } else {
      let q = supabase.from('sfa_visits').select('status, lost_reason').gte('visit_date', from).lte('visit_date', to).limit(5000);
      if (agencyId) q = q.eq('agency_id', agencyId);
      const { data, error } = await q;
      if (error) return setErr(error.message);
      const rows = (data as any[]) || [];
      const m = new Map<string, number>();
      rows.filter(r => r.status === 'UNPRODUCTIVE').forEach(r => m.set(r.lost_reason || 'No reason given', (m.get(r.lost_reason || 'No reason given') || 0) + 1));
      setLost([...m.entries()].map(([reason, n]) => ({ reason, n })).sort((a, b) => b.n - a.n));
      setVisitTotals({ total: rows.length, productive: rows.filter(r => r.status === 'PRODUCTIVE').length });
    }
  }, [tab, from, to, agencyId]);
  useEffect(() => { load(); }, [load]);

  const s = sum;
  const gross = s ? s.item_total + s.item_discounts : 0;
  const discount = s ? s.item_discounts + s.bill_discounts : 0;
  const sale = gross - discount;
  const nett = sale - (s?.return_total || 0);
  const exp = s?.returns?.EXPIRED || { qty: 0, value: 0 };
  const short = s?.returns?.SHORT_EXPIRY || { qty: 0, value: 0 };
  const goods = s?.returns?.GOODS || { qty: 0, value: 0 };
  const loss = s ? s.free_value + exp.value + short.value : 0;
  const maxDay = Math.max(1, ...(s?.daily.map(d => Number(d.net)) || [1]));

  const shownBills = useMemo(() => {
    const q = search.trim().toLowerCase();
    return bills.filter(b => (!status || (b.status || 'ACTIVE') === status) && (!channel || ((b as any).channel || 'AGENCY') === channel) &&
      (!q || b.invoice_no.toLowerCase().includes(q) || (shopNames[b.customer_id] || '').toLowerCase().includes(q)));
  }, [bills, search, status, channel, shopNames]);
  const billTotal = shownBills.filter(b => b.status !== 'CANCELLED').reduce((t, b) => t + Number(b.net_amount), 0);
  const agencySalesTotal = shownBills.filter(b => b.status !== 'CANCELLED' && ((b as any).channel || 'AGENCY') === 'AGENCY').reduce((t, b) => t + Number(b.net_amount), 0);
  const repSalesTotal = billTotal - agencySalesTotal;

  const field = 'h-11 rounded-xl border border-slate-200 px-3 bg-white focus:outline-none focus:ring-2 focus:ring-sky-500';
  const Row = ({ k, v, bold, neg }: { k: string; v: string; bold?: boolean; neg?: boolean }) => (
    <div className={`flex justify-between py-2 border-b border-slate-100 last:border-0 ${bold ? 'font-extrabold text-slate-900' : 'text-slate-700'}`}>
      <span>{k}</span><span className={neg ? 'text-red-600' : ''}>{v}</span></div>
  );

  return (
    <div className="space-y-5 max-w-4xl">
      <div><h1 className="text-2xl font-bold text-slate-900">Sales Reports</h1><p className="text-sm text-slate-500">Sales, free issues, returns and losses for any date range.</p></div>

      <div className="card p-4 space-y-3">
        <div className="grid gap-3 sm:grid-cols-3">
          <select value={agencyId} disabled={!!user?.agencyId} onChange={e => setAgencyId(e.target.value)} className={field}>
            {!user?.agencyId && <option value="">All agencies</option>}{agencies.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
          <input type="date" value={from} onChange={e => setFrom(e.target.value)} className={field} />
          <input type="date" value={to} onChange={e => setTo(e.target.value)} className={field} />
        </div>
        <div className="flex flex-wrap gap-2 text-sm">
          {[['Today', today(), today()], ['This month', monthStart(), today()], ['Last month', monthStart(1), monthEnd(1)]].map(([l, a, b]) => (
            <button key={l} onClick={() => { setFrom(a); setTo(b); }} className="h-9 px-3 rounded-xl border border-slate-200 font-semibold text-slate-600">{l}</button>
          ))}
        </div>
      </div>

      <div className="flex gap-2">
        {([['SUMMARY', 'Summary'], ['BILLS', 'Bill list'], ['LOST', 'Lost calls']] as const).map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)} className={`h-10 px-4 rounded-xl text-sm font-semibold border ${tab === k ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-600 border-slate-200'}`}>{l}</button>
        ))}
      </div>
      {err && <div className="flex items-start gap-2 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3"><AlertCircle size={18} /> {err}</div>}

      {tab === 'SUMMARY' && s && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {[['Bills', String(s.bills)], ['Net sales (after returns)', money(nett)], ['Total returns', money(s.return_total)], ['Total losses', money(loss)]].map(([l, v], i) => (
              <div key={l} className="card p-4"><div className="text-xs text-slate-500">{l}</div><div className={`text-xl font-extrabold ${i === 3 ? 'text-red-600' : 'text-slate-900'}`}>{v}</div></div>
            ))}
          </div>

          <div className="grid md:grid-cols-2 gap-4">
            <div className="card p-5">
              <h3 className="font-bold text-slate-900 mb-2">Sales</h3>
              <Row k="Gross sale" v={money(gross)} />
              <Row k="Item discounts" v={`- ${money(s.item_discounts)}`} />
              <Row k="Bill discounts" v={`- ${money(s.bill_discounts)}`} />
              <Row k="Sale" v={money(sale)} bold />
              <Row k="Returns" v={`- ${money(s.return_total)}`} />
              <Row k="Nett sale (excl. VAT)" v={money(nett)} bold />
              <Row k="VAT collected" v={money(s.vat)} />
              <Row k="Invoiced total (incl. VAT)" v={money(s.net_sales)} />
              <Row k="Cash sales" v={money(s.cash_sales)} />
              <Row k="Credit / cheque sales" v={money(s.credit_sales)} />
            </div>

            <div className="card p-5">
              <h3 className="font-bold text-slate-900 mb-2">Losses</h3>
              <Row k={`Free issues (${s.free_qty} units)`} v={money(s.free_value)} neg />
              <Row k={`Expired returns (${exp.qty} units)`} v={money(exp.value)} neg />
              <Row k={`Short-expiry returns (${short.qty} units)`} v={money(short.value)} neg />
              <Row k="Total losses" v={money(loss)} bold neg />
              <Row k="Losses as % of sale" v={sale > 0 ? `${((loss / sale) * 100).toFixed(1)} %` : '—'} />
              <p className="text-xs text-slate-400 mt-2">Valued at selling price. True profit needs product cost prices, which can be added later.</p>
            </div>

            <div className="card p-5">
              <h3 className="font-bold text-slate-900 mb-2">Returns</h3>
              <Row k={`Goods returns (${goods.qty} units, back to stock)`} v={money(goods.value)} />
              <Row k="Short expiry" v={money(short.value)} />
              <Row k="Expired" v={money(exp.value)} />
              <Row k="Bill returns" v={money(s.return_kinds?.BILL_RETURN || 0)} />
              <Row k="Market returns (no bill)" v={money(s.return_kinds?.MARKET_RETURN || 0)} />
            </div>

            <div className="card p-5">
              <h3 className="font-bold text-slate-900 mb-2">Cancelled bills</h3>
              <Row k="Count" v={String(s.cancelled_count)} />
              <Row k="Value" v={money(s.cancelled_value)} />
            </div>
          </div>

          <div className="card p-5">
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-bold text-slate-900">Daily net sales</h3>
              <button onClick={() => download(`daily_sales_${from}_${to}.csv`, [['Date', 'Bills', 'Net sales'], ...s.daily.map(d => [d.date, d.bills, d.net])])} className="h-9 px-3 rounded-xl border border-slate-300 text-sm font-semibold flex items-center gap-1"><Download size={15} /> CSV</button>
            </div>
            {s.daily.length === 0 ? <div className="text-sm text-slate-500 py-4 text-center">No sales in this period.</div> : (
              <div className="space-y-2">
                {s.daily.map(d => (
                  <div key={d.date} className="flex items-center gap-3 text-sm">
                    <span className="w-24 text-slate-500">{d.date.slice(5)}</span>
                    <div className="flex-1 h-5 bg-slate-100 rounded-full overflow-hidden"><div className="h-full bg-gradient-to-r from-sky-500 to-blue-700" style={{ width: `${(Number(d.net) / maxDay) * 100}%` }} /></div>
                    <span className="w-28 text-right font-semibold">{money(Number(d.net))}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'BILLS' && (
        <div className="space-y-3">
          <div className="card p-4 grid gap-3 sm:grid-cols-3">
            <div className="relative sm:col-span-2"><Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search invoice no or shop" className={field + ' w-full pl-9'} /></div>
            <select value={status} onChange={e => setStatus(e.target.value)} className={field}><option value="">All bills</option><option value="ACTIVE">Active</option><option value="CANCELLED">Cancelled</option></select>
            <select value={channel} onChange={e => setChannel(e.target.value)} className={field}><option value="">Agency + Rep sales</option><option value="AGENCY">Agency sales (Owner / Clerk)</option><option value="REP">Rep sales</option></select>
          </div>
          <div className="flex items-center justify-between text-sm text-slate-600">
            <span>{shownBills.length} bills · total <b>Rs. {money(billTotal)}</b> · Agency <b>Rs. {money(agencySalesTotal)}</b> · Rep <b>Rs. {money(repSalesTotal)}</b></span>
            <button onClick={() => download(`bills_${from}_${to}.csv`, [['Invoice', 'Date', 'Shop', 'Total', 'Discount', 'VAT', 'Net', 'Payment', 'Pay status', 'Status', 'Returned', 'Sale type'],
              ...shownBills.map(b => [b.invoice_no, b.date, shopNames[b.customer_id] || '', b.total_amount, b.discount, b.tax, b.net_amount, b.payment_method, b.payment_status, b.status || 'ACTIVE', b.returned_amount || 0, (b as any).channel === 'REP' ? 'Rep sale' : 'Agency sale'])])}
              className="h-9 px-3 rounded-xl border border-slate-300 text-sm font-semibold flex items-center gap-1"><Download size={15} /> CSV</button>
          </div>
          <div className="card divide-y divide-slate-100">
            {shownBills.length === 0 && <div className="p-8 text-center text-slate-500">No bills found.</div>}
            {shownBills.map(b => (
              <div key={b.id} className={`px-4 py-3 flex justify-between gap-3 ${b.status === 'CANCELLED' ? 'opacity-50' : ''}`}>
                <div className="min-w-0"><div className="font-semibold text-slate-900">{b.invoice_no}</div>
                  <div className="text-xs text-slate-500 truncate">{shopNames[b.customer_id] || '—'} · {b.date} · {(b as any).channel === 'REP' ? 'Rep sale' : 'Agency sale'} · {b.payment_method} {b.payment_status}{Number(b.returned_amount) > 0 && ` · returned ${money(Number(b.returned_amount))}`}</div></div>
                <div className="text-right"><div className="font-bold">Rs. {money(b.net_amount)}</div>{b.status === 'CANCELLED' && <div className="text-xs text-red-600 font-semibold">CANCELLED</div>}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'LOST' && (
        <div className="space-y-3">
          <div className="grid grid-cols-3 gap-3">
            {[['Visits', visitTotals.total], ['Productive', visitTotals.productive], ['Lost calls', visitTotals.total - visitTotals.productive]].map(([l, v]) => (
              <div key={String(l)} className="card p-4"><div className="text-xs text-slate-500">{l}</div><div className="text-2xl font-extrabold text-slate-900">{v}</div></div>
            ))}
          </div>
          <div className="card p-5">
            <div className="flex items-center justify-between mb-3"><h3 className="font-bold text-slate-900">Lost calls by reason</h3>
              <button onClick={() => download(`lost_calls_${from}_${to}.csv`, [['Reason', 'Count'], ...lost.map(l => [l.reason, l.n])])} className="h-9 px-3 rounded-xl border border-slate-300 text-sm font-semibold flex items-center gap-1"><Download size={15} /> CSV</button></div>
            {lost.length === 0 ? <div className="text-sm text-slate-500 py-4 text-center">No lost calls in this period.</div> : lost.map(l => (
              <div key={l.reason} className="flex items-center gap-3 py-1.5 text-sm">
                <span className="w-48 truncate text-slate-700">{l.reason}</span>
                <div className="flex-1 h-4 bg-slate-100 rounded-full overflow-hidden"><div className="h-full bg-amber-500" style={{ width: `${(l.n / lost[0].n) * 100}%` }} /></div>
                <span className="w-10 text-right font-semibold">{l.n}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

export default SalesReports;
