import React from 'react';
import { Construction } from 'lucide-react';
import { useI18n } from '../../lib/i18n';

interface Props { title: string; text?: string; }

/** Honest placeholder for modules that have no real data / backend yet (instead of fake numbers). */
const EmptyState: React.FC<Props> = ({ title, text }) => {
  const { t } = useI18n();
  return (
    <div className="p-6">
      <h1 className="text-2xl font-bold text-gray-900">{t(title)}</h1>
      <div className="mt-6 bg-white rounded-xl border border-dashed border-gray-300 p-10 text-center">
        <Construction className="h-10 w-10 text-gray-300 mx-auto" />
        <p className="mt-3 text-gray-600 font-medium">{t('Not available yet')}</p>
        <p className="mt-1 text-sm text-gray-400">{text ? t(text) : t('This module will be connected to real data in an upcoming step.')}</p>
      </div>
    </div>
  );
};

export default EmptyState;
