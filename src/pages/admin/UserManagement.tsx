import React, { useState, useEffect } from 'react';
import { Users, Plus, Edit, Trash2, Search, RefreshCw, Mail, Building } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/Card';
import Button from '../../components/ui/Button';
import Input from '../../components/ui/Input';
import { supabase } from '../../lib/supabase';
import { createAccount } from '../../lib/userAccounts';
import { displayLogin } from '../../lib/loginName';
import { useAuthStore } from '../../lib/auth';

interface Profile {
  id: string;
  full_name: string;
  email: string;
  role: string;
  company_id: string | null;
  agency_id: string | null;
  created_at: string;
  updated_at: string;
}

interface Agency {
  id: string;
  name: string;
  company_id: string | null;
}

const ROLES: [string, string, boolean][] = [
  ['SALES_REP', 'Sales Rep', true], ['AGENCY_CLERK', 'Agency Clerk', true], ['AGENCY_OWNER', 'Agency Owner', true],
  ['CASH_COLLECTOR', 'Cash Collector', true], ['AREA_SALES_MANAGER', 'Area Sales Manager', false],
  ['REGIONAL_MANAGER', 'Regional Manager', false], ['SALES_MANAGER', 'Sales Manager', false],
  ['SALES_ADMIN', 'Sales Admin', false], ['ACCOUNTANT', 'Accountant', false], ['ADMIN', 'Company Super Admin', false], ['SUPER_ADMIN', 'Owner (Main Super Admin)', false],
];  // third value = must be linked to an agency

