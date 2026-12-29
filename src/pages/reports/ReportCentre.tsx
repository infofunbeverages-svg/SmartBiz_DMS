import React, { useCallback, useEffect, useState } from 'react';
import * as XLSX from 'xlsx';
import { supabase } from '../../lib/supabase';

const esc = (v: unknown) => String(v ?? '').replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
const box = 'border rounded px-2 py-1 bg-white text-sm';

const ReportCentre: React.FC = () => {
  const today = new Date().toLocaleDateString('en-CA');
  const [cos, setCos] = useState<any[]>([]);
  const [co, setCo] = useState('');
  const [list, setList] = useState<any[]>([]);
  const [key, setKey] = useState('daily_bills');
  const [from, setFrom] = useState(today.slice(0, 8) + '01');
  const [to, setTo] = useState(today);
  const [data, setData] = useState<any[][]>([]);
  const [admin, setAdmin] = useState(false);
  const [err, setErr] = useState('');
  const [reps, setReps] = useState<any[]>([]);
  const [rep, setRep] = useState('');
  useEffect(() => { setRep(''); if (co) supabase.from('profiles').select('id, full_name').eq('role', 'SALES_REP').eq('company_id', co).order('full_name').then(({ data }) => setReps(data || [])); }, [co]);

  useEffect(() => {
    Promise.all([supabase.from('companies').select('*').order('name'), supabase.rpc('get_my_company_id'), supabase.rpc('get_my_role')]).then(([c, mine, role]) => {
      setCos(c.data || []); setCo(mine.data || c.data?.[0]?.id || '');
      setAdmin(['SUPER_ADMIN', 'ADMIN'].includes(role.data));
    });
  }, []);
  const loadList = useCallback(() => { if (co) supabase.rpc('report_list', { p_company: co }).then(({ data, error }) => { setList(data || []); if (error) setErr(error.message); }); }, [co]);
  useEffect(loadList, [loadList]);
  useEffect(() => { setData([]); }, [co, key, from, to, rep]);

  const show = async () => {
    const r = await supabase.rpc('run_report', { p_key: key, p_from: from, p_to: to, p_company: co, ...(rep ? { p_rep: rep } : {}) });
    setErr(r.error?.message || ''); setData((r.data as any[][]) || []);
  };
  const company = cos.find(c => c.id === co) || {};
  const current = list.find(r => r.key === key);
  const title = `${current?.title || ''} (${from} to ${to})`;
  const [head = [], ...rows] = data;
  const cell = (v: any) => String(v ?? '').startsWith('https://') ? <a className="text-blue-700 underline" href={v} target="_blank" rel="noreferrer">Map</a> : String(v ?? '');

  const toggle = async (on: boolean) => {
    const { error } = await supabase.from('report_settings').upsert({ company_id: co, key, app_on: on });
    setErr(error?.message || ''); loadList();
  };
  const saveText = async (k: string, v: string) => {
    if (v === (company[k] || '')) return;
    const { error } = await supabase.from('companies').update({ [k]: v }).eq('id', co);
    if (error) setErr(error.message); else setCos(cos.map(c => c.id === co ? { ...c, [k]: v } : c));
  };
  const excel = () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([[company.name], [title], [], ...data]), 'Report');
    XLSX.writeFile(wb, `${key}_${from}_${to}.xlsx`);
  };
  const print = () => {
    const w = window.open('', '_blank');
    if (!w) return;
    const tr = (r: any[], t = 'td') => `<tr>${r.map(v => `<${t}>${String(v ?? '').startsWith('https://') ? `<a href="${esc(v)}">Map</a>` : esc(v)}</${t}>`).join('')}</tr>`;
    w.document.write(`<style>body{font:11px sans-serif}table{border-collapse:collapse;width:100%}td,th{border:1px solid #000;padding:4px}@page{size:A4 ${company.report_orientation === 'landscape' ? 'landscape' : 'portrait'}}</style>${company.logo_url ? `<img src="${esc(company.logo_url)}" style="height:60px;float:right">` : ''}<h2 style="margin:0">${esc(company.name)}</h2><div>${esc([company.address, company.phone, company.email].filter(Boolean).join(' | '))}</div><div>${esc(company.report_header)}</div><h3>${esc(title)}</h3><table>${tr(head, 'th')}${rows.map(r => tr(r)).join('')}</table><p>${esc(company.report_footer)}</p><div style="display:flex;justify-content:space-between;margin-top:50px">${String(company.report_sign || '').split(',').filter(x => x.trim()).map(x => `<div style="border-top:1px solid #000;padding:4px 20px">${esc(x.trim())}</div>`).join('')}</div>`);
    w.document.close(); w.onload = () => w.print();
  };

  return (
    <div className="p-4 space-y-3">
      <h1 className="text-xl font-bold">Reports</h1>
      <div className="flex flex-wrap gap-2 items-center">
        {cos.length > 1 && <select className={box} value={co} onChange={e => setCo(e.target.value)}>{cos.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select>}
        <select className={box} value={key} onChange={e => setKey(e.target.value)}>{list.map(r => <option key={r.key} value={r.key}>{r.title}</option>)}</select>
        <select className={box} value={rep} onChange={e => setRep(e.target.value)}><option value="">All reps + direct</option>{reps.map(r => <option key={r.id} value={r.id}>{r.full_name}</option>)}</select>
        <input type="date" className={box} value={from} onChange={e => setFrom(e.target.value)} />
        <input type="date" className={box} value={to} onChange={e => setTo(e.target.value)} />
        <button className={box} onClick={show}>Show</button>
        <button className={box} disabled={!rows.length} onClick={excel}>Excel</button>
        <button className={box} disabled={!rows.length} onClick={print}>Print / PDF</button>
      </div>
      {admin && current && <label className="flex gap-2 text-sm"><input type="checkbox" checked={current.app_on} onChange={e => toggle(e.target.checked)} />Show “{current.title}” in the rep app</label>}
      {admin && <div className="flex flex-wrap gap-2" key={co + cos.length}>
        {[['report_header', 'Print header line'], ['report_footer', 'Print footer line'], ['report_sign', 'Signature lines (comma separated)']].map(([k, l]) => <input key={k} className={`${box} flex-1 min-w-[200px]`} placeholder={l} defaultValue={company[k] || ''} onBlur={e => saveText(k, e.target.value)} />)}
      </div>}
      {admin && <div className="flex flex-wrap gap-2 text-sm items-center">
        <select className={box} value={company.report_orientation || 'portrait'} onChange={e => saveText('report_orientation', e.target.value)}><option value="portrait">Print portrait</option><option value="landscape">Print landscape</option></select>
        <label>No pay: basic ÷ <select className={box} value={company.nopay_divisor || 30} onChange={async e => { const v = Number(e.target.value); const { error } = await supabase.from('companies').update({ nopay_divisor: v }).eq('id', co); if (error) setErr(error.message); else setCos(cos.map(c => c.id === co ? { ...c, nopay_divisor: v } : c)); }}><option value={30}>30</option><option value={26}>26</option><option value={25}>25</option></select></label>
      </div>}
      {err && <p className="text-red-600">{err}</p>}
      {data.length > 0 && <div className="overflow-x-auto bg-white border rounded">
        <table className="w-full text-sm">
          <thead><tr>{head.map((h: string) => <th key={h} className="border p-1 text-left">{h}</th>)}</tr></thead>
          <tbody>{rows.map((r, i) => <tr key={i}>{r.map((v, j) => <td key={j} className="border p-1">{cell(v)}</td>)}</tr>)}</tbody>
        </table>
        {!rows.length && <p className="p-3">No data</p>}
      </div>}
    </div>
  );
};

export default ReportCentre;
