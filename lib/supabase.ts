/**
 * ⚠️  DEPRECATED — kept only as a server-only shim.
 *
 * Pattern-C Phase 4 (2026-12-17): this file used to export a
 * browser-side Supabase client wired to the NEXT_PUBLIC_SUPABASE_ANON_KEY
 * env var. That client is now gone — the anon key no longer needs to
 * reach the browser at all.
 *
 * To catch any missed consumer, this module is now 'server-only'. If a
 * Client Component imports it (directly or transitively), Next.js fails
 * the build with a clear error. The runtime re-export uses the
 * service-role key via lib/supabaseServer so any remaining server
 * callers continue to work.
 *
 * New code should import `sbServer` from './supabaseServer' instead.
 */
import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { sbServer } from './supabaseServer';

export const supabaseEnabled = true;

// Backwards-compat: a lazily-instantiated service-role client. The
// shape matches the old export so existing server-side callers keep
// working without edits.
let _client: SupabaseClient | null = null;
function client(): SupabaseClient {
  if (!_client) _client = sbServer();
  return _client;
}

// Export as `supabase` (old name) but delegate every property access to
// a per-request service-role client. We use a Proxy so legacy call
// sites like `supabase.from(...)` and `supabase.storage.from(...)`
// keep working without a rewrite.
export const supabase: SupabaseClient = new Proxy({} as SupabaseClient, {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  get(_t, prop: string | symbol) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return (client() as any)[prop];
  },
});
