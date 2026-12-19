import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Download, AlertCircle, Printer, FileSpreadsheet } from 'lucide-react';
import * as XLSX from 'xlsx';
import { supabase } from '../../lib/supabase';
import { useAuthStore } from '../../lib/auth';
import { UserRole } from '../../types/user';
import { Col, REPORTS } from './reportDefs';

const inputCls = 'w-full h-11 px-3 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500 bg-white';
const pad = (n: number) => String(n).padStart(2, '0');
const fmt = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const monthStart = (back = 0) => fmt(new Date(new Date().getFullYear(), new Date().getMonth() - back, 1));
const monthEnd = (back = 0) => fmt(new Date(new Date().getFullYear(), new Date().getMonth() - back + 1, 0));
const COMPANY_ROLES: string[] = [UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.ACCOUNTANT, UserRole.SALES_MANAGER, UserRole.SALES_ADMIN, UserRole.AREA_SALES_MANAGER, UserRole.REGIONAL_MANAGER];

const cell = (v: any, type?: Col['type']): string => {
  if (v === null || v === undefined || v === '') return '-';
  switch (type) {
    case 'money': return Number(v).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    case 'int': return Number(v).toLocaleString(undefined, { maximumFractionDigits: 2 });
    case 'pct': return `${Number(v)}%`;
    case 'bool': return v ? 'Yes' : 'No';
    case 'datetime': { const d = new Date(v); return isNaN(+d) ? String(v) : `${fmt(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}`; }
    default: return String(v);
  }
};

