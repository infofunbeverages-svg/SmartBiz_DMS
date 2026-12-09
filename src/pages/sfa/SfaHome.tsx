import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { LayoutDashboard, LayoutList, Plus, Navigation, Route as RouteIcon, ClipboardList, Power, Truck, Search, QrCode, MapPin, Bell, Undo2, MessageSquareWarning, Store, BarChart3, Target, Wallet, CalendarOff, CheckCircle2, XCircle, AlertCircle, Lock } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useAuthStore } from '../../lib/auth';
import { getPosition } from '../../lib/geo';
import QrScanner from '../../components/QrScanner';
import RepDashboard from '../../components/sfa/RepDashboard';
import { useI18n } from '../../lib/i18n';

const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const DAYS = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'];

const SfaTabs: React.FC<{ page: 'HOME' | 'SHOPS' }> = ({ page }) => {
  const { t } = useI18n();
  const tabs: [('HOME' | 'SHOPS'), string, string, React.ReactNode][] = [
    ['HOME', '/sfa', t('Home'), <LayoutDashboard size={16} />],
    ['SHOPS', '/sfa/shops', t('Shops'), <Store size={16} />],
  ];
  return (
    <div className="flex bg-slate-200 rounded-2xl p-1 gap-1">
      {tabs.map(([k, to, label, icon]) => (
        <Link key={k} to={to} replace className={`flex-1 h-10 rounded-xl text-sm font-semibold flex items-center justify-center gap-2 transition ${page === k ? 'bg-white text-indigo-700 shadow' : 'text-slate-500'}`}>{icon}{label}</Link>
      ))}
    </div>
  );
};

