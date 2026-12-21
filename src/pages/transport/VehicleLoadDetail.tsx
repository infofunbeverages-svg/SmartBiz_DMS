import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Printer, CheckCircle2, AlertCircle, Ban, Undo2, Pencil, Plus, Trash2, X } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useAuthStore } from '../../lib/auth';
import { printHtml, esc, fmt, qty } from '../../lib/printHtml';
import LoadRecoveries from './LoadRecoveries';

interface RItem { product_id: string; name: string | null; loaded: number; sold: number; returned: number; damaged: number; expected_balance: number; variance: number }
interface Report {
  load: { id: string; agency_id: string; load_no: string; load_date: string; vehicle_plate: string; driver_name: string | null; helper_name: string | null; status: 'LOADED' | 'UNLOADED' | 'CANCELLED'; notes: string | null; unload_notes: string | null; agency_name: string | null; unloaded_at: string | null };
  items: RItem[];
  sales: { bills: number; total: number; cash: number; cheque: number; credit: number };
  collections: { receipts: number; cash: number; cheque: number; bank: number };
  expected: { cash: number; cheque: number };
  counted: { cash: number | null; cheque: number | null; cheque_count: number | null };
  variance: { cash: number | null; cheque: number | null };
}
interface Cand { invoices: { id: string; invoice_no: string; shop: string | null; net_amount: number; payment_method: string; selected: boolean }[]; payments: { id: string; receipt_no: string; shop: string | null; amount: number; method: string; selected: boolean }[] }

const inputCls = 'w-full h-11 px-3 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500 bg-white';
const labelCls = 'block text-xs font-medium text-slate-600 mb-1';
const varCls = (v: number | null | undefined) => v == null ? 'text-slate-400' : Math.abs(v) < 0.005 ? 'text-emerald-600' : 'text-red-600';
const varTxt = (v: number | null | undefined, money = false) => v == null ? '—' : Math.abs(v) < 0.005 ? 'OK' : `${v > 0 ? '+' : ''}${money ? fmt(v) : qty(v)}`;

