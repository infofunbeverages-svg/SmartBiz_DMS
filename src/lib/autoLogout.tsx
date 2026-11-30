import { useEffect } from 'react';
import { useAuthStore } from './auth';

/** Minutes of no activity before office users are logged out automatically. Change here. */
export const IDLE_MINUTES = 15;
/** A closed browser is detected when no tab has updated the heartbeat for this long. */
const HEARTBEAT_STALE_MS = 90_000;
const HEARTBEAT_KEY = 'smartbiz_heartbeat';

/** Field staff stay logged in all day (shop to shop); everyone else is auto-logged-out. */
const EXEMPT_ROLES = ['SALES_REP', 'CASH_COLLECTOR'];
export const isAutoLogoutRole = (role?: string | null) => !!role && !EXEMPT_ROLES.includes(role);

/** True when the browser was closed (no tab alive) since the last visit. */
export const wasBrowserClosed = (): boolean => {
  try {
    const last = Number(localStorage.getItem(HEARTBEAT_KEY) || 0);
    return !last || Date.now() - last > HEARTBEAT_STALE_MS;
  } catch { return false; }
};

/** Mounted once inside the logged-in area. Logs out idle office users. */
export const AutoLogout = () => {
  const { user, logout } = useAuthStore();
  const active = isAutoLogoutRole(user?.role);

  useEffect(() => {
    if (!user) return;
    const beat = () => { try { localStorage.setItem(HEARTBEAT_KEY, String(Date.now())); } catch { /* ignore */ } };
    beat();
    const hb = setInterval(beat, 10_000);
    return () => clearInterval(hb);
  }, [user]);

  useEffect(() => {
    if (!active) return;
    let last = Date.now();
    const touch = () => { last = Date.now(); };
    const events = ['mousemove', 'mousedown', 'keydown', 'touchstart', 'scroll', 'click'];
    events.forEach(e => window.addEventListener(e, touch, { passive: true }));
    const check = setInterval(async () => {
      if (Date.now() - last > IDLE_MINUTES * 60_000) {
        try { sessionStorage.setItem('logout_reason', 'idle'); } catch { /* ignore */ }
        await logout();
      }
    }, 20_000);
    return () => { events.forEach(e => window.removeEventListener(e, touch)); clearInterval(check); };
  }, [active, logout]);

  return null;
};
