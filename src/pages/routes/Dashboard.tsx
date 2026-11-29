import React, { useEffect, useState } from 'react';
import { Map as MapIcon } from 'lucide-react';
import { supabase } from '../../lib/supabase';

const RoutesDashboard: React.FC = () => {
  const [routes, setRoutes] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const { data, error } = await supabase.from('routes').select('*');
      if (error) setErr(error.message); else setRoutes(data || []);
      setLoading(false);
    })();
  }, []);

  return (
    <div className="p-4 md:p-6 space-y-4">
      <h1 className="text-2xl font-bold text-gray-900">Routes ({routes.length})</h1>
      {err && <p className="text-red-600 text-sm">{err}</p>}
      {loading ? <p className="text-gray-500">Loading...</p> : routes.length === 0 ? (
        <p className="text-gray-500">No routes yet. Plan routes in Route Plans.</p>
      ) : routes.map(r => (
        <div key={r.id} className="bg-white border rounded-lg p-3 flex items-center gap-3">
          <MapIcon className="h-5 w-5 text-gray-400" />
          <div>
            <p className="font-medium">{r.name || r.route_name || r.id}</p>
            {r.day_of_week && <p className="text-xs text-gray-500">{r.day_of_week}</p>}
          </div>
        </div>
      ))}
    </div>
  );
};

export default RoutesDashboard;
