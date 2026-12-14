import { useCallback, useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { supabase } from './supabase';
import { useAuthStore } from './auth';
import { UserRole } from '../types/user';

export interface Approvals { shops: number; special: number; returns: number; routes: number; total: number }
const none: Approvals = { shops: 0, special: 0, returns: 0, routes: 0, total: 0 };

const SPECIAL = [UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.AGENCY_OWNER, UserRole.SALES_MANAGER, UserRole.SALES_ADMIN, UserRole.AREA_SALES_MANAGER, UserRole.REGIONAL_MANAGER];
const RETURNS = [UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.AGENCY_OWNER, UserRole.AGENCY_CLERK, UserRole.SALES_MANAGER, UserRole.AREA_SALES_MANAGER, UserRole.REGIONAL_MANAGER];
const ROUTES = [UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.AGENCY_OWNER, UserRole.SALES_MANAGER, UserRole.AREA_SALES_MANAGER, UserRole.REGIONAL_MANAGER];

const count = async (table: string, col: string): Promise<number> => {
  const { count: c, error } = await supabase.from(table).select('id', { count: 'exact', head: true }).eq(col, 'PENDING');
  return error ? 0 : (c || 0);
};

/** How many things are waiting for THIS user's decision (new shops, special orders, return requests, route requests). */
export const usePendingApprovals = (): Approvals => {
  const { user } = useAuthStore();
  const loc = useLocation();
  const [a, setA] = useState<Approvals>(none);

  const load = useCallback(async () => {
    const role = user?.role;
    if (!role || role === UserRole.SALES_REP) { setA(none); return; }
    const [shops, special, returns, routes] = await Promise.all([
      (role === UserRole.ADMIN || role === UserRole.SUPER_ADMIN) ? Promise.all([count('shops', 'activation_status'), count('shop_change_requests', 'status')]).then(([a, b]) => a + b) : Promise.resolve(0),
      SPECIAL.includes(role) ? count('bookings', 'approval_status') : Promise.resolve(0),
      RETURNS.includes(role) ? count('return_requests', 'status') : Promise.resolve(0),
      ROUTES.includes(role) ? count('route_date_requests', 'status') : Promise.resolve(0),
    ]);
    setA({ shops, special, returns, routes, total: shops + special + returns + routes });
  }, [user?.role]);

  useEffect(() => { load(); }, [load, loc.pathname]);
  useEffect(() => {
    const id = window.setInterval(load, 60000);
    const h = () => load();
    window.addEventListener('focus', h);
    window.addEventListener('sb-approvals-changed', h);
    return () => { window.clearInterval(id); window.removeEventListener('focus', h); window.removeEventListener('sb-approvals-changed', h); };
  }, [load]);
  return a;
};
