/** Reps without an email log in with a username. Supabase Auth needs an email, so we map username -> a private pseudo email. */
export const USERNAME_DOMAIN = 'smartbiz-dms.pages.dev';

export const toLoginEmail = (input: string): string => {
  const v = (input || '').trim();
  if (!v) return v;
  if (v.includes('@')) return v;
  return `${v.toLowerCase().replace(/[^a-z0-9._-]/g, '')}@${USERNAME_DOMAIN}`;
};

/** Shows the username instead of the pseudo email. */
export const displayLogin = (email?: string | null): string =>
  email && email.endsWith('@' + USERNAME_DOMAIN) ? email.split('@')[0] : (email || '');
