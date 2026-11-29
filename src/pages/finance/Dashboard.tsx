import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, FileDown, Check, Undo2, AlertCircle, CheckCircle2, Wallet, Clock, RotateCcw, TrendingUp } from 'lucide-react';
import { jsPDF } from 'jspdf';
import { supabase } from '../../lib/supabase';
import { useAuthStore } from '../../lib/auth';
import { UserRole } from '../../types/user';

interface Payment {
  id: string; agency_id: string; amount: number; payment_method: string; reference_no: string | null;
  bank_name: string | null; cheque_date: string | null; post_date: string | null; status: string;
  notes: string | null; created_at: string; receipt_no: string | null; received_by: string | null;
}
interface Agency { id: string; name: string; outstanding: number | null }

const RECORDERS: string[] = [UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.ACCOUNTANT];
const money = (n: number) => `Rs. ${Number(n || 0).toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const METHOD_LABEL: Record<string, string> = { CASH: 'Cash', CHEQUE: 'Cheque', BANK_TRANSFER: 'Bank transfer' };

const FinanceDashboard: React.FC = () => {
  const { user } = useAuthStore();
  const canRecord = !!user && RECORDERS.includes(user.role);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [agencies, setAgencies] = useState<Agency[]>([]);
  const [people, setPeople] = useState<Record<string, string>>({});
  const [tab, setTab] = useState<'ALL' | 'PENDING' | 'RETURNED'>('ALL');
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const [agencyId, setAgencyId] = useState('');
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<'CASH' | 'CHEQUE' | 'BANK_TRANSFER'>('CASH');
  const [reference, setReference] = useState('');
  const [bank, setBank] = useState('');
  const [chequeDate, setChequeDate] = useState('');
  const [postDate, setPostDate] = useState('');
  const [notes, setNotes] = useState('');

  const load = useCallback(async () => {
    const [p, a] = await Promise.all([
      supabase.from('agency_payments').select('*').order('created_at', { ascending: false }).limit(500),
      supabase.from('agencies').select('id, name, outstanding').order('name'),
    ]);
    if (p.error || a.error) setMsg({ type: 'err', text: (p.error || a.error)!.message });
    const pays = (p.data as Payment[]) || [];
    setPayments(pays); setAgencies((a.data as Agency[]) || []);
    const ids = [...new Set(pays.map(x => x.received_by).filter(Boolean))] as string[];
    if (ids.length) {
      const { data } = await supabase.from('profiles').select('id, full_name').in('id', ids);
      setPeople(Object.fromEntries((data || []).map((x: any) => [x.id, x.full_name])));
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const agencyName = (id: string) => agencies.find(a => a.id === id)?.name || '—';
  const monthStart = todayStr().slice(0, 8) + '01';

  const stats = useMemo(() => {
    const cleared = payments.filter(p => p.status === 'CLEARED' && p.created_at.slice(0, 10) >= monthStart);
    const pending = payments.filter(p => p.status === 'PENDING');
    const returned = payments.filter(p => p.status === 'RETURNED');
    const sum = (l: Payment[]) => l.reduce((s, x) => s + Number(x.amount || 0), 0);
    return {
      outstanding: agencies.reduce((s, a) => s + Number(a.outstanding || 0), 0),
      received: sum(cleared), pendingAmt: sum(pending), pendingCnt: pending.length,
      returnedAmt: sum(returned), returnedCnt: returned.length,
    };
  }, [payments, agencies, monthStart]);

  const shown = payments.filter(p => tab === 'ALL' || p.status === tab);
  const isPD = (p: Payment) => p.status === 'PENDING' && !!p.post_date && p.post_date > todayStr();

  const save = async () => {
    setMsg(null);
    const amt = Number(amount);
    if (!agencyId) return setMsg({ type: 'err', text: 'Select an agency' });
    if (!amt || amt <= 0) return setMsg({ type: 'err', text: 'Enter a valid amount' });
    if (method === 'CHEQUE' && (!reference.trim() || !bank.trim())) return setMsg({ type: 'err', text: 'Cheque number and bank are required' });
    if (method === 'BANK_TRANSFER' && !reference.trim()) return setMsg({ type: 'err', text: 'Enter the transfer reference' });
    setBusy(true);
    const { error } = await supabase.rpc('record_agency_payment', {
      p_agency_id: agencyId, p_amount: amt, p_method: method,
      p_reference: reference.trim() || null, p_bank: bank.trim() || null,
      p_cheque_date: chequeDate || null, p_post_date: postDate || null, p_notes: notes.trim() || null,
    });
    setBusy(false);
    if (error) return setMsg({ type: 'err', text: error.message });
    setMsg({ type: 'ok', text: method === 'CHEQUE' ? 'Cheque recorded as pending' : 'Payment recorded — outstanding updated' });
    setOpen(false); setAmount(''); setReference(''); setBank(''); setChequeDate(''); setPostDate(''); setNotes('');
    load();
  };

  const changeStatus = async (p: Payment, status: 'CLEARED' | 'RETURNED') => {
    if (!window.confirm(status === 'CLEARED' ? 'Mark this cheque as cleared?' : 'Mark this cheque as returned? Outstanding will be restored if it was cleared.')) return;
    const { error } = await supabase.rpc('set_agency_payment_status', { p_payment_id: p.id, p_status: status });
    if (error) return setMsg({ type: 'err', text: error.message });
    setMsg({ type: 'ok', text: status === 'CLEARED' ? 'Cheque cleared — outstanding updated' : 'Cheque marked as returned' });
    load();
  };

  const receiptPdf = (p: Payment) => {
    const doc = new jsPDF({ unit: 'mm', format: 'a5' });
    doc.setFontSize(18); doc.text('SmartBiz DMS', 14, 18);
    doc.setFontSize(12); doc.text('PAYMENT RECEIPT', 14, 26);
    doc.setDrawColor(180); doc.line(14, 30, 134, 30);
    const rows: [string, string][] = [
      ['Receipt No', p.receipt_no || '—'], ['Date', p.created_at.slice(0, 10)], ['Agency', agencyName(p.agency_id)],
      ['Amount', money(p.amount)], ['Method', METHOD_LABEL[p.payment_method] || p.payment_method],
      ...(p.reference_no ? [['Reference / Cheque No', p.reference_no] as [string, string]] : []),
      ...(p.bank_name ? [['Bank', p.bank_name] as [string, string]] : []),
      ...(p.cheque_date ? [['Cheque date', p.cheque_date] as [string, string]] : []),
      ...(p.post_date ? [['Post-dated to', p.post_date] as [string, string]] : []),
      ['Status', p.status], ['Received by', (p.received_by && people[p.received_by]) || '—'],
    ];
    let y = 40; doc.setFontSize(11);
    rows.forEach(([k, v]) => { doc.setTextColor(110); doc.text(k, 14, y); doc.setTextColor(20); doc.text(String(v), 62, y); y += 8; });
    if (p.notes) { doc.setTextColor(110); doc.text('Notes', 14, y); doc.setTextColor(20); doc.text(doc.splitTextToSize(p.notes, 70), 62, y); }
    doc.setTextColor(120); doc.setFontSize(9); doc.text('This is a computer generated receipt.', 14, 140);
    doc.save(`${p.receipt_no || 'receipt'}.pdf`);
  };

  const field = 'w-full h-11 rounded-xl border border-slate-200 px-3 bg-white focus:outline-none focus:ring-2 focus:ring-sky-500';
  const chip = (s: string, pd: boolean) => pd ? 'bg-sky-50 text-blue-700' : s === 'CLEARED' ? 'bg-emerald-50 text-emerald-700' : s === 'PENDING' ? 'bg-amber-50 text-amber-700' : 'bg-red-50 text-red-700';

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Finance — Receipts</h1>
          <p className="text-sm text-slate-500">Agency payments, cheques (including post-dated) and outstanding balances.</p>
        </div>
        {canRecord && <button onClick={() => { setOpen(true); setMsg(null); }} className="h-11 px-5 rounded-xl bg-slate-900 text-white font-semibold flex items-center gap-2"><Plus size={18} /> Record payment</button>}
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          { l: 'Total outstanding', v: money(stats.outstanding), i: <Wallet size={18} />, c: 'text-blue-700 bg-blue-50' },
          { l: 'Received this month', v: money(stats.received), i: <TrendingUp size={18} />, c: 'text-emerald-700 bg-emerald-50' },
          { l: `Pending cheques (${stats.pendingCnt})`, v: money(stats.pendingAmt), i: <Clock size={18} />, c: 'text-amber-700 bg-amber-50' },
          { l: `Returned cheques (${stats.returnedCnt})`, v: money(stats.returnedAmt), i: <RotateCcw size={18} />, c: 'text-red-700 bg-red-50' },
        ].map(s => (
          <div key={s.l} className="card p-4">
            <div className={`h-9 w-9 rounded-xl flex items-center justify-center ${s.c}`}>{s.i}</div>
            <div className="mt-3 text-xs text-slate-500">{s.l}</div>
            <div className="text-lg font-extrabold text-slate-900">{s.v}</div>
          </div>
        ))}
      </div>

      {msg && (
        <div className={`flex items-start gap-2 rounded-xl px-4 py-3 text-sm ${msg.type === 'ok' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-red-50 text-red-700 border border-red-200'}`}>
          {msg.type === 'ok' ? <CheckCircle2 size={18} /> : <AlertCircle size={18} />} {msg.text}
        </div>
      )}

      <div className="flex gap-2">
        {([['ALL', 'All'], ['PENDING', 'Pending cheques'], ['RETURNED', 'Returned']] as const).map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)} className={`h-10 px-4 rounded-xl text-sm font-semibold border ${tab === k ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-600 border-slate-200'}`}>{l}</button>
        ))}
      </div>

      <div className="space-y-3">
        {shown.length === 0 && <div className="card p-8 text-center text-slate-500">No payments found.</div>}
        {shown.map(p => (
          <div key={p.id} className="card p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <div className="font-bold text-slate-900">{agencyName(p.agency_id)}</div>
                <div className="text-xs text-slate-500">{p.receipt_no || '—'} · {p.created_at.slice(0, 10)} · {METHOD_LABEL[p.payment_method] || p.payment_method}</div>
              </div>
              <div className="text-right">
                <div className="text-lg font-extrabold text-slate-900">{money(p.amount)}</div>
                <span className={`inline-block text-xs font-semibold rounded-full px-3 py-1 ${chip(p.status, isPD(p))}`}>{isPD(p) ? `PD · ${p.post_date}` : p.status}</span>
              </div>
            </div>
            {(p.reference_no || p.bank_name) && <div className="mt-2 text-sm text-slate-600">{[p.reference_no && `Ref ${p.reference_no}`, p.bank_name, p.cheque_date && `Cheque date ${p.cheque_date}`, p.post_date && `Post date ${p.post_date}`].filter(Boolean).join(' · ')}</div>}
            {p.notes && <div className="mt-1 text-sm text-slate-500">“{p.notes}”</div>}
            <div className="mt-3 flex flex-wrap gap-2">
              <button onClick={() => receiptPdf(p)} className="h-9 px-3 rounded-xl border border-slate-300 text-sm font-semibold flex items-center gap-1"><FileDown size={15} /> Receipt</button>
              {canRecord && p.status === 'PENDING' && <button onClick={() => changeStatus(p, 'CLEARED')} className="h-9 px-3 rounded-xl bg-emerald-600 text-white text-sm font-semibold flex items-center gap-1"><Check size={15} /> Clear</button>}
              {canRecord && p.payment_method === 'CHEQUE' && p.status !== 'RETURNED' && <button onClick={() => changeStatus(p, 'RETURNED')} className="h-9 px-3 rounded-xl border border-red-300 text-red-700 text-sm font-semibold flex items-center gap-1"><Undo2 size={15} /> Return</button>}
            </div>
          </div>
        ))}
      </div>

      {open && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center p-4">
          <div className="bg-white rounded-3xl p-5 w-full max-w-md space-y-3 max-h-[90vh] overflow-auto">
            <h3 className="font-bold text-lg">Record payment</h3>
            <select value={agencyId} onChange={e => setAgencyId(e.target.value)} className={field}>
              <option value="">Select agency…</option>
              {agencies.map(a => <option key={a.id} value={a.id}>{a.name} — due {money(Number(a.outstanding || 0))}</option>)}
            </select>
            <input type="number" inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} placeholder="Amount (Rs.)" className={field} />
            <div className="grid grid-cols-3 gap-2">
              {(['CASH', 'CHEQUE', 'BANK_TRANSFER'] as const).map(m => (
                <button key={m} type="button" onClick={() => setMethod(m)} className={`h-11 rounded-xl text-sm font-semibold border ${method === m ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200'}`}>{METHOD_LABEL[m]}</button>
              ))}
            </div>
            {method !== 'CASH' && <input value={reference} onChange={e => setReference(e.target.value)} placeholder={method === 'CHEQUE' ? 'Cheque number' : 'Transfer reference'} className={field} />}
            {method === 'CHEQUE' && (<>
              <input value={bank} onChange={e => setBank(e.target.value)} placeholder="Bank" className={field} />
              <div className="grid grid-cols-2 gap-2">
                <div><label className="text-xs text-slate-500">Cheque date</label><input type="date" value={chequeDate} onChange={e => setChequeDate(e.target.value)} className={field} /></div>
                <div><label className="text-xs text-slate-500">Post-dated to (PD)</label><input type="date" value={postDate} onChange={e => setPostDate(e.target.value)} className={field} /></div>
              </div>
              <p className="text-xs text-slate-500">Cheques stay "Pending" and only reduce outstanding once you press Clear.</p>
            </>)}
            <textarea value={notes} onChange={e => setNotes(e.target.value)} rows={2} placeholder="Notes (optional)" className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500" />
            {msg?.type === 'err' && <div className="text-sm text-red-600">{msg.text}</div>}
            <div className="grid grid-cols-2 gap-3">
              <button onClick={() => setOpen(false)} className="h-11 rounded-xl border border-slate-300 font-semibold">Cancel</button>
              <button disabled={busy} onClick={save} className="h-11 rounded-xl bg-slate-900 text-white font-semibold disabled:opacity-60">{busy ? 'Saving…' : 'Save'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default FinanceDashboard;
