/**
 * Server-only subset of lib/db.ts.
 *
 * lib/db.ts is now a browser-side wrapper that talks to /api/db — which
 * strips credential columns (`password`, `password_hash`) from every
 * users response. But a few server-side flows (e.g. change-password)
 * genuinely need the password hash to verify the current password.
 * Those callers import from HERE and use the service role key directly.
 *
 * NEVER import this from a Client Component — `sbServer` carries the
 * server-only guard that makes importing it from the browser a build
 * error on purpose.
 */
import 'server-only';
import { sbServer } from './supabaseServer';
import type { AppUser } from './users';
import { toCamel, toSnake } from './db';

/** Server-side user lookup that includes the password hash. Used by
 *  /api/auth/change-password and any other route that must verify a
 *  password. The row has every column, including the credential hash. */
export async function dbGetUserByEmailServer(email: string): Promise<AppUser | null> {
  const sb = sbServer();
  const { data, error } = await sb
    .from('users').select('*')
    .eq('email', email.toLowerCase().trim())
    .single();
  if (error || !data) return null;
  return toCamel(data) as unknown as AppUser;
}

/** Server-side update for users. Mirrors dbUpdateUser but bypasses the
 *  /api/db scrubber so a route can store the freshly-hashed password. */
export async function dbUpdateUserServer(id: string, updates: Partial<AppUser>): Promise<void> {
  const sb = sbServer();
  const { error } = await sb
    .from('users')
    .update(toSnake(updates as unknown as Record<string, unknown>))
    .eq('id', id);
  if (error) throw error;
}
