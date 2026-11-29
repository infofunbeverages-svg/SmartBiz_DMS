import React, { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';

/** VAT / tax switch for the user's own company (Super Admin and company Admin). */
const CompanyVatSettings: React.FC<{ companyId?: string }> = ({ companyId }) => {
  const [name, setName] = useState('');
  const [on, setOn] = useState(false);
  const [rate, setRate] = useState('18');
  const [reg, setReg] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!companyId) return;
    supabase.from('companies').select('name, vat_enabled, vat_rate, vat_reg_no').eq('id', companyId).single()
      .then(({ data }) => {
        if (!data) return;
        setName(data.name || ''); setOn(!!data.vat_enabled); setRate(String(data.vat_rate ?? 18)); setReg(data.vat_reg_no || '');
      });
  }, [companyId]);

  if (!companyId) return null;

  const save = async () => {
    setBusy(true); setMsg(null);
    const { error } = await supabase.from('companies')
      .update({ vat_enabled: on, vat_rate: Number(rate) || 0, vat_reg_no: reg || null }).eq('id', companyId);
    setBusy(false);
    setMsg(error ? 'Error: ' + error.message : 'Saved');
  };

  return (
    <section className="bg-white rounded-xl shadow-sm border p-5 space-y-3">
      <h2 className="font-semibold text-gray-800">VAT / Tax — {name || 'My company'}</h2>
      <label className="flex items-center justify-between text-sm font-medium">
        <span>{on ? 'VAT is ON (bills can include VAT)' : 'VAT is OFF (VAT option hidden on bills)'}</span>
        <input type="checkbox" className="h-5 w-5" checked={on} onChange={e => setOn(e.target.checked)} />
      </label>
      {on && (
        <div className="grid grid-cols-2 gap-3">
          <div><label className="text-xs text-gray-600">Default VAT %</label>
            <input type="number" className="w-full p-2 border rounded" value={rate} onChange={e => setRate(e.target.value)} /></div>
          <div><label className="text-xs text-gray-600">VAT Reg. No</label>
            <input className="w-full p-2 border rounded" value={reg} onChange={e => setReg(e.target.value)} /></div>
        </div>
      )}
      <button onClick={save} disabled={busy} className="h-10 px-4 rounded-xl bg-slate-900 text-white text-sm font-semibold disabled:opacity-50">
        {busy ? 'Saving...' : 'Save'}
      </button>
      {msg && <p className={`text-sm ${msg === 'Saved' ? 'text-green-600' : 'text-red-600'}`}>{msg}</p>}
    </section>
  );
};

export default CompanyVatSettings;
