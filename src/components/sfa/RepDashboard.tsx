import React, { useCallback, useEffect, useState } from 'react';
import { PhoneCall, Store, ShoppingBag, Package, Boxes, Layers, Percent, XCircle, TrendingUp } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useI18n } from '../../lib/i18n';

interface K {
  target: number; sales: number; gross: number; discount: number; bills: number; cancelled: number; lines: number; visits: number;
  asset_outlets?: number; asset_checked?: number; productive_calls: number; visit_shops: number; productive_shops: number; total_shops: number; items_sold: number; total_items: number;
}
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const money = (n: number) => Number(n || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const ratio = (a: number, b: number) => (b > 0 ? Math.max(0, Math.min((a / b) * 100, 100)) : 0);

type Tone = 'indigo' | 'sky' | 'emerald' | 'violet' | 'amber' | 'rose';
const TONES: Record<Tone, { chip: string; bar: string }> = {
  indigo: { chip: 'bg-indigo-50 text-indigo-600', bar: 'bg-indigo-500' },
  sky: { chip: 'bg-sky-50 text-sky-600', bar: 'bg-sky-500' },
  emerald: { chip: 'bg-emerald-50 text-emerald-600', bar: 'bg-emerald-500' },
  violet: { chip: 'bg-violet-50 text-violet-600', bar: 'bg-violet-500' },
  amber: { chip: 'bg-amber-50 text-amber-600', bar: 'bg-amber-500' },
  rose: { chip: 'bg-rose-50 text-rose-600', bar: 'bg-rose-500' },
};

const Stat: React.FC<{ icon: React.ReactNode; label: string; value: string; of?: string; pct?: number; tone: Tone }> = ({ icon, label, value, of, pct, tone }) => (
  <div className="bg-white rounded-2xl border border-slate-200 p-3 shadow-sm">
    <div className="flex items-center gap-2">
      <span className={`h-8 w-8 rounded-full flex items-center justify-center shrink-0 ${TONES[tone].chip}`}>{icon}</span>
      <span className="text-xs font-medium text-slate-500 leading-tight">{label}</span>
    </div>
    <div className="mt-2 flex items-baseline gap-1">
      <span className="text-2xl font-bold text-slate-900">{value}</span>
      {of && <span className="text-sm text-slate-400">/ {of}</span>}
    </div>
    {pct !== undefined && (
      <div className="mt-2 h-1.5 rounded-full bg-slate-100 overflow-hidden"><div className={`h-full rounded-full ${TONES[tone].bar}`} style={{ width: `${pct}%` }} /></div>
    )}
  </div>
);

const Health: React.FC<{ icon: React.ReactNode; label: string; value: string; level: 'good' | 'warn' | 'bad' }> = ({ icon, label, value, level }) => {
  const cls = level === 'good' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : level === 'warn' ? 'bg-amber-50 text-amber-700 border-amber-200' : 'bg-rose-50 text-rose-700 border-rose-200';
  return (
    <div className={`flex-1 rounded-2xl border px-3 py-2.5 flex items-center gap-2 ${cls}`}>
      {icon}
      <div className="min-w-0"><div className="text-[11px] opacity-80 leading-tight">{label}</div><div className="text-base font-bold leading-tight">{value}</div></div>
    </div>
  );
};

const RepDashboard: React.FC = () => {
  const { t } = useI18n();
  const [tab, setTab] = useState<'DAY' | 'MONTH'>('DAY');
  const [k, setK] = useState<K | null>(null);
  const [err, setErr] = useState('');

  const load = useCallback(async () => {
    const now = new Date();
    const from = tab === 'DAY' ? iso(now) : iso(new Date(now.getFullYear(), now.getMonth(), 1));
    const { data, error } = await supabase.rpc('rep_dashboard', { p_from: from, p_to: iso(now) });
    if (error) { setErr(error.message + ' (did you run step25_sfa_round1.sql?)'); setK(null); } else { setErr(''); setK(data as K); }
  }, [tab]);
  useEffect(() => { load(); }, [load]);

  const target = k?.target || 0, sales = k?.sales || 0;
  const pct = target > 0 ? (sales / target) * 100 : 0;
  const left = Math.max(target - sales, 0);
  const linesPerCall = k && k.productive_calls > 0 ? (k.lines / k.productive_calls).toFixed(1) : '0.0';
  const discPct = k && k.gross > 0 ? (k.discount / k.gross) * 100 : 0;
  const allBills = k ? k.bills + k.cancelled : 0;
  const cancelPct = allBills > 0 ? ((k?.cancelled || 0) / allBills) * 100 : 0;

  return (
    <div className="space-y-3">
      <div className="flex bg-slate-100 rounded-full p-1">
        {([['DAY', t('Today')], ['MONTH', t('This month')]] as const).map(([v, l]) => (
          <button key={v} onClick={() => setTab(v)} className={`flex-1 py-2 rounded-full text-sm font-semibold transition ${tab === v ? 'bg-indigo-600 text-white shadow' : 'text-slate-500'}`}>{l}</button>
        ))}
      </div>

      {err && <div className="rounded-xl px-4 py-3 text-sm bg-red-50 text-red-700 border border-red-200">{err}</div>}

      <div className="rounded-2xl bg-white border border-slate-200 shadow-sm p-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-600"><TrendingUp size={16} className="text-indigo-600" /> {t('Net sales')}</div>
          {target > 0 && <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700">{Math.round(pct)}%</span>}
        </div>
        <div className="mt-1 text-3xl font-extrabold text-slate-900">Rs. {money(sales)}</div>
        <div className="mt-3 h-3 rounded-full bg-slate-100 overflow-hidden">
          <div className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-violet-500" style={{ width: `${Math.min(pct, 100)}%` }} />
        </div>
        {target > 0 ? (
          <div className="mt-2 flex justify-between text-xs text-slate-500">
            <span>{t('Target')} Rs. {money(target)}</span>
            <span>{left > 0 ? `${t('Remaining')} Rs. ${money(left)}` : t('Target reached')}</span>
          </div>
        ) : (
          <div className="mt-2 text-xs text-slate-400">{t('No target set for this month')}</div>
        )}
        <div className="mt-3 grid grid-cols-2 gap-2 text-center">
          <div className="rounded-xl bg-slate-50 py-2"><div className="text-lg font-bold text-slate-900">{k?.bills ?? 0}</div><div className="text-[11px] text-slate-500">{t('Bills')}</div></div>
          <div className="rounded-xl bg-slate-50 py-2"><div className="text-lg font-bold text-slate-900">Rs. {money(k?.discount || 0)}</div><div className="text-[11px] text-slate-500">{t('Discount given')}</div></div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2.5">
        <Stat tone="indigo" icon={<PhoneCall size={15} />} label={t('Productive calls')} value={`${k?.productive_calls ?? 0}`} of={`${k?.visits ?? 0}`} pct={ratio(k?.productive_calls || 0, k?.visits || 0)} />
        <Stat tone="sky" icon={<Store size={15} />} label={t('Shops visited')} value={`${k?.visit_shops ?? 0}`} of={`${k?.total_shops ?? 0}`} pct={ratio(k?.visit_shops || 0, k?.total_shops || 0)} />
        <Stat tone="emerald" icon={<ShoppingBag size={15} />} label={t('Shops billed')} value={`${k?.productive_shops ?? 0}`} of={`${k?.total_shops ?? 0}`} pct={ratio(k?.productive_shops || 0, k?.total_shops || 0)} />
        <Stat tone="violet" icon={<Package size={15} />} label={t('Range sold')} value={`${k?.items_sold ?? 0}`} of={`${k?.total_items ?? 0}`} pct={ratio(k?.items_sold || 0, k?.total_items || 0)} />
        <Stat tone="amber" icon={<Boxes size={15} />} label={t('Assets checked')} value={`${k?.asset_checked ?? 0}`} of={`${k?.asset_outlets ?? 0}`} pct={ratio(k?.asset_checked || 0, k?.asset_outlets || 0)} />
        <Stat tone="rose" icon={<Layers size={15} />} label={t('Items per call')} value={linesPerCall} />
      </div>

      <div className="flex gap-2.5">
        <Health icon={<Percent size={18} />} label={t('Discount used')} value={`${discPct.toFixed(1)} %`} level={discPct > 10 ? 'bad' : discPct > 5 ? 'warn' : 'good'} />
        <Health icon={<XCircle size={18} />} label={t('Cancelled bills')} value={`${cancelPct.toFixed(1)} %`} level={cancelPct > 10 ? 'bad' : cancelPct > 3 ? 'warn' : 'good'} />
      </div>
      <p className="text-[11px] text-slate-400">{t('Daily target = monthly sales target ÷ 26 working days.')}</p>
    </div>
  );
};

export default RepDashboard;
