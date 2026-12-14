import React, { useState, useEffect, useMemo } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Store, Plus, X, MapPin, Camera, Trash2, LocateFixed, Pencil, CheckCircle2, AlertCircle } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/Card';
import Button from '../../components/ui/Button';
import SelfieCapture from '../../components/SelfieCapture';
import { supabase } from '../../lib/supabase';
import { useAuthStore } from '../../lib/auth';
import { useLookups } from '../../lib/lookups';
import { useI18n } from '../../lib/i18n';
import { UserRole } from '../../types/user';

const MAX_PHOTOS = 4;
const emptyForm = {
  name: '', owner_name: '', purchasing_person: '', purchasing_person_phone: '', phone: '',
  address: '', address_line2: '', area: '', br_number: '', nic_number: '', town: '', shop_class: '', channel: '', route_id: '',
  shop_type: '', agency_id: '', credit_limit: 0, credit_days: 0, special_notes: '',
};
type Gps = { lat: number; lng: number } | null;
const SHOP_TYPES: { group: string; channel: string; items: string[] }[] = [
  { group: 'Grocery', channel: 'General Trade', items: ['Small Grocery', 'Medium Grocery'] },
  { group: 'Supermarket (SMMT)', channel: 'Modern Trade', items: ['Small SMMT', 'Large SMMT'] },
  { group: 'Wholesale', channel: 'General Trade', items: ['Wholesale'] },
  { group: 'Horeca', channel: 'Horeca', items: ['Small Eatery', 'Medium Eatery', 'Restaurant', 'Hotel', 'Banquet Hall', 'Bakery', 'Pastry Shop'] },
];
const channelOf = (type: string) => SHOP_TYPES.find(g => g.items.includes(type))?.channel || '';
const DAY_NAMES = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'];
const inputCls = 'w-full h-11 px-3 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500';
const labelCls = 'block text-sm font-medium text-slate-800 mb-1';

const DocPicker: React.FC<{
  oldPaths: string[]; setOldPaths: (f: (a: string[]) => string[]) => void; oldUrls: Record<string, string>;
  files: File[]; setFiles: (f: (a: File[]) => File[]) => void; max: number;
}> = ({ oldPaths, setOldPaths, oldUrls, files, setFiles, max }) => {
  const [showCam, setShowCam] = useState(false);
  const [pending, setPending] = useState<File | null>(null);
  const [key, setKey] = useState(0);
  const urls = useMemo(() => files.map(f => URL.createObjectURL(f)), [files]);
  useEffect(() => () => urls.forEach(u => URL.revokeObjectURL(u)), [urls]);
  const total = oldPaths.length + files.length;
  const close = () => { setShowCam(false); setPending(null); setKey(k => k + 1); };
  return (
    <div className="rounded-xl border border-slate-200 p-3 space-y-3">
      <div className="flex items-center justify-between">
        <div className="text-sm font-medium text-slate-800 flex items-center gap-2"><Camera size={16} /> Documents (BR copy / NIC)</div>
        <span className="text-xs text-slate-500">{total}/{max}</span>
      </div>
      {total > 0 && (
        <div className="grid grid-cols-4 gap-2">
          {oldPaths.map(p => (
            <div key={p} className="relative aspect-square rounded-lg overflow-hidden bg-slate-100">
              {oldUrls[p] && <img src={oldUrls[p]} alt="" className="h-full w-full object-cover" />}
              <button type="button" onClick={() => setOldPaths(a => a.filter(x => x !== p))} className="absolute top-0.5 right-0.5 h-6 w-6 rounded-full bg-black/60 text-white flex items-center justify-center" aria-label="Remove"><X size={12} /></button>
            </div>
          ))}
          {files.map((_f, i) => (
            <div key={i} className="relative aspect-square rounded-lg overflow-hidden bg-slate-100">
              <img src={urls[i]} alt="" className="h-full w-full object-cover" />
              <button type="button" onClick={() => setFiles(a => a.filter((_, k) => k !== i))} className="absolute top-0.5 right-0.5 h-6 w-6 rounded-full bg-black/60 text-white flex items-center justify-center" aria-label="Remove"><X size={12} /></button>
            </div>
          ))}
        </div>
      )}
      {showCam ? (
        <div className="space-y-2">
          <SelfieCapture key={key} facing="environment" onCapture={setPending} />
          <div className="flex gap-2">
            <button type="button" disabled={!pending} onClick={() => { if (pending) setFiles(a => [...a, pending]); close(); }} className="flex-1 h-11 rounded-xl bg-emerald-600 text-white font-semibold disabled:opacity-40">Use this photo</button>
            <button type="button" onClick={close} className="h-11 px-4 rounded-xl border border-slate-300 text-slate-700 font-semibold">Cancel</button>
          </div>
        </div>
      ) : total < max && (
        <button type="button" onClick={() => { setPending(null); setShowCam(true); }} className="w-full h-11 rounded-xl bg-slate-900 text-white font-semibold flex items-center justify-center gap-2"><Camera size={18} /> {total ? 'Add another document' : 'Photograph a document'}</button>
      )}
    </div>
  );
};

