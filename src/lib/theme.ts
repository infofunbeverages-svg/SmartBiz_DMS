import { useCallback, useEffect, useState } from 'react';

export type ThemePref = 'light' | 'dark' | 'system';
const KEY = 'sb_theme';
const DARK_BAR = '#0b1220';
let lightBar: string | null = null;

export const getPref = (): ThemePref => {
  try { const v = localStorage.getItem(KEY); return v === 'light' || v === 'dark' ? v : 'system'; } catch { return 'system'; }
};
const systemDark = () => !!window.matchMedia?.('(prefers-color-scheme: dark)').matches;
export const isDarkNow = (p: ThemePref = getPref()) => p === 'dark' || (p === 'system' && systemDark());

export const applyTheme = (p: ThemePref = getPref()) => {
  const dark = isDarkNow(p);
  document.documentElement.classList.toggle('dark', dark);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    if (lightBar === null) lightBar = meta.getAttribute('content') || '';
    meta.setAttribute('content', dark ? DARK_BAR : lightBar);
  }
};

export const setPref = (p: ThemePref) => {
  try { if (p === 'system') localStorage.removeItem(KEY); else localStorage.setItem(KEY, p); } catch { /* ignore */ }
  applyTheme(p);
  window.dispatchEvent(new Event('sb-theme-changed'));
};

export const initTheme = () => {
  applyTheme();
  window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', () => {
    if (getPref() === 'system') { applyTheme(); window.dispatchEvent(new Event('sb-theme-changed')); }
  });
};

export const useTheme = () => {
  const [pref, setP] = useState<ThemePref>(getPref());
  const [dark, setDark] = useState(isDarkNow());
  useEffect(() => {
    const h = () => { setP(getPref()); setDark(isDarkNow()); };
    window.addEventListener('sb-theme-changed', h);
    return () => window.removeEventListener('sb-theme-changed', h);
  }, []);
  const toggle = useCallback(() => setPref(isDarkNow() ? 'light' : 'dark'), []);
  return { pref, dark, setPref, toggle };
};
