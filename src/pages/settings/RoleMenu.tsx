import React, { useCallback, useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';

const ITEMS: [string, string][] = [['/sales-hub', 'Orders & Bills'], ['/shops', 'Shops'], ['/routes', 'Routes'], ['/inventory', 'Inventory'], ['/grn', 'GRN'],
  ['/vehicle-loads', 'Lorry loading'], ['/returns', 'Returns'], ['/complaints', 'Complaints'], ['/collections', 'Collections'], ['/accounts', 'Accounts'],
  ['/expense', 'Expense'], ['/report-centre', 'Report Centre'], ['/hr', 'Human Resources'], ['/users', 'Users'], ['/settings', 'Settings']];
const ROLES = ['ADMIN', 'AGENCY_OWNER', 'AGENCY_CLERK'];

const RoleMenu: React.FC<{ companyId?: string; isSuper: boolean }> = ({ companyId, isSuper }) => {
  const [role, setRole] = useState('AGENCY_OWNER');
  const [hidden, setHidden] = useState<string[]>([]);
  const [err, setErr] = useState('');
  const load = useCallback(async () => {
    if (!companyId) return;
    const { data, error } = await supabase.from('role_menu_hidden').select('path').eq('company_id', companyId).eq('role', role);
    setErr(error?.message || ''); setHidden((data || []).map((r: any) => r.path));
  }, [companyId, role]);
  useEffect(() => { load(); }, [load]);

  const toggle = async (path: string, show: boolean) => {
    const row = { company_id: companyId, role, path };
    const { error } = show ? await supabase.from('role_menu_hidden').delete().match(row) : await supabase.from('role_menu_hidden').upsert(row);
    if (error) setErr(error.message); else load();
  };

  return (
    <div className="space-y-2">
      <select className="border rounded px-2 py-1" value={role} onChange={e => setRole(e.target.value)}>
        {ROLES.filter(r => isSuper || r !== 'ADMIN').map(r => <option key={r} value={r}>{r.replace('_', ' ')}</option>)}
      </select>
      <p className="text-sm text-gray-500">Untick to hide the menu item from this role. This hides the menu only; it is not a security lock.</p>
      <div className="grid grid-cols-2 gap-1 text-sm">
        {ITEMS.map(([p, l]) => <label key={p} className="flex gap-2"><input type="checkbox" checked={!hidden.includes(p)} onChange={e => toggle(p, e.target.checked)} />{l}</label>)}
      </div>
      {err && <p className="text-red-600 text-sm">{err}</p>}
    </div>
  );
};

export default RoleMenu;
