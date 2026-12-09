import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Shield, Building, Users, CreditCard, FileText, Package, Search, LogIn, Ban, PlayCircle, CalendarPlus, AlertCircle, CheckCircle2, UserCog, Store } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { switchCompany } from '../../lib/superAdmin';

interface Co {
  id: string; name: string; admins: number; users: number; agencies: number; blocked_agencies: number;
  plan: string | null; price: number | null; sub_status: string | null; period_end: string | null;
  sub: { state: 'ACTIVE' | 'GRACE' | 'BLOCKED'; days_left?: number; status?: string };
}

const badge = (c: Co) => {
  const s = c.sub || ({} as Co['sub']);
  if (s.state === 'BLOCKED') return { label: s.status === 'SUSPENDED' ? 'Blocked · suspended' : 'Blocked · payment overdue', cls: 'bg-red-100 text-red-700', rank: 0 };
  if (s.state === 'GRACE') return { label: 'Overdue · in grace', cls: 'bg-orange-100 text-orange-800', rank: 1 };
  if ((s.days_left ?? 99) <= 7) return { label: `Ends in ${s.days_left}d`, cls: 'bg-amber-100 text-amber-800', rank: 2 };
  if (s.status === 'TRIAL') return { label: `Trial · ${s.days_left}d left`, cls: 'bg-sky-100 text-sky-800', rank: 3 };
  return { label: 'Active', cls: 'bg-emerald-100 text-emerald-800', rank: 4 };
};

const Tile: React.FC<{ label: string; value: number | string; tone?: string; icon: React.ReactNode }> = ({ label, value, tone = 'text-slate-900', icon }) => (
  <div className="bg-white rounded-2xl border border-slate-200 p-3 shadow-sm">
    <div className="flex items-center gap-2 text-slate-500 text-xs font-medium">{icon}{label}</div>
    <div className={`mt-1 text-2xl font-bold ${tone}`}>{value}</div>
  </div>
);

