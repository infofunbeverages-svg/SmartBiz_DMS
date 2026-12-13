import React, { useCallback, useEffect, useState } from 'react';
import { Smartphone, Plus, QrCode, Ban, RotateCcw, Trash2, X, Printer, AlertCircle, CheckCircle2 } from 'lucide-react';
import qrcode from '../../lib/vendor/qrcode';
import { supabase } from '../../lib/supabase';
import { useAuthStore } from '../../lib/auth';
import { printHtml, esc } from '../../lib/printHtml';
import { UserRole } from '../../types/user';

interface Agency { id: string; name: string }
interface Company { id: string; name: string }
interface Device {
  id: string; agency_id: string; code: string; label: string | null; status: 'UNUSED' | 'ACTIVE' | 'REVOKED';
  device_name: string | null; activated_at: string | null; last_seen_at: string | null; created_at: string;
}

const inputCls = 'w-full h-11 px-3 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500 bg-white';
const qrSvg = (text: string) => {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  return qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
};
const statusCls: Record<string, string> = {
  UNUSED: 'bg-slate-100 text-slate-700',
  ACTIVE: 'bg-emerald-100 text-emerald-800',
  REVOKED: 'bg-red-100 text-red-700',
};
const when = (s: string | null) => (s ? new Date(s).toLocaleString() : '-');

