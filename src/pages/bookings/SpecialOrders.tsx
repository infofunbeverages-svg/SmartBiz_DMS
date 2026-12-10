import React, { useCallback, useEffect, useState } from 'react';
import { BadgePercent, Check, Ban, AlertCircle, CheckCircle2 } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { withProfiles } from '../../lib/withProfiles';

interface Item { id: string; inventory_id: string; product_name: string; quantity: number; unit_price: number; discount: number; total_amount: number; is_free: any; free_reason: string | null }
interface B { id: string; booking_number: string; booking_date: string; total_amount: number; special_reason: string | null; booking_items: Item[]; shops?: { name: string } | null; profiles?: { full_name: string } | null }
const money = (n: number) => Number(n || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const isFree = (v: any) => v === true || v === 1 || v === 't' || v === 'true';

const SpecialOrders: React.FC = () => {
  const [rows, setRows] = useState<B[]>([]);
  const [std, setStd] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const [b, p] = await Promise.all([
      supabase.from('bookings').select('id, booking_number, booking_date, total_amount, special_reason, booking_items(*), shops(name)')
        .eq('approval_status', 'PENDING').order('created_at', { ascending: true }).limit(100),
      supabase.from('products').select('id, price'),
    ]);
    if (b.error) setMsg({ type: 'err', text: b.error.message + ' (did you run step26_special_orders.sql?)' });
    setRows(await withProfiles(b.data as any[], 'sales_rep_id'));
    setStd(Object.fromEntries(((p.data as any[]) || []).map(x => [x.id, Number(x.price)])));
    setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);

  const decide = async (b: B, status: 'APPROVED' | 'REJECTED') => {
    let note: string | null = null;
    if (status === 'REJECTED') { note = window.prompt('Reason for rejecting (the rep will see this):'); if (note === null) return; }
    const { error } = await supabase.rpc('decide_special_order', { p_id: b.id, p_status: status, p_note: note || null });
    if (error) return setMsg({ type: 'err', text: error.message });
    setMsg({ type: 'ok', text: status === 'APPROVED' ? `${b.booking_number} approved` : `${b.booking_number} rejected and cancelled` });
    load();
  };

  return (
    <div className="p-4 md:p-6 max-w-2xl mx-auto space-y-4">
      <div className="flex items-center gap-3">
        <div className="h-11 w-11 rounded-xl bg-slate-900 text-white flex items-center justify-center"><BadgePercent size={22} /></div>
        <div><h1 className="text-2xl font-bold text-slate-900">Special orders</h1><p className="text-sm text-slate-500">Orders with changed prices, discounts or free items wait here for approval.</p></div>
      </div>
      {msg && <div className={`flex items-start gap-2 rounded-xl px-4 py-3 text-sm ${msg.type === 'ok' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-red-50 text-red-700 border border-red-200'}`}>{msg.type === 'ok' ? <CheckCircle2 size={18} /> : <AlertCircle size={18} />} {msg.text}</div>}
      {loading ? <p className="text-slate-500">Loading…</p> : rows.length === 0 ? <p className="text-slate-500">Nothing waiting for approval.</p> : rows.map(b => (
        <div key={b.id} className="card p-4 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="font-bold text-slate-900">{b.booking_number} · {b.shops?.name}</div>
              <div className="text-xs text-slate-500">{b.profiles?.full_name || 'Rep'} · {b.booking_date}</div>
              {b.special_reason && <div className="text-sm text-slate-700 mt-1">Reason: {b.special_reason}</div>}
            </div>
            <div className="font-bold shrink-0">Rs. {money(b.total_amount)}</div>
          </div>
          <div className="rounded-lg bg-slate-50 divide-y divide-slate-100">
            {b.booking_items.map(it => {
              const s = std[it.inventory_id];
              const free = isFree(it.is_free);
              const changed = !free && s !== undefined && Number(it.unit_price) !== s;
              return (
                <div key={it.id} className="px-3 py-2 text-sm flex justify-between gap-3">
                  <span className="min-w-0">{it.product_name} × {it.quantity}{free && <span className="ml-1 text-xs font-semibold text-green-700">FREE{it.free_reason ? ` (${it.free_reason.toLowerCase()})` : ''}</span>}</span>
                  <span className="text-right shrink-0">
                    {free ? '—' : <>Rs. {money(it.unit_price)}{changed && <span className={`block text-xs font-semibold ${Number(it.unit_price) < s ? 'text-red-600' : 'text-emerald-600'}`}>standard {money(s)}</span>}
                      {Number(it.discount) > 0 && <span className="block text-xs font-semibold text-red-600">discount {money(it.discount)}</span>}</>}
                  </span>
                </div>
              );
            })}
          </div>
          <div className="flex gap-2">
            <button onClick={() => decide(b, 'APPROVED')} className="h-10 px-4 rounded-lg bg-emerald-600 text-white text-sm font-semibold flex items-center gap-1"><Check size={16} /> Approve</button>
            <button onClick={() => decide(b, 'REJECTED')} className="h-10 px-4 rounded-lg border border-red-300 text-red-700 text-sm font-semibold flex items-center gap-1"><Ban size={16} /> Reject</button>
          </div>
        </div>
      ))}
    </div>
  );
};

export default SpecialOrders;
