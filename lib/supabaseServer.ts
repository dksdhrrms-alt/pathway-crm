/**
 * Server-only Supabase client.
 *
 * ⚠️  NEVER import this from a Client Component or any file with 'use client'.
 *    It carries the **service role key**, which bypasses RLS and MUST never
 *    leave the server. If this ever ends up in a browser bundle, every row
 *    of every table in the database is exposed.
 *
 * Use this from:
 *   - /app/api/**\/route.ts            (API routes)
 *   - Server Components (no 'use client')
 *   - /auth.ts and other server-side NextAuth code
 *   - Cron jobs under /app/api/cron/**
 *
 * Do NOT use this from:
 *   - Any file with 'use client' at the top
 *   - lib/CRMContext.tsx, lib/UserContext.tsx, hooks/*
 *   - app/components/**  (unless the file is explicitly server-only)
 *
 * For any browser-side data need, call a Next.js API route via fetch()
 * instead; that route then uses this server client with a session check.
 *
 * Added as part of the Pattern-C refactor (see DEMO_SETUP.md / SECURITY.md).
 */

import 'server-only'; // throws a hard build error if bundled for the browser
import { createClient, SupabaseClient } from '@supabase/supabase-js';

const url =
  process.env.SUPABASE_URL ??
  process.env.NEXT_PUBLIC_SUPABASE_URL ??
  '';

// Service role key — bypasses RLS. Server-only.
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';

if (!url || !serviceKey) {
  // Surface the problem loudly in server logs so missing env is obvious
  // rather than producing silent 500s at request time.
  console.error(
    '[supabaseServer] Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY. ' +
      'This client will fail every query until these are set.'
  );
}

/**
 * Fresh per-call client — `persistSession: false` because there is no browser
 * to hold a session here, and we want each API-route invocation to be stateless.
 * Keeping the instantiation per-call (rather than a module singleton) also
 * avoids any accidental cross-request state in a serverless runtime.
 */
export function sbServer(): SupabaseClient {
  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