const ShopsDashboard: React.FC = () => {
  const { t } = useI18n();
  const { user } = useAuthStore();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const canActivate = user?.role === UserRole.SUPER_ADMIN || user?.role === UserRole.ADMIN;
  const isSuper = user?.role === UserRole.SUPER_ADMIN;
  const isRep = user?.role === UserRole.SALES_REP;
  const [view, setView] = useState<'ALL' | 'PENDING'>('ALL');
  const [docFiles, setDocFiles] = useState<File[]>([]);
  const [oldDocs, setOldDocs] = useState<string[]>([]);
  const [oldDocUrls, setOldDocUrls] = useState<Record<string, string>>({});
  const [shops, setShops] = useState<any[]>([]);
  const [agencies, setAgencies] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});

  const [open, setOpen] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [form, setForm] = useState({ ...emptyForm });
  const [lands, setLands] = useState<string[]>(['']);
  const [mobiles, setMobiles] = useState<string[]>(['']);
  const towns = useLookups('TOWN');
  const [allRoutes, setAllRoutes] = useState<any[]>([]);
  const [myRoutes, setMyRoutes] = useState<any[]>([]);
  const [myAgency, setMyAgency] = useState<{ name?: string; area?: string } | null>(null);
  const [gps, setGps] = useState<Gps>(null);
  const [gpsBusy, setGpsBusy] = useState(false);
  const [gpsErr, setGpsErr] = useState<string | null>(null);
  const [oldPaths, setOldPaths] = useState<string[]>([]);
  const [oldUrls, setOldUrls] = useState<Record<string, string>>({});
  const [photos, setPhotos] = useState<File[]>([]);
  const [showCam, setShowCam] = useState(false);
  const [pending, setPending] = useState<File | null>(null);
  const [camKey, setCamKey] = useState(0);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const newUrls = useMemo(() => photos.map(f => URL.createObjectURL(f)), [photos]);
  useEffect(() => () => newUrls.forEach(u => URL.revokeObjectURL(u)), [newUrls]);

  useEffect(() => { fetchShops(); fetchAgencies(); }, []);
  useEffect(() => {
    if (!user) return;
    if (isRep) {
      supabase.rpc('my_agency_info').then(({ data }) => setMyAgency((data as any) || null));
      supabase.rpc('my_routes_today').then(({ data }) => {
        const seen = new Set<string>();
        setMyRoutes(((data as any[]) || []).filter(r => { if (seen.has(r.id)) return false; seen.add(r.id); return true; }));
      });
    } else {
      supabase.from('routes').select('id, name, agency_id').order('name').then(({ data }) => setAllRoutes((data as any[]) || []));
    }
    // eslint-disable-next-line
  }, [user?.id]);
  const routeOptions: any[] = isRep ? myRoutes : allRoutes.filter(r => !form.agency_id || !r.agency_id || r.agency_id === form.agency_id);
  const areaLocked = isRep && !editId && !!myAgency?.area;
  // new shop by a rep: fill the sales area from the agency, and pre-select today's route
  useEffect(() => {
    if (!open || editId || !isRep) return;
    setForm(f => {
      let n = f;
      if (!n.area && myAgency?.area) n = { ...n, area: myAgency.area };
      if (!n.route_id && myRoutes.length) {
        const today = myRoutes.find(r => String(r.day_of_week || '').toUpperCase() === DAY_NAMES[new Date().getDay()]) || (myRoutes.length === 1 ? myRoutes[0] : null);
        if (today) n = { ...n, route_id: today.id };
      }
      if (!n.area && n.route_id) { const r = myRoutes.find(x => x.id === n.route_id); if (r?.name) n = { ...n, area: r.name }; }
      return n === f ? f : n;
    });
    // eslint-disable-next-line
  }, [open, editId, isRep, myAgency, myRoutes]);
  useEffect(() => { if (params.get('new') === '1' && (isRep ? !!user : agencies.length > 0) && !open && !editId) openNew(); /* eslint-disable-next-line */ }, [agencies.length, user?.id]);
  useEffect(() => { const id = params.get('edit'); if (id && shops.length && !open && !editId) { const sh = shops.find(x => x.id === id); if (sh) openEdit(sh); } /* eslint-disable-next-line */ }, [shops.length]);

  const sign = async (paths: string[]) => {
    if (!paths.length) return {} as Record<string, string>;
    const { data } = await supabase.storage.from('shop-photos').createSignedUrls(paths, 3600);
    return Object.fromEntries((data || []).filter((d: any) => d.signedUrl).map((d: any) => [d.path, d.signedUrl]));
  };

  const fetchShops = async () => {
    setIsLoading(true);
    const { data } = await supabase.from('shops').select('*').order('created_at', { ascending: false });
    const list = data || [];
    setShops(list);
    setIsLoading(false);
    const first = list.map((s: any) => s.photo_paths?.[0]).filter(Boolean) as string[];
    const urls = await sign(first);
    setThumbs(Object.fromEntries(list.filter((s: any) => s.photo_paths?.[0]).map((s: any) => [s.id, urls[s.photo_paths[0]]])));
  };

  const fetchAgencies = async () => {
    const { data } = await supabase.from('agencies').select('id, name');
    if (data) setAgencies(data);
  };

  const getGps = () => {
    setGpsErr(null);
    if (!navigator.geolocation) { setGpsErr('GPS is not supported on this device'); return; }
    setGpsBusy(true);
    navigator.geolocation.getCurrentPosition(
      pos => { setGps({ lat: pos.coords.latitude, lng: pos.coords.longitude }); setGpsBusy(false); },
      err => {
        setGpsBusy(false);
        setGpsErr(err.code === 1 ? 'Location permission denied. Allow location access and tap Refresh GPS.' : 'Could not get the location. Tap Refresh GPS to try again.');
      },
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 },
    );
  };

  const resetPhotoUi = () => { setShowCam(false); setPending(null); setCamKey(k => k + 1); };

  const openNew = () => {
    setEditId(null); setMsg(null);
    setForm({ ...emptyForm, agency_id: user?.agencyId || (agencies.length === 1 ? agencies[0].id : '') });
    setLands(['']); setMobiles(['']); setGps(null); setOldPaths([]); setOldUrls({}); setPhotos([]); resetPhotoUi();
    setDocFiles([]); setOldDocs([]); setOldDocUrls({});
    setOpen(true);
    getGps();                       // GPS is tagged automatically as soon as the form opens
  };

  const openEdit = async (s: any) => {
    setEditId(s.id); setMsg(null);
    setForm({
      name: s.name || '', owner_name: s.owner_name || '', purchasing_person: s.purchasing_person || '',
      purchasing_person_phone: s.purchasing_person_phone || '', phone: s.phone || '',
      address: s.address || '', address_line2: s.address_line2 || '', area: s.area || '', br_number: s.br_number || '',
      nic_number: s.nic_number || '', town: s.town || '', shop_class: s.shop_type || s.shop_class || '', channel: s.channel || '', route_id: s.route_id || '', credit_days: Number(s.credit_days || 0),
      shop_type: s.shop_type || '', agency_id: s.agency_id || '', credit_limit: Number(s.credit_limit || 0), special_notes: s.special_notes || '',
    });
    setLands(s.land_numbers?.length ? s.land_numbers : ['']);
    setMobiles(s.mobile_numbers?.length ? s.mobile_numbers : (s.phone ? [s.phone] : ['']));
    setGps(s.lat != null && s.lng != null ? { lat: Number(s.lat), lng: Number(s.lng) } : null);
    setGpsErr(null); setPhotos([]); resetPhotoUi();
    const paths: string[] = s.photo_paths || [];
    setOldPaths(paths); setOldUrls(await sign(paths));
    setDocFiles([]);
    const docs: string[] = s.document_paths || [];
    setOldDocs(docs); setOldDocUrls(await sign(docs));
    setOpen(true);
  };

  const set = (k: keyof typeof emptyForm, v: any) => setForm(f => ({ ...f, [k]: v }));
  const totalPhotos = oldPaths.length + photos.length;

  const usePhoto = () => { if (pending) setPhotos(p => [...p, pending]); resetPhotoUi(); };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    if (isRep && !editId && !user?.agencyId) return setMsg({ type: 'err', text: 'Your account is not linked to an agency yet. Please contact your admin.' });
    if (!form.agency_id && !(isRep && !editId)) return setMsg({ type: 'err', text: 'Please select an agency' });
    if (!form.name.trim()) return setMsg({ type: 'err', text: 'Shop name is required' });
    if (!editId && !form.shop_type) return setMsg({ type: 'err', text: 'Please select the shop type' });
    if (!form.address.trim()) return setMsg({ type: 'err', text: 'Address line 1 is required' });
    if (!editId && !gps) return setMsg({ type: 'err', text: 'GPS location is required. Tap "Refresh GPS".' });
    if (!editId && totalPhotos === 0) return setMsg({ type: 'err', text: 'Take at least one photo of the shop' });
    setSaving(true);
    try {
      const uploaded: string[] = [];
      for (const f of photos) {
        const path = `${user?.id}/${crypto.randomUUID()}.jpg`;
        const { error: upErr } = await supabase.storage.from('shop-photos').upload(path, f, { contentType: 'image/jpeg' });
        if (upErr) throw upErr;
        uploaded.push(path);
      }
      const docUploaded: string[] = [];
      for (const f of docFiles) {
        const path = `${user?.id}/${crypto.randomUUID()}.jpg`;
        const { error: upErr } = await supabase.storage.from('shop-photos').upload(path, f, { contentType: 'image/jpeg' });
        if (upErr) throw upErr;
        docUploaded.push(path);
      }
      const payload: any = {
        ...form,
        ...(isRep && !editId ? { agency_id: user?.agencyId } : {}),
        document_paths: [...oldDocs, ...docUploaded],
        name: form.name.trim(),
        land_numbers: lands.map(l => l.trim()).filter(Boolean),
        mobile_numbers: mobiles.map(m => m.trim()).filter(Boolean),
        phone: mobiles.map(m => m.trim()).filter(Boolean)[0] || '',
        shop_class: form.shop_type || '',
        channel: form.channel || channelOf(form.shop_type) || '',
        route_id: form.route_id || null,
        photo_paths: [...oldPaths, ...uploaded],
        lat: gps?.lat ?? null, lng: gps?.lng ?? null,
      };
      if (gps && !editId) payload.gps_captured_at = new Date().toISOString();
      const { error } = editId
        ? await supabase.from('shops').update(payload).eq('id', editId)
        : await supabase.from('shops').insert([payload]);
      if (error) throw error;
      setOpen(false);
      if (isRep && !editId) { navigate('/sfa/shops'); return; }
      fetchShops();
    } catch (err: any) {
      setMsg({ type: 'err', text: err.message || 'Could not save the shop' });
    } finally {
      setSaving(false);
    }
  };

  const pendingCount = shops.filter(s => s.activation_status === 'PENDING').length;
  const shownShops = view === 'PENDING' ? shops.filter(s => s.activation_status === 'PENDING') : shops;
  const deleteShopForever = async (s: any) => {
    if (!window.confirm(`DELETE "${s.name}" permanently?\n\nThis cannot be undone. If the shop has bills or payments it cannot be deleted - use Close instead.`)) return;
    if ((window.prompt('Type the shop name to confirm:') || '').trim() !== String(s.name).trim()) { window.alert('Name did not match. Nothing was deleted.'); return; }
    const { error } = await supabase.from('shops').delete().eq('id', s.id);
    if (error) { window.alert(/foreign key|violates/i.test(error.message) ? 'This shop has bills / payments / history, so it cannot be deleted. Keep it CLOSED instead.' : error.message); return; }
    fetchShops();
  };

  const reopenShop = async (s: any) => {
    if (!window.confirm(`Re-open ${s.name}?`)) return;
    const { error } = await supabase.rpc('reopen_shop', { p_shop: s.id });
    if (error) { window.alert(error.message); return; }
    fetchShops();
  };

  const activate = async (s: any, status: 'ACTIVE' | 'REJECTED') => {
    let note: string | null = null;
    if (status === 'REJECTED') { note = window.prompt('Reason for rejecting (optional):'); if (note === null) return; }
    const { error } = await supabase.rpc('set_shop_activation', { p_id: s.id, p_status: status, p_note: note || null });
    if (error) { window.alert(error.message); return; }
    fetchShops();
  };
  const activeShops = shops.filter(s => s.activation_status === 'ACTIVE' || !s.activation_status).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Shops Management</h1>
          <p className="mt-1 text-sm text-gray-500">Manage retail outlets</p>
        </div>
        <div className="mt-4 md:mt-0">
          <Button variant="primary" icon={<Plus />} onClick={openNew}>Add Shop</Button>
        </div>
      </div>

      {canActivate && pendingCount > 0 && (
        <Link to="/shop-approvals" className="flex items-center justify-between gap-3 rounded-xl px-4 py-3 border bg-amber-50 border-amber-200 text-amber-800 font-semibold">
          <span>{pendingCount} new shop{pendingCount === 1 ? '' : 's'} registered by reps {pendingCount === 1 ? 'is' : 'are'} waiting for your approval</span>
          <span className="shrink-0 underline">Review →</span>
        </Link>
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <Card><CardContent className="p-6">
          <p className="text-sm text-gray-500">Total Shops</p>
          <h3 className="text-xl font-bold text-gray-900">{shops.length}</h3>
        </CardContent></Card>
        <Card><CardContent className="p-6">
          <p className="text-sm text-gray-500">Active Shops</p>
          <h3 className="text-xl font-bold text-gray-900">{activeShops}</h3>
        </CardContent></Card>
        <Card><CardContent className="p-6">
          <p className="text-sm text-gray-500">Agencies Linked</p>
          <h3 className="text-xl font-bold text-gray-900">{new Set(shops.map(s => s.agency_id)).size}</h3>
        </CardContent></Card>
      </div>

      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-3">
            <CardTitle>{view === 'PENDING' ? 'Waiting for activation' : 'All Shops'}</CardTitle>
            {pendingCount > 0 && (
              <button onClick={() => setView(v => (v === 'ALL' ? 'PENDING' : 'ALL'))} className={`h-8 px-3 rounded-full text-xs font-semibold ${view === 'PENDING' ? 'bg-slate-900 text-white' : 'bg-amber-100 text-amber-800'}`}>
                {view === 'PENDING' ? 'Show all' : `${pendingCount} pending activation`}
              </button>
            )}
          </div>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <p className="text-gray-500">Loading...</p>
          ) : shops.length === 0 ? (
            <p className="text-gray-500">No shops yet. Click "Add Shop" to create one.</p>
          ) : (
            <div className="space-y-3">
              {shownShops.map(shop => (
                <div key={shop.id} className="flex items-center justify-between gap-3 p-3 border rounded-lg">
                  <div className="flex items-center min-w-0">
                    {thumbs[shop.id]
                      ? <img src={thumbs[shop.id]} alt="" className="h-12 w-12 rounded object-cover shrink-0" />
                      : <div className="h-12 w-12 rounded bg-gray-100 flex items-center justify-center shrink-0"><Store className="h-5 w-5 text-gray-500" /></div>}
                    <div className="ml-3 min-w-0">
                      <p className="text-sm font-medium text-gray-900 truncate">{shop.name}{shop.activation_status === 'PENDING' && <span className="ml-2 px-1.5 py-0.5 text-[10px] rounded bg-amber-100 text-amber-800 font-semibold">PENDING</span>}{shop.activation_status === 'REJECTED' && <span className="ml-2 px-1.5 py-0.5 text-[10px] rounded bg-red-100 text-red-700 font-semibold">REJECTED</span>}{shop.is_closed && <span className="ml-2 px-1.5 py-0.5 text-[10px] rounded bg-slate-800 text-white font-semibold">CLOSED</span>}</p>
                      <p className="text-xs text-gray-500 flex items-center gap-1 truncate"><MapPin className="h-3 w-3 shrink-0" />{[shop.address, shop.area].filter(Boolean).join(', ') || '-'}</p>
                      <p className="text-xs text-gray-400 truncate">{[shop.phone, ...(shop.land_numbers || [])].filter(Boolean).join(' · ')}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className={`px-2 py-0.5 text-xs rounded-full ${shop.lat != null ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>{shop.lat != null ? 'GPS ✓' : 'No GPS'}</span>
                    {canActivate && shop.activation_status !== 'ACTIVE' && (
                      <>
                        <button onClick={() => activate(shop, 'ACTIVE')} className="h-8 px-2 rounded-lg bg-emerald-600 text-white text-xs font-semibold">Activate</button>
                        {shop.activation_status === 'PENDING' && <button onClick={() => activate(shop, 'REJECTED')} className="h-8 px-2 rounded-lg border border-red-300 text-red-700 text-xs font-semibold">Reject</button>}
                      </>
                    )}
                    {isSuper && <button onClick={() => deleteShopForever(shop)} className="h-8 px-2 rounded-lg border border-red-300 text-red-700 text-xs font-semibold" title="Permanent delete (Super Admin only)">Delete</button>}
                    {canActivate && shop.is_closed && <button onClick={() => reopenShop(shop)} className="h-8 px-2 rounded-lg border border-slate-300 text-slate-700 text-xs font-semibold">Re-open</button>}
                    <button onClick={() => openEdit(shop)} className="p-2 rounded-lg border border-slate-200 text-slate-600" aria-label="Edit"><Pencil size={16} /></button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {open && (
        <div className="fixed inset-0 bg-black/40 flex items-end md:items-center justify-center md:p-4 z-50">
          <div className="bg-white rounded-t-2xl md:rounded-lg w-full max-w-lg max-h-[95vh] overflow-y-auto">
            <div className="flex justify-between items-center p-4 border-b sticky top-0 bg-white z-10">
              <h2 className="font-bold text-lg">{editId ? 'Edit Shop' : 'New Shop'}</h2>
              <button onClick={() => setOpen(false)} aria-label="Close"><X className="h-5 w-5" /></button>
            </div>
            <form onSubmit={handleSubmit} className="p-4 md:p-6 pb-28 space-y-4">
              {isRep ? (
                user?.agencyId ? (
                  myAgency?.name
                    ? <div className="text-sm text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">Agency: <span className="font-semibold text-slate-900">{myAgency.name}</span></div>
                    : null
                ) : (
                  <div className="text-sm bg-red-50 text-red-700 border border-red-200 rounded-lg px-3 py-2">Your account is not linked to an agency yet. Please contact your admin.</div>
                )
              ) : (
              <div>
                <label className={labelCls}>Agency *</label>
                <select required className={inputCls} value={form.agency_id} onChange={e => set('agency_id', e.target.value)}>
                  <option value="">-- Select Agency --</option>
                  {agencies.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
                </select>
              </div>
              )}
              <div>
                <label className={labelCls}>Shop Name *</label>
                <input required className={inputCls} value={form.name} onChange={e => set('name', e.target.value)} />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className={labelCls}>Owner Name</label>
                  <input className={inputCls} value={form.owner_name} onChange={e => set('owner_name', e.target.value)} />
                </div>
                <div>
                  <label className={labelCls}>Purchasing Person</label>
                  <input className={inputCls} value={form.purchasing_person} onChange={e => set('purchasing_person', e.target.value)} />
                </div>
              </div>
              <div>
                <label className={labelCls}>Purchasing Person Phone</label>
                <input type="tel" inputMode="tel" className={inputCls} value={form.purchasing_person_phone} onChange={e => set('purchasing_person_phone', e.target.value)} />
              </div>

              <div>
                <label className={labelCls}>Mobile Numbers</label>
                <div className="space-y-2">
                  {mobiles.map((m, i) => (
                    <div key={i} className="flex gap-2">
                      <input type="tel" inputMode="tel" className={inputCls} value={m} placeholder="e.g. 0771234567"
                        onChange={e => setMobiles(arr => arr.map((x, k) => (k === i ? e.target.value : x)))} />
                      {mobiles.length > 1 && (
                        <button type="button" onClick={() => setMobiles(arr => arr.filter((_, k) => k !== i))} className="h-11 w-11 shrink-0 rounded-lg border border-slate-300 text-slate-500 flex items-center justify-center" aria-label="Remove"><Trash2 size={16} /></button>
                      )}
                    </div>
                  ))}
                  <button type="button" onClick={() => setMobiles(arr => [...arr, ''])} className="text-sm font-semibold text-sky-700 flex items-center gap-1"><Plus size={14} /> Add another mobile number</button>
                </div>
              </div>
              <div>
                <label className={labelCls}>Land Phone Numbers</label>
                <div className="space-y-2">
                  {lands.map((l, i) => (
                    <div key={i} className="flex gap-2">
                      <input type="tel" inputMode="tel" className={inputCls} value={l} placeholder="e.g. 0812223344"
                        onChange={e => setLands(arr => arr.map((x, k) => (k === i ? e.target.value : x)))} />
                      {lands.length > 1 && (
                        <button type="button" onClick={() => setLands(arr => arr.filter((_, k) => k !== i))} className="h-11 w-11 shrink-0 rounded-lg border border-slate-300 text-slate-500 flex items-center justify-center" aria-label="Remove"><Trash2 size={16} /></button>
                      )}
                    </div>
                  ))}
                  <button type="button" onClick={() => setLands(arr => [...arr, ''])} className="text-sm font-semibold text-sky-700 flex items-center gap-1"><Plus size={14} /> Add another land number</button>
                </div>
              </div>

              <div>
                <label className={labelCls}>Address Line 1 *</label>
                <input required className={inputCls} value={form.address} onChange={e => set('address', e.target.value)} />
              </div>
              <div>
                <label className={labelCls}>Address Line 2</label>
                <input className={inputCls} value={form.address_line2} onChange={e => set('address_line2', e.target.value)} />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className={labelCls}>Area{areaLocked ? ' (your sales area)' : ''}</label>
                  <input className={inputCls + (areaLocked ? ' bg-slate-100 text-slate-600' : '')} readOnly={areaLocked} value={form.area} onChange={e => set('area', e.target.value)} />
                </div>
                <div>
                  <label className={labelCls}>BR Number</label>
                  <input className={inputCls} value={form.br_number} onChange={e => set('br_number', e.target.value)} />
                </div>
              </div>
              <div>
                <label className={labelCls}>Route</label>
                <select className={inputCls} value={form.route_id} onChange={e => {
                  const id = e.target.value; set('route_id', id);
                  const r = routeOptions.find(x => x.id === id);
                  if (r?.name && !form.area) set('area', r.name);
                }}>
                  <option value="">-- Select Route --</option>
                  {form.route_id && !routeOptions.some(r => r.id === form.route_id) && <option value={form.route_id}>(current route)</option>}
                  {routeOptions.map(r => <option key={r.id} value={r.id}>{r.name || r.route_name || r.id}{r.day_of_week ? ` — ${r.day_of_week}` : ''}</option>)}
                </select>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div><label className={labelCls}>NIC Number</label><input className={inputCls} value={form.nic_number} onChange={e => set('nic_number', e.target.value)} /></div>
                <div><label className={labelCls}>Town</label>
                  {towns.length > 0 ? (
                    <select className={inputCls} value={form.town} onChange={e => set('town', e.target.value)}>
                      <option value="">-- Select Town --</option>
                      {(form.town && !towns.includes(form.town) ? [form.town, ...towns] : towns).map(tn => <option key={tn} value={tn}>{tn}</option>)}
                    </select>
                  ) : (
                    <input className={inputCls} value={form.town} onChange={e => set('town', e.target.value)} />
                  )}
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div><label className={labelCls}>Shop Type *</label>
                  <select className={inputCls} value={form.shop_type} onChange={e => {
                    const v = e.target.value; set('shop_type', v); set('shop_class', v);
                    const ch = channelOf(v); if (ch) set('channel', ch);
                  }}>
                    <option value="">-- Select Type --</option>
                    {form.shop_type && !SHOP_TYPES.some(g => g.items.includes(form.shop_type)) && <option value={form.shop_type}>{form.shop_type}</option>}
                    {SHOP_TYPES.map(g => (
                      <optgroup key={g.group} label={g.group}>{g.items.map(i => <option key={i} value={i}>{i}</option>)}</optgroup>
                    ))}
                  </select></div>
                <div><label className={labelCls}>Channel</label>
                  <select className={inputCls} value={form.channel} onChange={e => set('channel', e.target.value)}>
                    <option value="">-- Select --</option><option>General Trade</option><option>Modern Trade</option><option>Horeca</option><option>Institutional</option>
                  </select></div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className={labelCls}>Credit Limit</label>
                  <input type="number" min={0} className={inputCls} value={form.credit_limit} onChange={e => set('credit_limit', Number(e.target.value))} />
                </div>
                <div>
                  <label className={labelCls}>Credit Days</label>
                  <input type="number" min={0} className={inputCls} value={form.credit_days} onChange={e => set('credit_days', Number(e.target.value))} />
                </div>
              </div>
              <div>
                <label className={labelCls}>Special notes <span className="text-slate-400 font-normal">(delivery time, shop closed days, non-purchase days…)</span></label>
                <textarea rows={2} className={inputCls + ' h-auto py-2'} value={form.special_notes} onChange={e => set('special_notes', e.target.value)} />
              </div>

              <div className="rounded-xl border border-slate-200 p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-sm font-medium text-slate-800 flex items-center gap-2"><MapPin size={16} /> GPS location {!editId && '*'}</div>
                  <button type="button" onClick={getGps} disabled={gpsBusy} className="text-sm font-semibold text-sky-700 flex items-center gap-1 disabled:opacity-60">
                    <LocateFixed size={14} /> {gpsBusy ? 'Locating…' : 'Refresh GPS'}
                  </button>
                </div>
                {gps
                  ? <div className="text-sm text-emerald-700 flex items-center gap-2"><CheckCircle2 size={16} /> {gps.lat.toFixed(6)}, {gps.lng.toFixed(6)}</div>
                  : <div className="text-sm text-slate-500">{gpsBusy ? 'Getting your location…' : 'No location yet'}</div>}
                {gpsErr && <div className="text-xs text-red-600">{gpsErr}</div>}
              </div>

              <div className="rounded-xl border border-slate-200 p-3 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="text-sm font-medium text-slate-800 flex items-center gap-2"><Camera size={16} /> Shop photos {!editId && '*'}</div>
                  <span className="text-xs text-slate-500">{totalPhotos}/{MAX_PHOTOS}</span>
                </div>
                {totalPhotos > 0 && (
                  <div className="grid grid-cols-4 gap-2">
                    {oldPaths.map(p => (
                      <div key={p} className="relative aspect-square rounded-lg overflow-hidden bg-slate-100">
                        {oldUrls[p] && <img src={oldUrls[p]} alt="" className="h-full w-full object-cover" />}
                        <button type="button" onClick={() => setOldPaths(a => a.filter(x => x !== p))} className="absolute top-0.5 right-0.5 h-6 w-6 rounded-full bg-black/60 text-white flex items-center justify-center" aria-label="Remove"><X size={12} /></button>
                      </div>
                    ))}
                    {photos.map((_f, i) => (
                      <div key={i} className="relative aspect-square rounded-lg overflow-hidden bg-slate-100">
                        <img src={newUrls[i]} alt="" className="h-full w-full object-cover" />
                        <button type="button" onClick={() => setPhotos(a => a.filter((_, k) => k !== i))} className="absolute top-0.5 right-0.5 h-6 w-6 rounded-full bg-black/60 text-white flex items-center justify-center" aria-label="Remove"><X size={12} /></button>
                      </div>
                    ))}
                  </div>
                )}
                {showCam ? (
                  <div className="space-y-2">
                    <SelfieCapture key={camKey} facing="environment" onCapture={setPending} />
                    <div className="flex gap-2">
                      <button type="button" onClick={usePhoto} disabled={!pending} className="flex-1 h-11 rounded-xl bg-emerald-600 text-white font-semibold disabled:opacity-40">Use this photo</button>
                      <button type="button" onClick={resetPhotoUi} className="h-11 px-4 rounded-xl border border-slate-300 text-slate-700 font-semibold">{t('Cancel')}</button>
                    </div>
                  </div>
                ) : totalPhotos < MAX_PHOTOS && (
                  <button type="button" onClick={() => { setPending(null); setShowCam(true); }} className="w-full h-11 rounded-xl bg-slate-900 text-white font-semibold flex items-center justify-center gap-2"><Camera size={18} /> {totalPhotos ? 'Add another photo' : 'Take photo'}</button>
                )}
              </div>

              <DocPicker oldPaths={oldDocs} setOldPaths={setOldDocs} oldUrls={oldDocUrls} files={docFiles} setFiles={setDocFiles} max={3} />
              {isRep && !editId && <p className="text-xs text-slate-500">This shop will be sent to the company for activation. You can take orders now, but it cannot be billed until it is activated.</p>}

              {msg && (
                <div className={`flex items-start gap-2 rounded-xl px-4 py-3 text-sm ${msg.type === 'ok' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-red-50 text-red-700 border border-red-200'}`}>
                  {msg.type === 'ok' ? <CheckCircle2 size={18} /> : <AlertCircle size={18} />} {msg.text}
                </div>
              )}

              <div className="flex flex-col-reverse gap-2 pt-1 pr-14">
                <button type="button" onClick={() => setOpen(false)} className="h-11 px-4 text-gray-600 rounded-lg border border-slate-200">Cancel</button>
                <button type="submit" disabled={saving || (isRep && !editId && !user?.agencyId)} className="h-12 px-6 bg-blue-600 text-white rounded-lg font-bold disabled:opacity-60">{saving ? 'Saving…' : 'Save Shop'}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default ShopsDashboard;
