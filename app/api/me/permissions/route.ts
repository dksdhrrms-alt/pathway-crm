/**
 * GET /api/me/permissions
 *
 * Returns the current signed-in user's `user_permissions` rows:
 *   [{ menu_item, permission }, ...]
 *
 * Used by hooks/useMenuAccess (runs on every page load for every user)
 * and by the admin-marketing troubleshooter panel. Pattern-C refactor:
 * previously this ran straight from the browser against Supabase with
 * the anon key — the single hottest anon-key path in the app.
 */
import { NextResponse } from 'next/server';
import { sbServer } from '@/lib/supabaseServer';
import { requireUser } from '@/lib/apiAuth';

export const dynamic = 'force-dynamic';

export async function GET() {
  const r = await requireUser();
  if ('response' in r) return r.response;

  const supabase = sbServer();
  const { data, error } = await supabase
    .from('user_permissions')
    .select('menu_item, permission')
    .eq('user_id', r.user.id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ items: data ?? [] });
}
