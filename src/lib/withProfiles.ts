import { supabase } from './supabase';

/**
 * Adds `profiles: { full_name }` to each row by looking the people up separately.
 * (PostgREST can only embed `profiles` when the column has a foreign key to public.profiles,
 * but most of our user columns point at auth.users, so embedding fails with "Could not find a relationship".)
 */
export async function withProfiles<T extends Record<string, any>>(rows: T[] | null | undefined, key: string): Promise<(T & { profiles: { full_name: string | null } | null })[]> {
  const list = rows || [];
  const ids = [...new Set(list.map(r => r[key]).filter(Boolean))] as string[];
  const names = new Map<string, string | null>();
  if (ids.length) {
    const { data } = await supabase.from('profiles').select('id, full_name').in('id', ids);
    ((data as any[]) || []).forEach(p => names.set(p.id, p.full_name));
  }
  return list.map(r => ({ ...r, profiles: r[key] ? { full_name: names.get(r[key]) ?? null } : null }));
}
