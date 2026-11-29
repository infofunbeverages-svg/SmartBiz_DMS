import React, { useEffect, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '../../../components/ui/Card';
import { supabase } from '../../../lib/supabase';

const THRESHOLD = 15;

const StockLevels: React.FC<{ products?: any[] }> = () => {
  const [rows, setRows] = useState<any[]>([]);

  useEffect(() => {
    (async () => {
      const { data } = await supabase
        .from('agency_stock').select('qty_on_hand, products(name)')
        .lte('qty_on_hand', THRESHOLD).order('qty_on_hand').limit(10);
      setRows(data || []);
    })();
  }, []);

  return (
    <Card>
      <CardHeader><CardTitle>Low Stock Alert</CardTitle></CardHeader>
      <CardContent>
        {rows.length === 0 ? <p className="text-sm text-gray-500">No low-stock items.</p> : (
          <div className="space-y-3">
            {rows.map((r, i) => (
              <div key={i} className="flex items-center p-3 bg-gray-50 rounded-lg">
                <AlertTriangle className={`h-5 w-5 ${r.qty_on_hand <= 0 ? 'text-red-500' : 'text-amber-500'}`} />
                <p className="ml-3 flex-1 text-sm font-medium text-gray-900 truncate">{r.products?.name || 'Product'}</p>
                <span className="text-sm text-gray-600">{r.qty_on_hand} left</span>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
};

export default StockLevels;
