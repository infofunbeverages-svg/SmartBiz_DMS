import React from 'react';
import { Moon, Sun } from 'lucide-react';
import { useTheme } from '../lib/theme';
import { useI18n } from '../lib/i18n';

/** Header button: switches between light and dark. */
const ThemeToggle: React.FC = () => {
  const { dark, toggle } = useTheme();
  const { t } = useI18n();
  return (
    <button onClick={toggle} aria-label={dark ? t('Light mode') : t('Dark mode')} title={dark ? t('Light mode') : t('Dark mode')}
      className="p-1.5 rounded-full text-gray-500 hover:text-gray-700 focus:outline-none">
      {dark ? <Sun size={20} /> : <Moon size={20} />}
    </button>
  );
};

export default ThemeToggle;