const UserManagement: React.FC = () => {
  const [users, setUsers] = useState<Profile[]>([]);
  const { user: me } = useAuthStore();
  const [agencies, setAgencies] = useState<Agency[]>([]);
  const [companies, setCompanies] = useState<Agency[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<Profile | null>(null);
  const [formData, setFormData] = useState({
    email: '',
    password: '',
    full_name: '',
    role: 'SALES_REP',
    company_id: '',
    agency_id: '',
    rep_type: 'BOOKING',
  });

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    try {
      setIsLoading(true);
      setError(null);

      // Load users
      const { data: usersData, error: usersError } = await supabase
        .from('profiles')
        .select('*')
        .order('created_at', { ascending: false });

      if (usersError) {
        console.error('Error fetching users:', usersError);
        setError(usersError.message);
      } else {
        setUsers(usersData || []);
      }

      // Load real agencies (and companies for the company picker)
      const { data: agenciesData, error: agenciesError } = await supabase
        .from('agencies')
        .select('id, name, company_id')
        .order('name');
      if (agenciesError) console.error('Error fetching agencies:', agenciesError);
      else setAgencies((agenciesData as Agency[]) || []);

      const { data: companiesData } = await supabase.from('companies').select('id, name').order('name');
      setCompanies(((companiesData as any[]) || []).map(c => ({ id: c.id, name: c.name, company_id: null })));
    } catch (err: any) {
      console.error('Error loading data:', err);
      setError(err.message || 'Failed to load data');
    } finally {
      setIsLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editingUser) {
        // Update existing user profile
        const { error: updateError } = await supabase
          .from('profiles')
          .update({
            rep_type: formData.rep_type,
            full_name: formData.full_name,
            role: formData.role,
            company_id: formData.company_id || null,
            agency_id: needsAgency(formData.role) ? (formData.agency_id || null) : null,
            updated_at: new Date().toISOString(),
          })
          .eq('id', editingUser.id);

        if (updateError) {
          console.error('Error updating user:', updateError);
          alert('Failed to update user: ' + updateError.message);
          return;
        }
      } else {
        // Note: Creating users requires Supabase Admin API (service role key)
        // This should ideally be done via a backend API endpoint
        // For now, we'll use signUp and then update the profile
        if (needsAgency(formData.role) && !formData.agency_id) { alert('Select the agency for this role'); return; }
        const err = await createAccount({
          email: formData.email, password: formData.password, full_name: formData.full_name,
          role: formData.role, company_id: formData.company_id || null,
          agency_id: needsAgency(formData.role) ? (formData.agency_id || null) : null,
        });
        if (err) { alert('Failed to create user: ' + err); return; }
      }

      // Reset form and reload
      setFormData({ email: '', password: '', full_name: '', role: 'SALES_REP', company_id: me?.companyId || '', agency_id: '', rep_type: 'BOOKING' });
      setEditingUser(null);
      setIsModalOpen(false);
      loadData();
    } catch (err: any) {
      console.error('Error saving user:', err);
      alert('Failed to save user: ' + err.message);
    }
  };

  const handleEdit = (user: Profile) => {
    setEditingUser(user);
    setFormData({
      email: user.email || '',
      password: '',
      full_name: user.full_name,
      role: user.role,
      company_id: user.company_id || '',
      agency_id: user.agency_id || '',
      rep_type: (user as any).rep_type || 'BOOKING',
    });
    setIsModalOpen(true);
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Are you sure you want to delete this user? This action cannot be undone.')) {
      return;
    }

    try {
      // Delete profile first
      const { error: profileError } = await supabase
        .from('profiles')
        .delete()
        .eq('id', id);

      if (profileError) {
        console.error('Error deleting profile:', profileError);
        alert('Failed to delete user: ' + profileError.message);
        return;
      }

      // Note: Deleting auth users requires Supabase Admin API (service role key)
      // This should ideally be done via a backend API endpoint
      // For now, we'll just delete the profile
      // The auth user will remain but won't have a profile
      console.warn('Auth user deletion requires admin API. Profile deleted but auth user may still exist.');

      loadData();
    } catch (err: any) {
      console.error('Error deleting user:', err);
      alert('Failed to delete user: ' + err.message);
    }
  };

  const getRoleDisplay = (role: string) => ROLES.find(r => r[0] === role)?.[1] || role;
  const needsAgency = (role: string) => !!ROLES.find(r => r[0] === role)?.[2];

  const filteredUsers = users.filter(user =>
    user.full_name.toLowerCase().includes(searchQuery.toLowerCase()) ||
    user.email?.toLowerCase().includes(searchQuery.toLowerCase()) ||
    user.role.toLowerCase().includes(searchQuery.toLowerCase())
  );

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600 mx-auto"></div>
          <p className="mt-4 text-gray-600">Loading users...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">User Management</h1>
          <p className="mt-1 text-sm text-gray-500">
            Create and manage users across all agencies
          </p>
        </div>
        <div className="mt-4 md:mt-0 flex gap-2">
          <Button
            variant="secondary"
            icon={<RefreshCw className="h-4 w-4" />}
            onClick={loadData}
          >
            Refresh
          </Button>
          <Button
            variant="primary"
            icon={<Plus className="h-4 w-4" />}
            onClick={() => {
              setEditingUser(null);
              setFormData({ email: '', password: '', full_name: '', role: 'SALES_REP', company_id: me?.companyId || '', agency_id: '', rep_type: 'BOOKING' });
              setIsModalOpen(true);
            }}
          >
            Create User
          </Button>
        </div>
      </div>

      {error && (
        <div className="p-4 bg-red-50 text-red-700 text-sm rounded-md">
          {error}
        </div>
      )}

      <div className="flex gap-4">
        <div className="flex-1">
          <Input
            placeholder="Search users..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            icon={<Search className="h-5 w-5 text-gray-400" />}
          />
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Users ({filteredUsers.length})</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="hidden md:block overflow-x-auto">
            <table className="min-w-full divide-y divide-gray-200">
              <thead>
                <tr>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    User
                  </th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Email
                  </th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Role
                  </th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Agency
                  </th>
                  <th className="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="bg-white divide-y divide-gray-200">
                {filteredUsers.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-6 py-8 text-center text-gray-500">
                      No users found
                    </td>
                  </tr>
                ) : (
                  filteredUsers.map((user) => {
                    const agency = agencies.find(a => a.id === user.agency_id);
                    return (
                      <tr key={user.id} className="hover:bg-gray-50">
                        <td className="px-6 py-4 whitespace-nowrap">
                          <div className="flex items-center">
                            <Users className="h-5 w-5 text-gray-400 mr-2" />
                            <div className="text-sm font-medium text-gray-900">{user.full_name}</div>
                          </div>
                        </td>
                        <td className="px-6 py-4 whitespace-nowrap">
                          <div className="flex items-center text-sm text-gray-500">
                            <Mail className="h-4 w-4 mr-1" />
                            {displayLogin(user.email) || '-'}
                          </div>
                        </td>
                        <td className="px-6 py-4 whitespace-nowrap">
                          <span className="px-2 inline-flex text-xs leading-5 font-semibold rounded-full bg-blue-100 text-blue-800">
                            {getRoleDisplay(user.role)}
                          </span>
                        </td>
                        <td className="px-6 py-4 whitespace-nowrap">
                          <div className="flex items-center text-sm text-gray-500">
                            <Building className="h-4 w-4 mr-1" />
                            {agency?.name || 'No Agency'}
                          </div>
                        </td>
                        <td className="px-6 py-4 whitespace-nowrap text-right text-sm font-medium">
                          <div className="flex items-center justify-end space-x-2">
                            <button
                              onClick={() => handleEdit(user)}
                              className="text-blue-600 hover:text-blue-900"
                            >
                              <Edit className="h-4 w-4" />
                            </button>
                            <button
                              onClick={() => handleDelete(user.id)}
                              className="text-red-600 hover:text-red-900"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          <div className="md:hidden space-y-3">
            {filteredUsers.length === 0 ? <p className="text-center text-gray-500 py-6">No users found</p> : filteredUsers.map((user) => {
              const agency = agencies.find(a => a.id === user.agency_id);
              return (
                <div key={user.id} className="border rounded-lg p-3 flex justify-between items-start gap-2">
                  <div className="min-w-0">
                    <p className="font-medium text-gray-900 truncate">{user.full_name}</p>
                    <p className="text-xs text-gray-500 truncate">{displayLogin(user.email) || '-'}</p>
                    <span className="inline-block mt-1 px-2 text-xs leading-5 font-semibold rounded-full bg-blue-100 text-blue-800">{getRoleDisplay(user.role)}</span>
                    <p className="text-xs text-gray-500 mt-1">{agency?.name || 'No Agency'}</p>
                  </div>
                  <div className="flex gap-3 pt-1">
                    <button onClick={() => handleEdit(user)} className="text-blue-600"><Edit className="h-5 w-5" /></button>
                    <button onClick={() => handleDelete(user.id)} className="text-red-600"><Trash2 className="h-5 w-5" /></button>
                  </div>
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>

      {/* Add/Edit Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-3">
          <div className="bg-white rounded-lg shadow-xl w-full max-w-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between p-6 border-b">
              <h2 className="text-xl font-semibold text-gray-900">
                {editingUser ? 'Edit User' : 'Create New User'}
              </h2>
              <button
                onClick={() => setIsModalOpen(false)}
                className="text-gray-400 hover:text-gray-500"
              >
                ×
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-6 space-y-4">
              {!editingUser && (
                <>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      Username or Email *
                    </label>
                    <Input
                      type="text" placeholder="e.g. kamal.rep1 (no email needed)"
                      value={formData.email}
                      onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                      required
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      Password *
                    </label>
                    <Input
                      type="password"
                      value={formData.password}
                      onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                      required={!editingUser}
                      minLength={6}
                    />
                  </div>
                </>
              )}

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Full Name *
                </label>
                <Input
                  value={formData.full_name}
                  onChange={(e) => setFormData({ ...formData, full_name: e.target.value })}
                  required
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Role *
                </label>
                <select
                  className="w-full px-4 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
                  value={formData.role}
                  onChange={(e) => setFormData({ ...formData, role: e.target.value })}
                  required
                >
                  {ROLES.filter(r => r[0] !== 'SUPER_ADMIN' || me?.role === 'SUPER_ADMIN').map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Company
                </label>
                <select
                  className="w-full px-4 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
                  value={formData.company_id}
                  onChange={(e) => setFormData({ ...formData, company_id: e.target.value, agency_id: '' })}
                  required
                >
                  <option value="">Select company…</option>
                  {companies.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Agency
                </label>
                <select
                  className="w-full px-4 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
                  value={formData.agency_id}
                  onChange={(e) => setFormData({ ...formData, agency_id: e.target.value })}
                  disabled={!needsAgency(formData.role)}
                >
                  <option value="">{needsAgency(formData.role) ? 'Select agency…' : 'Not needed for this role'}</option>
                  {agencies.filter(a => !formData.company_id || a.company_id === formData.company_id).map((agency) => (
                    <option key={agency.id} value={agency.id}>
                      {agency.name}
                    </option>
                  ))}
                </select>
              </div>

              {editingUser && formData.role === 'SALES_REP' && (
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Rep type</label>
                  <select className="w-full px-4 py-2 border border-gray-300 rounded-md" value={formData.rep_type} onChange={e => setFormData({ ...formData, rep_type: e.target.value })}>
                    <option value="BOOKING">Booking rep (takes orders, delivered later)</option>
                    <option value="ON_DELIVERY">On-delivery rep (bills from the lorry)</option>
                  </select>
                </div>
              )}

              <div className="flex justify-end space-x-2 pt-4">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setIsModalOpen(false)}
                >
                  Cancel
                </Button>
                <Button type="submit" variant="primary">
                  {editingUser ? 'Update' : 'Create'} User
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default UserManagement;
