import { useEffect, useState } from 'react';
import { supabase } from './supabase';

export type LookupKey =
  | 'LOST_CALL_REASON' | 'COMPLAINT_TYPE' | 'COMPLAINT_REASON' | 'RECOMMENDED_ACTION' | 'EXPENSE_CATEGORY' | 'LEAVE_TYPE' | 'REMINDER_REASON' | 'TOWN';

/** Active labels of an editable master list (company entries add to the global defaults). */
export const useLookups = (key: LookupKey) => {
  const [items, setItems] = useState<string[]>([]);
  useEffect(() => {
    let alive = true;
    supabase.from('sfa_lookups').select('label, sort_order').eq('list_key', key).eq('active', true)
      .order('sort_order').order('label').then(({ data }) => {
        if (!alive) return;
        const seen = new Set<string>();
        setItems(((data as any[]) || []).map(r => r.label as string).filter(l => { const k = l.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; }));
      });
    return () => { alive = false; };
  }, [key]);
  return items;
};
