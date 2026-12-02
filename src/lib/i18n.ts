import { create } from 'zustand';
import { si } from '../locales/si';
import { ta } from '../locales/ta';

export type Lang = 'en' | 'si' | 'ta';
export const LANGS: { code: Lang; short: string; name: string }[] = [
  { code: 'en', short: 'EN', name: 'English' },
  { code: 'si', short: 'සිං', name: 'සිංහල' },
  { code: 'ta', short: 'த', name: 'தமிழ்' },
];

const KEY = 'smartbiz_lang';
const dict: Record<Lang, Record<string, string>> = { en: {}, si, ta };

const initial = (): Lang => {
  try { const v = localStorage.getItem(KEY); if (v === 'si' || v === 'ta' || v === 'en') return v; } catch { /* ignore */ }
  return 'en';
};

const apply = (l: Lang) => { try { document.documentElement.lang = l; } catch { /* ignore */ } };

/**
 * Gettext-style: the English text IS the key. Missing translations fall back to English,
 * so any string wrapped in t('...') can be translated later by just adding it to locales/si.ts and ta.ts.
 */
export const translate = (lang: Lang, text: string, vars?: Record<string, string | number>): string => {
  let out = (lang !== 'en' && dict[lang][text]) || text;
  if (vars) Object.entries(vars).forEach(([k, v]) => { out = out.split(`{${k}}`).join(String(v)); });
  return out;
};

interface I18nState { lang: Lang; setLang: (l: Lang) => void }
export const useI18nStore = create<I18nState>((set) => {
  const l = initial(); apply(l);
  return { lang: l, setLang: (lang) => { try { localStorage.setItem(KEY, lang); } catch { /* ignore */ } apply(lang); set({ lang }); } };
});

/** const { t } = useI18n();  t('Place order')  /  t('{n} reminders due', { n: 3 }) */
export const useI18n = () => {
  const lang = useI18nStore(s => s.lang);
  const setLang = useI18nStore(s => s.setLang);
  return { lang, setLang, t: (text: string, vars?: Record<string, string | number>) => translate(lang, text, vars) };
};
