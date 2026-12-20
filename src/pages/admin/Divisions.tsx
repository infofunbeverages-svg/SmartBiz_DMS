import React, { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { useAuthStore } from '../../lib/auth';

/** Divisions (Sales Admin Division, Central Control Unit, ...). Edit rights are given per division. */
const Divisions: React.FC = () => {
  const { user } = useAuthStore();
  const [divs, setDivs] = useState<any[]>([]);
  const [users, setUsers] = useState<any[]>([]);
  const [name, setName] = useState('');
  const [err, setErr] = useState('');

  const load = async () => {
    const [d, u] = await Promise.all([
      supabase.from('divisions').select('id, name, can_edit, company_id').order('name'),
      supabase.from('profiles').select('id, full_name, role, division_id').neq('role', 'SALES_REP').order('full_name'),
    ]);
    if (d.error || u.error) return setErr((d.error || u.error)!.message);
    setErr(''); setDivs(d.data || []); setUsers(u.data || []);
  };
  useEffect(() => { load(); }, []);

  const run = async (q: PromiseLike<{ error: any }>) => { const { error } = await q; if (error) setErr(error.message); else await load(); };
  const box = 'border rounded p-1';
  const co = user?.companyId || null;

  return (
    <div className="p-4 space-y-4">
      <h1 className="text-2xl font-bold">Divisions</h1>
      <p className="text-sm text-slate-600">People in a division can see the company sales details and download or print reports. Tick "Can edit" only for divisions that must change data.</p>
      {err && <p className="text-red-600 text-sm">{err}</p>}
      <div className="flex gap-2">
        <input className={`${box} w-64`} placeholder="New division name" value={name} onChange={e => setName(e.target.value)} />
        <button className="px-4 py-1 rounded bg-slate-900 text-white" onClick={() => { run(supabase.rpc('save_division', { p_id: null, p_name: name, p_can_edit: false, p_company: co })); setName(''); }}>Add division</button>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {divs.map(d => (
          <div key={d.id} className="bg-white border rounded-xl p-3 space-y-1">
            <p className="font-semibold">{d.name}</p>
            <label className="text-sm flex items-center gap-2">
              <input type="checkbox" checked={d.can_edit} onChange={e => run(supabase.rpc('save_division', { p_id: d.id, p_name: d.name, p_can_edit: e.target.checked, p_company: d.company_id }))} /> Can edit
            </label>
            <p className="text-xs text-slate-500">{users.filter(u => u.division_id === d.id).length} member(s)</p>
          </div>
        ))}
      </div>
      <h2 className="font-semibold">Members</h2>
      <div className="overflow-x-auto bg-white border rounded">
        <table className="text-sm w-full whitespace-nowrap">
          <thead><tr>{['User', 'Role', 'Division'].map(h => <th key={h} className="p-2 text-left">{h}</th>)}</tr></thead>
          <tbody>{users.map(u => (
            <tr key={u.id} className="border-t">
              <td className="p-2">{u.full_name}</td><td className="p-2">{u.role}</td>
              <td className="p-2">
                <select className={box} value={u.division_id || ''} onChange={e => run(supabase.rpc('assign_division', { p_user: u.id, p_division: e.target.value || null }))}>
                  <option value="">None</option>{divs.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
                </select>
              </td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </div>
  );
};

export default Divisions;
