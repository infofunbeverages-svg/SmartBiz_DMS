import React, { useCallback, useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { fmt, qty } from '../../lib/printHtml';

interface Line { key: string; kind: 'GOODS' | 'CASH' | 'CHEQUE'; product_id: string | null; label: string; qty: number | null; amount: number | null }
const ROLES: [string, string][] = [['DRIVER', 'Driver'], ['HELPER', 'Helper'], ['REP', 'Rep'], ['OTHER', 'Other person'], ['COMPANY', 'Company (nobody pays)']];

/** After unloading: what is missing and who must pay. HRM can later deduct it from the salary. */
const LoadRecoveries: React.FC<{ loadId: string; items: any[]; varianceCash: number | null; varianceCheque: number | null; driver: string | null; helper: string | null; canEdit: boolean }> = (p) => {
  const [saved, setSaved] = useState<any[]>([]);
  const [form, setForm] = useState<Record<string, { role: string; name: string; decision: string; note: string }>>({});
  const [msg, setMsg] = useState('');

  const load = useCallback(async () => {
    const { data } = await supabase.from('load_recoveries').select('*').eq('load_id', p.loadId);
    setSaved(data || []);
  }, [p.loadId]);
  useEffect(() => { load(); }, [load]);

  const lines: Line[] = [
    ...p.items.filter(i => i.variance < -0.0001).map(i => ({ key: 'G' + i.product_id, kind: 'GOODS' as const, product_id: i.product_id, label: i.name || 'Product', qty: -i.variance, amount: null })),
    ...(p.varianceCash != null && p.varianceCash < -0.005 ? [{ key: 'CASH', kind: 'CASH' as const, product_id: null, label: 'Cash short', qty: null, amount: -p.varianceCash }] : []),
    ...(p.varianceCheque != null && p.varianceCheque < -0.005 ? [{ key: 'CHEQUE', kind: 'CHEQUE' as const, product_id: null, label: 'Cheques short', qty: null, amount: -p.varianceCheque }] : []),
  ];
  if (!lines.length) return null;

  const get = (l: Line) => form[l.key] || { role: 'DRIVER', name: p.driver || '', decision: 'RECOVER', note: '' };
  const set = (l: Line, patch: Partial<{ role: string; name: string; decision: string; note: string }>) => setForm({ ...form, [l.key]: { ...get(l), ...patch } });
  const roleName = (role: string) => role === 'DRIVER' ? p.driver || '' : role === 'HELPER' ? p.helper || '' : '';
  const save = async (l: Line) => {
    const f = get(l);
    const { error } = await supabase.rpc('save_load_recovery', { p_load: p.loadId, p_kind: l.kind, p_product: l.product_id, p_qty: l.qty, p_amount: l.amount, p_role: f.role, p_name: f.name, p_decision: f.decision, p_note: f.note });
    if (error) setMsg(error.message); else { setMsg(''); await load(); }
  };
  const done = (l: Line) => saved.find(s => s.kind === l.kind && (s.product_id || null) === l.product_id);
  const box = 'border rounded p-1 text-sm';

  return (
    <div className="card p-4 space-y-3">
      <h2 className="font-bold text-slate-900">Shortages: who pays?</h2>
      {msg && <p className="text-sm text-red-600">{msg}</p>}
      {lines.map(l => {
        const s = done(l); const f = get(l);
        return (
          <div key={l.key} className="border rounded-xl p-3 space-y-2 text-sm">
            <p className="font-semibold">{l.label}: {l.qty != null ? qty(l.qty) : `Rs. ${fmt(l.amount || 0)}`}</p>
            {s && <p className="text-emerald-700">Saved: {s.decision === 'RECOVER' ? `recover Rs. ${fmt(s.amount)} from ${s.responsible_name || s.responsible_role}` : 'written off'}{s.decision === 'RECOVER' ? ` · salary deduction ${s.deduction_status.toLowerCase()}` : ''}</p>}
            {p.canEdit && (
              <div className="flex flex-wrap gap-2 items-center">
                <select className={box} value={f.decision} onChange={e => set(l, { decision: e.target.value })}><option value="RECOVER">Recover</option><option value="WRITE_OFF">Write off</option></select>
                {f.decision === 'RECOVER' && <>
                  <select className={box} value={f.role} onChange={e => set(l, { role: e.target.value, name: roleName(e.target.value) })}>{ROLES.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
                  <input className={`${box} w-40`} placeholder="Name" value={f.name} onChange={e => set(l, { name: e.target.value })} />
                </>}
                <input className={`${box} flex-1 min-w-32`} placeholder="Note" value={f.note} onChange={e => set(l, { note: e.target.value })} />
                <button className="px-3 py-1 rounded bg-slate-900 text-white" onClick={() => save(l)}>Save</button>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};

export default LoadRecoveries;
