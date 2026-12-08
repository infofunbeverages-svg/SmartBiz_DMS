import React, { useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { supabase } from '../../lib/supabase';

interface Info {
  name: string; credit_limit: number; credit_days: number; outstanding: number; last_invoice_date: string | null;
  recent: { no: string; date: string; amount: number; status: string }[];
  outstanding_invoices: { no: string; date: string; due: number; days: number }[];
  top_products: { name: string; qty: number }[];
}
const money = (n: number) => Number(n || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const CustomerInfo: React.FC = () => {
  const { id } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [info, setInfo] = useState<Info | null>(null);
  const [err, setErr] = useState('');
  const next = params.get('next') || `/bookings/new?shop=${id}&from=sfa`;

  useEffect(() => {
    supabase.rpc('shop_insights', { p_shop: id }).then(({ data, error }) => {
      if (error) setErr(error.message + ' (did you run step25_sfa_round1.sql?)'); else setInfo(data as Info);
    });
  }, [id]);

  const sec = 'text-center text-slate-500 text-lg mt-5 mb-1';
  return (
    <div className="p-4 max-w-xl mx-auto space-y-2">
      <button onClick={() => navigate(`/sfa/shop/${id}`)} className="text-sm font-semibold text-sky-700 flex items-center gap-1"><ArrowLeft size={14} /> Back</button>
      <h1 className="text-lg font-bold text-slate-900 text-center">{info?.name}</h1>
      {err && <div className="rounded-xl px-4 py-3 text-sm bg-red-50 text-red-700 border border-red-200">{err}</div>}
      <div className="border-2 border-slate-900 rounded-2xl px-4 py-3 flex justify-between text-slate-600"><span>Last Invoice Date :</span><span>{info?.last_invoice_date || 'dd/mm/yyyy'}</span></div>

      <div className={sec}>Last 5 Invoices</div>
      {info?.recent.length ? info.recent.map(r => (
        <div key={r.no} className="flex justify-between text-sm border-b border-slate-100 py-1.5"><span>{r.no} <span className="text-slate-400">{r.date}</span></span><span>Rs. {money(r.amount)} <span className="text-xs text-slate-400">{r.status}</span></span></div>
      )) : <p className="text-center text-sm text-slate-400">No invoices yet</p>}

      <div className={sec}>Outstanding Invoices</div>
      <div className="text-center text-sm font-semibold text-slate-600">Credit Limit : {money(info?.credit_limit || 0)}</div>
      <div className="text-center text-sm font-semibold text-slate-600">Credit Days : {info?.credit_days ?? 0}</div>
      <div className="text-center text-sm font-bold text-red-600">Outstanding : Rs. {money(info?.outstanding || 0)}</div>
      {info?.outstanding_invoices.map(r => (
        <div key={r.no} className={`flex justify-between text-sm border-b border-slate-100 py-1.5 ${info.credit_days > 0 && r.days > info.credit_days ? 'text-red-600 font-semibold' : ''}`}><span>{r.no} <span className="text-slate-400">{r.date} · {r.days}d</span></span><span>Rs. {money(r.due)}</span></div>
      ))}

      <div className={sec}>Top 10 Purchased Products</div>
      {info?.top_products.length ? info.top_products.map(p => (
        <div key={p.name} className="flex justify-between text-sm border-b border-slate-100 py-1.5"><span>{p.name}</span><span className="font-semibold">{Number(p.qty)}</span></div>
      )) : <p className="text-center text-sm text-slate-400">No purchases yet</p>}

      <button onClick={() => navigate(next)} className="w-full h-12 rounded-xl bg-teal-500 text-slate-900 font-semibold shadow mt-4">NEXT</button>
    </div>
  );
};

export default CustomerInfo;
