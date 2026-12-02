import React from 'react';
import { Globe } from 'lucide-react';
import { LANGS, useI18n } from '../lib/i18n';

/** EN | සිං | த  — switches the whole app instantly and remembers the choice. */
const LanguageSwitcher: React.FC<{ className?: string; dark?: boolean }> = ({ className = '', dark }) => {
  const { lang, setLang } = useI18n();
  return (
    <div className={`inline-flex items-center gap-1 ${className}`} role="group" aria-label="Language">
      <Globe size={16} className={dark ? 'text-white/70' : 'text-gray-400'} />
      {LANGS.map(l => (
        <button key={l.code} type="button" title={l.name} onClick={() => setLang(l.code)}
          className={`h-8 min-w-[2.25rem] px-2 rounded-lg text-xs font-semibold border transition ${
            lang === l.code
              ? (dark ? 'bg-white text-slate-900 border-white' : 'bg-slate-900 text-white border-slate-900')
              : (dark ? 'border-white/30 text-white/80' : 'border-slate-200 text-slate-600 bg-white')}`}>
          {l.short}
        </button>
      ))}
    </div>
  );
};

export default LanguageSwitcher;
