import React, { useEffect, useState } from 'react';
import { AlertTriangle, Lock, LogOut } from 'lucide-react';
import { supabase } from '../lib/supabase';

interface Sub { state: 'ACTIVE' | 'GRACE' | 'BLOCKED'; days_left?: number; period_end?: string; message?: string; exempt?: boolean }

/** Shows a warning banner when the subscription is about to expire / in grace, and a full block screen when it is blocked. */
const SubscriptionGate: React.FC<{ onLogout: () => void; children: React.ReactNode }> = ({ onLogout, children }) => {
  const [sub, setSub] = useState<Sub | null>(null);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      const { data, error } = await supabase.rpc('my_subscription');
      if (alive && !error && data) setSub(data as Sub);      // any error → never block by mistake
    };
    load();
    const id = setInterval(load, 10 * 60 * 1000);
    return () => { alive = false; clearInterval(id); };
  }, []);

  if (sub?.state === 'BLOCKED') {
    return (
      <div className="min-h-[60vh] flex items-center justify-center p-6">
        <div className="max-w-md w-full card p-6 text-center space-y-4">
          <div className="mx-auto h-14 w-14 rounded-full bg-red-100 text-red-600 flex items-center justify-center"><Lock size={28} /></div>
          <h2 className="text-xl font-bold text-slate-900">Account blocked</h2>
          <p className="text-slate-600">{sub.message || 'Your subscription has expired. Please contact SmartBiz to renew.'}</p>
          {sub.period_end && <p className="text-xs text-slate-400">Subscription ended on {sub.period_end}</p>}
          <button onClick={onLogout} className="w-full h-12 rounded-xl bg-slate-900 text-white font-semibold flex items-center justify-center gap-2"><LogOut size={18} /> Sign out</button>
        </div>
      </div>
    );
  }

  const warn = sub && !sub.exempt && (sub.state === 'GRACE' || (sub.state === 'ACTIVE' && (sub.days_left ?? 99) <= 7));
  return (
    <>
      {warn && sub && (
        <div className={`mb-4 flex items-start gap-2 rounded-xl px-4 py-3 text-sm border ${sub.state === 'GRACE' ? 'bg-red-50 text-red-700 border-red-200' : 'bg-amber-50 text-amber-800 border-amber-200'}`}>
          <AlertTriangle size={18} className="shrink-0 mt-0.5" />
          <span>
            {sub.state === 'GRACE'
              ? `Your subscription expired on ${sub.period_end}. The account will be blocked soon. Please pay now.`
              : `Your subscription ends in ${sub.days_left} day${sub.days_left === 1 ? '' : 's'} (${sub.period_end}). Please renew to avoid interruption.`}
          </span>
        </div>
      )}
      {children}
    </>
  );
};

export default SubscriptionGate;
