import React, { useEffect, useRef, useState } from 'react';
import { FileText, Upload, Trash2, Eye, Save, RotateCcw, CheckCircle2, AlertCircle } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useAuthStore } from '../../lib/auth';
import { BillConfig, DEFAULT_CONFIG, PAGE_LABELS, PageSize, SAMPLE_BILL, renderBills } from '../../lib/billTemplate';

const inputCls = 'w-full h-11 px-3 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500 bg-white';
const areaCls = 'w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500 bg-white';

const Section: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <div className="card p-4 md:p-5 space-y-3">
    <h3 className="font-bold text-slate-900">{title}</h3>
    {children}
  </div>
);
const Field: React.FC<{ label: string; hint?: string; children: React.ReactNode }> = ({ label, hint, children }) => (
  <label className="block">
    <span className="block text-sm font-medium text-slate-800 mb-1">{label}</span>
    {children}
    {hint && <span className="block text-xs text-slate-500 mt-1">{hint}</span>}
  </label>
);
const Toggle: React.FC<{ label: string; value: boolean; onChange: (v: boolean) => void }> = ({ label, value, onChange }) => (
  <label className="flex items-center justify-between gap-3 py-1.5 text-sm text-slate-800">
    <span>{label}</span>
    <input type="checkbox" className="h-5 w-5 accent-slate-900" checked={value} onChange={e => onChange(e.target.checked)} />
  </label>
);

/** Shrinks a picked image to a small data-URL so it can live in the template row. */
const resizeImage = (file: File): Promise<string> => new Promise((resolve, reject) => {
  const img = new Image();
  const url = URL.createObjectURL(file);
  img.onload = () => {
    const scale = Math.min(1, 600 / img.width, 300 / img.height);
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
    c.getContext('2d')?.drawImage(img, 0, 0, c.width, c.height);
    URL.revokeObjectURL(url);
    resolve(c.toDataURL(file.type === 'image/png' ? 'image/png' : 'image/jpeg', 0.9));
  };
  img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not read the image')); };
  img.src = url;
});

