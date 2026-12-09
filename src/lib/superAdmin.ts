import { useCallback, useEffect, useState } from 'react';
import { supabase } from './supabase';
import { useAuthStore } from './auth';

export interface SwitchState { loaded: boolean; switched: boolean; companyId?: string; companyName?: string }

/** Super Admin "support view": is the Super Admin currently inside another company? */
export const useSwitchState = (): SwitchState => {
  const { user } = useAuthStore();
  const [s, setS] = useState<SwitchState>({ loaded: false, switched: false });
  const load = useCallback(async () => {
    if (user?.role !== 'SUPER_ADMIN') { setS({ loaded: true, switched: false }); return; }
    const { data, error } = await supabase.rpc('my_switch_state');
    const d: any = data || {};
    setS(error ? { loaded: true, switched: false } : { loaded: true, switched: !!d.switched, companyId: d.company_id, companyName: d.company_name });
  }, [user?.role]);
  useEffect(() => {
    load();
    window.addEventListener('sb-switch-changed', load);
    return () => window.removeEventListener('sb-switch-changed', load);
  }, [load]);
  return s;
};

/** Step into a company (null = back to the home company). Reloads so every screen re-reads the new company. */
export const switchCompany = async (companyId: string | null) => {
  const { error } = await supabase.rpc('switch_company', { p_company: companyId });
  if (error) throw error;
  window.location.assign(companyId ? '/dashboard' : '/admin');
};

export const money = (n: number) => Number(n || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
