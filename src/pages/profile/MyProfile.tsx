import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Camera, ImagePlus, Trash2, CheckCircle2, AlertCircle } from 'lucide-react';
import SelfieCapture from '../../components/SelfieCapture';
import { useMyPhoto } from '../../components/ProfileAvatar';
import { supabase } from '../../lib/supabase';
import { useAuthStore } from '../../lib/auth';
import { useI18n } from '../../lib/i18n';
import { getRoleLabel } from '../../lib/permissions';
import { useTheme, type ThemePref } from '../../lib/theme';

const inputCls = 'w-full h-11 px-3 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500 bg-white';
const labelCls = 'block text-sm font-medium text-slate-800 mb-1';

/** Shrinks a photo (max 720 px, JPEG) so profile pictures stay small. */
const shrink = (file: File): Promise<File> => new Promise((resolve, reject) => {
  const img = new Image();
  const url = URL.createObjectURL(file);
  img.onload = () => {
    const max = 720, k = Math.min(1, max / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    URL.revokeObjectURL(url);
    c.toBlob(b => (b ? resolve(new File([b], 'profile.jpg', { type: 'image/jpeg' })) : reject(new Error('Could not read the photo'))), 'image/jpeg', 0.85);
  };
  img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not read the photo')); };
  img.src = url;
});

const MyProfile: React.FC = () => {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { user } = useAuthStore();
  const currentUrl = useMyPhoto();
  const { pref, setPref } = useTheme();
  const [f, setF] = useState({ phone: '', address: '', nic: '', dob: '', emName: '', emPhone: '' });
  const [oldPath, setOldPath] = useState<string | null>(null);
  const [agency, setAgency] = useState('');
  const [newPhoto, setNewPhoto] = useState<File | null>(null);
  const [removePhoto, setRemovePhoto] = useState(false);
  const [showCam, setShowCam] = useState(false);
  const [pending, setPending] = useState<File | null>(null);
  const [camKey, setCamKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const preview = useMemo(() => (newPhoto ? URL.createObjectURL(newPhoto) : ''), [newPhoto]);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  useEffect(() => {
    if (!user) return;
    supabase.from('profiles').select('*').eq('id', user.id).maybeSingle().then(({ data }) => {
      const p: any = data || {};
      setF({ phone: p.phone || '', address: p.address || '', nic: p.nic_number || '', dob: p.date_of_birth || '', emName: p.emergency_contact_name || '', emPhone: p.emergency_contact_phone || '' });
      setOldPath(p.photo_path || null);
    });
    supabase.rpc('my_agency_info').then(({ data }) => setAgency((data as any)?.name || ''));
  }, [user?.id]);

  const set = (k: keyof typeof f, v: string) => setF(x => ({ ...x, [k]: v }));
  const closeCam = () => { setShowCam(false); setPending(null); setCamKey(k => k + 1); };
  const pick = async (file: File | null) => {
    if (!file) return;
    try { setNewPhoto(await shrink(file)); setRemovePhoto(false); setMsg(null); } catch (e: any) { setMsg({ type: 'err', text: e.message }); }
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setBusy(true); setMsg(null);
    try {
      let path: string | null = null;
      if (newPhoto) {
        path = `${user.id}/${crypto.randomUUID()}.jpg`;
        const { error: upErr } = await supabase.storage.from('profile-photos').upload(path, newPhoto, { contentType: 'image/jpeg' });
        if (upErr) throw upErr;
      }
      const { error } = await supabase.rpc('update_my_profile', {
        p_phone: f.phone, p_address: f.address, p_nic: f.nic, p_dob: f.dob || null, p_em_name: f.emName, p_em_phone: f.emPhone,
        p_photo_path: path, p_clear_photo: removePhoto && !path,
      });
      if (error) throw error;
      if (oldPath && (path || removePhoto)) void supabase.storage.from('profile-photos').remove([oldPath]);
      setOldPath(path || (removePhoto ? null : oldPath));
      setNewPhoto(null); setRemovePhoto(false);
      window.dispatchEvent(new Event('sb-profile-updated'));
      setMsg({ type: 'ok', text: t('Profile saved') });
    } catch (err: any) {
      setMsg({ type: 'err', text: (err.message || 'Could not save') + ' (did you run step29_my_profile.sql?)' });
    } finally { setBusy(false); }
  };

  const shown = removePhoto ? '' : (preview || currentUrl);
  const initials = (user?.name || '?').split(/\s+/).map(s => s[0]).filter(Boolean).slice(0, 2).join('').toUpperCase();

  return (
    <div className="p-4 md:p-6 max-w-xl mx-auto space-y-4">
      <button onClick={() => navigate(-1)} className="flex items-center gap-1 text-sm text-slate-600"><ArrowLeft size={16} /> {t('Back')}</button>

      <div className="rounded-3xl bg-white border border-slate-200 shadow-sm p-5 flex flex-col items-center text-center">
        <div className="h-28 w-28 rounded-full overflow-hidden bg-indigo-100 text-indigo-600 flex items-center justify-center text-3xl font-bold border-4 border-white shadow">
          {shown ? <img src={shown} alt="" className="h-full w-full object-cover" /> : initials}
        </div>
        <div className="mt-3 text-xl font-bold text-slate-900">{user?.name}</div>
        <div className="text-sm text-slate-500">{user ? getRoleLabel(user.role) : ''}{agency ? ` · ${agency}` : ''}</div>
        <div className="mt-1 text-xs text-slate-400">{t('Login')}: {user?.username}{user?.createdAt ? ` · ${t('Member since')} ${new Date(user.createdAt).toLocaleDateString()}` : ''}</div>

        {showCam ? (
          <div className="w-full mt-4 space-y-2">
            <SelfieCapture key={camKey} onCapture={setPending} />
            <div className="flex gap-2">
              <button type="button" disabled={!pending} onClick={async () => { const p = pending; closeCam(); await pick(p); }} className="flex-1 h-11 rounded-xl bg-slate-900 text-white font-semibold disabled:opacity-50">{t('Use this photo')}</button>
              <button type="button" onClick={closeCam} className="h-11 px-4 rounded-xl border border-slate-300 text-slate-700">{t('Cancel')}</button>
            </div>
          </div>
        ) : (
          <div className="mt-4 grid grid-cols-2 gap-2 w-full">
            <button type="button" onClick={() => setShowCam(true)} className="h-11 rounded-xl bg-slate-900 text-white font-semibold flex items-center justify-center gap-2 text-sm"><Camera size={16} /> {t('Take photo')}</button>
            <label className="h-11 rounded-xl border border-slate-300 text-slate-800 font-semibold flex items-center justify-center gap-2 text-sm cursor-pointer">
              <ImagePlus size={16} /> {t('Choose photo')}
              <input type="file" accept="image/*" className="hidden" onChange={e => { void pick(e.target.files?.[0] || null); e.target.value = ''; }} />
            </label>
            {(shown || oldPath) && !removePhoto && (
              <button type="button" onClick={() => { setNewPhoto(null); setRemovePhoto(true); }} className="col-span-2 h-9 rounded-xl text-sm text-red-600 flex items-center justify-center gap-1"><Trash2 size={14} /> {t('Remove photo')}</button>
            )}
          </div>
        )}
      </div>

      <div className="rounded-3xl bg-white border border-slate-200 shadow-sm p-5 space-y-3">
        <h2 className="font-bold text-slate-900">{t('Appearance')}</h2>
        <div className="grid grid-cols-3 gap-2">
          {([['light', t('Light')], ['dark', t('Dark')], ['system', t('Auto')]] as [ThemePref, string][]).map(([v, l]) => (
            <button key={v} type="button" onClick={() => setPref(v)} className={`h-11 rounded-xl text-sm font-semibold border ${pref === v ? 'bg-indigo-600 text-white border-indigo-600' : 'border-slate-300 text-slate-700'}`}>{l}</button>
          ))}
        </div>
        <p className="text-xs text-slate-400">{t('Auto follows your phone setting.')}</p>
      </div>

      <form onSubmit={save} className="rounded-3xl bg-white border border-slate-200 shadow-sm p-5 space-y-4">
        <h2 className="font-bold text-slate-900">{t('Personal details')}</h2>
        <div><label className={labelCls}>{t('Mobile')}</label><input type="tel" inputMode="tel" className={inputCls} value={f.phone} onChange={e => set('phone', e.target.value)} /></div>
        <div><label className={labelCls}>{t('Address')}</label><input className={inputCls} value={f.address} onChange={e => set('address', e.target.value)} /></div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div><label className={labelCls}>{t('NIC number')}</label><input className={inputCls} value={f.nic} onChange={e => set('nic', e.target.value)} /></div>
          <div><label className={labelCls}>{t('Date of birth')}</label><input type="date" max={new Date().toISOString().slice(0, 10)} className={inputCls} value={f.dob} onChange={e => set('dob', e.target.value)} /></div>
        </div>
        <h3 className="font-semibold text-slate-900 pt-1">{t('Emergency contact')}</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div><label className={labelCls}>{t('Name')}</label><input className={inputCls} value={f.emName} onChange={e => set('emName', e.target.value)} /></div>
          <div><label className={labelCls}>{t('Phone')}</label><input type="tel" inputMode="tel" className={inputCls} value={f.emPhone} onChange={e => set('emPhone', e.target.value)} /></div>
        </div>
        {msg && (
          <div className={`flex items-start gap-2 rounded-xl px-4 py-3 text-sm ${msg.type === 'ok' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-red-50 text-red-700 border border-red-200'}`}>
            {msg.type === 'ok' ? <CheckCircle2 size={18} /> : <AlertCircle size={18} />} {msg.text}
          </div>
        )}
        <button type="submit" disabled={busy} className="w-full h-12 rounded-xl bg-indigo-600 text-white font-bold disabled:opacity-60">{busy ? t('Saving…') : t('Save profile')}</button>
        <p className="text-xs text-slate-400">{t('Your name, role and agency are managed by your admin.')}</p>
      </form>
    </div>
  );
};

export default MyProfile;