const ReportViewer: React.FC = () => {
  const { key } = useParams();
  const def = REPORTS.find(r => r.key === key);
  const { user } = useAuthStore();
  const showAgency = !!def?.agency && !!user && COMPANY_ROLES.includes(user.role as string);
  const [agencies, setAgencies] = useState<{ id: string; name: string }[]>([]);
  const [agencyId, setAgencyId] = useState('');
  const [from, setFrom] = useState(monthStart());
  const [to, setTo] = useState(fmt(new Date()));
  const [by, setBy] = useState(def?.by?.[0]?.value || '');
  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => { setBy(def?.by?.[0]?.value || ''); setRows([]); }, [key]);   // eslint-disable-line
  useEffect(() => {
    if (!showAgency) return;
    supabase.from('agencies').select('id, name').order('name').then(({ data }) => setAgencies((data as any[]) || []));
  }, [showAgency]);

  const run = useCallback(async () => {
    if (!def) return;
    setLoading(true); setErr('');
    const args: Record<string, any> = {};
    if (def.range) { args.p_from = from; args.p_to = to; }
    args.p_agency = agencyId || null;
    if (def.by) args.p_by = by;
    const { data, error } = await supabase.rpc(def.rpc, args);
    if (error) { setErr(error.message + ' (did you run step21_reports.sql?)'); setRows([]); }
    else setRows((data as any[]) || []);
    setLoading(false);
  }, [def, from, to, agencyId, by]);
  useEffect(() => { run(); }, [run]);

  const cols = useMemo(() => (def ? def.columns(by) : []), [def, by]);
  const sums = useMemo(() => {
    const s: Record<string, number> = {};
    cols.filter(c => c.sum).forEach(c => { s[c.key] = rows.reduce((a, r) => a + Number(r[c.key] || 0), 0); });
    return s;
  }, [cols, rows]);

  const csv = () => {
    const lines = [cols.map(c => c.label), ...rows.map(r => cols.map(c => (c.type === 'money' || c.type === 'int' ? r[c.key] ?? '' : cell(r[c.key], c.type))))];
    const text = lines.map(l => l.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    const url = URL.createObjectURL(new Blob([text], { type: 'text/csv' }));
    const a = document.createElement('a'); a.href = url; a.download = `${def!.key}-${fmt(new Date())}.csv`; a.click(); URL.revokeObjectURL(url);
  };

  const tableData = () => [cols.map(c => c.label), ...rows.map(r => cols.map(c => (c.type === 'money' || c.type === 'int' ? (r[c.key] ?? '') : cell(r[c.key], c.type))))];
  const excel = () => {
    const ws = XLSX.utils.aoa_to_sheet([[def!.title], [`${from} to ${to}`], [], ...tableData()]);
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'Report');
    XLSX.writeFile(wb, `${def!.key}-${fmt(new Date())}.xlsx`);
  };
  const esc = (v: unknown) => String(v ?? '').replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
  const printPdf = () => {
    const w = window.open('', '_blank');
    if (!w) { setErr('Allow pop-ups to print'); return; }
    const [head, ...body] = tableData();
    w.document.write(`<style>@page{size:A4 landscape;margin:10mm}body{font:11px Arial}table{border-collapse:collapse;width:100%}td,th{border:1px solid #444;padding:2px 5px;text-align:left}</style>
      <h2>${esc(def!.title)}</h2><p>${esc(from)} to ${esc(to)} · ${rows.length} rows</p>
      <table><tr>${head.map(h => `<th>${esc(h)}</th>`).join('')}</tr>${body.map(r => `<tr>${r.map(v => `<td>${esc(v)}</td>`).join('')}</tr>`).join('')}</table>`);
    w.document.close(); w.focus(); w.print();
  };

  if (!def) return <div className="p-6"><Link to="/reports" className="text-sky-700 font-semibold">← Reports</Link><p className="mt-4 text-slate-500">Report not found.</p></div>;
  const preset = (a: string, b: string) => () => { setFrom(a); setTo(b); };

  return (
    <div className="p-4 md:p-6 max-w-6xl mx-auto space-y-4">
      <div>
        <Link to="/reports" className="text-sm font-semibold text-sky-700 flex items-center gap-1"><ArrowLeft size={14} /> Reports</Link>
        <h1 className="text-2xl font-bold text-slate-900 mt-1">{def.title}</h1>
        <p className="text-sm text-slate-500">{def.desc}</p>
      </div>

      <div className="card p-4 space-y-3">
        {def.range && (
          <>
            <div className="flex gap-2 overflow-x-auto">
              <button onClick={preset(fmt(new Date()), fmt(new Date()))} className="h-9 px-3 rounded-full border border-slate-300 text-sm font-semibold whitespace-nowrap">Today</button>
              <button onClick={preset(monthStart(), fmt(new Date()))} className="h-9 px-3 rounded-full border border-slate-300 text-sm font-semibold whitespace-nowrap">This month</button>
              <button onClick={preset(monthStart(1), monthEnd(1))} className="h-9 px-3 rounded-full border border-slate-300 text-sm font-semibold whitespace-nowrap">Last month</button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="block"><span className="block text-sm font-medium mb-1">From</span><input type="date" className={inputCls} value={from} onChange={e => setFrom(e.target.value)} /></label>
              <label className="block"><span className="block text-sm font-medium mb-1">To</span><input type="date" className={inputCls} value={to} onChange={e => setTo(e.target.value)} /></label>
            </div>
          </>
        )}
        {def.by && (
          <div className="flex gap-2 overflow-x-auto">
            {def.by.map(o => <button key={o.value} onClick={() => setBy(o.value)} className={`h-9 px-4 rounded-full text-sm font-semibold whitespace-nowrap ${by === o.value ? 'bg-slate-900 text-white' : 'border border-slate-300 text-slate-700'}`}>{o.label}</button>)}
          </div>
        )}
        {showAgency && (
          <select className={inputCls} value={agencyId} onChange={e => setAgencyId(e.target.value)}>
            <option value="">All agencies</option>
            {agencies.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        )}
      </div>

      {err && <div className="flex items-start gap-2 rounded-xl px-4 py-3 text-sm bg-red-50 text-red-700 border border-red-200"><AlertCircle size={18} /> {err}</div>}

      <div className="card p-3">
        <div className="flex items-center justify-between mb-2">
          <div className="text-sm text-slate-500">{loading ? 'Loading…' : `${rows.length} row${rows.length === 1 ? '' : 's'}`}</div>
          {rows.length > 0 && (
            <div className="flex gap-4">
              <button onClick={excel} className="text-sm font-semibold text-emerald-700 flex items-center gap-1"><FileSpreadsheet size={14} /> Excel</button>
              <button onClick={csv} className="text-sm font-semibold text-sky-700 flex items-center gap-1"><Download size={14} /> CSV</button>
              <button onClick={printPdf} className="text-sm font-semibold text-slate-700 flex items-center gap-1"><Printer size={14} /> Print / PDF</button>
            </div>
          )}
        </div>
        {rows.length === 0 && !loading ? <p className="text-sm text-slate-500 py-4">No data for this selection.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-slate-500 uppercase">
                  {cols.map(c => <th key={c.key} className={`py-2 pr-3 whitespace-nowrap ${c.type === 'money' || c.type === 'int' || c.type === 'pct' ? 'text-right' : ''}`}>{c.label}</th>)}
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i} className="border-t border-slate-100">
                    {cols.map(c => (
                      <td key={c.key} className={`py-2 pr-3 ${c.type === 'money' || c.type === 'int' || c.type === 'pct' ? 'text-right whitespace-nowrap' : ''} ${c.type === 'bool' && r[c.key] ? 'text-red-600 font-semibold' : ''}`}>{cell(r[c.key], c.type)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
              {Object.keys(sums).length > 0 && rows.length > 0 && (
                <tfoot>
                  <tr className="border-t-2 border-slate-300 font-bold">
                    {cols.map((c, i) => <td key={c.key} className={`py-2 pr-3 ${c.sum ? 'text-right whitespace-nowrap' : ''}`}>{i === 0 ? 'Total' : c.sum ? cell(sums[c.key], c.type) : ''}</td>)}
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

export default ReportViewer;
