import React, { useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import { supabase } from '../../lib/supabase';

const UsersDashboard: React.FC = () => {
  const [users, setUsers] = useState<any[]>([]);
  const [agencies, setAgencies] = useState<Record<string, string>>({});
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      const [{ data: u }, { data: a }] = await Promise.all([
        supabase.from('profiles').select('*').order('created_at', { ascending: false }),
        supabase.from('agencies').select('id, name'),
      ]);
      setUsers(u || []);
      setAgencies(Object.fromEntries((a || []).map((x: any) => [x.id, x.name])));
      setLoading(false);
    })();
  }, []);

  const list = users.filter(u => `${u.full_name || ''} ${u.email || ''} ${u.role || ''}`.toLowerCase().includes(q.toLowerCase()));

  return (
    <div className="p-4 md:p-6 space-y-4">
      <h1 className="text-2xl font-bold text-gray-900">Users ({users.length})</h1>
      <div className="relative">
        <Search className="h-4 w-4 text-gray-400 absolute left-3 top-3" />
        <input className="w-full pl-9 p-2 border rounded-lg" placeholder="Search name, email, role" value={q} onChange={e => setQ(e.target.value)} />
      </div>
      {loading ? <p className="text-gray-500">Loading...</p> : list.length === 0 ? <p className="text-gray-500">No users.</p> : (
        <div className="space-y-2">
          {list.map(u => (
            <div key={u.id} className="bg-white border rounded-lg p-3">
              <p className="font-medium">{u.full_name || '-'}</p>
              <p className="text-sm text-gray-500">{u.email}</p>
              <p className="text-xs mt-1"><span className="px-2 py-0.5 rounded-full bg-blue-100 text-blue-700">{u.role}</span>
                {u.agency_id && <span className="ml-2 text-gray-500">{agencies[u.agency_id] || ''}</span>}</p>
            </div>
          ))}
        </div>
      )}
      <p className="text-xs text-gray-400">To add or edit users: System Admin → Agencies (agency team) or User Management.</p>
    </div>
  );
};

export default UsersDashboard;
