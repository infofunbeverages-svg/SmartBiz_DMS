import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bell, Check, Trash2, Clock, Store, Plus } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useAuthStore } from '../../lib/auth';
import ReminderModal from '../../components/ReminderModal';
import { useI18n } from '../../lib/i18n';

const Reminders: React.FC = () => {
  const { t } = useI18n();
  const { user } = useAuthStore();
  const [tab, setTab] = useState<'DUE' | 'UPCOMING' | 'DONE'>('DUE');
  const [rows, setRows] = useState<any[]>([]);
  const [shops, setShops] = useState<any[]>([]);
  const [adding, setAdding] = useState(false);
  const [pickShop, setPickShop] = useState<any | null>(null);
  const [q, setQ] = useState('');
  const [err, setErr] = useState('');

  const load = useCallback(async () => {
    if (!user) return;
    const { data, error } = await supabase.from('shop_reminders').select('*, shops(name, area)')
      .eq('sales_rep_id', user.id).order('remind_at', { ascending: true }).limit(300);
    if (error) setErr(error.message);
    setRows(data || []);
  }, [user]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { supabase.from('shops').select('id, name, area, agency_id').order('name').then(({ data }) => setShops(data || [])); }, []);

  const now = Date.now();
  const list = rows.filter(r =>
    tab === 'DONE' ? r.status === 'DONE'
    : r.status === 'PENDING' && (tab === 'DUE' ? new Date(r.remind_at).getTime() <= now : new Date(r.remind_at).getTime() > now));
  const dueCount = rows.filter(r => r.status === 'PENDING' && new Date(r.remind_at).getTime() <= now).length;

  const done = async (id: string) => { const { error } = await supabase.rpc('complete_reminder', { p_id: id }); if (error) setErr(error.message); load(); };
  const snooze = async (r: any) => {
    const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(9, 0, 0, 0);
    const { error } = await supabase.from('shop_reminders').update({ remind_at: d.toISOString() }).eq('id', r.id);
    if (error) setErr(error.message); load();
  };
  const remove = async (id: string) => { if (!confirm(t('Delete this reminder?'))) return; await supabase.from('shop_reminders').delete().eq('id', id); load(); };

  const filteredShops = shops.filter(s => s.name.toLowerCase().includes(q.toLowerCase())).slice(0, 30);

  return (
    <div className="p-4 md:p-6 max-w-2xl mx-auto space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2"><Bell /> {t('Reminders')}</h1>
        <button onClick={() => setAdding(true)} className="h-10 px-4 rounded-xl bg-slate-900 text-white text-sm font-semibold flex items-center gap-1"><Plus size={16} /> {t('New')}</button>
      </div>
      {err && <div className="rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3">{err}</div>}

      <div className="grid grid-cols-3 gap-2">
        {([['DUE', `${t('Due')}${dueCount ? ` (${dueCount})` : ''}`], ['UPCOMING', t('Upcoming')], ['DONE', t('Done')]] as const).map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)} className={`h-10 rounded-xl text-sm font-semibold border ${tab === k ? 'bg-slate-900 text-white border-slate-900' : 'bg-white border-slate-200 text-slate-600'}`}>{l}</button>
        ))}
      </div>

      {list.length === 0 ? <p className="text-center text-slate-500 py-10 text-sm">{t('Nothing here.')}</p> : (
        <ul className="space-y-3">
          {list.map(r => (
            <li key={r.id} className="card p-4 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <Link to={`/sfa/shop/${r.shop_id}`} className="font-bold text-slate-900 flex items-center gap-1"><Store size={16} /> {r.shops?.name || 'Shop'}</Link>
                  <div className="text-sm text-slate-700">{r.reason || r.note}</div>
                  {r.reason && r.note && <div className="text-sm text-slate-500">{r.note}</div>}
                  <div className="text-xs text-slate-500 mt-1 flex items-center gap-1"><Clock size={12} /> {new Date(r.remind_at).toLocaleString()}{r.repeat !== 'NONE' ? ` · repeats ${r.repeat.toLowerCase()}` : ''}</div>
                </div>
                <button onClick={() => remove(r.id)} className="text-slate-400"><Trash2 size={18} /></button>
              </div>
              {r.status === 'PENDING' && (
                <div className="flex gap-2">
                  <button onClick={() => done(r.id)} className="flex-1 h-10 rounded-xl bg-emerald-600 text-white text-sm font-semibold flex items-center justify-center gap-1"><Check size={16} /> {t('Done')}</button>
                  <button onClick={() => snooze(r)} className="flex-1 h-10 rounded-xl border border-slate-300 text-sm font-semibold">{t('Snooze to tomorrow')}</button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {adding && !pickShop && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-end sm:items-center justify-center">
          <div className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl max-h-[85vh] overflow-y-auto p-4 space-y-3">
            <div className="flex justify-between items-center"><div className="font-bold">{t('Choose shop')}</div><button onClick={() => setAdding(false)} className="text-slate-500">{t('Close')}</button></div>
            <input value={q} onChange={e => setQ(e.target.value)} placeholder={t('Search shop')} className="w-full h-11 rounded-xl border border-slate-200 px-3 text-sm" />
            <ul className="divide-y">{filteredShops.map(s => (
              <li key={s.id}><button onClick={() => setPickShop(s)} className="w-full text-left py-3"><div className="font-semibold">{s.name}</div><div className="text-xs text-slate-500">{s.area}</div></button></li>))}</ul>
          </div>
        </div>
      )}
      {adding && pickShop && (
        <ReminderModal shopId={pickShop.id} shopName={pickShop.name} agencyId={pickShop.agency_id}
          onClose={() => { setAdding(false); setPickShop(null); }} onSaved={() => { setAdding(false); setPickShop(null); load(); }} />
      )}
    </div>
  );
};

export default Reminders;
