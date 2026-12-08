import { useEffect } from 'react';
import { supabase } from '../lib/supabase';
import { useAuthStore } from '../lib/auth';

const beep = () => {
  try {
    const Ctx = (window as any).AudioContext || (window as any).webkitAudioContext;
    const ctx = new Ctx();
    [0, 0.25, 0.5].forEach(t => {
      const o = ctx.createOscillator(); const g = ctx.createGain();
      o.type = 'sine'; o.frequency.value = 880; o.connect(g); g.connect(ctx.destination);
      g.gain.setValueAtTime(0.0001, ctx.currentTime + t);
      g.gain.exponentialRampToValueAtTime(0.4, ctx.currentTime + t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + t + 0.2);
      o.start(ctx.currentTime + t); o.stop(ctx.currentTime + t + 0.22);
    });
  } catch { /* sound blocked until the user touches the page */ }
};

/** Sales reps only: while the app is open, alert (sound + notification) when a shop reminder becomes due. */
const ReminderWatcher = () => {
  const { user } = useAuthStore();
  const isRep = user?.role === 'SALES_REP';

  useEffect(() => {
    if (!isRep || !user) return;
    const KEY = 'smartbiz_notified_reminders';
    const seen = new Set<string>(JSON.parse(sessionStorage.getItem(KEY) || '[]'));

    const check = async () => {
      const { data } = await supabase.from('shop_reminders')
        .select('id, reason, note, remind_at, shops(name)')
        .eq('sales_rep_id', user.id).eq('status', 'PENDING').lte('remind_at', new Date().toISOString());
      const fresh = ((data as any[]) || []).filter(r => !seen.has(r.id));
      if (!fresh.length) return;
      fresh.forEach(r => seen.add(r.id));
      sessionStorage.setItem(KEY, JSON.stringify([...seen]));
      if (localStorage.getItem('sfa_pref_sound') !== '0') beep();
      if (localStorage.getItem('sfa_pref_browser') !== '0' && 'Notification' in window && Notification.permission === 'granted') {
        fresh.slice(0, 3).forEach(r => new Notification(`Reminder: ${r.shops?.name || 'Shop'}`, { body: r.reason || r.note || 'Visit due', tag: r.id }));
      }
    };
    check();
    const t = setInterval(check, 60_000);
    return () => clearInterval(t);
  }, [isRep, user]);

  return null;
};

export default ReminderWatcher;