const BillTemplates: React.FC = () => {
  const { user } = useAuthStore();
  const [companies, setCompanies] = useState<any[]>([]);
  const [agencies, setAgencies] = useState<any[]>([]);
  const [companyId, setCompanyId] = useState('');
  const [agencyId, setAgencyId] = useState('');          // '' = company default
  const [cfg, setCfg] = useState<BillConfig>({ ...DEFAULT_CONFIG });
  const [logo, setLogo] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const up = <K extends keyof BillConfig>(k: K, v: BillConfig[K]) => setCfg(c => ({ ...c, [k]: v }));

  useEffect(() => {
    (async () => {
      const [c, a] = await Promise.all([
        supabase.from('companies').select('id, name').order('name'),
        supabase.from('agencies').select('id, name, company_id').order('name'),
      ]);
      setCompanies(c.data || []); setAgencies(a.data || []);
      if (c.data?.length) setCompanyId(c.data[0].id);
    })();
  }, []);

  useEffect(() => {
    if (!companyId) return;
    (async () => {
      setLoading(true); setMsg(null);
      let q = supabase.from('bill_templates').select('*').eq('company_id', companyId);
      q = agencyId ? q.eq('agency_id', agencyId) : q.is('agency_id', null);
      const { data, error } = await q.maybeSingle();
      if (error) setMsg({ type: 'err', text: error.message + ' (did you run step18_shop_details_bill_template.sql?)' });
      setCfg({ ...DEFAULT_CONFIG, ...((data as any)?.config || {}) });
      setLogo((data as any)?.logo_data || null);
      setLoading(false);
    })();
  }, [companyId, agencyId]);

  // live preview (debounced)
  useEffect(() => {
    const id = setTimeout(() => {
      try {
        const url = renderBills([SAMPLE_BILL], cfg, logo).output('bloburl').toString();
        setPreviewUrl(prev => { if (prev) URL.revokeObjectURL(prev); return url; });
      } catch (e) { /* ignore preview errors while typing */ }
    }, 700);
    return () => clearTimeout(id);
  }, [cfg, logo]);

  const onLogo = async (f?: File | null) => {
    if (!f) return;
    try { setLogo(await resizeImage(f)); } catch (e: any) { setMsg({ type: 'err', text: e.message }); }
    if (fileRef.current) fileRef.current.value = '';
  };

  const save = async () => {
    if (!companyId) return;
    setSaving(true); setMsg(null);
    try {
      let q = supabase.from('bill_templates').select('id').eq('company_id', companyId);
      q = agencyId ? q.eq('agency_id', agencyId) : q.is('agency_id', null);
      const { data: ex } = await q.maybeSingle();
      const row = { company_id: companyId, agency_id: agencyId || null, config: cfg, logo_data: logo, updated_by: user?.id, updated_at: new Date().toISOString() };
      const { error } = ex?.id
        ? await supabase.from('bill_templates').update(row).eq('id', ex.id)
        : await supabase.from('bill_templates').insert([row]);
      if (error) throw error;
      setMsg({ type: 'ok', text: 'Template saved. New bills will use it.' });
    } catch (e: any) {
      setMsg({ type: 'err', text: e.message || 'Could not save' });
    } finally { setSaving(false); }
  };

  const resetDefault = () => { if (window.confirm('Reset all fields to the built-in default? (not saved until you press Save)')) { setCfg({ ...DEFAULT_CONFIG }); setLogo(null); } };
  const agencyOptions = agencies.filter(a => a.company_id === companyId);
  const num = (k: keyof BillConfig, min: number, max: number) => (e: React.ChangeEvent<HTMLInputElement>) =>
    up(k, Math.min(max, Math.max(min, Number(e.target.value) || 0)) as any);

  return (
    <div className="p-4 md:p-6 max-w-7xl mx-auto space-y-5">
      <div className="flex items-center gap-3">
        <div className="h-11 w-11 rounded-xl bg-slate-900 text-white flex items-center justify-center"><FileText size={22} /></div>
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Bill Templates</h1>
          <p className="text-sm text-slate-500">Design the printed bill for each company or agency</p>
        </div>
      </div>

      <div className="card p-4 grid grid-cols-1 md:grid-cols-2 gap-3">
        <Field label="Company">
          <select className={inputCls} value={companyId} onChange={e => { setCompanyId(e.target.value); setAgencyId(''); }}>
            {companies.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>
        <Field label="Applies to" hint="An agency template overrides the company default for that agency only.">
          <select className={inputCls} value={agencyId} onChange={e => setAgencyId(e.target.value)}>
            <option value="">All agencies (company default)</option>
            {agencyOptions.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </Field>
      </div>

      {msg && (
        <div className={`flex items-start gap-2 rounded-xl px-4 py-3 text-sm ${msg.type === 'ok' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-red-50 text-red-700 border border-red-200'}`}>
          {msg.type === 'ok' ? <CheckCircle2 size={18} /> : <AlertCircle size={18} />} {msg.text}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className={`space-y-4 ${loading ? 'opacity-50 pointer-events-none' : ''}`}>
          <Section title="Page">
            <Field label="Page size">
              <select className={inputCls} value={cfg.pageSize} onChange={e => up('pageSize', e.target.value as PageSize)}>
                {(Object.keys(PAGE_LABELS) as PageSize[]).map(k => <option key={k} value={k}>{PAGE_LABELS[k]}</option>)}
              </select>
            </Field>
            {cfg.pageSize === 'CUSTOM' && (
              <div className="grid grid-cols-2 gap-3">
                <Field label="Width (mm)"><input type="number" className={inputCls} value={cfg.customW} onChange={num('customW', 40, 400)} /></Field>
                <Field label="Height (mm)"><input type="number" className={inputCls} value={cfg.customH} onChange={num('customH', 60, 600)} /></Field>
              </div>
            )}
            {['A4', 'A5', 'LETTER'].includes(cfg.pageSize) && (
              <Field label="Orientation">
                <select className={inputCls} value={cfg.orientation} onChange={e => up('orientation', e.target.value as any)}>
                  <option value="portrait">Portrait</option><option value="landscape">Landscape</option>
                </select>
              </Field>
            )}
            <div className="grid grid-cols-3 gap-3">
              <Field label="Margin (mm)"><input type="number" className={inputCls} value={cfg.margin} onChange={num('margin', 3, 30)} /></Field>
              <Field label="Font size"><input type="number" className={inputCls} value={cfg.fontSize} onChange={num('fontSize', 6, 16)} /></Field>
              <Field label="Accent colour"><input type="color" className="w-full h-11 rounded-lg border border-slate-300 p-1 bg-white" value={cfg.accent} onChange={e => up('accent', e.target.value)} /></Field>
            </div>
          </Section>

          <Section title="Logo">
            <div className="flex items-center gap-3">
              <div className="h-20 w-32 rounded-lg border border-dashed border-slate-300 flex items-center justify-center bg-slate-50 overflow-hidden">
                {logo ? <img src={logo} alt="logo" className="max-h-full max-w-full object-contain" /> : <span className="text-xs text-slate-400">No logo</span>}
              </div>
              <div className="flex flex-col gap-2">
                <button type="button" onClick={() => fileRef.current?.click()} className="h-10 px-4 rounded-lg bg-slate-900 text-white text-sm font-semibold flex items-center gap-2"><Upload size={16} /> Upload logo</button>
                {logo && <button type="button" onClick={() => setLogo(null)} className="h-10 px-4 rounded-lg border border-slate-300 text-sm font-semibold text-slate-700 flex items-center gap-2"><Trash2 size={16} /> Remove</button>}
              </div>
              <input ref={fileRef} type="file" accept="image/png,image/jpeg" className="hidden" onChange={e => onLogo(e.target.files?.[0])} />
            </div>
            <Toggle label="Print logo on bills" value={cfg.showLogo} onChange={v => up('showLogo', v)} />
            <div className="grid grid-cols-2 gap-3">
              <Field label="Logo position">
                <select className={inputCls} value={cfg.logoAlign} onChange={e => up('logoAlign', e.target.value as any)}>
                  <option value="left">Left</option><option value="center">Centre</option><option value="right">Right</option>
                </select>
              </Field>
              <Field label="Logo height (mm)"><input type="number" className={inputCls} value={cfg.logoHeight} onChange={num('logoHeight', 5, 50)} /></Field>
            </div>
          </Section>

          <Section title="Header">
            <Field label="Business name" hint="Leave empty to print the agency name.">
              <input className={inputCls} value={cfg.companyName} onChange={e => up('companyName', e.target.value)} />
            </Field>
            <Field label="Tagline"><input className={inputCls} value={cfg.tagline} onChange={e => up('tagline', e.target.value)} /></Field>
            <Field label="Address (one line per row)"><textarea rows={3} className={areaCls} value={cfg.address} onChange={e => up('address', e.target.value)} /></Field>
            <Field label="Phone numbers"><input className={inputCls} value={cfg.phones} placeholder="011 2345678 / 077 1234567" onChange={e => up('phones', e.target.value)} /></Field>
            <Field label="Email / website"><input className={inputCls} value={cfg.email} onChange={e => up('email', e.target.value)} /></Field>
            <Field label="Extra header lines" hint="e.g. VAT Reg No, BR No — one per line."><textarea rows={2} className={areaCls} value={cfg.extraHeader} onChange={e => up('extraHeader', e.target.value)} /></Field>
            <Field label="Header alignment">
              <select className={inputCls} value={cfg.headerAlign} onChange={e => up('headerAlign', e.target.value as any)}>
                <option value="left">Left</option><option value="center">Centre</option><option value="right">Right</option>
              </select>
            </Field>
          </Section>

          <Section title="Titles & labels">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Invoice title"><input className={inputCls} value={cfg.titleInvoice} onChange={e => up('titleInvoice', e.target.value)} /></Field>
              <Field label="Delivery bill title"><input className={inputCls} value={cfg.titleDelivery} onChange={e => up('titleDelivery', e.target.value)} /></Field>
            </div>
            <Field label="Payment receipt title"><input className={inputCls} value={cfg.titleReceipt} onChange={e => up('titleReceipt', e.target.value)} /></Field>
            <Field label="Copy label" hint='e.g. "Customer copy" (optional)'><input className={inputCls} value={cfg.copyLabel} onChange={e => up('copyLabel', e.target.value)} /></Field>
          </Section>

          <Section title="What to show">
            <Toggle label="Agency name (when business name is set)" value={cfg.showAgencyName} onChange={v => up('showAgencyName', v)} />
            <Toggle label="Shop address" value={cfg.showShopAddress} onChange={v => up('showShopAddress', v)} />
            <Toggle label="Shop phone numbers" value={cfg.showShopPhone} onChange={v => up('showShopPhone', v)} />
            <Toggle label="Shop BR number" value={cfg.showShopBr} onChange={v => up('showShopBr', v)} />
            <Toggle label="Sales rep name" value={cfg.showRep} onChange={v => up('showRep', v)} />
            <Toggle label="Payment method" value={cfg.showPayment} onChange={v => up('showPayment', v)} />
            <Toggle label="Item numbers" value={cfg.showItemNo} onChange={v => up('showItemNo', v)} />
            <Toggle label="Signature lines" value={cfg.showSignatures} onChange={v => up('showSignatures', v)} />
            {cfg.showSignatures && (
              <div className="grid grid-cols-2 gap-3">
                <Field label="Left label"><input className={inputCls} value={cfg.signatureLeft} onChange={e => up('signatureLeft', e.target.value)} /></Field>
                <Field label="Right label"><input className={inputCls} value={cfg.signatureRight} onChange={e => up('signatureRight', e.target.value)} /></Field>
              </div>
            )}
          </Section>

          <Section title="Footer">
            <Field label="Footer text" hint="Terms, bank details, return policy…"><textarea rows={3} className={areaCls} value={cfg.footerText} onChange={e => up('footerText', e.target.value)} /></Field>
            <Field label="Thank-you line"><input className={inputCls} value={cfg.thankYouText} onChange={e => up('thankYouText', e.target.value)} /></Field>
          </Section>

          <div className="flex flex-wrap gap-2 sticky bottom-0 bg-slate-50/90 backdrop-blur py-3">
            <button type="button" onClick={save} disabled={saving || !companyId} className="h-12 px-6 rounded-xl bg-slate-900 text-white font-semibold flex items-center gap-2 disabled:opacity-60"><Save size={18} /> {saving ? 'Saving…' : 'Save template'}</button>
            <button type="button" onClick={() => previewUrl && window.open(previewUrl, '_blank')} className="h-12 px-5 rounded-xl border border-slate-300 bg-white font-semibold text-slate-700 flex items-center gap-2"><Eye size={18} /> Preview PDF</button>
            <button type="button" onClick={resetDefault} className="h-12 px-4 rounded-xl border border-slate-300 bg-white font-semibold text-slate-700 flex items-center gap-2"><RotateCcw size={16} /> Reset</button>
          </div>
        </div>

        <div className="hidden lg:block">
          <div className="sticky top-4 card p-3">
            <div className="text-sm font-semibold text-slate-700 mb-2">Live preview (sample bill)</div>
            {previewUrl
              ? <iframe title="Bill preview" src={previewUrl} className="w-full h-[78vh] rounded-lg border border-slate-200 bg-white" />
              : <div className="h-64 flex items-center justify-center text-slate-400 text-sm">Preparing preview…</div>}
          </div>
        </div>
      </div>
    </div>
  );
};

export default BillTemplates;
