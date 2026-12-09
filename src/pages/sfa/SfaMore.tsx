import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { User as UserIcon, ArrowLeft, BarChart3, Boxes, Users, BookOpen, Bell, Wallet, CalendarOff, Target, MessageSquareWarning, ChevronRight, Search } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useAuthStore } from '../../lib/auth';
import { useI18n } from '../../lib/i18n';

const money = (n: number) => Number(n || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const Back: React.FC = () => { const nav = useNavigate(); return <button onClick={() => nav('/sfa/more')} className="text-sm font-semibold text-sky-700 flex items-center gap-1"><ArrowLeft size={14} /> Back</button>; };

export const SfaMore: React.FC = () => {
  const { t } = useI18n();
  const nav = useNavigate();
  const items: [string, string, React.ReactNode][] = [
    ['/profile', 'My profile', <UserIcon size={20} />],
    ['/sfa/reports', 'Report Tree', <BarChart3 size={20} />], ['/sfa/products', 'All Products', <Boxes size={20} />], ['/sfa/customers', 'All Customers', <Users size={20} />],
    ['/complaints', 'Complaints', <MessageSquareWarning size={20} />], ['/expense', 'Expenses', <Wallet size={20} />], ['/leave', 'Leave', <CalendarOff size={20} />],
    ['/targets', 'My targets', <Target size={20} />], ['/sfa/notifications', 'Notification settings', <Bell size={20} />], ['/sfa/guide', 'User guide', <BookOpen size={20} />],
  ];
  return (
    <div className="p-4 max-w-xl mx-auto space-y-2">
      <button onClick={() => nav('/sfa')} className="text-sm font-semibold text-sky-700 flex items-center gap-1"><ArrowLeft size={14} /> Home</button>
      <h1 className="text-xl font-bold text-slate-900 mb-2">{t('More')}</h1>
      {items.map(([to, label, icon]) => <Link key={to} to={to} className="card p-4 flex items-center gap-3 text-slate-800"><span className="text-teal-600">{icon}</span><span className="flex-1 font-medium">{t(label)}</span><ChevronRight size={18} className="text-slate-400" /></Link>)}
    </div>
  );
};

export const ReportTree: React.FC = () => {
  const { t } = useI18n();
  const items: [string, string, string][] = [
    ['/sfa/summary', 'Summary', 'Day-wise gross, discount, returns, nett, free'], ['/sfa/orders', 'My orders', 'Booked orders and their status'], ['/targets', 'Targets vs Achievement', 'Monthly targets and KPIs'],
    ['/collections', 'Collections', 'Payments received and cheques'], ['/returns', 'Returns', 'Sales returns'], ['/sfa/reminders', 'Reminders', 'Shop reminders'],
  ];
  return (
    <div className="p-4 max-w-xl mx-auto space-y-2"><Back /><h1 className="text-xl font-bold text-slate-900">{t('Report Tree')}</h1>
      {items.map(([to, l, d]) => <Link key={to} to={to} className="card p-4 block"><div className="font-semibold text-slate-900">{t(l)}</div><div className="text-xs text-slate-500">{d}</div></Link>)}
    </div>
  );
};

export const RepProducts: React.FC = () => {
  const { t } = useI18n(); const { user } = useAuthStore();
  const [rows, setRows] = useState<any[]>([]); const [q, setQ] = useState('');
  useEffect(() => {
    (async () => {
      const [p, s] = await Promise.all([supabase.from('products').select('id, name, sku, price').order('name').limit(1000), supabase.from('agency_stock').select('product_id, qty_on_hand, qty_reserved').eq('agency_id', (user as any)?.agencyId || '')]);
      const stock = Object.fromEntries(((s.data as any[]) || []).map(x => [x.product_id, Number(x.qty_on_hand) - Number(x.qty_reserved)]));
      setRows(((p.data as any[]) || []).map(x => ({ ...x, avail: stock[x.id] })));
    })();
  }, [user]);
  const shown = rows.filter(r => !q.trim() || `${r.name} ${r.sku || ''}`.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <div className="p-4 max-w-xl mx-auto space-y-3"><Back /><h1 className="text-xl font-bold text-slate-900">{t('All Products')}</h1>
      <div className="relative"><Search size={18} className="absolute left-3 top-3 text-slate-400" /><input className="w-full h-11 pl-10 pr-3 border border-slate-300 rounded-lg bg-white" placeholder="Search" value={q} onChange={e => setQ(e.target.value)} /></div>
      {shown.map(r => <div key={r.id} className="card p-3 flex items-center justify-between gap-3"><div className="min-w-0"><div className="font-semibold text-slate-900 truncate">{r.name}</div><div className="text-xs text-slate-400">{r.sku}</div></div><div className="text-right shrink-0"><div className="font-bold">Rs. {money(r.price)}</div>{r.avail !== undefined && <div className={`text-xs ${r.avail <= 0 ? 'text-red-600' : 'text-slate-500'}`}>stock {r.avail}</div>}</div></div>)}
    </div>
  );
};

export const RepCustomers: React.FC = () => {
  const { t } = useI18n(); const nav = useNavigate();
  const [rows, setRows] = useState<any[]>([]); const [q, setQ] = useState('');
  useEffect(() => { supabase.from('shops').select('id, name, customer_code, area, phone, outstanding, activation_status').order('name').limit(1000).then(({ data }) => setRows((data as any[]) || [])); }, []);
  const shown = rows.filter(r => !q.trim() || `${r.name} ${r.customer_code || ''} ${r.area || ''}`.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <div className="p-4 max-w-xl mx-auto space-y-3"><Back /><h1 className="text-xl font-bold text-slate-900">{t('All Customers')}</h1>
      <div className="relative"><Search size={18} className="absolute left-3 top-3 text-slate-400" /><input className="w-full h-11 pl-10 pr-3 border border-slate-300 rounded-lg bg-white" placeholder="Search name, code, area" value={q} onChange={e => setQ(e.target.value)} /></div>
      {shown.map(r => <button key={r.id} onClick={() => nav(`/sfa/shop/${r.id}`)} className="card w-full p-3 flex items-center justify-between gap-3 text-left"><div className="min-w-0"><div className="font-semibold text-slate-900 truncate">{r.name}{r.activation_status === 'PENDING' && <span className="ml-2 text-[10px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">PENDING</span>}</div><div className="text-xs text-slate-400 truncate">{[r.customer_code, r.area, r.phone].filter(Boolean).join(' · ')}</div></div><div className="text-right shrink-0 text-sm"><div className="text-[10px] text-slate-400">Outstanding</div><div className={Number(r.outstanding) > 0 ? 'font-bold text-red-600' : 'text-slate-600'}>{money(r.outstanding || 0)}</div></div></button>)}
    </div>
  );
};

export const NotificationSettings: React.FC = () => {
  const { t } = useI18n();
  const [sound, setSound] = useState(localStorage.getItem('sfa_pref_sound') !== '0');
  const [browser, setBrowser] = useState(localStorage.getItem('sfa_pref_browser') !== '0');
  const [perm, setPerm] = useState<string>('Notification' in window ? Notification.permission : 'unsupported');
  const flip = (key: string, v: boolean, set: (b: boolean) => void) => { set(v); localStorage.setItem(key, v ? '1' : '0'); };
  const ask = async () => { if ('Notification' in window) setPerm(await Notification.requestPermission()); };
  const Row: React.FC<{ label: string; v: boolean; on: (b: boolean) => void }> = ({ label, v, on }) => <label className="card p-4 flex items-center justify-between"><span className="font-medium text-slate-800">{label}</span><input type="checkbox" className="h-6 w-6 accent-slate-900" checked={v} onChange={e => on(e.target.checked)} /></label>;
  return (
    <div className="p-4 max-w-xl mx-auto space-y-3"><Back /><h1 className="text-xl font-bold text-slate-900">{t('Notification settings')}</h1>
      <Row label="Reminder sound" v={sound} on={b => flip('sfa_pref_sound', b, setSound)} />
      <Row label="Phone notifications for due reminders" v={browser} on={b => flip('sfa_pref_browser', b, setBrowser)} />
      <div className="card p-4 text-sm text-slate-600">Notification permission: <b>{perm}</b>{perm === 'default' && <button onClick={ask} className="ml-3 h-9 px-3 rounded-lg bg-slate-900 text-white text-sm font-semibold">Allow</button>}
        {perm === 'denied' && <div className="text-xs text-red-600 mt-1">Blocked. Allow notifications for this site in the browser settings.</div>}</div>
    </div>
  );
};

export const UserGuide: React.FC = () => {
  const { t } = useI18n();
  const steps: [string, string][] = [
    ['Start the day', 'Open Duty ON/OFF, take a selfie (or scan the agency QR) and enter the odometer. Then press START SALES TOUR on the home screen.'],
    ['Visit a shop', 'Choose the shop from the list (or scan its QR). Tap Place order → check the customer info → Normal or Special order.'],
    ['Special order', 'If you change a price, give a discount or add a free item, the order waits for approval. It cannot be delivered until it is approved.'],
    ['No sale?', 'Open the shop and tap Lost call, then choose the reason. You can also set a reminder to visit again.'],
    ['Collect money', 'Open the shop → Collect payment. Choose cash, cheque or bank transfer. A receipt PDF is created.'],
    ['Returns', 'Use Return request when the shop wants to return goods. The agency approves it and collects the goods.'],
    ['New shop', 'Tap the + button on the home screen, fill in the details, take photos and the shop documents. The company activates the shop before it can be billed.'],
    ['End the day', 'Press END SALES TOUR and switch Duty OFF.'],
  ];
  return (
    <div className="p-4 max-w-xl mx-auto space-y-3"><Back /><h1 className="text-xl font-bold text-slate-900">{t('User guide')}</h1>
      {steps.map(([h, d], i) => <div key={h} className="card p-4"><div className="font-semibold text-slate-900">{i + 1}. {h}</div><p className="text-sm text-slate-600 mt-1">{d}</p></div>)}
    </div>
  );
};
