import React, { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';

const money = (v: number) => v.toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const METHODS = ['CASH', 'CHEQUE', 'CREDIT', 'BANK_TRANSFER'];

const DaySummary: React.FC = () => {
  const today = new Date().toLocaleDateString('en-CA');
  const [date, setDate] = useState(today);
  const [agencies, setAgencies] = useState<any[]>([]);
  const [agencyId, setAgencyId] = useState('');
  const [bills, setBills] = useState<any[]>([]);
  const [cols, setCols] = useState<any[]>([]);
  const [err, setErr] = useState('');

  useEffect(() => { supabase.from('agencies').select('id, name').order('name').then(({ data }) => setAgencies(data || [])); }, []);
  useEffect(() => {
    const next = new Date(`${date}T00:00:00Z`); next.setUTCDate(next.getUTCDate() + 1);
    let a = supabase.from('invoices').select('net_amount, payment_method').gte('date', date).lt('date', next.toISOString().slice(0, 10)).neq('status', 'CANCELLED').limit(5000);
    let b = supabase.from('shop_payments').select('amount, method').eq('payment_date', date).in('status', ['PENDING', 'CLEARED']).limit(5000);
    if (agencyId) { a = a.eq('agency_id', agencyId); b = b.eq('agency_id', agencyId); }
    Promise.all([a, b]).then(([x, y]) => {
      setErr((x.error || y.error)?.message || '');
      setBills(x.data || []); setCols(y.data || []);
    });
  }, [date, agencyId]);

  const sum = (l: any[], k: string, f: string, m: string) => l.filter(r => r[k] === m).reduce((t, r) => t + (Number(r[f]) || 0), 0);
  const rows = METHODS.map(m => ({ m, bill: sum(bills, 'payment_method', 'net_amount', m), col: sum(cols, 'method', 'amount', m) }));
  const billTotal = bills.reduce((t, r) => t + (Number(r.net_amount) || 0), 0);
  const colTotal = cols.reduce((t, r) => t + (Number(r.amount) || 0), 0);
  const box = 'border rounded px-2 py-1';

  return (
    <div className="p-4 space-y-4">
      <div className="flex flex-wrap gap-2 items-center print:hidden">
        <h1 className="text-xl font-bold mr-auto">Day summary</h1>
        <select className={box} value={agencyId} onChange={e => setAgencyId(e.target.value)}><option value="">All agencies</option>{agencies.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
        <input type="date" className={box} value={date} onChange={e => e.target.value && setDate(e.target.value)} />
        <button className={box} onClick={() => window.print()}>Print</button>
      </div>
      {err && <p className="text-red-600">{err}</p>}
      <p className="hidden print:block font-bold">Day summary {date} {agencies.find(a => a.id === agencyId)?.name || 'All agencies'}</p>
      <table className="w-full text-sm bg-white border">
        <thead><tr className="border-b text-right"><th className="p-2 text-left">Type</th><th className="p-2">Bills</th><th className="p-2">Old credit collected</th></tr></thead>
        <tbody>
          {rows.map(r => <tr key={r.m} className="border-b text-right"><td className="p-2 text-left">{r.m.replace('_', ' ')}</td><td className="p-2">{money(r.bill)}</td><td className="p-2">{money(r.col)}</td></tr>)}
          <tr className="font-bold text-right"><td className="p-2 text-left">Total</td><td className="p-2">{money(billTotal)}</td><td className="p-2">{money(colTotal)}</td></tr>
        </tbody>
      </table>
      <p className="font-bold">Cash to hand over: Rs {money(rows[0].bill + rows[0].col)}</p>
    </div>
  );
};

export default DaySummary;
