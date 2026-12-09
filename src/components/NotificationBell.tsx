import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Bell } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuthStore } from '../lib/auth';
import { useI18n } from '../lib/i18n';
import type { Approvals } from '../lib/approvals';

interface Item { id: string; reason: string | null; note: string | null; remind_at: string; shops?: { name: string } | null }

/** Header bell: shows how many shop reminders are due and previews the first few. */
const NotificationBell: React.FC<{ approvals?: Approvals }> = ({ approvals }) => {
  const { t } = useI18n();
  const { user } = useAuthStore();
  const loc = useLocation();
  const [count, setCount] = useState(0);
  const [items, setItems] = useState<Item[]>([]);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const ap = approvals || { shops: 0, special: 0, returns: 0, routes: 0, total: 0 };
  const badge = count + ap.total;
  const approvalRows: [number, string, string][] = ([
    [ap.shops, t('shops waiting for approval'), '/shop-approvals'],
    [ap.special, t('special orders waiting for approval'), '/special-orders'],
    [ap.returns, t('return requests waiting'), '/return-requests'],
    [ap.routes, t('route requests waiting'), '/sfa/route-request'],
  ] as [number, string, string][]).filter(r => r[0] > 0);

  const load = useCallback(async () => {
    if (!user) return;
    const { data, count: c, error } = await supabase.from('shop_reminders')
      .select('id, reason, note, remind_at, shops(name)', { count: 'exact' })
      .eq('sales_rep_id', user.id).eq('status', 'PENDING').lte('remind_at', new Date().toISOString())
      .order('remind_at').limit(5);
    if (error) return;
    setItems((data as any[]) || []);
    setCount(c ?? (data || []).length);
  }, [user?.id]);

  useEffect(() => { load(); setOpen(false); }, [load, loc.pathname]);
  useEffect(() => {
    const id = window.setInterval(load, 60000);
    const onFocus = () => load();
    window.addEventListener('focus', onFocus);
    return () => { window.clearInterval(id); window.removeEventListener('focus', onFocus); };
  }, [load]);
  useEffect(() => {
    if (!open) return;
    const h = (e: Event) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', h); document.addEventListener('touchstart', h);
    return () => { document.removeEventListener('mousedown', h); document.removeEventListener('touchstart', h); };
  }, [open]);

  return (
    <div className="relative" ref={ref}>
      <button onClick={() => { setOpen(o => !o); if (!open) load(); }} aria-label={t('Reminders')}
        className="relative p-1.5 rounded-full text-gray-500 hover:text-gray-700 focus:outline-none">
        <Bell size={22} />
        {badge > 0 && (
          <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-red-600 text-white text-[10px] font-bold flex items-center justify-center">{badge > 9 ? '9+' : badge}</span>
        )}
      </button>
      {open && (
        <div className="absolute right-0 top-full mt-2 w-72 max-w-[85vw] bg-white rounded-2xl shadow-xl border border-slate-200 z-50 overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-100 font-semibold text-slate-900 text-sm">{t('Notifications')}</div>
          {approvalRows.length > 0 && (
            <ul className="divide-y divide-slate-100 border-b border-slate-100">
              {approvalRows.map(([n, label, to]) => (
                <li key={to}><Link to={to} className="flex items-center gap-3 px-4 py-3 hover:bg-slate-50">
                  <span className="min-w-[26px] h-[26px] px-1.5 rounded-full bg-amber-500 text-white text-xs font-bold flex items-center justify-center">{n}</span>
                  <span className="text-sm font-semibold text-slate-900">{label}</span>
                </Link></li>
              ))}
            </ul>
          )}
          {items.length === 0 && approvalRows.length === 0 ? (
            <div className="px-4 py-6 text-center text-sm text-slate-500">{t('Nothing waiting for you')}</div>
          ) : items.length === 0 ? null : (
            <ul className="divide-y divide-slate-100 max-h-72 overflow-auto">
              {items.map(r => (
                <li key={r.id}>
                  <Link to="/sfa/reminders" className="block px-4 py-2.5 hover:bg-slate-50">
                    <div className="text-sm font-semibold text-slate-900 truncate">{r.shops?.name || t('Shop')}</div>
                    <div className="text-xs text-slate-500 truncate">{[r.reason, r.note].filter(Boolean).join(' · ') || '—'}</div>
                    <div className="text-[11px] text-red-600 mt-0.5">{new Date(r.remind_at).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {items.length > 0 && (
            <Link to="/sfa/reminders" className="block text-center py-3 text-sm font-semibold text-indigo-600 border-t border-slate-100 hover:bg-slate-50">
              {count > items.length ? t('Open all {n} reminders', { n: count }) : t('Open reminders')}
            </Link>
          )}
        </div>
      )}
    </div>
  );
};

export default NotificationBell;
