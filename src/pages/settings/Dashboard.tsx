import RoleMenu from './RoleMenu';
import React from 'react';
import CompanyVatSettings from './CompanyVatSettings';
import CompanyProfileSettings from './CompanyProfileSettings';
import { Link } from 'react-router-dom';
import { useAuthStore } from '../../lib/auth';
import { useI18n } from '../../lib/i18n';

const SettingsDashboard: React.FC = () => {
  const { t } = useI18n();
  const { user } = useAuthStore();
  const u = user as any;

  return (
    <div className="p-4 md:p-6 max-w-3xl mx-auto space-y-6">
      <h1 className="text-2xl font-bold text-gray-900">{t('Settings')}</h1>

      <section className="bg-white rounded-xl shadow-sm border p-5">
        <h2 className="font-semibold text-gray-800 mb-3">{t('My Account')}</h2>
        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
          <div><dt className="text-gray-500">{t('Name')}</dt><dd className="font-medium">{u?.full_name || u?.name || '—'}</dd></div>
          <div><dt className="text-gray-500">{t('Email')}</dt><dd className="font-medium">{u?.email || '—'}</dd></div>
          <div><dt className="text-gray-500">{t('Role')}</dt><dd className="font-medium">{u?.role || '—'}</dd></div>
          <div><dt className="text-gray-500">{t('Company ID')}</dt><dd className="font-mono text-xs break-all">{u?.companyId || '—'}</dd></div>
        </dl>
      </section>

      {(u?.role === 'SUPER_ADMIN' || u?.role === 'ADMIN') && <CompanyProfileSettings companyId={u?.companyId} />}
      {(u?.role === 'SUPER_ADMIN' || u?.role === 'ADMIN') && <CompanyVatSettings companyId={u?.companyId} />}

      <section className="bg-white rounded-xl shadow-sm border p-5">
        <h2 className="font-semibold text-gray-800 mb-1">{t('Role Permissions')}</h2>
        {(u?.role === 'SUPER_ADMIN' || u?.role === 'ADMIN') ? <RoleMenu companyId={u?.companyId} isSuper={u?.role === 'SUPER_ADMIN'} /> : <p className="text-sm text-gray-500">{t('Ask your company admin.')}</p>}
      </section>

      <section className="bg-white rounded-xl shadow-sm border p-5">
        <h2 className="font-semibold text-gray-800 mb-1">{t('Master Lists')}</h2>
        <p className="text-sm text-gray-500 mb-3">{t('Edit lost-call reasons, complaint types/reasons, recommended actions, expense categories and leave types.')}</p>
        <Link to="/master-lists" className="inline-block h-10 leading-10 px-4 rounded-xl bg-slate-900 text-white text-sm font-semibold">{t('Open Master Lists')}</Link>
      </section>
    </div>
  );
};

export default SettingsDashboard;
