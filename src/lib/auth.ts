import { create } from 'zustand';
import { User, UserRole } from '../types';
import { supabase } from './supabase';
import { toLoginEmail } from './loginName';
import { isAutoLogoutRole, wasBrowserClosed } from './autoLogout';

const NO_AGENCY_MSG = 'Your account is not linked to an agency yet. Please contact your admin.';
const INACTIVE_MSG = 'Your account has been deactivated. Please contact your admin.';

const normalizeRole = (role: string | null | undefined): UserRole => {
  if (!role) return UserRole.SALES_REP;
  const r = role.toUpperCase().trim();
  if (r === 'REP') return UserRole.SALES_REP;
  if (Object.values(UserRole).includes(r as UserRole)) return r as UserRole;
  console.warn(`Invalid role "${role}" — defaulting to SALES_REP`);
  return UserRole.SALES_REP;
};

const mapProfileToUser = (
  profile: Record<string, unknown>,
  authUser: { id: string; email?: string; created_at: string; user_metadata?: Record<string, unknown> }
): User => ({
  id:               profile.id as string,
  username:         (authUser.email ?? '').split('@')[0] || 'user',
  name:             (profile.full_name as string) || authUser.email || 'User',
  email:            authUser.email ?? '',
  role:             normalizeRole(profile.role as string),
  companyId:        (profile.company_id as string) || undefined,
  agencyId:         (profile.agency_id as string) || undefined,
  active:           String(profile.status ?? 'ACTIVE').toUpperCase() !== 'INACTIVE',
  managedAgencies:  (profile.managed_agencies as string[]) || undefined,
  territoryId:      (profile.territory_id as string) || undefined,
  divisionCanEdit:  profile.division_can_edit === true,
  createdAt:        authUser.created_at,
  updatedAt:        new Date().toISOString(),
});

/** Wipes any stored Supabase session (synchronously, never waits on the auth lock). */
const purgeStoredSession = () => {
  try { Object.keys(localStorage).filter(k => k.startsWith('sb-')).forEach(k => localStorage.removeItem(k)); } catch { /* ignore */ }
};

/** If the auth client is stuck (stale token / lock), clear the token and reload ONCE so the user lands on the login page. */
const hardResetOnce = () => {
  purgeStoredSession();
  try {
    if (!sessionStorage.getItem('sb_hard_reset')) {
      sessionStorage.setItem('sb_hard_reset', '1');
      window.location.reload();
    }
  } catch { /* ignore */ }
};

/** Reads the session but never hangs, and wipes a broken/stale token ("Invalid Refresh Token") so the user just gets the login page. */
const getSessionSafe = async () => {
  try {
    const res = await Promise.race([
      supabase.auth.getSession(),
      new Promise<never>((_, rej) => setTimeout(() => rej(new Error('Refresh Token timeout')), 6000)),
    ]);
    if (res.error && /refresh token/i.test(res.error.message || '')) throw res.error;
    return res;
  } catch (e) {
    purgeStoredSession();
    void supabase.auth.signOut({ scope: 'local' }).catch(() => {}); // fire-and-forget: awaiting it can hang
    return { data: { session: null }, error: e as Error };
  }
};

interface AuthState {
  user: User | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  error: string | null;
  profileDebug: string | null;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  hasPermission: (roles: UserRole[]) => boolean;
  checkSession: () => Promise<void>;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  isAuthenticated: false,
  isLoading: false,
  error: null,
  profileDebug: null,

