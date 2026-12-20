import React, { useCallback, useEffect, useState } from 'react';
import * as XLSX from 'xlsx';
import { supabase } from '../../lib/supabase';
import { useAuthStore } from '../../lib/auth';

const COMPANY_ROLES = ['SUPER_ADMIN', 'ADMIN', 'SALES_ADMIN'];
const STATUS_CLS: Record<string, string> = { PENDING: 'bg-amber-100 text-amber-800', APPROVED: 'bg-sky-100 text-sky-800', IN_TRANSIT: 'bg-indigo-100 text-indigo-800', RECEIVED: 'bg-emerald-100 text-emerald-800', REJECTED: 'bg-red-100 text-red-800', CANCELLED: 'bg-slate-100 text-slate-600' };

/** Agency -> Company orders: the agency orders, the company approves, then dispatches from the company warehouse. */
const CompanyOrders: React.FC = () => {
  const { user } = useAuthStore();
  const isCompany = !!user && COMPANY_ROLES.includes(String(user.role));
  const [orders, setOrders] = useState<any[]>([]);
  const [items, setItems] = useState<Record<string, any[]>>({});
  const [agencies, setAgencies] = useState<any[]>([]);
  const [products, setProducts] = useState<any[]>([]);
  const [agencyId, setAgencyId] = useState(user?.agencyId || '');
  const [lines, setLines] = useState<{ product_id: string; qty: string }[]>([{ product_id: '', qty: '' }]);
  const [notes, setNotes] = useState('');
  const [open, setOpen] = useState('');
  const [qtys, setQtys] = useState<Record<string, string>>({});
  const [reason, setReason] = useState('');
  const [recv, setRecv] = useState<Record<string, { ok: boolean; qty: string; reason: string }>>({});
  const [recvNote, setRecvNote] = useState('');
  const isAgency = !!user && ['AGENCY_OWNER', 'AGENCY_CLERK'].includes(String(user.role));
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    const [o, i] = await Promise.all([
      supabase.from('company_orders').select('*').order('created_at', { ascending: false }).limit(200),
      supabase.from('company_order_items').select('*'),
    ]);
    if (o.error) return setMsg({ ok: false, text: o.error.message });
    setOrders(o.data || []);
    const m: Record<string, any[]> = {};
    (i.data || []).forEach((x: any) => { (m[x.order_id] ||= []).push(x); });
    setItems(m);
  }, []);
  useEffect(() => {
    load();
    supabase.from('agencies').select('id, name').order('name').then(({ data }) => { setAgencies(data || []); if (!agencyId && data?.length) setAgencyId(data[0].id); });
    supabase.from('products').select('id, name, code').order('name').limit(2000).then(({ data }) => setProducts(data || []));
  }, []); // eslint-disable-line

  const call = async (q: PromiseLike<{ error: any }>, ok: string) => {
    const { error } = await q;
    if (error) setMsg({ ok: false, text: error.message }); else { setMsg({ ok: true, text: ok }); await load(); }
  };
  const create = async () => {
    const list = lines.filter(l => l.product_id && Number(l.qty) > 0).map(l => ({ product_id: l.product_id, qty: Number(l.qty) }));
    if (!list.length) return setMsg({ ok: false, text: 'Add a product and quantity' });
    await call(supabase.rpc('create_company_order', { p_agency: agencyId, p_items: list, p_notes: notes || null }), 'Order sent to the company');
    setLines([{ product_id: '', qty: '' }]); setNotes('');
  };
  const approve = (o: any) => call(supabase.rpc('decide_company_order', {
    p_id: o.id, p_approve: true, p_reason: null,
    p_items: (items[o.id] || []).map(i => ({ item_id: i.id, qty: Number(qtys[i.id] ?? i.qty_requested) })),
  }), 'Approved');

  const recvOf = (i: any) => recv[i.id] || { ok: true, qty: String(i.qty_dispatched ?? i.qty_approved ?? 0), reason: '' };
  const setR = (i: any, patch: Partial<{ ok: boolean; qty: string; reason: string }>) => setRecv({ ...recv, [i.id]: { ...recvOf(i), ...patch } });
  const accept = async (o: any) => {
    const list = (items[o.id] || []).filter(i => Number(i.qty_dispatched) > 0).map(i => {
      const r = recvOf(i);
      return { item_id: i.id, qty: r.ok ? Number(r.qty) || 0 : 0, reason: r.reason };
    });
    await call(supabase.rpc('receive_company_order', { p_id: o.id, p_items: list, p_note: recvNote || null }), 'Goods accepted. Your stock is updated and the company can see the final invoice');
    setRecvNote('');
  };
  const rowsOf = (o: any) => (items[o.id] || []).map(i => [i.product_name, i.qty_requested, i.qty_approved ?? '', i.qty_dispatched ?? '', i.qty_received ?? '', i.receive_reason || '']);
  const HEAD = ['Product', 'Asked', 'Approved', 'Dispatched', 'Received', 'Reason'];
  const agencyName = (o: any) => agencies.find(a => a.id === o.agency_id)?.name || '';
  const excel = (o: any) => {
    const ws = XLSX.utils.aoa_to_sheet([[`Order ${o.order_no}`], [agencyName(o), new Date(o.created_at).toLocaleDateString()], [], HEAD, ...rowsOf(o)]);
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'Order'); XLSX.writeFile(wb, `${o.order_no}.xlsx`);
  };
  const esc = (v: unknown) => String(v ?? '').replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
  const print = (o: any) => {
    const w = window.open('', '_blank');
    if (!w) return setMsg({ ok: false, text: 'Allow pop-ups to print' });
    w.document.write(`<style>body{font:12px Arial}table{border-collapse:collapse;width:100%}td,th{border:1px solid #000;padding:3px 6px;text-align:left}</style>
      <h2>Order ${esc(o.order_no)}</h2><p>${esc(agencyName(o))} · ${new Date(o.created_at).toLocaleDateString()}${o.notes ? ' · ' + esc(o.notes) : ''}</p>
      <table><tr>${HEAD.map(h => `<th>${h}</th>`).join('')}</tr>${rowsOf(o).map(r => `<tr>${r.map(c => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</table>`);
    w.document.close(); w.focus(); w.print();
  };
  const box = 'border rounded p-1';
  return (
    <div className="p-4 space-y-4">
      <h1 className="text-2xl font-bold">Company orders</h1>
      <p className="text-sm text-slate-600">Agencies order stock from the company. The company approves and dispatches it from the company warehouse; it then appears in the agency stock.</p>
      {msg && <p className={`text-sm ${msg.ok ? 'text-green-700' : 'text-red-600'}`}>{msg.text}</p>}

      <div className="bg-white border rounded-xl p-3 space-y-2">
        <p className="font-semibold">New order</p>
        {(isCompany || !user?.agencyId) && <select className={box} value={agencyId} onChange={e => setAgencyId(e.target.value)}>{agencies.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select>}
        {lines.map((l, i) => (
          <div key={i} className="flex gap-2">
            <select className={`${box} flex-1`} value={l.product_id} onChange={e => setLines(lines.map((x, k) => k === i ? { ...x, product_id: e.target.value } : x))}>
              <option value="">Product</option>{products.map(p => <option key={p.id} value={p.id}>{p.name} {p.code || ''}</option>)}
            </select>
            <input type="number" className={`${box} w-24`} placeholder="Qty" value={l.qty} onChange={e => setLines(lines.map((x, k) => k === i ? { ...x, qty: e.target.value } : x))} />
          </div>
        ))}
        <div className="flex flex-wrap gap-2">
          <button className="px-3 py-1 rounded border text-sm" onClick={() => setLines([...lines, { product_id: '', qty: '' }])}>+ Product</button>
          <input className={`${box} flex-1 min-w-40`} placeholder="Notes (optional)" value={notes} onChange={e => setNotes(e.target.value)} />
          <button className="px-4 py-1 rounded bg-slate-900 text-white" onClick={create}>Send order</button>
        </div>
      </div>

      <div className="space-y-2">
        {orders.map(o => (
          <div key={o.id} className="bg-white border rounded-xl p-3 space-y-2">
            <button className="w-full flex flex-wrap items-center gap-2 text-left" onClick={() => setOpen(open === o.id ? '' : o.id)}>
              <b>{o.order_no}</b>
              <span className="text-sm text-slate-500">{agencies.find(a => a.id === o.agency_id)?.name || ''} · {new Date(o.created_at).toLocaleDateString()}</span>
              <span className={`ml-auto text-xs px-2 py-0.5 rounded-full ${STATUS_CLS[o.status] || ''}`}>{o.status}</span>
            </button>
            {open === o.id && (
              <div className="text-sm space-y-2">
                {o.notes && <p className="text-slate-600">Note: {o.notes}</p>}
                {o.reject_reason && <p className="text-red-700">Rejected: {o.reject_reason}</p>}
                <div className="flex gap-3">
                  <button className="text-emerald-700 underline" onClick={() => excel(o)}>Download Excel</button>
                  <button className="text-slate-700 underline" onClick={() => print(o)}>Print</button>
                </div>
                {o.status === 'IN_TRANSIT' && (isAgency || isCompany) && (
                  <div className="border rounded-xl p-2 space-y-2 bg-indigo-50">
                    <p className="font-semibold">Goods received (GRN). Tick what you received. Lower the quantity or untick if something is missing and give the reason.</p>
                    {(items[o.id] || []).filter(i => Number(i.qty_dispatched) > 0).map(i => {
                      const r = recvOf(i); const less = !r.ok || Number(r.qty) < Number(i.qty_dispatched);
                      return (
                        <div key={i.id} className="flex flex-wrap items-center gap-2">
                          <input type="checkbox" checked={r.ok} onChange={e => setR(i, { ok: e.target.checked })} />
                          <span className="flex-1 min-w-32">{i.product_name}</span>
                          <span className="text-slate-500">sent {i.qty_dispatched}</span>
                          <input type="number" disabled={!r.ok} className={`${box} w-20`} value={r.ok ? r.qty : '0'} onChange={e => setR(i, { qty: e.target.value })} />
                          {less && <input className={`${box} w-48`} placeholder="Reason (required)" value={r.reason} onChange={e => setR(i, { reason: e.target.value })} />}
                        </div>
                      );
                    })}
                    <div className="flex flex-wrap gap-2">
                      <input className={`${box} flex-1 min-w-40`} placeholder="Note (optional)" value={recvNote} onChange={e => setRecvNote(e.target.value)} />
                      <button className="px-4 py-1 rounded bg-emerald-600 text-white" onClick={() => accept(o)}>Accept goods</button>
                    </div>
                  </div>
                )}
                {(items[o.id] || []).map(i => (
                  <div key={i.id} className="flex items-center gap-2">
                    <span className="flex-1">{i.product_name}</span>
                    <span className="text-slate-500">asked {i.qty_requested}</span>
                    {isCompany && o.status === 'PENDING'
                      ? <input type="number" className={`${box} w-20`} value={qtys[i.id] ?? i.qty_requested} onChange={e => setQtys({ ...qtys, [i.id]: e.target.value })} />
                      : <span>{i.qty_approved != null && <>approved {i.qty_approved}</>}{i.qty_received != null && <> · received <b>{i.qty_received}</b>{i.receive_reason ? ` (${i.receive_reason})` : ''}</>}</span>}
                  </div>
                ))}
                {isCompany && o.status === 'PENDING' && (
                  <div className="flex flex-wrap gap-2">
                    <button className="px-3 py-1 rounded bg-emerald-600 text-white" onClick={() => approve(o)}>Approve</button>
                    <input className={`${box} w-48`} placeholder="Reject reason" value={reason} onChange={e => setReason(e.target.value)} />
                    <button className="px-3 py-1 rounded bg-red-600 text-white" onClick={() => call(supabase.rpc('decide_company_order', { p_id: o.id, p_approve: false, p_items: null, p_reason: reason }), 'Rejected')}>Reject</button>
                  </div>
                )}
                {isCompany && o.status === 'APPROVED' && <button className="px-3 py-1 rounded bg-slate-900 text-white" onClick={() => call(supabase.rpc('dispatch_company_order', { p_id: o.id }), 'Dispatched. The agency must accept the goods (GRN) before its stock changes')}>Dispatch from company stock (goods on the way)</button>}
              </div>
            )}
          </div>
        ))}
        {!orders.length && <p className="text-sm text-slate-500">No orders yet.</p>}
      </div>
    </div>
  );
};

export default CompanyOrders;
