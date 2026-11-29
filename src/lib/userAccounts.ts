import { supabase, createIsolatedClient } from './supabase';
import { toLoginEmail } from './loginName';

export interface NewAccount {
  email: string; // username OR email
  password: string;
  full_name: string;
  role: string;
  company_id: string | null;
  agency_id: string | null;
  phone?: string;
}

/**
 * Creates a login (Supabase Auth) + profile row. Uses an isolated client so the admin stays logged in.
 * Returns an error message, or null on success.
 */
export async function createAccount(a: NewAccount): Promise<string | null> {
  if (!a.email || !a.password) return 'Username/email and password are required';
  const loginEmail = toLoginEmail(a.email);
  if (!a.email.includes('@') && a.email.trim().length < 3) return 'Username must be at least 3 characters';
  if (a.password.length < 6) return 'Password must be at least 6 characters';

  const { data, error } = await createIsolatedClient().auth.signUp({ email: loginEmail, password: a.password });
  if (error) return `Sign-up failed: ${error.message}${(error as any).status ? ' (HTTP ' + (error as any).status + ')' : ''}`;
  if (!data.user) return 'Account could not be created';
  if (data.user.identities && data.user.identities.length === 0) return 'This username/email is already registered';

  const { error: pErr } = await supabase.from('profiles').upsert({
    id: data.user.id,
    full_name: a.full_name,
    email: loginEmail,
    role: a.role,
    company_id: a.company_id,
    agency_id: a.agency_id,
    phone: a.phone || null,
    status: 'ACTIVE',
  });
  if (pErr) return 'Login created but profile failed: ' + [pErr.message, (pErr as any).details, (pErr as any).hint, (pErr as any).code].filter(Boolean).join(' | ');
  return null;
}