  checkSession: async () => {
    // Only show the full-screen loader on the first check; re-checks must not unmount the page (caused endless 'Loading...' on admin pages)
    const wasAuthenticated = get().isAuthenticated;
    if (!wasAuthenticated) set({ isLoading: true });
    set({ profileDebug: null });
    // watchdog: if anything below hangs, never leave the user on an endless spinner
    const watchdog = setTimeout(() => {
      if (get().isLoading) { set({ user: null, isAuthenticated: false, isLoading: false }); hardResetOnce(); }
    }, 12000);
    try {
      const { data: { session }, error: sessionError } = await getSessionSafe();
      if (sessionError || !session?.user) {
        set({ user: null, isAuthenticated: false, isLoading: false });
        return;
      }

      const { data: profile, error: profileError } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', session.user.id)
        .single();

      if (profileError || !profile) {
        set({
          profileDebug: profileError
            ? `[${profileError.code ?? 'ERR'}] ${profileError.message ?? 'unknown'}`
            : 'No profile row returned',
        });

        const { data: newProfile, error: createError } = await supabase
          .from('profiles')
          .insert({
            id:        session.user.id,
            full_name: session.user.user_metadata?.name ?? session.user.email?.split('@')[0] ?? 'User',
            role:      'SALES_REP',
            company_id: null,
          })
          .select()
          .single();

        if (createError || !newProfile) {
          const fallback: User = {
            id:        session.user.id,
            username:  (session.user.email ?? '').split('@')[0],
            name:      session.user.email ?? 'User',
            email:     session.user.email ?? '',
            role:      UserRole.SALES_REP,
            createdAt: session.user.created_at,
            updatedAt: new Date().toISOString(),
          };
          set({ user: fallback, isAuthenticated: true, isLoading: false });
        } else {
          set({ user: mapProfileToUser(newProfile, session.user), isAuthenticated: true, isLoading: false });
        }
      } else {
        set({ user: mapProfileToUser(profile, session.user), isAuthenticated: true, isLoading: false });
      }
      const cu = get().user;
      if (cu && (cu.active === false || (cu.role === UserRole.SALES_REP && !cu.agencyId))) {
        purgeStoredSession();
        void supabase.auth.signOut({ scope: 'local' }).catch(() => {});
        set({ user: null, isAuthenticated: false, isLoading: false, error: (get().user?.active === false ? INACTIVE_MSG : NO_AGENCY_MSG) });
      }
    } catch (err) {
      set({ profileDebug: `CATCH: ${(err as Error)?.message}` });
      set({ user: null, isAuthenticated: false, isLoading: false });
      // Office users (not reps) must log in again after the browser was closed
      const u = get().user;
      if (!wasAuthenticated && u && isAutoLogoutRole(u.role) && wasBrowserClosed()) {
        try { sessionStorage.setItem('logout_reason', 'closed'); } catch { /* ignore */ }
        await get().logout();
      }
    } finally {
      clearTimeout(watchdog);
      if (get().isAuthenticated) { try { sessionStorage.removeItem('sb_hard_reset'); } catch { /* ignore */ } }
    }
  },

  login: async (email, password) => {
    set({ isLoading: true, error: null, profileDebug: null });
    try {
      const { data, error } = await supabase.auth.signInWithPassword({ email: toLoginEmail(email), password });

      if (error) {
        let msg = 'Invalid username/email or password';
        if (error.status === 400) {
          if (error.message?.includes('Invalid login credentials'))
            msg = 'Invalid username/email or password.';
          else if (error.message?.includes('Email not confirmed'))
            msg = 'Please confirm your email before logging in.';
          else
            msg = `Login failed: ${error.message}`;
        } else if (error.status === 429) {
          msg = 'Too many requests. Please try again later.';
        } else if (error.status === 500) {
          msg = 'Server error. Please try again later.';
        }
        set({ error: msg, isLoading: false });
        return;
      }

      if (!data.user) {
        set({ error: 'Login failed — no user returned.', isLoading: false });
        return;
      }

      const { data: profile, error: profileError } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', data.user.id)
        .single();

      if (profileError || !profile) {
        set({
          profileDebug: profileError
            ? `[${profileError.code ?? 'ERR'}] ${profileError.message ?? 'unknown'}`
            : 'No profile row returned',
        });

        const { data: newProfile, error: createError } = await supabase
          .from('profiles')
          .insert({
            id:        data.user.id,
            full_name: data.user.user_metadata?.name ?? data.user.email?.split('@')[0] ?? 'User',
            role:      'SALES_REP',
            company_id: null,
          })
          .select()
          .single();

        if (createError || !newProfile) {
          const fallback: User = {
            id:        data.user.id,
            username:  (data.user.email ?? '').split('@')[0],
            name:      data.user.email ?? 'User',
            email:     data.user.email ?? '',
            role:      UserRole.SALES_REP,
            createdAt: data.user.created_at,
            updatedAt: new Date().toISOString(),
          };
          set({ user: fallback, isAuthenticated: true, isLoading: false, error: null });
        } else {
          set({ user: mapProfileToUser(newProfile, data.user), isAuthenticated: true, isLoading: false, error: null });
        }
      } else {
        set({ user: mapProfileToUser(profile, data.user), isAuthenticated: true, isLoading: false, error: null });
      }
      // a sales rep must belong to an agency (company-warehouse reps belong to the warehouse agency)
      const u = get().user;
      if (u && (u.active === false || (u.role === UserRole.SALES_REP && !u.agencyId))) {
        purgeStoredSession();
        void supabase.auth.signOut({ scope: 'local' }).catch(() => {});
        set({ user: null, isAuthenticated: false, isLoading: false, error: (get().user?.active === false ? INACTIVE_MSG : NO_AGENCY_MSG) });
      }
    } catch (err: unknown) {
      const msg = (err as Error)?.message ?? 'An unexpected error occurred';
      set({ error: msg, isLoading: false });
    }
  },

  logout: async () => {
    try {
      await supabase.auth.signOut();
    } catch (err) {
      console.error('logout error:', err);
    } finally {
      set({ user: null, isAuthenticated: false });
    }
  },

  hasPermission: (roles) => {
    const { user } = get();
    if (!user) return false;
    return roles.includes(user.role);
  },
}));