const AdminDashboard: React.FC = () => {
  const [rows, setRows] = useState<Co[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [onlyAttention, setOnlyAttention] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase.rpc('super_companies');
    if (error) setMsg({ type: 'err', text: error.message + ' (did you run step30_super_admin_panel.sql?)' });
    setRows(((data as Co[]) || []).slice().sort((a, b) => badge(a).rank - badge(b).rank || a.name.localeCompare(b.name)));
    setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);

  const stats = useMemo(() => ({
    companies: rows.length,
    active: rows.filter(r => r.sub?.state === 'ACTIVE').length,
    grace: rows.filter(r => r.sub?.state === 'GRACE').length,
    blocked: rows.filter(r => r.sub?.state === 'BLOCKED').length,
    agencies: rows.reduce((n, r) => n + Number(r.agencies || 0), 0),
    blockedAgencies: rows.reduce((n, r) => n + Number(r.blocked_agencies || 0), 0),
    admins: rows.reduce((n, r) => n + Number(r.admins || 0), 0),
  }), [rows]);

  const shown = rows.filter(r => (!q || r.name.toLowerCase().includes(q.toLowerCase())) && (!onlyAttention || badge(r).rank <= 2));

  const run = async (id: string, fn: () => Promise<void>) => {
    setBusy(id); setMsg(null);
    try { await fn(); } catch (e: any) { setMsg({ type: 'err', text: e.message || String(e) }); }
    setBusy(null);
  };

  const toggleBlock = (c: Co) => run(c.id, async () => {
    const blocked = c.sub?.state === 'BLOCKED';
    if (!blocked && !window.confirm(`Block ${c.name}? All its users (admin, owners, reps) are blocked immediately.`)) return;
    const { data, error } = await supabase.rpc('set_company_blocked', { p_company: c.id, p_blocked: !blocked });
    if (error) throw error;
    if (blocked && (data as any)?.state === 'BLOCKED') {
      if (window.confirm(`${c.name} is un-suspended, but its paid period has also expired. Extend by 30 days now?`)) {
        const r = await supabase.rpc('extend_subscription', { p_company: c.id, p_days: 30 });
        if (r.error) throw r.error;
      }
    }
    setMsg({ type: 'ok', text: blocked ? `${c.name} unblocked.` : `${c.name} blocked.` });
    await load();
  });

  const extend = (c: Co) => run(c.id, async () => {
    if (!window.confirm(`Give ${c.name} 30 more days?`)) return;
    const { error } = await supabase.rpc('extend_subscription', { p_company: c.id, p_days: 30 });
    if (error) throw error;
    setMsg({ type: 'ok', text: `${c.name} extended by 30 days.` });
    await load();
  });

  const open = (c: Co) => run(c.id, async () => { await switchCompany(c.id); });

  const links: [string, string, string, React.ReactNode][] = [
    ['/admin/companies', 'Companies', 'Create companies, VAT', <Building key="a" size={22} />],
    ['/admin/admins', 'Company admins', 'Add / delete admins', <UserCog key="b" size={22} />],
    ['/admin/users', 'User management', 'All users, all companies', <Users key="u" size={22} />],
    ['/admin/subscriptions', 'Subscriptions', 'Plans, payments, block', <CreditCard key="c" size={22} />],
    ['/admin/agencies', 'Agencies', 'Block / unblock', <Store key="d" size={22} />],
    ['/admin/bill-templates', 'Bill templates', 'Invoice layouts', <FileText key="e" size={22} />],
    ['/admin/master-inventory', 'Master inventory', 'Master product list', <Package key="f" size={22} />],
  ];

  return (
    <div className="p-4 md:p-6 max-w-5xl mx-auto space-y-5">
      <div className="flex items-center gap-3">
        <div className="h-11 w-11 rounded-xl bg-gradient-to-br from-indigo-600 to-violet-600 text-white flex items-center justify-center"><Shield size={22} /></div>
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Super Admin Control Panel</h1>
          <p className="text-sm text-slate-500">Companies, admins, subscriptions and blocking. Day-to-day work (reps, routes, agencies) is done by each company's Admin.</p>
        </div>
      </div>

      {msg && (
        <div className={`flex items-start gap-2 rounded-xl px-4 py-3 text-sm ${msg.type === 'ok' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-red-50 text-red-700 border border-red-200'}`}>
          {msg.type === 'ok' ? <CheckCircle2 size={18} /> : <AlertCircle size={18} />} {msg.text}
        </div>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <Tile label="Companies" value={stats.companies} icon={<Building size={14} />} />
        <Tile label="Active" value={stats.active} tone="text-emerald-600" icon={<CheckCircle2 size={14} />} />
        <Tile label="Overdue (grace)" value={stats.grace} tone="text-orange-600" icon={<AlertCircle size={14} />} />
        <Tile label="Blocked" value={stats.blocked} tone="text-red-600" icon={<Ban size={14} />} />
        <Tile label="Agencies" value={stats.agencies} icon={<Store size={14} />} />
        <Tile label="Blocked agencies" value={stats.blockedAgencies} tone="text-red-600" icon={<Ban size={14} />} />
        <Tile label="Company admins" value={stats.admins} icon={<UserCog size={14} />} />
        <Tile label="Users (all)" value={rows.reduce((n, r) => n + Number(r.users || 0), 0)} icon={<Users size={14} />} />
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
        {links.map(([to, title, sub, icon]) => (
          <Link key={to} to={to} className="bg-white rounded-2xl border border-slate-200 p-3 shadow-sm flex items-center gap-3 hover:border-indigo-300">
            <span className="h-10 w-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">{icon}</span>
            <span className="min-w-0"><span className="block font-semibold text-slate-900 text-sm">{title}</span><span className="block text-xs text-slate-500 truncate">{sub}</span></span>
          </Link>
        ))}
      </div>

      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search company" className="w-full h-11 rounded-xl border border-slate-200 pl-10 pr-4 text-sm bg-white" />
          </div>
          <button onClick={() => setOnlyAttention(v => !v)} className={`h-11 px-4 rounded-xl border text-sm font-semibold ${onlyAttention ? 'bg-red-50 border-red-300 text-red-700' : 'border-slate-300 text-slate-700 bg-white'}`}>
            Needs attention
          </button>
        </div>

        {loading ? <p className="text-slate-500">Loading…</p> : shown.length === 0 ? (
          <p className="text-slate-500 text-sm">No companies found.</p>
        ) : shown.map(c => {
          const b = badge(c); const blocked = c.sub?.state === 'BLOCKED';
          return (
            <div key={c.id} className="card p-4 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="font-bold text-slate-900 truncate">{c.name}</div>
                  <div className="text-xs text-slate-500">{c.plan || 'No plan'}{c.price ? ` · Rs. ${Number(c.price).toLocaleString()}/mo` : ''}{c.period_end ? ` · paid until ${c.period_end}` : ''}</div>
                  <div className="text-xs text-slate-400 mt-0.5">{c.agencies} agencies{c.blocked_agencies ? ` (${c.blocked_agencies} blocked)` : ''} · {c.users} users · {c.admins} admin{c.admins === 1 ? '' : 's'}</div>
                </div>
                <span className={`px-2.5 py-1 text-xs rounded-full font-semibold whitespace-nowrap ${b.cls}`}>{b.label}</span>
              </div>
              <div className="flex flex-wrap gap-2">
                <button disabled={busy === c.id} onClick={() => open(c)} className="h-10 px-4 rounded-lg bg-slate-900 text-white text-sm font-semibold flex items-center gap-1 disabled:opacity-60"><LogIn size={15} /> Open company</button>
                <Link to={`/admin/admins?company=${c.id}`} className="h-10 px-4 rounded-lg border border-slate-300 text-slate-700 text-sm font-semibold flex items-center gap-1"><UserCog size={15} /> Admins</Link>
                <Link to="/admin/subscriptions" className="h-10 px-4 rounded-lg border border-slate-300 text-slate-700 text-sm font-semibold flex items-center gap-1"><CreditCard size={15} /> Plan</Link>
                <button disabled={busy === c.id} onClick={() => extend(c)} className="h-10 px-3 rounded-lg border border-slate-300 text-slate-700 text-sm font-semibold flex items-center gap-1 disabled:opacity-60"><CalendarPlus size={15} /> +30 days</button>
                <button disabled={busy === c.id} onClick={() => toggleBlock(c)}
                  className={`h-10 px-4 rounded-lg border text-sm font-semibold flex items-center gap-1 ml-auto disabled:opacity-60 ${blocked ? 'border-emerald-300 text-emerald-700' : 'border-red-300 text-red-700'}`}>
                  {blocked ? <><PlayCircle size={15} /> Unblock</> : <><Ban size={15} /> Block</>}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default AdminDashboard;
