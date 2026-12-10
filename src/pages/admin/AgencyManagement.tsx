import React, { useState, useEffect } from 'react';
import { Building, Plus, X, Edit2, Users, MapPin, Crosshair, Trash2 } from 'lucide-react';
import Button from '../../components/ui/Button';
import { supabase } from '../../lib/supabase';
import { useAuthStore } from '../../lib/auth';
import { createAccount } from '../../lib/userAccounts';
import { displayLogin } from '../../lib/loginName';

const TEAM_ROLES: [string, string][] = [
  ['AGENCY_OWNER', 'Agency Owner'], ['SALES_REP', 'Sales Rep'], ['AGENCY_CLERK', 'Agency Clerk'], ['CASH_COLLECTOR', 'Cash Collector'],
];
const roleLabel = (r: string) => TEAM_ROLES.find(x => x[0] === r)?.[1] || r;

const emptyForm = {
  name: '', owner_name: '', phone: '', email: '', address: '', area: '', region: '',
  credit_limit: 0, order_type: 'BOOKING', lat: '', lng: '', company_id: '', is_company_warehouse: false,
};

const AgencyManagement = () => {
  const { user } = useAuthStore();
  const [agencies, setAgencies] = useState<any[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [isLoading, setIsLoading] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formData, setFormData] = useState<any>(emptyForm);
  const [ownerEmail, setOwnerEmail] = useState('');
  const [ownerPassword, setOwnerPassword] = useState('');
  const [saving, setSaving] = useState(false);

  // team modal
  const [teamAgency, setTeamAgency] = useState<any | null>(null);
  const [team, setTeam] = useState<any[]>([]);
  const [member, setMember] = useState({ full_name: '', email: '', password: '', role: 'SALES_REP', phone: '' });
  const [editMember, setEditMember] = useState<any | null>(null);
  const [teamBusy, setTeamBusy] = useState(false);

  const [companies, setCompanies] = useState<{ id: string; name: string }[]>([]);
  const isSuper = user?.role === 'SUPER_ADMIN';

  useEffect(() => {
    fetchAgencies();
    if (isSuper) supabase.from('companies').select('id, name').order('name').then(({ data }) => setCompanies((data as any[]) || []));
    // eslint-disable-next-line
  }, []);

  const fetchAgencies = async () => {
    setIsLoading(true);
    const { data } = await supabase.from('agencies').select('*').order('created_at', { ascending: false });
    setAgencies(data || []);
    const { data: ppl } = await supabase.from('profiles').select('agency_id').not('agency_id', 'is', null);
    const c: Record<string, number> = {};
    (ppl || []).forEach((p: any) => { c[p.agency_id] = (c[p.agency_id] || 0) + 1; });
    setCounts(c);
    setIsLoading(false);
  };

  const openCreate = () => {
    setEditingId(null); setFormData({ ...emptyForm, company_id: user?.companyId || '' }); setOwnerEmail(''); setOwnerPassword(''); setIsModalOpen(true);
  };

  const openEdit = (a: any) => {
    setEditingId(a.id);
    setFormData({
      name: a.name ?? '', owner_name: a.owner_name ?? '', phone: a.phone ?? '', email: a.email ?? '',
      address: a.address ?? '', area: a.area ?? '', region: a.region ?? '', credit_limit: a.credit_limit ?? 0,
      order_type: a.order_type ?? 'BOOKING', lat: a.lat ?? '', lng: a.lng ?? '', company_id: a.company_id ?? '', is_company_warehouse: !!a.is_company_warehouse,
    });
    setIsModalOpen(true);
  };

  const useMyLocation = () => {
    if (!navigator.geolocation) { alert('GPS not available on this device'); return; }
    navigator.geolocation.getCurrentPosition(
      pos => setFormData((f: any) => ({ ...f, lat: pos.coords.latitude.toFixed(6), lng: pos.coords.longitude.toFixed(6) })),
      err => alert('Could not get location: ' + err.message),
      { enableHighAccuracy: true, timeout: 15000 }
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload: any = {
        ...formData,
        lat: formData.lat === '' ? null : Number(formData.lat),
        lng: formData.lng === '' ? null : Number(formData.lng),
      };
      if (editingId) {
        const { error } = await supabase.from('agencies').update(payload).eq('id', editingId);
        if (error) throw new Error([error.message, (error as any).details, (error as any).hint, (error as any).code].filter(Boolean).join(' | '));
        setIsModalOpen(false);
        await fetchAgencies();
      } else {
        const companyId = formData.company_id || user?.companyId;
        if (!companyId) throw new Error('Select a company');
        if (ownerEmail && ownerPassword.length < 6) throw new Error('Owner password must be at least 6 characters');
        const { data, error } = await supabase.from('agencies')
          .insert([{ ...payload, company_id: companyId, status: 'ACTIVE', code: 'AG-' + Date.now().toString(36).toUpperCase().slice(-6) }]).select().single();
        if (error) throw new Error([error.message, (error as any).details, (error as any).hint, (error as any).code].filter(Boolean).join(' | '));
        let note = '';
        if (ownerEmail) {
          const err = await createAccount({
            email: ownerEmail, password: ownerPassword, full_name: formData.owner_name || formData.name,
            role: 'AGENCY_OWNER', company_id: companyId, agency_id: data.id, phone: formData.phone,
          });
          if (err) note = 'Agency saved, but owner login failed: ' + err;
        }
        setIsModalOpen(false);
        await fetchAgencies();
        if (note) alert(note);
        openTeam(data); // go straight to adding sales reps
      }
    } catch (err: any) {
      alert('Error: ' + err.message);
    } finally {
      setSaving(false);
    }
  };

  /* ---------- Team ---------- */
  const loadTeam = async (agencyId: string) => {
    const { data } = await supabase.from('profiles').select('*').eq('agency_id', agencyId).order('role');
    setTeam(data || []);
  };

  const openTeam = (a: any) => {
    setTeamAgency(a); setEditMember(null);
    setMember({ full_name: '', email: '', password: '', role: 'SALES_REP', phone: '' });
    loadTeam(a.id);
  };

  const addMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!teamAgency) return;
    setTeamBusy(true);
    const err = await createAccount({
      ...member, company_id: teamAgency.company_id || user?.companyId || null, agency_id: teamAgency.id,
    });
    setTeamBusy(false);
    if (err) { alert(err); return; }
    setMember({ full_name: '', email: '', password: '', role: 'SALES_REP', phone: '' });
    loadTeam(teamAgency.id); fetchAgencies();
  };

  const saveMember = async () => {
    if (!editMember) return;
    setTeamBusy(true);
    const { error } = await supabase.from('profiles')
      .update({ full_name: editMember.full_name, role: editMember.role, phone: editMember.phone || null })
      .eq('id', editMember.id);
    setTeamBusy(false);
    if (error) { alert('Error: ' + error.message); return; }
    setEditMember(null); loadTeam(teamAgency.id);
  };

  const removeMember = async (m: any) => {
    if (!confirm(`Remove ${m.full_name || m.email} from this agency? (their login stays, but they lose agency access)`)) return;
    const { error } = await supabase.from('profiles').update({ agency_id: null }).eq('id', m.id);
    if (error) { alert('Error: ' + error.message); return; }
    loadTeam(teamAgency.id); fetchAgencies();
  };

  const input = 'w-full p-2 border rounded';
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setFormData({ ...formData, [k]: e.target.value });

  return (
    <div className="p-4 md:p-6">
      <div className="flex justify-between items-center mb-6 gap-2">
        <h1 className="text-2xl font-bold">Agencies</h1>
        <Button onClick={openCreate} className="bg-blue-600"><Plus className="mr-2 h-4 w-4" /> Add Agency</Button>
      </div>

      {isLoading ? <p className="text-gray-500">Loading...</p> : agencies.length === 0 ? (
        <p className="text-gray-500">No agencies yet. Click "Add Agency" to create one.</p>
      ) : (
        <div className="grid grid-cols-1 gap-4">
          {agencies.map((a: any) => (
            <div key={a.id} className="p-4 border rounded-lg bg-white shadow-sm">
              <div className="flex justify-between items-start gap-2">
                <div>
                  <p className="font-bold text-lg flex items-center gap-2"><Building className="h-4 w-4 text-blue-600" /> {a.name}{a.is_company_warehouse && <span className="ml-2 px-2 py-0.5 text-[10px] rounded-full bg-violet-100 text-violet-800 font-semibold">WAREHOUSE</span>}</p>
                  <p className="text-sm text-gray-500">Owner: {a.owner_name || '-'} {a.phone ? `• ${a.phone}` : ''}</p>
                  <p className="text-sm text-gray-500">{a.area || ''} {a.region ? `(${a.region})` : ''}</p>
                  <div className="flex flex-wrap gap-2 mt-2">
                    <span className={`px-2 py-0.5 text-xs rounded-full ${a.order_type === 'DIRECT_DELIVERY' ? 'bg-purple-100 text-purple-700' : 'bg-blue-100 text-blue-700'}`}>
                      {a.order_type === 'DIRECT_DELIVERY' ? 'Direct Delivery' : 'Booking (SFA)'}
                    </span>
                    {a.lat != null && a.lng != null ? (
                      <a className="px-2 py-0.5 text-xs rounded-full bg-green-100 text-green-700 inline-flex items-center gap-1"
                         href={`https://www.google.com/maps?q=${a.lat},${a.lng}`} target="_blank" rel="noreferrer">
                        <MapPin className="h-3 w-3" /> Location set
                      </a>
                    ) : (
                      <span className="px-2 py-0.5 text-xs rounded-full bg-gray-100 text-gray-500">No location yet</span>
                    )}
                  </div>
                </div>
                <div className="flex flex-col gap-2">
                  <Button variant="secondary" onClick={() => openEdit(a)}><Edit2 className="h-4 w-4" /></Button>
                </div>
              </div>
              <button onClick={() => openTeam(a)} className="mt-3 w-full flex items-center justify-center gap-2 py-2 border rounded-lg text-blue-700 border-blue-200 bg-blue-50">
                <Users className="h-4 w-4" /> Team / Users ({counts[a.id] || 0})
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Agency form */}
      {isModalOpen && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center p-3 z-50">
          <div className="bg-white rounded-lg w-full max-w-md max-h-[92vh] overflow-y-auto">
            <div className="flex justify-between items-center p-4 border-b sticky top-0 bg-white">
              <h2 className="font-bold text-lg">{editingId ? 'Edit Agency' : 'New Agency'}</h2>
              <button onClick={() => setIsModalOpen(false)}><X className="h-5 w-5" /></button>
            </div>
            <form onSubmit={handleSubmit} className="p-4 space-y-3">
              
              {isSuper && (
                <div><label className="text-sm font-medium">Company *</label>
                  <select required className={input} value={formData.company_id} onChange={set('company_id')}>
                    <option value="">Select company…</option>
                    {companies.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select></div>
              )}
              <div><label className="text-sm font-medium">Agency Name *</label>
                <input required className={input} value={formData.name} onChange={set('name')} /></div>
              <div><label className="text-sm font-medium">Owner Name</label>
                <input className={input} value={formData.owner_name} onChange={set('owner_name')} /></div>
              <div className="grid grid-cols-2 gap-3">
                <div><label className="text-sm font-medium">Phone</label><input className={input} value={formData.phone} onChange={set('phone')} /></div>
                <div><label className="text-sm font-medium">Email</label><input type="email" className={input} value={formData.email} onChange={set('email')} /></div>
              </div>
              <div><label className="text-sm font-medium">Address</label><input className={input} value={formData.address} onChange={set('address')} /></div>
              <div className="grid grid-cols-2 gap-3">
                <div><label className="text-sm font-medium">Area</label><input className={input} value={formData.area} onChange={set('area')} /></div>
                <div><label className="text-sm font-medium">Region</label><input className={input} value={formData.region} onChange={set('region')} /></div>
              </div>
              <div><label className="text-sm font-medium">Credit Limit</label>
                <input type="number" className={input} value={formData.credit_limit} onChange={e => setFormData({ ...formData, credit_limit: Number(e.target.value) })} /></div>
              <label className="flex items-start gap-3 rounded-lg border border-slate-200 p-3 text-sm">
                <input type="checkbox" className="h-5 w-5 mt-0.5 accent-slate-900" checked={!!formData.is_company_warehouse} onChange={e => setFormData({ ...formData, is_company_warehouse: e.target.checked })} />
                <span><span className="font-medium">Company warehouse</span><br /><span className="text-xs text-slate-500">For reps who report directly to the company (no agency). Add those reps and a clerk to this warehouse; orders are delivered from its stock.</span></span>
              </label>
              <div><label className="text-sm font-medium">Order Type *</label>
                <select className={input} value={formData.order_type} onChange={set('order_type')}>
                  <option value="BOOKING">Booking (Rep books → delivery → bill)</option>
                  <option value="DIRECT_DELIVERY">Direct Delivery (bill immediately)</option>
                </select></div>

              <div className="border rounded-lg p-3 bg-gray-50 space-y-2">
                <p className="text-sm font-medium flex items-center gap-1"><MapPin className="h-4 w-4" /> Location (optional — can add later)</p>
                <div className="grid grid-cols-2 gap-2">
                  <input className={input} placeholder="Latitude" value={formData.lat} onChange={set('lat')} inputMode="decimal" />
                  <input className={input} placeholder="Longitude" value={formData.lng} onChange={set('lng')} inputMode="decimal" />
                </div>
                <button type="button" onClick={useMyLocation} className="w-full py-2 border rounded-lg bg-white text-blue-700 inline-flex items-center justify-center gap-2">
                  <Crosshair className="h-4 w-4" /> Use my current GPS location
                </button>
              </div>

              {!editingId && (
                <div className="border rounded-lg p-3 bg-gray-50 space-y-2">
                  <p className="text-sm font-medium">Owner login (optional — can add in Team later)</p>
                  <input type="text" autoCapitalize="none" className={input} placeholder="Owner username or email" value={ownerEmail} onChange={e => setOwnerEmail(e.target.value)} />
                  <input type="text" className={input} placeholder="Password (min 6 chars)" value={ownerPassword} onChange={e => setOwnerPassword(e.target.value)} />
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setIsModalOpen(false)} className="px-4 py-2 text-gray-600">Cancel</button>
                <button type="submit" disabled={saving} className="px-6 py-2 bg-blue-600 text-white rounded-lg font-bold disabled:opacity-50">
                  {saving ? 'Saving...' : editingId ? 'Update Agency' : 'Save Agency'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Team modal */}
      {teamAgency && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center p-3 z-50">
          <div className="bg-white rounded-lg w-full max-w-md max-h-[92vh] overflow-y-auto">
            <div className="flex justify-between items-center p-4 border-b sticky top-0 bg-white">
              <h2 className="font-bold text-lg">Team — {teamAgency.name}</h2>
              <button onClick={() => setTeamAgency(null)}><X className="h-5 w-5" /></button>
            </div>
            <div className="p-4 space-y-4">
              {team.length === 0 ? <p className="text-sm text-gray-500">No users in this agency yet.</p> : (
                <div className="space-y-2">
                  {team.map(m => (
                    <div key={m.id} className="border rounded-lg p-3">
                      {editMember?.id === m.id ? (
                        <div className="space-y-2">
                          <input className={input} value={editMember.full_name || ''} onChange={e => setEditMember({ ...editMember, full_name: e.target.value })} placeholder="Name" />
                          <input className={input} value={editMember.phone || ''} onChange={e => setEditMember({ ...editMember, phone: e.target.value })} placeholder="Phone" />
                          <select className={input} value={editMember.role} onChange={e => setEditMember({ ...editMember, role: e.target.value })}>
                            {TEAM_ROLES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                          </select>
                          <div className="flex gap-2 justify-end">
                            <button onClick={() => setEditMember(null)} className="px-3 py-1 text-gray-600">Cancel</button>
                            <button onClick={saveMember} disabled={teamBusy} className="px-4 py-1 bg-blue-600 text-white rounded">Save</button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex justify-between items-center gap-2">
                          <div className="min-w-0">
                            <p className="font-medium truncate">{m.full_name || '-'}</p>
                            <p className="text-xs text-gray-500 truncate">{displayLogin(m.email)}{m.phone ? ` • ${m.phone}` : ''}</p>
                            <span className="inline-block mt-1 px-2 py-0.5 text-xs rounded-full bg-blue-100 text-blue-700">{roleLabel(m.role)}</span>
                          </div>
                          <div className="flex gap-1">
                            <button onClick={() => setEditMember(m)} className="p-2 border rounded"><Edit2 className="h-4 w-4" /></button>
                            <button onClick={() => removeMember(m)} className="p-2 border rounded text-red-600"><Trash2 className="h-4 w-4" /></button>
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              <form onSubmit={addMember} className="border rounded-lg p-3 bg-gray-50 space-y-2">
                <p className="text-sm font-medium">Add user to this agency</p>
                <input required className={input} placeholder="Full name" value={member.full_name} onChange={e => setMember({ ...member, full_name: e.target.value })} />
                <input className={input} placeholder="Phone" value={member.phone} onChange={e => setMember({ ...member, phone: e.target.value })} />
                <input required type="text" autoCapitalize="none" className={input} placeholder="Username (e.g. kamal.rep1) or email" value={member.email} onChange={e => setMember({ ...member, email: e.target.value })} />
                <input required className={input} placeholder="Password (min 6 chars)" value={member.password} onChange={e => setMember({ ...member, password: e.target.value })} />
                <select className={input} value={member.role} onChange={e => setMember({ ...member, role: e.target.value })}>
                  {TEAM_ROLES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
                <button type="submit" disabled={teamBusy} className="w-full py-2 bg-blue-600 text-white rounded-lg font-bold disabled:opacity-50">
                  {teamBusy ? 'Saving...' : 'Add user'}
                </button>
                <p className="text-xs text-gray-400">Reps can log in with just a username + password (no email needed). Supabase "Confirm email" must be OFF.</p>
              </form>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default AgencyManagement;
