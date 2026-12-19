import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Printer, CheckSquare, Square, Truck, AlertCircle, CheckCircle2, ReceiptText } from 'lucide-react';
import { loadBillTemplate, renderBills, BillData } from '../../lib/billTemplate';
import { supabase } from '../../lib/supabase';
import { useAuthStore } from '../../lib/auth';
import { useI18n } from '../../lib/i18n';

interface Agency { id: string; name: string; delivery_roles?: string[] }
interface Row {
  id: string; booking_number: string; booking_date: string; total_amount: number; shop_id: string | null;
  sales_rep_id: string | null; printed_at: string | null; print_count: number; agency_id: string;
}

type BLine = { pid: string; name: string; qty: number; max: number; price: number; discount: number; free: boolean };
type BEntry = { id: string; number: string; shopId: string; shopName: string; repId: string | null; method: 'CASH' | 'CREDIT' | 'CHEQUE'; lines: BLine[] };
const METHODS: BEntry['method'][] = ['CASH', 'CREDIT', 'CHEQUE'];

const money = (n: number) => `Rs. ${Number(n || 0).toLocaleString(undefined, { maximumFractionDigits: 2 })}`;

/** Owner / Clerk: tick many booked orders -> print all delivery bills in one go -> deliver & make the actual bill. */
const Deliveries: React.FC = () => {
  const { t } = useI18n();
  const { user } = useAuthStore();
  const navigate = useNavigate();
  const [agencies, setAgencies] = useState<Agency[]>([]);
  const [agencyId, setAgencyId] = useState(user?.agencyId || '');
  const [rows, setRows] = useState<Row[]>([]);
  const [shops, setShops] = useState<Record<string, any>>({});
  const [reps, setReps] = useState<Record<string, string>>({});
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState<'ALL' | 'NOT_PRINTED' | 'PRINTED'>('ALL');
  const [repFilter, setRepFilter] = useState('');
  const [date, setDate] = useState('');
  const [bulk, setBulk] = useState<BEntry[] | null>(null);
  const [vatCfg, setVatCfg] = useState({ on: false, rate: 18 });
  const [summary, setSummary] = useState<{ ok: number; fail: string[]; totals: Record<string, { n: number; sum: number }> } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    supabase.from('agencies').select('id, name, delivery_roles').order('name').then(({ data }) => {
      setAgencies((data as Agency[]) || []);
      if (!agencyId && data?.length) setAgencyId(user?.agencyId || data[0].id);
    });
  }, []); // eslint-disable-line

  const load = useCallback(async () => {
    if (!agencyId) return;
    const { data, error } = await supabase.from('bookings')
      .select('id, booking_number, booking_date, total_amount, shop_id, sales_rep_id, printed_at, print_count, agency_id, approval_status')
      .eq('agency_id', agencyId).is('invoice_id', null).neq('status', 'CANCELLED')
      .match(date ? { booking_date: date } : {})
      .or('stock_status.is.null,stock_status.eq.RESERVED').order('created_at', { ascending: false }).limit(300);
    if (error) return setMsg({ type: 'err', text: error.message });
    const list = (data as Row[]) || [];
    setRows(list); setSel(new Set());
    const shopIds = [...new Set(list.map(r => r.shop_id).filter(Boolean))] as string[];
    const repIds = [...new Set(list.map(r => r.sales_rep_id).filter(Boolean))] as string[];
    const [sh, rp] = await Promise.all([
      shopIds.length ? supabase.from('shops').select('id, name, address, address_line2, area, phone, land_numbers, br_number, owner_name, activation_status').in('id', shopIds) : Promise.resolve({ data: [] as any[] }),
      repIds.length ? supabase.from('profiles').select('id, full_name').in('id', repIds) : Promise.resolve({ data: [] as any[] }),
    ]);
    setShops(Object.fromEntries((sh.data || []).map((s: any) => [s.id, s])));
    setReps(Object.fromEntries((rp.data || []).map((r: any) => [r.id, r.full_name])));
  }, [agencyId, date]);
  useEffect(() => { load(); }, [load]);

  const agency = agencies.find(a => a.id === agencyId);
  const role = user?.role as string | undefined;
  const allowed = !role || role === 'SUPER_ADMIN' || role === 'ADMIN' || role === 'SALES_ADMIN' || (agency?.delivery_roles || ['AGENCY_OWNER', 'AGENCY_CLERK']).includes(role);
  const ROLE_LABELS: [string, string][] = [['AGENCY_OWNER', 'Agency owner'], ['AGENCY_CLERK', 'Clerk'], ['SALES_REP', 'Rep']];
  const setRoles = async (r: string, on: boolean) => {
    const cur = agency?.delivery_roles || ['AGENCY_OWNER', 'AGENCY_CLERK'];
    const next = on ? [...new Set([...cur, r])] : cur.filter(x => x !== r);
    const { data, error } = await supabase.from('agencies').update({ delivery_roles: next }).eq('id', agencyId).select('id');
    if (error || !data?.length) return setMsg({ type: 'err', text: error?.message || 'Not saved: no permission' });
    setAgencies(list => list.map(a => a.id === agencyId ? { ...a, delivery_roles: next } : a));
  };
  const lineNet = (l: BLine) => l.free || !l.max ? 0 : Math.max(l.qty * l.price - l.discount * (l.qty / l.max), 0);
  const entryNet = (e: BEntry) => {
    const taxable = e.lines.reduce((a, l) => a + lineNet(l), 0);
    return taxable + (vatCfg.on ? Math.round(taxable * vatCfg.rate) / 100 : 0);
  };

  const openBulk = async () => {
    const chosen = view.filter(r => sel.has(r.id)).filter(b => { if ((b as any).approval_status === 'PENDING') return false; const x = b.shop_id ? shops[b.shop_id] : null; return !x || !x.activation_status || x.activation_status === 'ACTIVE'; });
    if (!chosen.length) return setMsg({ type: 'err', text: t('Select at least one order') });
    setBusy(true); setMsg(null);
    const [it, ag] = await Promise.all([
      supabase.from('booking_items').select('booking_id, inventory_id, product_name, quantity, unit_price, discount, is_free').in('booking_id', chosen.map(c => c.id)),
      supabase.from('agencies').select('company_id').eq('id', agencyId).single(),
    ]);
    if (it.error) { setBusy(false); return setMsg({ type: 'err', text: it.error.message }); }
    const cid = (ag.data as any)?.company_id;
    if (cid) { const { data: c } = await supabase.from('companies').select('vat_enabled, vat_rate').eq('id', cid).single(); setVatCfg({ on: !!(c as any)?.vat_enabled, rate: Number((c as any)?.vat_rate ?? 18) }); }
    setBulk(chosen.map(b => ({
      id: b.id, number: b.booking_number, shopId: b.shop_id || '', shopName: (b.shop_id && shops[b.shop_id]?.name) || '-', repId: b.sales_rep_id, method: 'CASH' as const,
      lines: (it.data || []).filter((x: any) => x.booking_id === b.id).map((x: any) => ({ pid: x.inventory_id, name: x.product_name, qty: Number(x.quantity), max: Number(x.quantity), price: Number(x.unit_price), discount: Number(x.discount || 0), free: !!x.is_free })),
    })));
    setSummary(null); setBusy(false);
  };

  const runBulk = async () => {
    if (!bulk) return;
    setBusy(true);
    const fail: string[] = []; const totals: Record<string, { n: number; sum: number }> = {}; let ok = 0;
    for (const e of bulk) {
      const items = e.lines.filter(l => l.qty > 0);
      if (!items.length || !e.shopId) { fail.push(`${e.number}: nothing to bill`); continue; }
      const { data, error } = await supabase.rpc('create_invoice', {
        p_agency_id: agencyId, p_shop_id: e.shopId, p_booking_id: e.id,
        p_items: items.map(l => ({ product_id: l.pid, quantity: l.qty, price: l.price, discount: Math.round(l.discount * (l.qty / (l.max || 1)) * 100) / 100, is_free: l.free })),
        p_vat_applied: vatCfg.on, p_vat_rate: vatCfg.rate, p_payment_method: e.method, p_discount: 0, p_notes: null,
      });
      if (error) { fail.push(`${e.number}: ${error.message}`); continue; }
      if (data && e.repId) await supabase.rpc('set_invoice_attribution', { p_invoice_id: data, p_rep_id: e.repId });
      ok++; const net = entryNet(e); totals[e.method] = { n: (totals[e.method]?.n || 0) + 1, sum: (totals[e.method]?.sum || 0) + net };
    }
    setSummary({ ok, fail, totals }); setBulk(null); setBusy(false);
    await load();
  };

  const cancelOrder = async (r: Row) => {
    const reason = window.prompt(`Cancel ${r.booking_number}. Reason:`);
    if (!reason || !reason.trim()) return;
    const { error } = await supabase.rpc('cancel_booking_office', { p_id: r.id, p_reason: reason });
    if (error) return setMsg({ type: 'err', text: error.message });
    setMsg({ type: 'ok', text: `${r.booking_number} cancelled` });
    await load();
  };

  const view = useMemo(() => rows.filter(r =>
    (filter === 'ALL' || (filter === 'PRINTED' ? !!r.printed_at : !r.printed_at)) && (!repFilter || r.sales_rep_id === repFilter)), [rows, filter, repFilter]);
  const repList = useMemo(() => [...new Set(rows.map(r => r.sales_rep_id).filter(Boolean))] as string[], [rows]);

  const toggle = (id: string) => setSel(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const allSelected = view.length > 0 && view.every(r => sel.has(r.id));
  const toggleAll = () => setSel(allSelected ? new Set() : new Set(view.map(r => r.id)));
  const selectUnprinted = () => setSel(new Set(view.filter(r => !r.printed_at).map(r => r.id)));

  const printSelected = async () => {
    const chosen = view.filter(r => sel.has(r.id)).filter(b => { if ((b as any).approval_status === 'PENDING') return false; const x = b.shop_id ? shops[b.shop_id] : null; return !x || !x.activation_status || x.activation_status === 'ACTIVE'; });
    if (!chosen.length) return setMsg({ type: 'err', text: t('Select at least one order') });
    setBusy(true); setMsg(null);
    try {
      const { data: items, error } = await supabase.from('booking_items').select('*').in('booking_id', chosen.map(c => c.id));
      if (error) throw error;
      const agencyName = agencies.find(a => a.id === agencyId)?.name || '';
      const tpl = await loadBillTemplate(agencyId);
      const bills: BillData[] = chosen.map(b => {
        const sh = b.shop_id ? shops[b.shop_id] : null;
        const its = (items || []).filter((i: any) => i.booking_id === b.id);
        let sum = 0;
        const lines = its.map((it: any) => {
          const total = it.is_free ? 0 : Math.max(Number(it.quantity) * Number(it.unit_price) - Number(it.discount || 0), 0);
          sum += total;
          return { name: String(it.product_name || 'Item'), qty: Number(it.quantity), price: Number(it.unit_price), total, free: !!it.is_free };
        });
        return {
          kind: 'DELIVERY', number: b.booking_number, date: b.booking_date, agencyName,
          shop: sh || { name: '-' }, repName: b.sales_rep_id ? reps[b.sales_rep_id] : undefined,
          items: lines, net: sum, totalLabel: 'ORDER TOTAL',
          note: 'Quantities may change at delivery; the final bill is issued after delivery.',
        } as BillData;
      });
      const doc = renderBills(bills, tpl.cfg, tpl.logo);
      doc.save(`Delivery-bills-${new Date().toISOString().slice(0, 10)}.pdf`);
      const { error: mErr } = await supabase.rpc('mark_printed', { p_kind: 'booking', p_ids: chosen.map(c => c.id) });
      if (mErr) throw mErr;
      setMsg({ type: 'ok', text: t('{n} delivery bills printed', { n: chosen.length }) });
      await load();
    } catch (e: any) { setMsg({ type: 'err', text: e.message }); }
    setBusy(false);
  };

  const field = 'h-11 rounded-xl border border-slate-200 px-3 bg-white';
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2"><Truck /> {t('Deliveries & Print')}</h1>
        <p className="text-sm text-slate-500">{t('Tick the booked orders, print all delivery bills at once, then bill after delivery.')}</p>
      </div>

      {!allowed && <div className="rounded-xl px-4 py-3 text-sm bg-red-50 text-red-700 border border-red-200">Your role is not allowed to deliver and bill for this agency. Ask the Super Admin.</div>}
      {role === 'SUPER_ADMIN' && agency && (
        <div className="card p-3 text-sm flex flex-wrap gap-4 items-center">
          <span className="font-semibold">Who can deliver and bill ({agency.name}):</span>
          {ROLE_LABELS.map(([r, l]) => (
            <label key={r} className="flex items-center gap-1">
              <input type="checkbox" checked={(agency.delivery_roles || ['AGENCY_OWNER', 'AGENCY_CLERK']).includes(r)} onChange={e => setRoles(r, e.target.checked)} /> {l}
            </label>
          ))}
        </div>
      )}
      {summary && (
        <div className="rounded-xl px-4 py-3 text-sm bg-emerald-50 border border-emerald-200 space-y-1">
          <p className="font-semibold">{summary.ok} actual bill(s) made.</p>
          {Object.entries(summary.totals).map(([m, v]) => <p key={m}>{m}: {v.n} bill(s), {money(v.sum)}</p>)}
          {summary.fail.map(f => <p key={f} className="text-red-700">{f}</p>)}
        </div>
      )}
      {bulk && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-start justify-center overflow-y-auto p-4">
          <div className="bg-white rounded-2xl w-full max-w-3xl p-4 space-y-3">
            <h2 className="text-lg font-bold">Make actual bills</h2>
            <p className="text-sm text-slate-500">Lower the quantity of anything that was not delivered. Pick cash, credit or cheque for each bill.</p>
            {bulk.map((e, bi) => (
              <div key={e.id} className="border rounded-xl p-3 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <b className="flex-1">{e.shopName} <span className="text-xs font-normal text-slate-500">{e.number}</span></b>
                  <select className="border rounded p-1" value={e.method} onChange={ev => setBulk(bulk.map((x, k) => k === bi ? { ...x, method: ev.target.value as BEntry['method'] } : x))}>
                    {METHODS.map(m => <option key={m}>{m}</option>)}
                  </select>
                  <span className="font-semibold">{money(entryNet(e))}</span>
                </div>
                {e.lines.map((l, li) => (
                  <div key={li} className="flex items-center gap-2 text-sm">
                    <span className="flex-1">{l.name}{l.free ? ' (free)' : ''}</span>
                    <input type="number" min={0} max={l.max} className="border rounded p-1 w-20" value={l.qty}
                      onChange={ev => setBulk(bulk.map((x, k) => k === bi ? { ...x, lines: x.lines.map((y, j) => j === li ? { ...y, qty: Math.min(Math.max(Number(ev.target.value) || 0, 0), l.max) } : y) } : x))} />
                    <span className="text-slate-500 w-16 text-right">of {l.max}</span>
                  </div>
                ))}
              </div>
            ))}
            <div className="flex justify-end gap-2">
              <button className="px-4 py-2 rounded-xl border" disabled={busy} onClick={() => setBulk(null)}>Back</button>
              <button className="px-4 py-2 rounded-xl bg-emerald-600 text-white font-semibold disabled:opacity-50" disabled={busy} onClick={runBulk}>{busy ? 'Please wait…' : `Make ${bulk.length} bill(s)`}</button>
            </div>
          </div>
        </div>
      )}
      {msg && (
        <div className={`flex items-start gap-2 rounded-xl px-4 py-3 text-sm ${msg.type === 'ok' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-red-50 text-red-700 border border-red-200'}`}>
          {msg.type === 'ok' ? <CheckCircle2 size={18} /> : <AlertCircle size={18} />} {msg.text}
        </div>
      )}

      <div className="card p-4 space-y-3">
        <div className="grid sm:grid-cols-4 gap-2">
          {!user?.agencyId && (
            <select value={agencyId} onChange={e => setAgencyId(e.target.value)} className={field}>
              {agencies.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          )}
          <input type="date" value={date} onChange={e => setDate(e.target.value)} className={field} title="Order date" />
          <select value={repFilter} onChange={e => setRepFilter(e.target.value)} className={field}>
            <option value="">{t('All reps')}</option>
            {repList.map(id => <option key={id} value={id}>{reps[id] || id}</option>)}
          </select>
          <select value={filter} onChange={e => setFilter(e.target.value as any)} className={field}>
            <option value="ALL">{t('All orders')}</option>
            <option value="NOT_PRINTED">{t('Not printed')}</option>
            <option value="PRINTED">{t('Printed')}</option>
          </select>
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={toggleAll} className="h-10 px-3 rounded-xl border border-slate-300 text-sm font-semibold flex items-center gap-2">
            {allSelected ? <CheckSquare size={16} /> : <Square size={16} />} {t('Select all')}
          </button>
          <button onClick={selectUnprinted} className="h-10 px-3 rounded-xl border border-slate-300 text-sm font-semibold">{t('Select not printed')}</button>
          <button disabled={busy || sel.size === 0 || !allowed} onClick={openBulk} className="h-10 px-4 rounded-xl bg-emerald-600 text-white text-sm font-semibold disabled:opacity-50 ml-auto">Make actual bills ({sel.size})</button>
          <button disabled={busy || sel.size === 0} onClick={printSelected} className="h-10 px-4 rounded-xl bg-slate-900 text-white text-sm font-semibold flex items-center gap-2 disabled:opacity-50">
            <Printer size={16} /> {busy ? t('Please wait…') : t('Print selected ({n})', { n: sel.size })}
          </button>
        </div>
      </div>

      <div className="space-y-2">
        {view.length === 0 && <div className="card p-8 text-center text-slate-500">{t('No open orders.')}</div>}
        {view.map(r => {
          const printed = !!r.printed_at;
          const sh = r.shop_id ? shops[r.shop_id] : null;
          const awaiting = (r as any).approval_status === 'PENDING';
          const locked = awaiting || (!!sh && !!sh.activation_status && sh.activation_status !== 'ACTIVE');
          return (
            <div key={r.id} className={`rounded-2xl border p-3 flex items-center gap-3 ${locked ? 'opacity-70 ' : ''}${printed ? 'bg-sky-50 border-sky-200' : 'bg-amber-50 border-amber-200'}`}>
              <button disabled={locked} onClick={() => toggle(r.id)} className="text-slate-700 disabled:opacity-40">{sel.has(r.id) ? <CheckSquare size={22} /> : <Square size={22} />}</button>
              <div className="flex-1 min-w-0">
                <div className="font-bold text-slate-900 truncate">{sh?.name || '-'} <span className="text-xs font-normal text-slate-500">· {r.booking_number}</span></div>
                <div className="text-xs text-slate-500">{r.booking_date} · {r.sales_rep_id ? reps[r.sales_rep_id] || '' : ''} · {money(r.total_amount)}</div>
                <span className={`inline-block mt-1 text-xs font-semibold px-2 py-0.5 rounded-full ${printed ? 'bg-sky-100 text-sky-800' : 'bg-amber-100 text-amber-800'}`}>
                  {printed ? t('Printed ×{n}', { n: r.print_count }) : t('Not printed')}
                </span>
                {locked && <span className="inline-block mt-1 ml-1 text-xs font-semibold px-2 py-0.5 rounded-full bg-red-100 text-red-700">{awaiting ? t('Special order: waiting approval') : t('Shop not activated yet')}</span>}
              </div>
              <button disabled={!allowed} onClick={() => cancelOrder(r)} className="h-10 px-3 rounded-xl border border-red-300 text-red-700 text-sm font-semibold shrink-0 disabled:opacity-40">Cancel</button>
              <button disabled={locked || !allowed} onClick={() => navigate(`/billing?booking=${r.id}&agency=${r.agency_id}`)} className="h-10 px-3 rounded-xl bg-emerald-600 text-white text-sm font-semibold flex items-center gap-1 shrink-0 disabled:opacity-40">
                <ReceiptText size={16} /> {t('Deliver & bill')}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default Deliveries;