const VehicleLoadDetail: React.FC = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuthStore();
  const isAdmin = user?.role === 'ADMIN' || user?.role === 'SUPER_ADMIN';
  const [r, setR] = useState<Report | null>(null);
  const [cand, setCand] = useState<Cand | null>(null);
  const [selInv, setSelInv] = useState<Set<string>>(new Set());
  const [selPay, setSelPay] = useState<Set<string>>(new Set());
  const [ret, setRet] = useState<Record<string, { returned: string; damaged: string }>>({});
  const [cash, setCash] = useState(''); const [cheque, setCheque] = useState(''); const [chqCount, setChqCount] = useState(''); const [uNotes, setUNotes] = useState('');
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [edit, setEdit] = useState<{ product_id: string; quantity: string }[] | null>(null);
  const [products, setProducts] = useState<{ id: string; name: string }[]>([]);

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('vehicle_load_report', { p_load: id });
    if (error) { setMsg({ type: 'err', text: error.message }); return; }
    const rep = data as Report; setR(rep);
    if (rep.load.status === 'LOADED') {
      const c = await supabase.rpc('load_candidates', { p_load: id });
      if (!c.error) {
        const cd = c.data as Cand; setCand(cd);
        setSelInv(new Set(cd.invoices.filter(x => x.selected).map(x => x.id)));
        setSelPay(new Set(cd.payments.filter(x => x.selected).map(x => x.id)));
      }
      setRet(Object.fromEntries(rep.items.map(i => [i.product_id, { returned: String(Math.max(i.expected_balance, 0)), damaged: '0' }])));
      setCash(String(rep.expected.cash)); setCheque(String(rep.expected.cheque));
    } else setCand(null);
  }, [id]);
  useEffect(() => { load(); supabase.from('products').select('id, name').order('name').limit(2000).then(({ data }) => setProducts((data as any[]) || [])); }, [load]);

  if (!r) return <div className="p-6 text-slate-500">{msg ? msg.text : 'Loading…'}</div>;
  const L = r.load; const open = L.status === 'LOADED';

  const toggle = (set: Set<string>, setter: (s: Set<string>) => void, key: string) => { const n = new Set(set); n.has(key) ? n.delete(key) : n.add(key); setter(n); };
  const saveTags = async () => {
    setBusy(true); setMsg(null);
    const { error } = await supabase.rpc('tag_load_documents', { p_load: id, p_invoices: [...selInv], p_payments: [...selPay] });
    setBusy(false);
    if (error) return setMsg({ type: 'err', text: error.message });
    setMsg({ type: 'ok', text: 'Bills and receipts saved. The balance below is updated.' }); load();
  };
  const unload = async () => {
    if (!window.confirm('Complete the unloading? After this the quantities and cash are locked (an Admin can reopen it).')) return;
    setBusy(true); setMsg(null);
    const { error } = await supabase.rpc('complete_unload', {
      p_load: id, p_cash: Number(cash) || 0, p_cheque: Number(cheque) || 0, p_cheque_count: chqCount ? Number(chqCount) : null, p_notes: uNotes,
      p_returns: r.items.map(i => ({ product_id: i.product_id, returned: Number(ret[i.product_id]?.returned) || 0, damaged: Number(ret[i.product_id]?.damaged) || 0 })),
    });
    setBusy(false);
    if (error) return setMsg({ type: 'err', text: error.message });
    setMsg({ type: 'ok', text: 'Unloading completed. The lorry and cash balance is below.' }); load();
  };
  const saveEdit = async () => {
    if (!edit) return;
    setBusy(true);
    const { error } = await supabase.rpc('set_vehicle_load_items', { p_load: id, p_items: edit.filter(l => l.product_id && Number(l.quantity) > 0).map(l => ({ product_id: l.product_id, quantity: Number(l.quantity) })) });
    setBusy(false);
    if (error) return setMsg({ type: 'err', text: error.message });
    setEdit(null); load();
  };
  const simple = async (fn: 'reopen_vehicle_load' | 'cancel_vehicle_load', ask: string) => {
    if (!window.confirm(ask)) return;
    const { error } = await supabase.rpc(fn, { p_load: id });
    if (error) return setMsg({ type: 'err', text: error.message });
    if (fn === 'cancel_vehicle_load') navigate('/vehicle-loads'); else load();
  };

  const printLoading = () => printHtml(`Loading ${L.load_no}`, `<h1>Lorry loading sheet ${esc(L.load_no)}</h1>
    <div class="muted">${esc(L.agency_name)} · ${esc(L.load_date)}</div>
    <p>Vehicle: <b>${esc(L.vehicle_plate)}</b> &nbsp; Driver: <b>${esc(L.driver_name)}</b> &nbsp; Helper: <b>${esc(L.helper_name)}</b></p>
    <table><tr><th>#</th><th>Product</th><th class="n">Loaded qty</th></tr>${r.items.map((i, k) => `<tr><td>${k + 1}</td><td>${esc(i.name)}</td><td class="n">${qty(i.loaded)}</td></tr>`).join('')}</table>
    <div class="sign"><div>Loaded by</div><div>Driver</div><div>Checked by</div></div>`);

  const printReport = () => printHtml(`Lorry balance ${L.load_no}`, `<h1>Lorry balance report ${esc(L.load_no)}</h1>
    <div class="muted">${esc(L.agency_name)} · ${esc(L.load_date)} · Vehicle ${esc(L.vehicle_plate)} · Driver ${esc(L.driver_name)} · ${esc(L.status)}</div>
    <h2>Stock balance</h2>
    <table><tr><th>Product</th><th class="n">Loaded</th><th class="n">Sold / delivered</th><th class="n">Should return</th><th class="n">Returned</th><th class="n">Damaged</th><th class="n">Difference</th></tr>
    ${r.items.map(i => `<tr><td>${esc(i.name)}</td><td class="n">${qty(i.loaded)}</td><td class="n">${qty(i.sold)}</td><td class="n">${qty(i.expected_balance)}</td><td class="n">${qty(i.returned)}</td><td class="n">${qty(i.damaged)}</td><td class="n ${Math.abs(i.variance) < 0.005 ? 'ok' : 'bad'}">${L.status === 'UNLOADED' ? (Math.abs(i.variance) < 0.005 ? 'OK' : qty(i.variance)) : '-'}</td></tr>`).join('')}</table>
    <h2>Sales on this lorry (${r.sales.bills} bills)</h2>
    <table><tr><th>Cash sales</th><th>Cheque sales</th><th>Credit sales</th><th>Total</th></tr><tr><td class="n">${fmt(r.sales.cash)}</td><td class="n">${fmt(r.sales.cheque)}</td><td class="n">${fmt(r.sales.credit)}</td><td class="n">${fmt(r.sales.total)}</td></tr></table>
    <h2>Receipts collected (${r.collections.receipts})</h2>
    <table><tr><th>Cash</th><th>Cheque</th><th>Bank transfer</th></tr><tr><td class="n">${fmt(r.collections.cash)}</td><td class="n">${fmt(r.collections.cheque)}</td><td class="n">${fmt(r.collections.bank)}</td></tr></table>
    <h2>Cash & cheque balance</h2>
    <table><tr><th></th><th class="n">Expected</th><th class="n">Counted</th><th class="n">Difference</th></tr>
    <tr><td>Cash</td><td class="n">${fmt(r.expected.cash)}</td><td class="n">${r.counted.cash == null ? '-' : fmt(r.counted.cash)}</td><td class="n ${Math.abs(r.variance.cash || 0) < 0.005 ? 'ok' : 'bad'}">${varTxt(r.variance.cash, true)}</td></tr>
    <tr><td>Cheques${r.counted.cheque_count ? ` (${r.counted.cheque_count})` : ''}</td><td class="n">${fmt(r.expected.cheque)}</td><td class="n">${r.counted.cheque == null ? '-' : fmt(r.counted.cheque)}</td><td class="n ${Math.abs(r.variance.cheque || 0) < 0.005 ? 'ok' : 'bad'}">${varTxt(r.variance.cheque, true)}</td></tr></table>
    <p>${esc(L.unload_notes)}</p><div class="sign"><div>Driver</div><div>Cashier</div><div>Store keeper</div></div>`);

  return (
    <div className="p-4 md:p-6 max-w-3xl mx-auto space-y-4">
      <button onClick={() => navigate('/vehicle-loads')} className="flex items-center gap-1 text-sm text-slate-600"><ArrowLeft size={16} /> Lorry loads</button>

      <div className="card p-4 space-y-1">
        <div className="flex items-start justify-between gap-3">
          <div><div className="text-xl font-bold text-slate-900">{L.vehicle_plate}</div><div className="text-sm text-slate-500">{L.load_no} · {L.load_date} · {L.agency_name}</div>
            <div className="text-xs text-slate-400">{L.driver_name ? `Driver ${L.driver_name}` : ''}{L.helper_name ? ` · Helper ${L.helper_name}` : ''}</div></div>
          <span className={`text-xs font-semibold px-2.5 py-1 rounded-full ${open ? 'bg-amber-100 text-amber-800' : L.status === 'UNLOADED' ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'}`}>{open ? 'ON THE ROAD' : L.status}</span>
        </div>
        <div className="flex flex-wrap gap-2 pt-2">
          <button onClick={printLoading} className="h-10 px-3 rounded-lg border border-slate-300 text-slate-800 text-sm font-semibold flex items-center gap-1"><Printer size={15} /> Loading sheet</button>
          {open && <button onClick={() => setEdit(r.items.map(i => ({ product_id: i.product_id, quantity: String(i.loaded) })))} className="h-10 px-3 rounded-lg border border-slate-300 text-slate-800 text-sm font-semibold flex items-center gap-1"><Pencil size={15} /> Edit loading</button>}
          {open && <button onClick={() => simple('cancel_vehicle_load', 'Cancel this load?')} className="h-10 px-3 rounded-lg border border-red-300 text-red-700 text-sm font-semibold flex items-center gap-1"><Ban size={15} /> Cancel load</button>}
          {L.status === 'UNLOADED' && isAdmin && <button onClick={() => simple('reopen_vehicle_load', 'Reopen this load so it can be corrected?')} className="h-10 px-3 rounded-lg border border-slate-300 text-slate-800 text-sm font-semibold flex items-center gap-1"><Undo2 size={15} /> Reopen</button>}
        </div>
      </div>

      {msg && (
        <div className={`flex items-start gap-2 rounded-xl px-4 py-3 text-sm ${msg.type === 'ok' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-red-50 text-red-700 border border-red-200'}`}>
          {msg.type === 'ok' ? <CheckCircle2 size={18} /> : <AlertCircle size={18} />} {msg.text}
        </div>
      )}

      {open && cand && (
        <div className="card p-4 space-y-3">
          <div><h2 className="font-bold text-slate-900">1. Bills & receipts done on this lorry</h2><p className="text-xs text-slate-500">Tick the bills and receipts of the day that belong to this vehicle. They are used for the sold quantities and the cash balance.</p></div>
          {cand.invoices.length === 0 ? <p className="text-sm text-slate-500">No bills found for this agency on {L.load_date}.</p> : (
            <div className="divide-y divide-slate-100">
              {cand.invoices.map(i => (
                <label key={i.id} className="flex items-center gap-3 py-2 text-sm">
                  <input type="checkbox" checked={selInv.has(i.id)} onChange={() => toggle(selInv, setSelInv, i.id)} className="h-5 w-5" />
                  <span className="flex-1 min-w-0"><b>{i.invoice_no}</b> · <span className="text-slate-500">{i.shop || ''}</span></span>
                  <span className="text-right"><div className="font-semibold">{fmt(i.net_amount)}</div><div className="text-[11px] text-slate-400">{i.payment_method}</div></span>
                </label>
              ))}
            </div>
          )}
          {cand.payments.length > 0 && <div className="text-sm font-semibold text-slate-800 pt-1">Receipts</div>}
          <div className="divide-y divide-slate-100">
            {cand.payments.map(p => (
              <label key={p.id} className="flex items-center gap-3 py-2 text-sm">
                <input type="checkbox" checked={selPay.has(p.id)} onChange={() => toggle(selPay, setSelPay, p.id)} className="h-5 w-5" />
                <span className="flex-1 min-w-0"><b>{p.receipt_no}</b> · <span className="text-slate-500">{p.shop || ''}</span></span>
                <span className="text-right"><div className="font-semibold">{fmt(p.amount)}</div><div className="text-[11px] text-slate-400">{p.method}</div></span>
              </label>
            ))}
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={() => { setSelInv(new Set(cand.invoices.map(x => x.id))); setSelPay(new Set(cand.payments.map(x => x.id))); }} className="h-11 px-4 rounded-xl border border-slate-300 text-slate-700 text-sm font-semibold">Tick all</button>
            <button disabled={busy} onClick={saveTags} className="flex-1 h-11 rounded-xl bg-sky-600 text-white font-semibold disabled:opacity-60">Save bills & receipts</button>
          </div>
        </div>
      )}

      <div className="card p-4 space-y-3">
        <h2 className="font-bold text-slate-900">{open ? '2. Unload the lorry' : 'Lorry stock balance'}</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-slate-500 text-xs"><th className="py-1">Product</th><th className="text-right">Loaded</th><th className="text-right">Sold</th><th className="text-right">Should return</th>{open ? <><th className="text-right">Returned</th><th className="text-right">Damaged</th></> : <><th className="text-right">Returned</th><th className="text-right">Damaged</th><th className="text-right">Diff</th></>}</tr></thead>
            <tbody className="divide-y divide-slate-100">
              {r.items.map(i => (
                <tr key={i.product_id}>
                  <td className="py-2 pr-2 font-medium text-slate-900">{i.name}</td>
                  <td className="text-right">{qty(i.loaded)}</td><td className="text-right">{qty(i.sold)}</td><td className="text-right font-semibold">{qty(i.expected_balance)}</td>
                  {open ? (<>
                    <td className="text-right"><input type="number" min="0" step="any" inputMode="decimal" className="w-20 h-9 px-2 border border-slate-300 rounded text-right bg-white" value={ret[i.product_id]?.returned ?? ''} onChange={e => setRet({ ...ret, [i.product_id]: { ...ret[i.product_id], returned: e.target.value } })} /></td>
                    <td className="text-right"><input type="number" min="0" step="any" inputMode="decimal" className="w-20 h-9 px-2 border border-slate-300 rounded text-right bg-white" value={ret[i.product_id]?.damaged ?? ''} onChange={e => setRet({ ...ret, [i.product_id]: { ...ret[i.product_id], damaged: e.target.value } })} /></td>
                  </>) : (<>
                    <td className="text-right">{qty(i.returned)}</td><td className="text-right">{qty(i.damaged)}</td><td className={`text-right font-semibold ${varCls(i.variance)}`}>{varTxt(i.variance)}</td>
                  </>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-[11px] text-slate-400">Stock is deducted when a bill is made, so returned goods are already counted in the agency stock. Difference = (returned + damaged) − what should have come back.</p>
      </div>

      <div className="card p-4 space-y-3">
        <h2 className="font-bold text-slate-900">Cash & cheque balance</h2>
        <div className="grid grid-cols-2 gap-2 text-sm">
          <div className="rounded-xl bg-slate-50 p-3"><div className="text-xs text-slate-500">Sales ({r.sales.bills} bills)</div><div className="font-bold text-slate-900">Rs. {fmt(r.sales.total)}</div>
            <div className="text-xs text-slate-500 mt-1">Cash {fmt(r.sales.cash)} · Cheque {fmt(r.sales.cheque)} · Credit {fmt(r.sales.credit)}</div></div>
          <div className="rounded-xl bg-slate-50 p-3"><div className="text-xs text-slate-500">Receipts ({r.collections.receipts})</div><div className="font-bold text-slate-900">Rs. {fmt(r.collections.cash + r.collections.cheque + r.collections.bank)}</div>
            <div className="text-xs text-slate-500 mt-1">Cash {fmt(r.collections.cash)} · Cheque {fmt(r.collections.cheque)} · Bank {fmt(r.collections.bank)}</div></div>
        </div>
        <div className="grid grid-cols-3 gap-2 text-center text-sm">
          <div className="text-left text-xs text-slate-500 self-end">&nbsp;</div><div className="text-xs text-slate-500">Expected</div><div className="text-xs text-slate-500">{open ? 'Counted (enter)' : 'Counted'} / diff</div>
          <div className="text-left font-semibold">Cash</div><div className="font-bold">{fmt(r.expected.cash)}</div>
          <div>{open ? <input type="number" min="0" step="any" inputMode="decimal" className={inputCls + ' text-right'} value={cash} onChange={e => setCash(e.target.value)} /> : <div><b>{fmt(r.counted.cash)}</b> <span className={`font-semibold ${varCls(r.variance.cash)}`}>{varTxt(r.variance.cash, true)}</span></div>}</div>
          <div className="text-left font-semibold">Cheques</div><div className="font-bold">{fmt(r.expected.cheque)}</div>
          <div>{open ? <input type="number" min="0" step="any" inputMode="decimal" className={inputCls + ' text-right'} value={cheque} onChange={e => setCheque(e.target.value)} /> : <div><b>{fmt(r.counted.cheque)}</b> <span className={`font-semibold ${varCls(r.variance.cheque)}`}>{varTxt(r.variance.cheque, true)}</span></div>}</div>
        </div>
        {open && (
          <div className="grid grid-cols-2 gap-2">
            <div><label className={labelCls}>Number of cheques</label><input type="number" min="0" inputMode="numeric" className={inputCls} value={chqCount} onChange={e => setChqCount(e.target.value)} /></div>
            <div><label className={labelCls}>Unloading notes</label><input className={inputCls} value={uNotes} onChange={e => setUNotes(e.target.value)} /></div>
          </div>
        )}
        {!open && L.unload_notes && <div className="text-sm text-slate-500">{L.unload_notes}</div>}
        <div className="flex gap-2">
          <button onClick={printReport} className="h-12 px-4 rounded-xl border border-slate-300 text-slate-800 font-semibold flex items-center gap-2"><Printer size={16} /> Print balance</button>
          {open && <button disabled={busy} onClick={unload} className="flex-1 h-12 rounded-xl bg-emerald-600 text-white font-bold disabled:opacity-60">Complete unloading</button>}
        </div>
      </div>

      {!open && L.status === 'UNLOADED' && <LoadRecoveries loadId={L.id} items={r.items} varianceCash={r.variance.cash} varianceCheque={r.variance.cheque} driver={L.driver_name} helper={L.helper_name} canEdit={isAdmin} />}

      {edit && (
        <div className="fixed inset-0 bg-black/40 flex items-end md:items-center justify-center md:p-4 z-50">
          <div className="bg-white rounded-t-2xl md:rounded-xl w-full max-w-lg max-h-[92vh] overflow-y-auto">
            <div className="flex justify-between items-center p-4 border-b sticky top-0 bg-white"><h2 className="font-bold">Edit loading</h2><button onClick={() => setEdit(null)}><X size={20} /></button></div>
            <div className="p-4 space-y-2">
              {edit.map((l, i) => (
                <div key={i} className="flex gap-2">
                  <select className={inputCls} value={l.product_id} onChange={e => setEdit(edit.map((x, k) => k === i ? { ...x, product_id: e.target.value } : x))}>
                    <option value="">-- Product --</option>{products.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                  <input type="number" min="0" step="any" inputMode="decimal" className={inputCls + ' max-w-[100px]'} value={l.quantity} onChange={e => setEdit(edit.map((x, k) => k === i ? { ...x, quantity: e.target.value } : x))} />
                  <button type="button" onClick={() => setEdit(edit.filter((_, k) => k !== i))} className="h-11 w-11 shrink-0 rounded-lg border border-slate-300 text-slate-500 flex items-center justify-center" aria-label="Remove"><Trash2 size={16} /></button>
                </div>
              ))}
              <button type="button" onClick={() => setEdit([...edit, { product_id: '', quantity: '' }])} className="text-sm font-semibold text-sky-700 flex items-center gap-1"><Plus size={14} /> Add product</button>
              <button disabled={busy} onClick={saveEdit} className="w-full h-12 rounded-xl bg-sky-600 text-white font-bold disabled:opacity-60">Save</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default VehicleLoadDetail;
