import React, { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import qrcode from '../../lib/vendor/qrcode';

const MODES: [string, string][] = [['ANY', 'QR or selfie'], ['QR', 'QR code only'], ['SELFIE', 'Selfie only']];
const qrSvg = (text: string) => { const q = qrcode(0, 'M'); q.addData(text); q.make(); return q.createSvgTag({ cellSize: 4, margin: 2, scalable: true }); };
const newToken = () => crypto.randomUUID().replace(/-/g, '');
const esc = (v: string) => v.replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);

/** Agency duty QR codes and the verification rule for Duty ON. */
const DutyQr: React.FC = () => {
  const [agencies, setAgencies] = useState<any[]>([]);
  const [err, setErr] = useState('');

  const load = async () => {
    const { data, error } = await supabase.from('agencies').select('id, name, qr_token, duty_verify, tour_start_qr').order('name');
    if (error) setErr(error.message); else { setErr(''); setAgencies(data || []); }
  };
  useEffect(() => { load(); }, []);

  const save = async (id: string, patch: Record<string, string | boolean>) => {
    const { data, error } = await supabase.from('agencies').update(patch).eq('id', id).select('id');
    if (error || !data?.length) setErr(error?.message || 'Not saved: no permission'); else await load();
  };

  const print = (a: any) => {
    const w = window.open('', '_blank');
    if (!w) { setErr('Allow pop-ups to print'); return; }
    w.document.write(`<style>body{font-family:Arial;text-align:center;padding:30px}svg{width:360px;height:360px}</style>
      <h2>${esc(a.name)}</h2><p>Duty ON QR code</p>${qrSvg('SBDUTY:' + a.qr_token)}`);
    w.document.close(); w.focus(); w.print();
  };

  return (
    <div className="p-4 space-y-4">
      <h1 className="text-2xl font-bold">Duty QR codes</h1>
      <p className="text-sm text-slate-600">Print the QR and keep it at the agency. A rep can turn Duty ON by scanning it, only on a device approved for that agency.</p>
      {err && <p className="text-red-600 text-sm">{err}</p>}
      <div className="grid gap-4 sm:grid-cols-2">
        {agencies.map(a => (
          <div key={a.id} className="bg-white border rounded-xl p-4 space-y-2">
            <p className="font-semibold">{a.name}</p>
            {a.qr_token
              ? <div className="w-40 h-40" dangerouslySetInnerHTML={{ __html: qrSvg('SBDUTY:' + a.qr_token) }} />
              : <p className="text-sm text-red-600">No QR yet. Press New QR.</p>}
            <label className="block text-sm">Duty ON verification
              <select className="block border rounded p-1 mt-1" value={a.duty_verify || 'ANY'} onChange={e => save(a.id, { duty_verify: e.target.value })}>
                {MODES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={!!a.tour_start_qr} onChange={e => save(a.id, { tour_start_qr: e.target.checked })} /> Tour: rep must scan the QR of the first shop to start and the last shop to end
            </label>
            <div className="flex gap-2">
              {a.qr_token && <button className="px-3 py-1 rounded bg-slate-900 text-white text-sm" onClick={() => print(a)}>Print</button>}
              <button className="px-3 py-1 rounded border text-sm" onClick={() => { if (!a.qr_token || window.confirm('The old printed QR will stop working. Continue?')) save(a.id, { qr_token: newToken() }); }}>New QR</button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

export default DutyQr;
