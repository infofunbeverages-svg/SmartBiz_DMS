import React, { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';

const empty = { name: '', address: '', phone: '', email: '', website: '', reg_no: '', logo_url: '', lunch_rate: '', lunch_min_hours: '6' };
const fields: [keyof typeof empty, string][] = [
  ['name', 'Company name'], ['address', 'Address'], ['phone', 'Phone'],
  ['email', 'Email'], ['website', 'Website'], ['reg_no', 'Business reg. no'], ['lunch_rate', 'Lunch allowance per working day (Rs.)'], ['lunch_min_hours', 'Minimum duty hours to get lunch allowance'],
];

/** Shrinks the picked image so it can be stored with the company row. */
const shrink = (file: File) => new Promise<string>((resolve, reject) => {
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.onload = () => {
    const k = Math.min(1, 300 / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    URL.revokeObjectURL(url);
    resolve(c.toDataURL('image/png'));
  };
  img.onerror = () => reject(new Error('Cannot read this image'));
  img.src = url;
});

/** Company details used as report headings (Super Admin and company Admin). */
const CompanyProfileSettings: React.FC<{ companyId?: string }> = ({ companyId }) => {
  const [form, setForm] = useState(empty);
  const [loaded, setLoaded] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [hasInv, setHasInv] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!companyId) return;
    supabase.from('companies').select('name, address, phone, email, website, reg_no, logo_url, lunch_rate, lunch_min_hours, has_inventory').eq('id', companyId).single()
      .then(({ data, error }) => {
        if (error || !data) { setMsg('Error: ' + (error?.message || 'Company not found')); return; }
        const d = data as any;
        setForm(Object.fromEntries(Object.keys(empty).map(k => [k, d[k] || ''])) as typeof empty);
        setHasInv(d.has_inventory === true);
        setLoaded(true);
      });
  }, [companyId]);

  if (!companyId) return null;

  const pickLogo = async (f?: File) => {
    if (!f) return;
    try { const logo_url = await shrink(f); setForm(v => ({ ...v, logo_url })); }
    catch (e: any) { setMsg('Error: ' + e.message); }
  };

  const save = async () => {
    if (!form.name.trim()) { setMsg('Error: Company name is required'); return; }
    setBusy(true); setMsg(null);
    const { data, error } = await supabase.from('companies').update({ ...form, lunch_rate: Number(form.lunch_rate) || 0, lunch_min_hours: Number(form.lunch_min_hours) || 0, has_inventory: hasInv }).eq('id', companyId).select('id');
    setBusy(false);
    setMsg(error ? 'Error: ' + error.message : data?.length ? 'Saved' : 'Error: You cannot edit this company');
  };

  return (
    <section className="bg-white rounded-xl shadow-sm border p-5 space-y-3">
      <h2 className="font-semibold text-gray-800">Company details (report heading)</h2>
      {fields.map(([k, label]) => (
        <div key={k}>
          <label className="text-xs text-gray-600">{label}</label>
          <input className="w-full p-2 border rounded" value={form[k]} onChange={e => setForm({ ...form, [k]: e.target.value })} />
        </div>
      ))}
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={hasInv} onChange={e => setHasInv(e.target.checked)} />
        The main company keeps its own stock (agencies can order from the company)
      </label>
      <div>
        <label className="text-xs text-gray-600">Logo</label>
        {form.logo_url && <img src={form.logo_url} alt="Company logo" className="h-16 my-1 object-contain" />}
        <input type="file" accept="image/*" className="block text-sm" onChange={e => pickLogo(e.target.files?.[0])} />
      </div>
      <button onClick={save} disabled={busy || !loaded} className="h-10 px-4 rounded-xl bg-slate-900 text-white text-sm font-semibold disabled:opacity-50">
        {busy ? 'Saving...' : 'Save'}
      </button>
      {msg && <p className={`text-sm ${msg === 'Saved' ? 'text-green-600' : 'text-red-600'}`}>{msg}</p>}
    </section>
  );
};

export default CompanyProfileSettings;
