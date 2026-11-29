import React, { useEffect, useState } from 'react';
import { Briefcase, Plus, X, Edit2, UserPlus } from 'lucide-react';
import Button from '../../components/ui/Button';
import { supabase } from '../../lib/supabase';
import { createAccount } from '../../lib/userAccounts';
import { displayLogin } from '../../lib/loginName';

const empty = { name: '', phone: '', email: '', address: '', vat_enabled: false, vat_rate: 18, vat_reg_no: '' };

const CompanyManagement: React.FC = () => {
  const [companies, setCompanies] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<any>(empty);
  const [saving, setSaving] = useState(false);

  const [adminFor, setAdminFor] = useState<any | null>(null);
  const [admins, setAdmins] = useState<any[]>([]);
  const [adm, setAdm] = useState({ full_name: '', email: '', password: '' });
  const [admBusy, setAdmBusy] = useState(false);

  const load = async () => {
    setLoading(true);
    const { data } = await supabase.from('companies').select('*').order('name');
    setCompanies(data || []);
    setLoading(false);
  };
  useEffect(() => { load(); }, []);

  const openCreate = () => { setEditingId(null); setForm(empty); setOpen(true); };
  const openEdit = (c: any) => {
    setEditingId(c.id);
    setForm({
      name: c.name ?? '', phone: c.phone ?? '', email: c.email ?? '', address: c.address ?? '',
      vat_enabled: !!c.vat_enabled, vat_rate: c.vat_rate ?? 18, vat_reg_no: c.vat_reg_no ?? '',
    });
    setOpen(true);
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    const payload = { ...form, vat_rate: Number(form.vat_rate) || 0 };
    const { data, error } = editingId
      ? await supabase.from('companies').update(payload).eq('id', editingId).select().single()
      : await supabase.from('companies').insert([{ ...payload, status: 'ACTIVE' }]).select().single();
    setSaving(false);
    if (error) { alert('Error: ' + error.message); return; }
    setOpen(false);
    await load();
    if (!editingId && data) openAdmins(data); // go straight to creating the company's admin login
  };

  const loadAdmins = async (companyId: string) => {
    const { data } = await supabase.from('profiles').select('*').eq('company_id', companyId).eq('role', 'ADMIN');
    setAdmins(data || []);
  };
  const openAdmins = (c: any) => { setAdminFor(c); setAdm({ full_name: '', email: '', password: '' }); loadAdmins(c.id); };

  const addAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminFor) return;
    setAdmBusy(true);
    const err = await createAccount({ ...adm, role: 'ADMIN', company_id: adminFor.id, agency_id: null });
    setAdmBusy(false);
    if (err) { alert(err); return; }
    setAdm({ full_name: '', email: '', password: '' });
    loadAdmins(adminFor.id);
  };

  const input = 'w-full p-2 border rounded';

  return (
    <div className="p-4 md:p-6">
      <div className="flex justify-between items-center mb-6 gap-2">
        <h1 className="text-2xl font-bold">Companies</h1>
        <Button onClick={openCreate} className="bg-blue-600"><Plus className="mr-2 h-4 w-4" /> Add Company</Button>
      </div>
      <p className="text-sm text-gray-500 mb-4">
        A company is one business (its own products, agencies, VAT setting). A distributor who sells several principals' products can create one company under his own business name.
      </p>

      {loading ? <p className="text-gray-500">Loading...</p> : companies.length === 0 ? (
        <p className="text-gray-500">No companies yet.</p>
      ) : (
        <div className="grid gap-4">
          {companies.map(c => (
            <div key={c.id} className="p-4 border rounded-lg bg-white shadow-sm">
              <div className="flex justify-between items-start gap-2">
                <div>
                  <p className="font-bold text-lg flex items-center gap-2"><Briefcase className="h-4 w-4 text-blue-600" /> {c.name}</p>
                  <p className="text-sm text-gray-500">{c.phone || ''} {c.email ? `• ${c.email}` : ''}</p>
                  <span className={`inline-block mt-2 px-2 py-0.5 text-xs rounded-full ${c.vat_enabled ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>
                    {c.vat_enabled ? `VAT ON (${c.vat_rate}%)` : 'VAT OFF'}
                  </span>
                </div>
                <Button variant="secondary" onClick={() => openEdit(c)}><Edit2 className="h-4 w-4" /></Button>
              </div>
              <button onClick={() => openAdmins(c)} className="mt-3 w-full flex items-center justify-center gap-2 py-2 border rounded-lg text-blue-700 border-blue-200 bg-blue-50">
                <UserPlus className="h-4 w-4" /> Company admin logins
              </button>
            </div>
          ))}
        </div>
      )}

      {open && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center p-3 z-50">
          <div className="bg-white rounded-lg w-full max-w-md max-h-[92vh] overflow-y-auto">
            <div className="flex justify-between items-center p-4 border-b sticky top-0 bg-white">
              <h2 className="font-bold text-lg">{editingId ? 'Edit Company' : 'New Company'}</h2>
              <button onClick={() => setOpen(false)}><X className="h-5 w-5" /></button>
            </div>
            <form onSubmit={save} className="p-4 space-y-3">
              <div><label className="text-sm font-medium">Company / Business name *</label>
                <input required className={input} value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} /></div>
              <div className="grid grid-cols-2 gap-3">
                <div><label className="text-sm font-medium">Phone</label><input className={input} value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })} /></div>
                <div><label className="text-sm font-medium">Email</label><input className={input} value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} /></div>
              </div>
              <div><label className="text-sm font-medium">Address</label><input className={input} value={form.address} onChange={e => setForm({ ...form, address: e.target.value })} /></div>

              <div className="border rounded-lg p-3 bg-gray-50 space-y-2">
                <label className="flex items-center justify-between text-sm font-medium">
                  <span>VAT / Tax invoices</span>
                  <input type="checkbox" className="h-5 w-5" checked={form.vat_enabled} onChange={e => setForm({ ...form, vat_enabled: e.target.checked })} />
                </label>
                <p className="text-xs text-gray-500">{form.vat_enabled ? 'VAT is ON: bills can include VAT.' : 'VAT is OFF: the VAT option is hidden on bills.'}</p>
                {form.vat_enabled && (
                  <div className="grid grid-cols-2 gap-3">
                    <div><label className="text-xs text-gray-600">Default VAT %</label>
                      <input type="number" className={input} value={form.vat_rate} onChange={e => setForm({ ...form, vat_rate: e.target.value })} /></div>
                    <div><label className="text-xs text-gray-600">VAT Reg. No</label>
                      <input className={input} value={form.vat_reg_no} onChange={e => setForm({ ...form, vat_reg_no: e.target.value })} /></div>
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setOpen(false)} className="px-4 py-2 text-gray-600">Cancel</button>
                <button type="submit" disabled={saving} className="px-6 py-2 bg-blue-600 text-white rounded-lg font-bold disabled:opacity-50">
                  {saving ? 'Saving...' : editingId ? 'Update' : 'Save Company'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {adminFor && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center p-3 z-50">
          <div className="bg-white rounded-lg w-full max-w-md max-h-[92vh] overflow-y-auto">
            <div className="flex justify-between items-center p-4 border-b sticky top-0 bg-white">
              <h2 className="font-bold text-lg">Admins — {adminFor.name}</h2>
              <button onClick={() => setAdminFor(null)}><X className="h-5 w-5" /></button>
            </div>
            <div className="p-4 space-y-4">
              {admins.length === 0 ? <p className="text-sm text-gray-500">No admin login for this company yet.</p> :
                admins.map(a => (
                  <div key={a.id} className="border rounded-lg p-3">
                    <p className="font-medium">{a.full_name || '-'}</p>
                    <p className="text-xs text-gray-500">{displayLogin(a.email)}</p>
                  </div>
                ))}
              <form onSubmit={addAdmin} className="border rounded-lg p-3 bg-gray-50 space-y-2">
                <p className="text-sm font-medium">Add company admin (owner of this company)</p>
                <input required className={input} placeholder="Full name" value={adm.full_name} onChange={e => setAdm({ ...adm, full_name: e.target.value })} />
                <input required autoCapitalize="none" className={input} placeholder="Username or email" value={adm.email} onChange={e => setAdm({ ...adm, email: e.target.value })} />
                <input required className={input} placeholder="Password (min 6 chars)" value={adm.password} onChange={e => setAdm({ ...adm, password: e.target.value })} />
                <button type="submit" disabled={admBusy} className="w-full py-2 bg-blue-600 text-white rounded-lg font-bold disabled:opacity-50">
                  {admBusy ? 'Saving...' : 'Add admin'}
                </button>
                <p className="text-xs text-gray-400">This person can edit this company's VAT setting and manage its data.</p>
              </form>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default CompanyManagement;