const AppDevices: React.FC = () => {
  const { user } = useAuthStore();
  const [agencies, setAgencies] = useState<Agency[]>([]);
  const isSuper = user?.role === UserRole.SUPER_ADMIN;
  const [companies, setCompanies] = useState<Company[]>([]);
  const [companyId, setCompanyId] = useState('');
  const [agencyId, setAgencyId] = useState(user?.agencyId || '');
  const [rows, setRows] = useState<Device[]>([]);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [count, setCount] = useState('1');
  const [label, setLabel] = useState('');
  const [busy, setBusy] = useState(false);
  const [qrFor, setQrFor] = useState<Device | null>(null);

  // Super Admin: pick the company first, then one of ITS agencies.
  useEffect(() => {
    if (!isSuper) return;
    supabase.rpc('super_companies').then(({ data, error }) => {
      if (error) return setMsg({ type: 'err', text: error.message });
      const list = ((data as any[]) || []).map(c => ({ id: c.id, name: c.name })) as Company[];
      setCompanies(list);
      if (list.length === 1) setCompanyId(list[0].id);
    });
  }, [isSuper]);

  // Admin / Owner: the company is their own (RLS), so only their company's agencies are listed.
  useEffect(() => {
    if (isSuper) {
      setAgencyId('');
      if (!companyId) { setAgencies([]); return; }
      supabase.rpc('super_agencies', { p_company: companyId }).then(({ data, error }) => {
        if (error) return setMsg({ type: 'err', text: error.message });
        const list = ((data as any[]) || []).map(a => ({ id: a.id, name: a.name })) as Agency[];
        setAgencies(list);
        if (list.length === 1) setAgencyId(list[0].id);
      });
      return;
    }
    supabase.from('agencies').select('id, name').order('name').then(({ data }) => {
      const list = (data as Agency[]) || [];
      setAgencies(list);
      if (!agencyId && list.length === 1) setAgencyId(list[0].id);
    });
    // eslint-disable-next-line
  }, [isSuper, companyId]);

  const load = useCallback(async () => {
    if (!agencyId) { setRows([]); setLoading(false); return; }
    setLoading(true);
    const { data, error } = await supabase.from('app_devices').select('*').eq('agency_id', agencyId).order('created_at', { ascending: false });
    if (error) setMsg({ type: 'err', text: error.message + ' (did you run step32_app_devices.sql?)' });
    setRows((data as Device[]) || []);
    setLoading(false);
  }, [agencyId]);
  useEffect(() => { load(); }, [load]);

  const agencyName = (isSuper && companies.find(c => c.id === companyId) ? companies.find(c => c.id === companyId)!.name + ' · ' : '') + (agencies.find(a => a.id === agencyId)?.name || '');

  const generate = async () => {
    setMsg(null);
    const n = parseInt(count, 10);
    if (!agencyId) return setMsg({ type: 'err', text: 'Select an agency first' });
    if (!n || n < 1 || n > 20) return setMsg({ type: 'err', text: 'Enter 1 to 20 codes' });
    setBusy(true);
    const { error } = await supabase.rpc('create_device_codes', { p_agency: agencyId, p_count: n, p_label: label.trim() || null });
    setBusy(false);
    if (error) return setMsg({ type: 'err', text: error.message });
    setMsg({ type: 'ok', text: `${n} code(s) created` });
    setLabel('');
    load();
  };

  const act = async (d: Device, action: 'REVOKE' | 'RESET' | 'DELETE') => {
    const ask = action === 'REVOKE' ? 'Block this phone? It will not be able to log in.'
      : action === 'RESET' ? 'Reset this code? The current phone will be removed and the code can be used on a new phone.'
      : 'Delete this code?';
    if (!window.confirm(ask)) return;
    const { error } = await supabase.rpc('set_device_status', { p_id: d.id, p_action: action });
    if (error) return setMsg({ type: 'err', text: error.message });
    load();
  };

  const printCode = (d: Device) => {
    printHtml('App activation code', `
      <div style="text-align:center;font-family:sans-serif">
        <h2>SmartBiz SFA - Activation</h2>
        <div>${esc(agencyName)}${d.label ? ' · ' + esc(d.label) : ''}</div>
        <div style="width:240px;margin:16px auto">${qrSvg(d.code)}</div>
        <div style="font-size:28px;font-weight:bold;letter-spacing:2px">${esc(d.code)}</div>
        <p style="font-size:12px;color:#555">Open the app, enter this code once. One code works on one phone only.</p>
      </div>`);
  };

  return (
    <div className="p-4 md:p-6 max-w-4xl mx-auto space-y-4">
      <div className="flex items-center gap-3">
        <div className="h-11 w-11 rounded-xl bg-sky-600 text-white flex items-center justify-center"><Smartphone size={22} /></div>
        <div>
          <h1 className="text-2xl font-bold text-slate-900">App Devices</h1>
          <p className="text-sm text-slate-500">Each phone must be activated with a code before reps can log in. One code = one phone. An agency can have many phones.</p>
        </div>
      </div>

      {msg && (
        <div className={`flex items-start gap-2 rounded-xl px-4 py-3 text-sm ${msg.type === 'ok' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-red-50 text-red-700 border border-red-200'}`}>
          {msg.type === 'ok' ? <CheckCircle2 size={18} /> : <AlertCircle size={18} />} {msg.text}
        </div>
      )}

      <div className="card p-4 space-y-3">
        {isSuper && (
          <select className={inputCls} value={companyId} onChange={e => setCompanyId(e.target.value)}>
            <option value="">Select company…</option>
            {companies.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        )}
        {(!isSuper || companyId) && agencies.length !== 1 && (
          <select className={inputCls} value={agencyId} onChange={e => setAgencyId(e.target.value)}>
            <option value="">Select agency…</option>
            {agencies.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        )}
        {agencies.length === 1 && agencyId && (
          <div className="text-sm text-slate-600">Agency: <b>{agencies[0].name}</b></div>
        )}
        <div className="grid grid-cols-3 gap-2">
          <input className={inputCls} type="number" min={1} max={20} value={count} onChange={e => setCount(e.target.value)} placeholder="How many" />
          <input className={`${inputCls} col-span-2`} value={label} onChange={e => setLabel(e.target.value)} placeholder="Label (e.g. Kamal's phone) - optional" />
        </div>
        <button onClick={generate} disabled={busy} className="h-11 px-4 rounded-xl bg-sky-600 text-white font-semibold flex items-center gap-1 text-sm disabled:opacity-50">
          <Plus size={16} /> Generate activation code(s)
        </button>
      </div>

      {loading ? <p className="text-slate-500">Loading…</p> : !agencyId ? (
        <div className="card p-8 text-center text-slate-500">{isSuper && !companyId ? 'Select a company, then an agency.' : 'Select an agency.'}</div>
      ) : rows.length === 0 ? (
        <div className="card p-8 text-center text-slate-500">No codes yet. Generate one above.</div>
      ) : rows.map(d => (
        <div key={d.id} className="card p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="font-mono font-bold text-lg text-slate-900">{d.code}
              <span className={`ml-2 text-[11px] font-semibold px-2 py-0.5 rounded-full align-middle ${statusCls[d.status]}`}>{d.status}</span>
            </div>
            <div className="text-xs text-slate-500">
              {d.label ? `${d.label} · ` : ''}{d.device_name ? `${d.device_name} · ` : ''}
              {d.status === 'UNUSED' ? 'Not used yet' : `Activated ${when(d.activated_at)} · Last seen ${when(d.last_seen_at)}`}
            </div>
          </div>
          <div className="flex gap-2">
            <button title="Show QR" onClick={() => setQrFor(d)} className="h-10 w-10 rounded-lg border border-slate-300 flex items-center justify-center"><QrCode size={18} /></button>
            {d.status === 'ACTIVE' && <button title="Block phone" onClick={() => act(d, 'REVOKE')} className="h-10 w-10 rounded-lg border border-slate-300 flex items-center justify-center text-red-600"><Ban size={18} /></button>}
            {d.status !== 'UNUSED' && <button title="Reset (use on a new phone)" onClick={() => act(d, 'RESET')} className="h-10 w-10 rounded-lg border border-slate-300 flex items-center justify-center text-amber-600"><RotateCcw size={18} /></button>}
            <button title="Delete" onClick={() => act(d, 'DELETE')} className="h-10 w-10 rounded-lg border border-slate-300 flex items-center justify-center text-red-600"><Trash2 size={18} /></button>
          </div>
        </div>
      ))}

      {qrFor && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-xl w-full max-w-sm p-5 text-center space-y-3">
            <div className="flex justify-between items-center"><h2 className="font-bold">Activation code</h2><button onClick={() => setQrFor(null)}><X size={20} /></button></div>
            <div className="text-sm text-slate-500">{agencyName}{qrFor.label ? ` · ${qrFor.label}` : ''}</div>
            <div className="w-56 mx-auto" dangerouslySetInnerHTML={{ __html: qrSvg(qrFor.code) }} />
            <div className="font-mono font-bold text-2xl tracking-wider text-slate-900">{qrFor.code}</div>
            <button onClick={() => printCode(qrFor)} className="h-11 px-4 rounded-xl bg-slate-800 text-white font-semibold inline-flex items-center gap-2 text-sm"><Printer size={16} /> Print</button>
          </div>
        </div>
      )}
    </div>
  );
};

export default AppDevices;
