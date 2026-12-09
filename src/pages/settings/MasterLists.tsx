import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Eye, EyeOff, AlertCircle } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useAuthStore } from '../../lib/auth';
import { UserRole } from '../../types/user';

const LISTS: [string, string][] = [
  ['LOST_CALL_REASON', 'Lost call reasons'], ['COMPLAINT_TYPE', 'Complaint types'], ['COMPLAINT_REASON', 'Complaint reasons'],
  ['RECOMMENDED_ACTION', 'Recommended actions'], ['EXPENSE_CATEGORY', 'Expense categories'], ['LEAVE_TYPE', 'Leave types'], ['REMINDER_REASON', 'Reminder reasons'], ['TOWN', 'Towns (shop form)'],
];
interface Row { id: string; company_id: string | null; label: string; active: boolean; sort_order: number }

const MasterLists: React.FC = () => {
  const { user } = useAuthStore();
  const isSuper = user?.role === UserRole.SUPER_ADMIN;
  const [key, setKey] = useState(LISTS[0][0]);
  const [rows, setRows] = useState<Row[]>([]);
  const [label, setLabel] = useState('');
  const [err, setErr] = useState('');

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('sfa_lookups').select('*').eq('list_key', key).order('sort_order').order('label');
    if (error) setErr(error.message);
    setRows((data as Row[]) || []);
  }, [key]);
  useEffect(() => { load(); }, [load]);

  const add = async () => {
    setErr('');
    const l = label.trim(); if (!l || !user) return;
    const { error } = await supabase.from('sfa_lookups').insert({ company_id: user.companyId || null, list_key: key, label: l, sort_order: rows.length + 1 });
    if (error) return setErr(error.message.includes('duplicate') ? 'This item already exists' : error.message);
    setLabel(''); load();
  };
  const toggle = async (r: Row) => {
    const { error } = await supabase.from('sfa_lookups').update({ active: !r.active }).eq('id', r.id);
    if (error) return setErr(error.message);
    load();
  };

  return (
    <div className="space-y-5 max-w-2xl">
      <div><h1 className="text-2xl font-bold text-slate-900">Master Lists</h1><p className="text-sm text-slate-500">Reasons, types and categories used in the SFA screens. Changes apply to everyone in your company.</p></div>
      <div className="flex gap-2 overflow-x-auto">
        {LISTS.map(([k, l]) => <button key={k} onClick={() => setKey(k)} className={`h-10 px-4 rounded-xl text-sm font-semibold whitespace-nowrap border ${key === k ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-600 border-slate-200'}`}>{l}</button>)}
      </div>
      {err && <div className="flex items-start gap-2 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3"><AlertCircle size={18} /> {err}</div>}
      <div className="card p-4 flex gap-2">
        <input value={label} onChange={e => setLabel(e.target.value)} onKeyDown={e => e.key === 'Enter' && add()} placeholder="Add new item" className="flex-1 h-11 rounded-xl border border-slate-200 px-3" />
        <button onClick={add} className="h-11 px-4 rounded-xl bg-slate-900 text-white font-semibold flex items-center gap-1"><Plus size={16} /> Add</button>
      </div>
      <div className="card divide-y divide-slate-100">
        {rows.map(r => {
          const editable = r.company_id ? true : isSuper;
          return (
            <div key={r.id} className="flex items-center justify-between px-4 py-3">
              <div className={r.active ? 'text-slate-900' : 'text-slate-400 line-through'}>{r.label}{!r.company_id && <span className="ml-2 text-xs text-slate-400">default</span>}</div>
              <button disabled={!editable} onClick={() => toggle(r)} className="text-slate-500 disabled:opacity-30">{r.active ? <Eye size={18} /> : <EyeOff size={18} />}</button>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default MasterLists;
