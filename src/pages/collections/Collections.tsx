import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { HandCoins, Search, CheckCircle2, AlertCircle, Download, Ban, Check, Undo2 } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useAuthStore } from '../../lib/auth';
import { UserRole } from '../../types/user';
import { loadBillTemplate, renderBills, BillData } from '../../lib/billTemplate';

type Method = 'CASH' | 'CHEQUE' | 'BANK_TRANSFER';
interface Shop { id: string; name: string; area: string | null; address: string | null; outstanding: number | null; credit_limit: number | null; agency_id: string; phone: string | null }
interface Due { id: string; invoice_no: string; date: string; net_amount: number; paid_amount: number; returned_amount: number | null }
interface Pay {
  id: string; agency_id: string; shop_id: string; receipt_no: string; payment_date: string; amount: number; method: Method; cheque_no: string | null;
  bank: string | null; cheque_date: string | null; reference: string | null; notes: string | null; status: 'PENDING' | 'CLEARED' | 'RETURNED' | 'CANCELLED';
  status_note: string | null; collected_role: string | null; shops?: { name: string } | null;
}

const MANAGERS: string[] = [UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.ACCOUNTANT, UserRole.AGENCY_OWNER];
const inputCls = 'w-full h-11 px-3 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500 bg-white';
const labelCls = 'block text-sm font-medium text-slate-800 mb-1';
const money = (n: number) => Number(n || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pad = (n: number) => String(n).padStart(2, '0');
const fmt = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => fmt(new Date());
const dueOf = (i: Due) => Math.max(Number(i.net_amount) - Number(i.paid_amount || 0) - Number(i.returned_amount || 0), 0);
const METHOD_LABEL: Record<Method, string> = { CASH: 'Cash', CHEQUE: 'Cheque', BANK_TRANSFER: 'Bank transfer' };
const STATUS_CLS = { PENDING: 'bg-amber-100 text-amber-800', CLEARED: 'bg-emerald-100 text-emerald-800', RETURNED: 'bg-red-100 text-red-700', CANCELLED: 'bg-slate-200 text-slate-600' };

const Collections: React.FC = () => {
  const { user } = useAuthStore();
  const [params] = useSearchParams();
  const role = user?.role as string;
  const isManager = MANAGERS.includes(role);
  const [tab, setTab] = useState<'RECEIVE' | 'RECEIPTS' | 'CHEQUES'>('RECEIVE');
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // ---------------- receive
  const [shops, setShops] = useState<Shop[]>([]);
  const [search, setSearch] = useState('');
  const [shop, setShop] = useState<Shop | null>(null);
  const [dues, setDues] = useState<Due[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<Method>('CASH');
  const [chequeNo, setChequeNo] = useState('');
  const [bank, setBank] = useState('');
  const [chequeDate, setChequeDate] = useState(today());
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState<{ id: string; receipt: string; amount: number } | null>(null);

  useEffect(() => {
    supabase.from('shops').select('id, name, area, address, outstanding, credit_limit, agency_id, phone').order('name').then(({ data }) => {
      const list = (data as Shop[]) || [];
      setShops(list);
      const pre = params.get('shop');
      if (pre) { const s = list.find(x => x.id === pre); if (s) pickShop(s); }
    });
    // eslint-disable-next-line
  }, []);

  const pickShop = async (s: Shop) => {
    setShop(s); setPicked([]); setAmount(''); setDone(null); setMsg(null);
    const { data } = await supabase.from('invoices').select('id, invoice_no, date, net_amount, paid_amount, returned_amount')
      .eq('customer_id', s.id).neq('status', 'CANCELLED').neq('payment_method', 'CASH').order('date').order('invoice_no');
    setDues(((data as Due[]) || []).filter(i => dueOf(i) > 0));
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return shops.filter(s => !q || s.name.toLowerCase().includes(q) || (s.area || '').toLowerCase().includes(q))
      .sort((a, b) => Number(b.outstanding || 0) - Number(a.outstanding || 0)).slice(0, 40);
  }, [shops, search]);

  const pickedTotal = useMemo(() => dues.filter(d => picked.includes(d.id)).reduce((s, d) => s + dueOf(d), 0), [dues, picked]);
  const togglePick = (id: string) => setPicked(p => {
    const next = p.includes(id) ? p.filter(x => x !== id) : [...p, id];
    const tot = dues.filter(d => next.includes(d.id)).reduce((s, d) => s + dueOf(d), 0);
    setAmount(tot > 0 ? String(tot.toFixed(2)) : '');
    return next;
  });

  const receiptPdf = async (payId: string) => {
    const { data: p } = await supabase.from('shop_payments').select('*, shops(name, address, address_line2, area, phone, land_numbers, br_number)').eq('id', payId).single();
    if (!p) return;
    const pay = p as any;
    const [{ data: al }, { data: ag }, tpl, { data: sh }] = await Promise.all([
      supabase.from('shop_payment_allocations').select('amount, invoices(invoice_no)').eq('payment_id', payId),
      supabase.from('agencies').select('name').eq('id', pay.agency_id).maybeSingle(),
      loadBillTemplate(pay.agency_id),
      supabase.from('shops').select('outstanding').eq('id', pay.shop_id).maybeSingle(),
    ]);
    const lines = ((al as any[]) || []).map(a => ({ name: `Invoice ${a.invoices?.invoice_no || ''}`, qty: 1, price: Number(a.amount), total: Number(a.amount) }));
    const allocated = lines.reduce((s, l) => s + l.total, 0);
    if (Number(pay.amount) - allocated > 0.009) lines.push({ name: 'On account', qty: 1, price: Number(pay.amount) - allocated, total: Number(pay.amount) - allocated });
    const how = pay.method === 'CHEQUE' ? `Cheque ${pay.cheque_no || ''}${pay.bank ? ` (${pay.bank})` : ''}${pay.cheque_date ? ` dated ${pay.cheque_date}` : ''}`
      : pay.method === 'BANK_TRANSFER' ? `Bank transfer${pay.reference ? ` ref ${pay.reference}` : ''}` : 'Cash';
    const data: BillData = {
      kind: 'RECEIPT', number: pay.receipt_no, date: pay.payment_date, agencyName: (ag as any)?.name || '',
      shop: pay.shops, payment: how, items: lines, net: Number(pay.amount), totalLabel: 'AMOUNT RECEIVED',
      extraRows: [{ label: 'Balance outstanding', value: Math.max(Number((sh as any)?.outstanding || 0), 0) }],
      note: pay.method === 'CHEQUE' ? 'Cheque payments are subject to realisation.' : undefined,
    };
    renderBills([data], tpl.cfg, tpl.logo).save(`${pay.receipt_no}.pdf`);
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setMsg(null);
    if (!shop) return;
    const amt = Number(amount);
    if (!(amt > 0)) return setMsg({ type: 'err', text: 'Enter the amount received' });
    if (method === 'CHEQUE' && (!chequeNo.trim() || !chequeDate)) return setMsg({ type: 'err', text: 'Enter the cheque number and date' });
    setSaving(true);
    const { data, error } = await supabase.rpc('record_shop_payment', {
      p_shop: shop.id, p_amount: amt, p_method: method, p_cheque_no: chequeNo || null, p_bank: bank || null,
      p_cheque_date: method === 'CHEQUE' ? chequeDate : null, p_reference: reference || null, p_notes: notes || null,
      p_invoice_ids: picked.length ? picked : null,
    });
    setSaving(false);
    if (error) return setMsg({ type: 'err', text: error.message });
    setDone({ id: data as string, receipt: '', amount: amt });
    const { data: p } = await supabase.from('shop_payments').select('receipt_no').eq('id', data as string).single();
    setDone({ id: data as string, receipt: (p as any)?.receipt_no || '', amount: amt });
    supabase.from('shops').select('id, name, area, address, outstanding, credit_limit, agency_id, phone').order('name').then(({ data: d }) => setShops((d as Shop[]) || []));
    setChequeNo(''); setBank(''); setReference(''); setNotes(''); setPicked([]); setAmount('');
  };
  const newCollection = () => { setShop(null); setDone(null); setDues([]); setMsg(null); };

  // ---------------- receipts + cheques
  const [month, setMonth] = useState(today().slice(0, 7));
  const [chequeFilter, setChequeFilter] = useState<'PENDING' | 'CLEARED' | 'RETURNED'>('PENDING');
  const [rows, setRows] = useState<Pay[]>([]);
  const [loading, setLoading] = useState(false);

  const loadRows = useCallback(async () => {
    if (tab === 'RECEIVE') return;
    setLoading(true);
    let q = supabase.from('shop_payments').select('*, shops(name)').order('created_at', { ascending: false }).limit(300);
    if (tab === 'RECEIPTS') {
      const [y, m] = month.split('-').map(Number);
      q = q.gte('payment_date', `${month}-01`).lte('payment_date', `${month}-${pad(new Date(y, m, 0).getDate())}`);
    } else q = q.eq('method', 'CHEQUE').eq('status', chequeFilter).order('cheque_date', { ascending: true });
    const { data, error } = await q;
    if (error) setMsg({ type: 'err', text: error.message + ' (did you run step20_shop_collections.sql?)' });
    setRows((data as Pay[]) || []); setLoading(false);
  }, [tab, month, chequeFilter]);
  useEffect(() => { loadRows(); }, [loadRows]);

  const chequeAction = async (p: Pay, status: 'CLEARED' | 'RETURNED') => {
    let note: string | null = null;
    if (status === 'RETURNED') { note = window.prompt('Reason the cheque was returned (optional):'); if (note === null) return; }
    const { error } = await supabase.rpc('set_shop_cheque_status', { p_id: p.id, p_status: status, p_note: note || null });
    if (error) return setMsg({ type: 'err', text: error.message });
    loadRows();
  };
  const cancelReceipt = async (p: Pay) => {
    const why = window.prompt(`Cancel receipt ${p.receipt_no}? Enter a reason:`);
    if (why === null) return;
    const { error } = await supabase.rpc('cancel_shop_payment', { p_id: p.id, p_reason: why || null });
    if (error) return setMsg({ type: 'err', text: error.message });
    loadRows();
  };

  const totalCleared = rows.filter(r => r.status !== 'CANCELLED' && r.status !== 'RETURNED').reduce((s, r) => s + Number(r.amount), 0);
  const isPD = (p: Pay) => !!p.cheque_date && p.cheque_date > today();

  return (
    <div className="p-4 md:p-6 max-w-3xl mx-auto space-y-5">
      <div className="flex items-center gap-3">
        <div className="h-11 w-11 rounded-xl bg-slate-900 text-white flex items-center justify-center"><HandCoins size={22} /></div>
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Collections</h1>
          <p className="text-sm text-slate-500">Payments received from shops</p>
        </div>
      </div>

      <div className="flex gap-2 overflow-x-auto">
        {([['RECEIVE', 'Receive payment'], ['RECEIPTS', 'Receipts'], ['CHEQUES', 'Cheques']] as const).map(([k, l]) => (
          <button key={k} onClick={() => { setTab(k); setMsg(null); }} className={`h-10 px-4 rounded-full text-sm font-semibold whitespace-nowrap ${tab === k ? 'bg-slate-900 text-white' : 'bg-white border border-slate-300 text-slate-700'}`}>{l}</button>
        ))}
      </div>

      {msg && (
        <div className={`flex items-start gap-2 rounded-xl px-4 py-3 text-sm ${msg.type === 'ok' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-red-50 text-red-700 border border-red-200'}`}>
          {msg.type === 'ok' ? <CheckCircle2 size={18} /> : <AlertCircle size={18} />} {msg.text}
        </div>
      )}

      {tab === 'RECEIVE' && (
        done ? (
          <div className="card p-5 space-y-3 text-center">
            <CheckCircle2 size={40} className="mx-auto text-emerald-600" />
            <div className="text-lg font-bold">Rs. {money(done.amount)} received</div>
            <div className="text-sm text-slate-500">Receipt {done.receipt}</div>
            <button onClick={() => receiptPdf(done.id)} className="w-full h-12 rounded-xl bg-slate-900 text-white font-semibold flex items-center justify-center gap-2"><Download size={18} /> Receipt PDF</button>
            <button onClick={newCollection} className="w-full h-12 rounded-xl border border-slate-300 font-semibold text-slate-700">New collection</button>
          </div>
        ) : !shop ? (
          <div className="space-y-3">
            <div className="relative">
              <Search size={18} className="absolute left-3 top-3 text-slate-400" />
              <input className={inputCls + ' pl-10'} placeholder="Search shop name or area" value={search} onChange={e => setSearch(e.target.value)} />
            </div>
            {filtered.map(s => (
              <button key={s.id} onClick={() => pickShop(s)} className="card w-full p-3 flex items-center justify-between gap-3 text-left">
                <div className="min-w-0"><div className="font-semibold text-slate-900 truncate">{s.name}</div><div className="text-xs text-slate-500 truncate">{s.area || s.address || ''}</div></div>
                <div className="text-right shrink-0"><div className="text-xs text-slate-400">Outstanding</div><div className={`font-bold ${Number(s.outstanding) > 0 ? 'text-red-600' : 'text-slate-700'}`}>Rs. {money(Number(s.outstanding || 0))}</div></div>
              </button>
            ))}
            {filtered.length === 0 && <p className="text-slate-500 text-sm">No shops found.</p>}
          </div>
        ) : (
          <form onSubmit={save} className="space-y-4">
            <div className="card p-4 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="font-bold text-slate-900">{shop.name}</div>
                <div className="text-xs text-slate-500">{shop.area || shop.address}</div>
                {Number(shop.credit_limit) > 0 && <div className="text-xs text-slate-400">Credit limit Rs. {money(Number(shop.credit_limit))}</div>}
              </div>
              <div className="text-right shrink-0">
                <div className="text-xs text-slate-400">Outstanding</div>
                <div className="text-xl font-bold text-red-600">Rs. {money(Number(shop.outstanding || 0))}</div>
                <button type="button" onClick={newCollection} className="text-xs font-semibold text-sky-700">Change shop</button>
              </div>
            </div>

            {dues.length > 0 && (
              <div className="card p-3 space-y-1">
                <div className="text-sm font-semibold text-slate-800">Unpaid bills <span className="font-normal text-slate-500">· tick to pay specific bills, or leave empty to pay oldest first</span></div>
                {dues.map(d => (
                  <label key={d.id} className="flex items-center justify-between gap-3 py-1.5 text-sm border-t border-slate-100">
                    <span className="flex items-center gap-3"><input type="checkbox" className="h-5 w-5 accent-slate-900" checked={picked.includes(d.id)} onChange={() => togglePick(d.id)} /> {d.invoice_no} <span className="text-xs text-slate-400">{d.date}</span></span>
                    <span className="font-semibold">Rs. {money(dueOf(d))}</span>
                  </label>
                ))}
                {picked.length > 0 && <div className="text-xs text-slate-500 text-right">Selected: Rs. {money(pickedTotal)}</div>}
              </div>
            )}

            <div>
              <label className={labelCls}>Amount received (Rs.) *</label>
              <input type="number" inputMode="decimal" min="0" step="0.01" className={inputCls} value={amount} onChange={e => setAmount(e.target.value)} />
              <button type="button" onClick={() => setAmount(String(Number(shop.outstanding || 0).toFixed(2)))} className="mt-1 text-xs font-semibold text-sky-700">Full outstanding</button>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {(['CASH', 'CHEQUE', 'BANK_TRANSFER'] as Method[]).map(m => (
                <button type="button" key={m} onClick={() => setMethod(m)} className={`h-11 rounded-lg text-sm font-semibold ${method === m ? 'bg-slate-900 text-white' : 'border border-slate-300 text-slate-700'}`}>{METHOD_LABEL[m]}</button>
              ))}
            </div>

            {method === 'CHEQUE' && (
              <div className="space-y-3 rounded-xl border border-slate-200 p-3">
                <div className="grid grid-cols-2 gap-3">
                  <div><label className={labelCls}>Cheque no. *</label><input className={inputCls} value={chequeNo} onChange={e => setChequeNo(e.target.value)} /></div>
                  <div><label className={labelCls}>Cheque date *</label><input type="date" className={inputCls} value={chequeDate} onChange={e => setChequeDate(e.target.value)} /></div>
                </div>
                <div><label className={labelCls}>Bank</label><input className={inputCls} value={bank} onChange={e => setBank(e.target.value)} /></div>
                {chequeDate > today() && <div className="text-xs font-semibold text-amber-700">Post-dated cheque: banking date {chequeDate}</div>}
              </div>
            )}
            {method === 'BANK_TRANSFER' && <div><label className={labelCls}>Bank reference</label><input className={inputCls} value={reference} onChange={e => setReference(e.target.value)} /></div>}
            <div><label className={labelCls}>Notes</label><input className={inputCls} value={notes} onChange={e => setNotes(e.target.value)} /></div>

            <button type="submit" disabled={saving} className="w-full h-12 rounded-xl bg-emerald-600 text-white font-semibold disabled:opacity-60">{saving ? 'Saving…' : 'Receive payment'}</button>
          </form>
        )
      )}

      {tab !== 'RECEIVE' && (
        <div className="space-y-3">
          {tab === 'RECEIPTS' ? (
            <div className="grid grid-cols-2 gap-3 items-end">
              <div><label className={labelCls}>Month</label><input type="month" className={inputCls} value={month} onChange={e => setMonth(e.target.value || today().slice(0, 7))} /></div>
              <div className="card p-3"><div className="text-xs text-slate-500">Received this month</div><div className="font-bold">Rs. {money(totalCleared)}</div></div>
            </div>
          ) : (
            <div className="flex gap-2">
              {(['PENDING', 'CLEARED', 'RETURNED'] as const).map(k => (
                <button key={k} onClick={() => setChequeFilter(k)} className={`h-9 px-4 rounded-full text-sm font-semibold ${chequeFilter === k ? 'bg-slate-900 text-white' : 'bg-white border border-slate-300 text-slate-700'}`}>{k[0] + k.slice(1).toLowerCase()}</button>
              ))}
            </div>
          )}
          {loading ? <p className="text-slate-500">Loading…</p> : rows.length === 0 ? <p className="text-slate-500">Nothing here.</p> : rows.map(p => (
            <div key={p.id} className="card p-3 space-y-2">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-slate-900">{p.receipt_no}</span>
                    <span className={`px-2 py-0.5 text-xs rounded-full font-semibold ${STATUS_CLS[p.status]}`}>{p.status[0] + p.status.slice(1).toLowerCase()}</span>
                    {p.method === 'CHEQUE' && isPD(p) && p.status === 'PENDING' && <span className="px-2 py-0.5 text-xs rounded-full bg-violet-100 text-violet-800 font-semibold">PD</span>}
                  </div>
                  <div className="text-sm text-slate-700 truncate">{p.shops?.name}</div>
                  <div className="text-xs text-slate-400">{p.payment_date} · {METHOD_LABEL[p.method]}{p.method === 'CHEQUE' ? ` · ${p.cheque_no} · ${p.bank || ''} · ${p.cheque_date}` : ''}{p.status_note ? ` · ${p.status_note}` : ''}</div>
                </div>
                <div className="font-bold shrink-0">Rs. {money(Number(p.amount))}</div>
              </div>
              <div className="flex flex-wrap gap-2">
                <button onClick={() => receiptPdf(p.id)} className="h-9 px-3 rounded-lg border border-slate-300 text-sm font-semibold text-slate-700 flex items-center gap-1"><Download size={14} /> Receipt</button>
                {isManager && p.method === 'CHEQUE' && p.status === 'PENDING' && (
                  <>
                    <button onClick={() => chequeAction(p, 'CLEARED')} className="h-9 px-3 rounded-lg bg-emerald-600 text-white text-sm font-semibold flex items-center gap-1"><Check size={14} /> Cleared</button>
                    <button onClick={() => chequeAction(p, 'RETURNED')} className="h-9 px-3 rounded-lg border border-red-300 text-red-700 text-sm font-semibold flex items-center gap-1"><Undo2 size={14} /> Returned</button>
                  </>
                )}
                {isManager && (p.status === 'PENDING' || p.status === 'CLEARED') && (
                  <button onClick={() => cancelReceipt(p)} className="h-9 px-3 rounded-lg border border-slate-300 text-slate-600 text-sm font-semibold flex items-center gap-1 ml-auto"><Ban size={14} /> Cancel</button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default Collections;
