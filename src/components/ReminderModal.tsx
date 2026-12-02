import React, { useState } from 'react';
import { X } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuthStore } from '../lib/auth';
import { useLookups } from '../lib/lookups';
import { useI18n } from '../lib/i18n';

interface Props {
  shopId: string; shopName: string; agencyId?: string | null;
  visitId?: string | null; defaultReason?: string;
  onClose: () => void; onSaved: () => void;
}

const pad = (n: number) => String(n).padStart(2, '0');
const toLocalInput = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
const atNine = (daysAhead: number) => { const d = new Date(); d.setDate(d.getDate() + daysAhead); d.setHours(9, 0, 0, 0); return d; };
const nextSaturday = () => { const d = new Date(); d.setDate(d.getDate() + ((6 - d.getDay() + 7) % 7 || 7)); d.setHours(9, 0, 0, 0); return d; };

/** Add a reminder against a shop (from a lost call, after an order, or any time). */
const ReminderModal: React.FC<Props> = ({ shopId, shopName, agencyId, visitId, defaultReason, onClose, onSaved }) => {
  const { t } = useI18n();
  const { user } = useAuthStore();
  const reasons = useLookups('REMINDER_REASON');
  const [reason, setReason] = useState(defaultReason || '');
  const [note, setNote] = useState('');
  const [when, setWhen] = useState(toLocalInput(atNine(1)));
  const [repeat, setRepeat] = useState('NONE');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const save = async () => {
    if (!user) return;
    if (!when) return setErr(t('Pick a date and time'));
    if (!reason && !note.trim()) return setErr(t('Choose a reason or write a note'));
    setBusy(true); setErr('');
    const { error } = await supabase.from('shop_reminders').insert({
      company_id: user.companyId, agency_id: agencyId || user.agencyId || null, sales_rep_id: user.id,
      shop_id: shopId, visit_id: visitId || null, reason: reason || null, note: note.trim() || null,
      remind_at: new Date(when).toISOString(), repeat,
    });
    setBusy(false);
    if (error) return setErr(error.message);
    // ask for notification permission once, in response to a user action
    try { if ('Notification' in window && Notification.permission === 'default') await Notification.requestPermission(); } catch { /* ignore */ }
    onSaved();
  };

  const chip = 'px-3 h-9 rounded-full border border-slate-200 text-sm text-slate-700 bg-white';
  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between p-4 border-b sticky top-0 bg-white">
          <div><div className="font-bold text-slate-900">{t('Add reminder')}</div><div className="text-xs text-slate-500">{shopName}</div></div>
          <button onClick={onClose}><X size={20} /></button>
        </div>
        <div className="p-4 space-y-3">
          <select value={reason} onChange={e => setReason(e.target.value)} className="w-full h-11 rounded-xl border border-slate-200 px-3 bg-white text-sm">
            <option value="">{t('Reason…')}</option>
            {reasons.map(r => <option key={r}>{r}</option>)}
          </select>
          <textarea rows={2} value={note} onChange={e => setNote(e.target.value)} placeholder={t('Note (e.g. owner said call me tomorrow morning)')}
            className="w-full rounded-xl border border-slate-200 px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500" />
          <div>
            <label className="text-xs text-slate-500">{t('Remind me on')}</label>
            <input type="datetime-local" value={when} onChange={e => setWhen(e.target.value)} className="w-full h-11 rounded-xl border border-slate-200 px-3 text-sm" />
            <div className="flex flex-wrap gap-2 mt-2">
              <button type="button" className={chip} onClick={() => setWhen(toLocalInput(atNine(1)))}>{t('Tomorrow 9am')}</button>
              <button type="button" className={chip} onClick={() => setWhen(toLocalInput(atNine(3)))}>{t('In 3 days')}</button>
              <button type="button" className={chip} onClick={() => setWhen(toLocalInput(nextSaturday()))}>{t('Saturday')}</button>
              <button type="button" className={chip} onClick={() => setWhen(toLocalInput(atNine(7)))}>{t('Next week')}</button>
            </div>
          </div>
          <div>
            <label className="text-xs text-slate-500">{t('Repeat')}</label>
            <select value={repeat} onChange={e => setRepeat(e.target.value)} className="w-full h-11 rounded-xl border border-slate-200 px-3 bg-white text-sm">
              <option value="NONE">{t('Once')}</option><option value="DAILY">{t('Every day')}</option>
              <option value="WEEKLY">{t('Every week')}</option><option value="MONTHLY">{t('Every month')}</option>
            </select>
          </div>
          {err && <div className="rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3">{err}</div>}
          <button disabled={busy} onClick={save} className="w-full h-12 rounded-xl bg-slate-900 text-white font-semibold disabled:opacity-60">{busy ? t('Saving…') : t('Save reminder')}</button>
        </div>
      </div>
    </div>
  );
};

export default ReminderModal;
