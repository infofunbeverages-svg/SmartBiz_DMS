import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, FilePlus2, ShoppingCart, XCircle, Undo2, MessageSquareWarning, Bell, Receipt, HandCoins, ClipboardList, Boxes, Swords, Package, LayoutGrid, ImagePlus, MapPin, CheckCircle2, AlertCircle, Phone } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useAuthStore } from '../../lib/auth';
import { distanceMeters, getPosition } from '../../lib/geo';
import { useLookups } from '../../lib/lookups';
import ReminderModal from '../../components/ReminderModal';
import { useI18n } from '../../lib/i18n';

const MAX_DISTANCE_M = 100;
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

const ShopMenu: React.FC = () => {
  const { t } = useI18n();
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuthStore();
  const lostReasons = useLookups('LOST_CALL_REASON');
  const isRep = user?.role === 'SALES_REP';

  const [shop, setShop] = useState<any | null>(null);
  const [agency, setAgency] = useState<any | null>(null);
  const [visits, setVisits] = useState<any[]>([]);
  const [reminders, setReminders] = useState<any[]>([]);
  const [bills, setBills] = useState<any[] | null>(null);
  const [pos, setPos] = useState<{ lat: number; lng: number } | null>(null);
  const [showLost, setShowLost] = useState(false);
  const [lostReason, setLostReason] = useState('');
  const [notes, setNotes] = useState('');
  const [alsoRemind, setAlsoRemind] = useState(true);
  const [reminder, setReminder] = useState<{ visitId?: string | null; reason?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const load = useCallback(async () => {
    if (!user || !id) return;
    const { data: sh } = await supabase.from('shops').select('*').eq('id', id).maybeSingle();
    setShop(sh);
    const [vi, rem] = await Promise.all([
      supabase.from('sfa_visits').select('id, status, lost_reason, visit_time').eq('sales_rep_id', user.id).eq('shop_id', id).eq('visit_date', today()).order('visit_time'),
      supabase.from('shop_reminders').select('*').eq('shop_id', id).eq('sales_rep_id', user.id).eq('status', 'PENDING').order('remind_at'),
    ]);
    setVisits(vi.data || []); setReminders(rem.data || []);
    const agId = sh?.agency_id || user.agencyId;
    if (agId) { const { data: ag } = await supabase.from('agencies').select('id, name, order_type').eq('id', agId).maybeSingle(); setAgency(ag); }
  }, [user, id]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (!isRep) return; getPosition().then(p => setPos({ lat: p.coords.latitude, lng: p.coords.longitude })).catch(e => setMsg({ type: 'err', text: e.message })); }, []);

  const lostDone = visits.some(v => v.status === 'UNPRODUCTIVE');
  const ordered = visits.some(v => v.status === 'PRODUCTIVE');
  const distance = shop && pos && shop.lat != null && shop.lng != null ? Math.round(distanceMeters(pos.lat, pos.lng, shop.lat, shop.lng)) : null;

  const saveShopLocation = async () => {
    if (!shop || !pos) return;
    const { error } = await supabase.from('shops').update({ lat: pos.lat, lng: pos.lng }).eq('id', shop.id);
    if (error) return setMsg({ type: 'err', text: error.message });
    setShop({ ...shop, lat: pos.lat, lng: pos.lng }); setMsg({ type: 'ok', text: t('Shop location saved') });
  };

  const saveLost = async () => {
    if (!user || !shop) return;
    if (lostDone) return setMsg({ type: 'err', text: t(t('A lost call is already recorded for this shop today.')) });
    if (!lostReason) return setMsg({ type: 'err', text: t('Select the lost call reason') });
    if (!pos) return setMsg({ type: 'err', text: t('GPS location is required to record a visit') });
    setBusy(true); setMsg(null);
    const { data, error } = await supabase.from('sfa_visits').insert({
      company_id: shop.company_id || user.companyId, sales_rep_id: user.id, agency_id: shop.agency_id || user.agencyId || null,
      route_id: shop.route_id, shop_id: shop.id, visit_date: today(), visit_time: new Date().toISOString(),
      status: 'UNPRODUCTIVE', lost_reason: lostReason, notes: notes.trim() || null, lat: pos.lat, lng: pos.lng, distance_m: distance,
    }).select('id').single();
    setBusy(false);
    if (error) return setMsg({ type: 'err', text: error.message });
    setShowLost(false); setNotes('');
    setMsg({ type: 'ok', text: t('Lost call saved') });
    await load();
    if (alsoRemind) setReminder({ visitId: data?.id, reason: lostReason === 'Will order later' ? 'Owner asked to call back' : '' });
  };

  const openBills = async () => {
    const { data } = await supabase.from('invoices').select('id, invoice_no, date, net_amount, status').eq('customer_id', id).order('created_at', { ascending: false }).limit(20);
    setBills(data || []);
  };

  const act = 'rounded-2xl bg-white border border-slate-200 p-4 flex flex-col items-center gap-2 text-sm font-semibold text-slate-800 active:bg-slate-50 disabled:opacity-50';

  if (!shop) return <div className="p-6 text-slate-500">{t('Loading shop…')}</div>;

  return (
    <div className="p-4 md:p-6 max-w-2xl mx-auto space-y-4">
      <button onClick={() => navigate('/sfa/shops')} className="flex items-center gap-1 text-sm text-slate-600"><ArrowLeft size={16} /> {t('Back to shops')}</button>

      <div className="card p-4 space-y-2">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="text-xl font-bold text-slate-900">{shop.name}</div>
            <div className="text-sm text-slate-500">{[shop.owner_name, shop.address || shop.area].filter(Boolean).join(' · ')}</div>
          </div>
          <div className="flex gap-2">
            {shop.phone && <a href={`tel:${shop.phone}`} className="p-2 rounded-xl bg-emerald-50 text-emerald-700"><Phone size={18} /></a>}
            {shop.lat != null && <a href={`https://www.google.com/maps?q=${shop.lat},${shop.lng}`} target="_blank" rel="noreferrer" className="p-2 rounded-xl bg-red-50 text-red-600"><MapPin size={18} /></a>}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2 text-sm">
          <div className="rounded-xl bg-slate-50 p-3"><div className="text-slate-500">{t('Outstanding')}</div><div className="font-bold">Rs. {Number(shop.outstanding || 0).toLocaleString()}</div></div>
          <div className="rounded-xl bg-slate-50 p-3"><div className="text-slate-500">{t('Credit limit')}</div><div className="font-bold">{Number(shop.credit_limit || 0) > 0 ? `Rs. ${Number(shop.credit_limit).toLocaleString()}` : t('No limit')}</div></div>
        </div>
        {isRep && <div className={`rounded-xl p-3 text-sm flex items-start gap-2 ${distance == null ? 'bg-slate-50 text-slate-600' : distance <= MAX_DISTANCE_M ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>
          <MapPin size={16} className="mt-0.5" />
          <div className="flex-1">
            {!pos ? t('Getting your GPS location…') : shop.lat == null ? t('This shop has no saved location yet.')
              : distance! <= MAX_DISTANCE_M ? t('You are at the shop ({d} m).', { d: distance! }) : t("You are {d} m away from the shop's saved location.", { d: distance! })}
            {pos && shop.lat == null && <button onClick={saveShopLocation} className="ml-2 font-semibold underline">{t('Save my location as the shop location')}</button>}
          </div>
        </div>}
        {(ordered || lostDone) && (
          <div className="flex flex-wrap gap-2 text-xs font-semibold">
            {ordered && <span className="px-3 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">{t('Order placed today')}</span>}
            {visits.filter(v => v.status === 'UNPRODUCTIVE').map(v => <span key={v.id} className="px-3 py-1 rounded-full bg-amber-50 text-amber-700 border border-amber-200">{t('Lost call: {r}', { r: v.lost_reason })}</span>)}
          </div>
        )}
      </div>

      {msg && (
        <div className={`flex items-start gap-2 rounded-xl px-4 py-3 text-sm ${msg.type === 'ok' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-red-50 text-red-700 border border-red-200'}`}>
          {msg.type === 'ok' ? <CheckCircle2 size={18} /> : <AlertCircle size={18} />} {msg.text}
        </div>
      )}

      {isRep && (
      <div className="grid grid-cols-2 gap-3">
        <button className={act} onClick={() => navigate(`/sfa/shop/${shop.id}/info`)}><ShoppingCart size={26} className="text-emerald-600" />{agency?.order_type === 'DIRECT_DELIVERY' ? t('Order') : t('Place order')}</button>
        <button className={act} disabled={lostDone} onClick={() => setShowLost(s => !s)}><XCircle size={26} className="text-amber-600" />{lostDone ? t('Lost call done') : t('Lost call')}</button>
        <button className={act} onClick={() => navigate(`/returns?shop=${shop.id}`)}><Undo2 size={26} className="text-blue-600" />{t('Return')}</button>
        <button className={act} onClick={() => navigate(`/complaints?shop=${shop.id}`)}><MessageSquareWarning size={26} className="text-red-600" />{t('Complaint')}</button>
        <button className={act} onClick={() => setReminder({})}><Bell size={26} className="text-purple-600" />{t('Reminder')}</button>
        <button className={act} onClick={openBills}><Receipt size={26} className="text-slate-600" />{t('Previous bills')}</button>
        <button className={act + ' col-span-2'} onClick={() => navigate(`/collections?shop=${shop.id}`)}><HandCoins size={26} className="text-emerald-700" />{t('Collect payment')}</button>
      </div>
      )}

      {isRep && (
        <div className="grid grid-cols-3 gap-3">
          <button className={act} onClick={() => navigate(`/sfa/audit/survey?shop=${shop.id}`)}><ClipboardList size={24} className="text-sky-600" />{t('Survey')}</button>
          <button className={act} onClick={() => navigate(`/sfa/audit/stock?shop=${shop.id}`)}><Boxes size={24} className="text-indigo-600" />{t('Stock take')}</button>
          <button className={act} onClick={() => navigate(`/sfa/audit/competitor?shop=${shop.id}`)}><Swords size={24} className="text-rose-600" />{t('Competitor')}</button>
          <button className={act} onClick={() => navigate(`/sfa/audit/merch?shop=${shop.id}`)}><LayoutGrid size={24} className="text-amber-600" />{t('Merchandising')}</button>
          <button className={act} onClick={() => navigate(`/sfa/audit/images?shop=${shop.id}`)}><ImagePlus size={24} className="text-teal-600" />{t('Image upload')}</button>
          <button className={act} onClick={() => navigate(`/sfa/return-request?shop=${shop.id}`)}><Undo2 size={24} className="text-orange-600" />{t('Return request')}</button>
          <button className={act} onClick={() => navigate(`/sfa/assets?shop=${shop.id}`)}><Package size={24} className="text-green-700" />{t('Assets')}</button>
        </div>
      )}
      {!isRep && (
        <div className="grid grid-cols-2 gap-3">
          <button className={act + ' col-span-2'} onClick={() => navigate(`/billing?shop=${shop.id}`)}><FilePlus2 size={26} className="text-emerald-600" />{t('Create bill')}</button>
          <button className={act} onClick={() => navigate(`/returns?shop=${shop.id}`)}><Undo2 size={26} className="text-blue-600" />{t('Return')}</button>
          <button className={act} onClick={() => navigate(`/complaints?shop=${shop.id}`)}><MessageSquareWarning size={26} className="text-red-600" />{t('Complaint')}</button>
          <button className={act} onClick={openBills}><Receipt size={26} className="text-slate-600" />{t('Previous bills')}</button>
          <button className={act} onClick={() => navigate(`/collections?shop=${shop.id}`)}><HandCoins size={26} className="text-emerald-700" />{t('Collect payment')}</button>
        </div>
      )}

      {showLost && !lostDone && (
        <div className="card p-4 space-y-3">
          <div className="font-bold text-slate-900">{t('Lost call reason')}</div>
          <select value={lostReason} onChange={e => setLostReason(e.target.value)} className="w-full h-11 rounded-xl border border-slate-200 px-3 bg-white text-sm">
            <option value="">{t('Select reason…')}</option>{lostReasons.map(r => <option key={r}>{r}</option>)}
          </select>
          <textarea rows={2} value={notes} onChange={e => setNotes(e.target.value)} placeholder={t('Notes (optional)')} className="w-full rounded-xl border border-slate-200 px-4 py-3 text-sm" />
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={alsoRemind} onChange={e => setAlsoRemind(e.target.checked)} /> {t('Also set a reminder for this shop')}</label>
          <button disabled={busy} onClick={saveLost} className="w-full h-12 rounded-xl bg-slate-900 text-white font-semibold disabled:opacity-60">{busy ? t('Saving…') : t('Save lost call')}</button>
        </div>
      )}

      {reminders.length > 0 && (
        <div className="card p-4 space-y-2">
          <div className="font-bold text-slate-900 flex items-center gap-2"><Bell size={16} /> {t('Reminders for this shop')}</div>
          {reminders.map(r => (
            <div key={r.id} className="text-sm rounded-xl bg-purple-50 border border-purple-100 p-3">
              <div className="font-semibold">{r.reason || r.note}</div>
              {r.reason && r.note && <div className="text-slate-600">{r.note}</div>}
              <div className="text-xs text-slate-500">{new Date(r.remind_at).toLocaleString()}{r.repeat !== 'NONE' ? ` · repeats ${r.repeat.toLowerCase()}` : ''}</div>
            </div>
          ))}
          <Link to="/sfa/reminders" className="text-sm underline text-blue-700">{t('All reminders')}</Link>
        </div>
      )}

      {bills && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-end sm:items-center justify-center">
          <div className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl max-h-[85vh] overflow-y-auto p-4">
            <div className="flex justify-between items-center mb-3"><div className="font-bold">{t('Previous bills — {name}', { name: shop.name })}</div><button onClick={() => setBills(null)} className="text-slate-500">{t('Close')}</button></div>
            {bills.length === 0 ? <p className="text-sm text-slate-500 py-6 text-center">{t('No bills yet')}</p> : (
              <ul className="divide-y">{bills.map(b => (
                <li key={b.id} className="py-3 flex justify-between text-sm">
                  <div><div className="font-semibold">{b.invoice_no}</div><div className="text-xs text-slate-500">{b.date} · {b.status}</div></div>
                  <div className="font-bold">Rs. {Number(b.net_amount || 0).toLocaleString()}</div>
                </li>))}</ul>
            )}
          </div>
        </div>
      )}

      {reminder && (
        <ReminderModal shopId={shop.id} shopName={shop.name} agencyId={shop.agency_id} visitId={reminder.visitId} defaultReason={reminder.reason}
          onClose={() => setReminder(null)} onSaved={() => { setReminder(null); setMsg({ type: 'ok', text: t('Reminder saved') }); load(); }} />
      )}
    </div>
  );
};

export default ShopMenu;