const SfaHome: React.FC<{ page?: 'HOME' | 'SHOPS' }> = ({ page = 'HOME' }) => {
  const { t } = useI18n();
  const { user } = useAuthStore();
  const navigate = useNavigate();
  const isRep = user?.role === 'SALES_REP';
  const showHome = isRep && page === 'HOME';
  const showShops = !isRep || page === 'SHOPS';
  const [shops, setShops] = useState<any[]>([]);
  const [visits, setVisits] = useState<any[]>([]);
  const [routes, setRoutes] = useState<any[]>([]);
  const [pos, setPos] = useState<{ lat: number; lng: number } | null>(null);
  const [optimized, setOptimized] = useState(false);
  const [tour, setTour] = useState<any | null>(null);
  const [onDuty, setOnDuty] = useState(false);
  const [due, setDue] = useState(0);
  const [requireQr, setRequireQr] = useState(false);
  const [routeId, setRouteId] = useState('');
  const [filter, setFilter] = useState<'ROUTE' | 'ALL'>('ROUTE');
  const [search, setSearch] = useState('');
  const [scanning, setScanning] = useState(false);
  const [manual, setManual] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const load = useCallback(async () => {
    if (!user) return;
    const [sh, vi, rt, tr, du, rem] = await Promise.all([
      supabase.from('shops').select('*').order('name'),
      supabase.from('sfa_visits').select('shop_id, status').eq('sales_rep_id', user.id).eq('visit_date', today()),
      supabase.rpc('my_routes_today'),
      supabase.from('sfa_tours').select('*').eq('sales_rep_id', user.id).eq('tour_date', today()).order('started_at', { ascending: false }).limit(1),
      supabase.from('duty_logs').select('status').eq('sales_rep_id', user.id).eq('duty_date', today()).order('recorded_at', { ascending: false }).limit(1),
      supabase.from('shop_reminders').select('id', { count: 'exact', head: true }).eq('sales_rep_id', user.id).eq('status', 'PENDING').lte('remind_at', new Date().toISOString()),
    ]);
    if (sh.error) setMsg({ type: 'err', text: sh.error.message });
    if (rt.error) { const fb = await supabase.from('routes').select('*').eq('sales_rep_id', user.id); (rt as any).data = fb.data; }
    setShops(sh.data || []); setVisits(vi.data || []); setRoutes(rt.data || []);
    const t = (tr.data || [])[0] || null;
    setTour(t && t.status === 'ACTIVE' ? t : null);
    setOnDuty(du.data?.[0]?.status === 'ON');
    setDue(rem.count || 0);
    setRouteId(prev => {
      if (prev) return prev;
      if (t?.route_id) return t.route_id;
      const todays = (rt.data || []).find((r: any) => String(r.day_of_week || '').toUpperCase() === DAYS[new Date().getDay()]);
      return todays?.id || '';
    });
    if (user.agencyId) {
      const { data: ag } = await supabase.from('agencies').select('require_shop_qr').eq('id', user.agencyId).maybeSingle();
      setRequireQr(!!ag?.require_shop_qr);
    }
  }, [user]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { getPosition().then(p => setPos({ lat: p.coords.latitude, lng: p.coords.longitude })).catch(() => {}); }, []);

  const visitState = useMemo(() => {
    const m = new Map<string, 'P' | 'L'>();
    visits.forEach(v => { if (v.status === 'PRODUCTIVE') m.set(v.shop_id, 'P'); else if (!m.has(v.shop_id)) m.set(v.shop_id, 'L'); });
    return m;
  }, [visits]);

  const list = useMemo(() => {
    let l = shops;
    if (filter === 'ROUTE' && routeId) l = l.filter(s => s.route_id === routeId);
    const q = search.trim().toLowerCase();
    if (q) l = l.filter(s => [s.name, s.owner_name, s.area, s.address].some((x: any) => x?.toLowerCase().includes(q)));
    if (optimized && pos) {
      // nearest-neighbour order starting from where the rep is standing
      const withGps = l.filter(s => s.lat != null && s.lng != null), without = l.filter(s => s.lat == null || s.lng == null);
      const out: any[] = []; let cur = pos; const left = [...withGps];
      while (left.length) {
        let bi = 0, bd = Infinity;
        left.forEach((s, i) => { const d = km(cur.lat, cur.lng, Number(s.lat), Number(s.lng)); if (d < bd) { bd = d; bi = i; } });
        const nx = left.splice(bi, 1)[0]; out.push(nx); cur = { lat: Number(nx.lat), lng: Number(nx.lng) };
      }
      return [...out, ...without];
    }
    return l;
  }, [shops, filter, routeId, search, optimized, pos]);

  const km = (a: number, b: number, c: number, d: number) => {
    const R = 6371, rad = Math.PI / 180, dLat = (c - a) * rad, dLng = (d - b) * rad;
    const x = Math.sin(dLat / 2) ** 2 + Math.cos(a * rad) * Math.cos(c * rad) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(x));
  };
  const productive = [...visitState.values()].filter(v => v === 'P').length;
  const lost = [...visitState.values()].filter(v => v === 'L').length;

  const startTour = async () => {
    if (!user) return;
    if (!onDuty) return setMsg({ type: 'err', text: t('Start your duty first (Duty On).') });
    setBusy(true); setMsg(null);
    try {
      const pos = await getPosition();
      const { error } = await supabase.from('sfa_tours').insert({
        company_id: user.companyId, agency_id: user.agencyId || null, sales_rep_id: user.id,
        route_id: routeId || null, start_lat: pos.coords.latitude, start_lng: pos.coords.longitude,
      });
      if (error) throw error;
      setMsg({ type: 'ok', text: t('Sales tour started.') });
      await load();
    } catch (e: any) { setMsg({ type: 'err', text: e.message }); }
    setBusy(false);
  };

  const endTour = async () => {
    if (!tour) return;
    if (!confirm(t('End today\'s sales tour?'))) return;
    setBusy(true); setMsg(null);
    try {
      const pos = await getPosition();
      const { error } = await supabase.from('sfa_tours').update({
        ended_at: new Date().toISOString(), end_lat: pos.coords.latitude, end_lng: pos.coords.longitude, status: 'ENDED',
      }).eq('id', tour.id);
      if (error) throw error;
      setMsg({ type: 'ok', text: t('Sales tour ended. Good work!') });
      await load();
    } catch (e: any) { setMsg({ type: 'err', text: e.message }); }
    setBusy(false);
  };

  const openShop = (id: string) => {
    if (isRep && !tour) return setMsg({ type: 'err', text: t('Start your sales tour first.') });
    navigate(`/sfa/shop/${id}`);
  };

  const resolveCode = async (code: string) => {
    setScanning(false);
    const c = code.trim(); if (!c) return;
    const found = shops.find(s => s.qr_code === c);
    if (found) return openShop(found.id);
    const { data } = await supabase.from('shops').select('id').eq('qr_code', c).maybeSingle();
    if (data) openShop(data.id); else setMsg({ type: 'err', text: t('This QR code does not match any of your shops') });
  };

  const tile = 'rounded-2xl bg-white border border-slate-200 p-3 flex flex-col items-center gap-1 text-sm font-medium text-slate-700 relative';

  return (
    <div className="p-4 md:p-6 max-w-2xl mx-auto space-y-4">
      {!isRep && (
        <>
          <div>
            <h1 className="text-2xl font-bold text-slate-900">{t('Sell (SFA)')}</h1>
            <p className="text-sm text-slate-500">{t('Choose a shop to create a bill.')}</p>
          </div>
          {msg && (
            <div className={`flex items-start gap-2 rounded-xl px-4 py-3 text-sm ${msg.type === 'ok' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-red-50 text-red-700 border border-red-200'}`}>
              {msg.type === 'ok' ? <CheckCircle2 size={18} /> : <AlertCircle size={18} />} {msg.text}
            </div>
          )}
        </>
      )}
      {isRep && <SfaTabs page={page} />}
      {isRep && (
        <>
      {showHome && (<>
      <div className="rounded-3xl p-5 text-white bg-gradient-to-br from-[#162f55] to-[#0a1730] shadow-lg">
        <div className="text-sm opacity-80">{t('Hello')} {user?.name || ''} · {today()}</div>
        <div className="mt-1 flex gap-6">
          <div><div className="text-3xl font-extrabold">{visitState.size}</div><div className="text-xs opacity-80">{t('Visited')}</div></div>
          <div><div className="text-3xl font-extrabold text-emerald-300">{productive}</div><div className="text-xs opacity-80">{t('Productive')}</div></div>
          <div><div className="text-3xl font-extrabold text-amber-300">{lost}</div><div className="text-xs opacity-80">{t('Lost calls')}</div></div>
        </div>
        <div className="mt-3 text-sm flex items-center gap-2"><Power size={16} /> {onDuty ? t('On duty') : t('Off duty')}
          {!onDuty && <Link to="/duty" className="underline font-semibold ml-1">{t('Start duty')}</Link>}</div>
      </div>

      <RepDashboard />
      </>)}
      {msg && (
        <div className={`flex items-start gap-2 rounded-xl px-4 py-3 text-sm ${msg.type === 'ok' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-red-50 text-red-700 border border-red-200'}`}>
          {msg.type === 'ok' ? <CheckCircle2 size={18} /> : <AlertCircle size={18} />} {msg.text}
        </div>
      )}

      {showHome && (
        <Link to="/sfa/shops" className={`flex items-center justify-between rounded-2xl border px-4 py-3 text-sm font-semibold ${tour ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-red-50 border-red-200 text-red-800'}`}>
          <span className="flex items-center gap-2"><Truck size={18} /> {tour ? t('Sales tour in progress') : t('Sales tour not started')}</span>
          <span>{tour ? t('Open shops') : t('Start tour')} →</span>
        </Link>
      )}
      {showHome && (<>
      {due > 0 && (
        <Link to="/sfa/reminders" className="flex items-center gap-2 rounded-xl bg-red-50 border border-red-200 text-red-700 px-4 py-3 text-sm font-semibold">
          <Bell size={18} /> {t(due > 1 ? '{n} reminders due — tap to open' : '{n} reminder due — tap to open', { n: due })}
        </Link>
      )}

      <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
        <Link to="/sfa/orders" className={tile}><ClipboardList size={22} />{t('My orders')}</Link>
        <Link to="/duty" className={tile}><Power size={22} />{t('Duty')}</Link>
        <Link to="/sfa/reminders" className={tile}><Bell size={22} />{t('Reminders')}{due > 0 && <span className="absolute top-1 right-2 bg-red-600 text-white text-[10px] rounded-full px-1.5">{due}</span>}</Link>
        <Link to="/returns" className={tile}><Undo2 size={22} />{t('Returns')}</Link>
        <Link to="/shops?new=1" className={tile}><Store size={22} />{t('Register shop')}</Link>
        <Link to="/targets" className={tile}><Target size={22} />{t('My targets')}</Link>
        <Link to="/expense" className={tile}><Wallet size={22} />{t('Expenses')}</Link>
        <Link to="/leave" className={tile}><CalendarOff size={22} />{t('Leave')}</Link>
        <Link to="/sfa/route-request" className={tile}><RouteIcon size={22} />{t('Route request')}</Link>
        <Link to="/sfa/more" className={tile}><LayoutList size={22} />{t('More')}</Link>
        <Link to="/sfa/summary" className={tile}><BarChart3 size={22} />{t('My summary')}</Link>
        <Link to="/complaints" className={tile}><MessageSquareWarning size={22} />{t('Complaints')}</Link>
      </div>


      </>)}
      {showShops && (<>
      {tour ? (
        <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3"><Truck className="text-emerald-700" />
            <div><div className="font-bold text-emerald-800">{t('Sales tour in progress')}</div>
              <div className="text-xs text-emerald-700">{t('Started {time}', { time: new Date(tour.started_at).toLocaleTimeString() })}</div></div></div>
          <button disabled={busy} onClick={endTour} className="h-10 px-4 rounded-xl bg-red-600 text-white font-semibold text-sm disabled:opacity-60">{t('End tour')}</button>
        </div>
      ) : (
        <div className="rounded-2xl bg-red-50 border border-red-200 p-4 space-y-3">
          <div className="flex items-center gap-3"><Truck className="text-red-700" /><div className="font-bold text-red-800">{t('START SALES TOUR')}</div></div>
          {routes.length > 0 && (
            <select value={routeId} onChange={e => setRouteId(e.target.value)} className="w-full h-11 rounded-xl border border-red-200 bg-white px-3 text-sm">
              <option value="">{t('All shops (no route)')}</option>
              {routes.map(r => <option key={r.id} value={r.id}>{r.name || r.route_name || r.id}{r.day_of_week ? ` — ${r.day_of_week}` : ''}</option>)}
            </select>
          )}
          <button disabled={busy} onClick={startTour} className="w-full h-12 rounded-xl bg-slate-900 text-white font-semibold disabled:opacity-60">{busy ? t('Please wait…') : t('Start tour')}</button>
        </div>
      )}

      </>)}
        </>
      )}

      {showShops && (
      <div className="card p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-bold text-slate-900">{t('Shops')}</h2>
          {requireQr && <span className="flex items-center gap-1 text-xs font-semibold text-amber-700 bg-amber-50 border border-amber-200 rounded-full px-3 py-1"><Lock size={12} /> {t('QR scan required')}</span>}
        </div>

        {scanning ? <QrScanner onResult={resolveCode} onClose={() => setScanning(false)} /> : (
          <div className="grid grid-cols-2 gap-2">
            <button onClick={() => setScanning(true)} className="h-11 rounded-xl bg-slate-900 text-white font-semibold flex items-center justify-center gap-2"><QrCode size={18} /> {t('Touch to scan outlet')}</button>
            <button onClick={() => { if (!pos) setMsg({ type: 'err', text: t('Turn on GPS to optimise the order.') }); else setOptimized(o => !o); }} className={`h-11 rounded-xl font-semibold flex items-center justify-center gap-2 ${optimized ? 'bg-teal-500 text-white' : 'bg-slate-200 text-slate-800'}`}><Navigation size={18} /> {t('Optimize')}</button>
          </div>
        )}

        {requireQr ? (
          <div className="flex gap-2">
            <input value={manual} onChange={e => setManual(e.target.value)} placeholder={t('Type the code under the QR (SB-XXXXXXXXXX)')}
              className="flex-1 h-11 rounded-xl border border-slate-200 px-3 text-sm" />
            <button onClick={() => resolveCode(manual)} className="h-11 px-4 rounded-xl border border-slate-300 font-semibold">{t('Go')}</button>
          </div>
        ) : (
          <>
            <div className="relative">
              <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input value={search} onChange={e => setSearch(e.target.value)} placeholder={t('Search shop, owner, area')}
                className="w-full h-11 rounded-xl border border-slate-200 pl-10 pr-4 text-sm" />
            </div>
            {routeId && (
              <div className="grid grid-cols-2 gap-2">
                {(['ROUTE', 'ALL'] as const).map(f => (
                  <button key={f} onClick={() => setFilter(f)} className={`h-9 rounded-xl text-sm font-semibold border ${filter === f ? 'bg-sky-50 border-sky-300 text-blue-700' : 'border-slate-200 text-slate-600'}`}>
                    {f === 'ROUTE' ? t('This route') : t('All shops')}
                  </button>
                ))}
              </div>
            )}
            <ul className="divide-y divide-slate-100">
              {list.length === 0 && <li className="py-6 text-center text-sm text-slate-500">{t('No shops found')}</li>}
              {list.map(s => {
                const st = visitState.get(s.id);
                return (
                  <li key={s.id} className="flex items-center gap-2">
                    <button onClick={() => openShop(s.id)} className="flex-1 min-w-0 text-left py-3 flex items-center gap-3">
                      <div className="h-10 w-10 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center"><Store size={18} /></div>
                      <div className="flex-1 min-w-0">
                        <div className="font-semibold text-slate-900 truncate">{s.name}</div>
                        {s.customer_code && <div className="text-[11px] text-slate-400 truncate">{t('Customer Code')} : {s.customer_code}</div>}
                        {s.activation_status === 'PENDING' && <div className="text-[11px] font-semibold text-amber-600">{t('Waiting for admin approval · orders only, no billing yet')}</div>}
                        {s.activation_status === 'REJECTED' && <div className="text-[11px] font-semibold text-red-600">{t('Rejected by admin')}</div>}
                        <div className="text-xs text-slate-500 truncate">{[s.address, s.area].filter(Boolean).join(' · ')}</div>
                        {pos && s.lat != null && s.lng != null && <div className="text-[11px] text-slate-400">{km(pos.lat, pos.lng, Number(s.lat), Number(s.lng)).toFixed(1)} Km</div>}
                      </div>
                      {st === 'P' && <span className="text-xs font-semibold text-emerald-600 flex items-center gap-1"><CheckCircle2 size={14} /> {t('Order')}</span>}
                      {st === 'L' && <span className="text-xs font-semibold text-amber-600 flex items-center gap-1"><XCircle size={14} /> {t('Lost')}</span>}
                    </button>
                    {s.lat != null && s.lng != null && (
                      <a href={`https://www.google.com/maps/dir/?api=1&destination=${s.lat},${s.lng}`} target="_blank" rel="noreferrer" className="p-2 text-red-500"><MapPin size={22} /></a>
                    )}
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>
      )}
      {isRep && showShops && <Link to="/shops?new=1" className="fixed bottom-6 right-6 h-14 w-14 rounded-full bg-teal-500 text-white shadow-lg flex items-center justify-center z-40" aria-label="Add shop"><Plus size={26} /></Link>}
    </div>
  );
};

export default SfaHome;
