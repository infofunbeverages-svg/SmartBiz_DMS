import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, ShoppingCart, FilePenLine, BadgePercent, Ban, AlertCircle } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useAuthStore } from '../../lib/auth';

interface B { id: string; booking_number: string; total_amount: number; order_kind: string; approval_status: string; printed_at: string | null }
const money = (n: number) => Number(n || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const today = () => new Date().toISOString().slice(0, 10);

const OrderType: React.FC = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuthStore();
  const [shopName, setShopName] = useState('');
  const [edit, setEdit] = useState(false);
  const [rows, setRows] = useState<B[]>([]);
  const [msg, setMsg] = useState('');

  useEffect(() => { supabase.from('shops').select('name').eq('id', id).maybeSingle().then(({ data }) => setShopName((data as any)?.name || '')); }, [id]);

  const load = useCallback(async () => {
    if (!user) return;
    const { data, error } = await supabase.from('bookings').select('id, booking_number, total_amount, order_kind, approval_status, printed_at')
      .eq('sales_rep_id', user.id).eq('shop_id', id).eq('booking_date', today()).is('invoice_id', null).neq('status', 'CANCELLED').order('created_at', { ascending: false });
    if (error) setMsg(error.message);
    setRows((data as B[]) || []);
  }, [user, id]);
  useEffect(() => { if (edit) load(); }, [edit, load]);

  const cancel = async (b: B) => {
    if (!window.confirm(`Cancel ${b.booking_number} and enter the order again?`)) return;
    const { error } = await supabase.rpc('cancel_my_booking', { p_id: b.id });
    if (error) return setMsg(error.message);
    load();
  };

  const tile = 'rounded-xl bg-white border border-slate-200 shadow-sm p-4 flex flex-col items-center gap-2 text-center';
  return (
    <div className="p-4 max-w-xl mx-auto space-y-4">
      <button onClick={() => navigate(`/sfa/shop/${id}`)} className="text-sm font-semibold text-sky-700 flex items-center gap-1"><ArrowLeft size={14} /> Back</button>
      <h1 className="text-lg font-bold text-slate-900">{shopName} · Sale order</h1>
      <div className="grid grid-cols-3 gap-3">
        <button className={tile} onClick={() => navigate(`/bookings/new?shop=${id}&from=sfa&kind=normal`)}>
          <span className="h-14 w-14 rounded-full bg-teal-500 text-white flex items-center justify-center"><ShoppingCart size={26} /></span>
          <span className="font-bold text-slate-700 text-sm">Normal Order</span><span className="text-xs text-slate-400">Standard prices</span>
        </button>
        <button className={tile} onClick={() => navigate(`/bookings/new?shop=${id}&from=sfa&kind=special`)}>
          <span className="h-14 w-14 rounded-full bg-amber-500 text-white flex items-center justify-center"><BadgePercent size={26} /></span>
          <span className="font-bold text-slate-700 text-sm">Special Order</span><span className="text-xs text-slate-400">Special price / offer · needs approval</span>
        </button>
        <button className={tile + (edit ? ' ring-2 ring-teal-500' : '')} onClick={() => setEdit(e => !e)}>
          <span className="h-14 w-14 rounded-full bg-slate-700 text-white flex items-center justify-center"><FilePenLine size={26} /></span>
          <span className="font-bold text-slate-700 text-sm">Edit</span><span className="text-xs text-slate-400">Today's orders</span>
        </button>
      </div>

      {edit && (
        <div className="space-y-2">
          <p className="text-xs text-slate-500">To change an order: cancel it (stock is released) and enter it again. Printed or billed orders cannot be changed.</p>
          {msg && <div className="flex items-start gap-2 rounded-xl px-4 py-3 text-sm bg-red-50 text-red-700 border border-red-200"><AlertCircle size={18} /> {msg}</div>}
          {rows.length === 0 ? <p className="text-sm text-slate-500">No open orders for this shop today.</p> : rows.map(b => (
            <div key={b.id} className="card p-3 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="font-semibold text-slate-900">{b.booking_number}</div>
                <div className="text-xs text-slate-500">Rs. {money(b.total_amount)}{b.order_kind === 'SPECIAL' ? ` · Special (${b.approval_status.toLowerCase()})` : ''}{b.printed_at ? ' · printed' : ''}</div>
              </div>
              <button disabled={!!b.printed_at} onClick={() => cancel(b)} className="h-9 px-3 rounded-lg border border-red-300 text-red-700 text-sm font-semibold flex items-center gap-1 disabled:opacity-40"><Ban size={14} /> Cancel</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default OrderType;
