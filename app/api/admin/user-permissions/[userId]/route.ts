/**
 * /api/admin/user-permissions/[userId]
 *
 *   GET — admin-tier only: read a specific user's user_permissions rows.
 *         Used by the Admin → User Permissions panel to load the current
 *         state when an admin expands a user.
 *
 *   PUT — admin-tier only: replace that user's user_permissions rows in
 *         full. Body: { items: [{ menuItem, permission }, ...] }
 *         'permission' must be 'allow' or 'deny' — 'default' means delete
 *         (no row), so the caller filters those out before sending. The
 *         server deletes all existing rows and inserts the provided set
 *         in a single transaction equivalent (delete + insert).
 *
 * Pattern-C refactor: previously app/admin/page.tsx did the delete/insert
 * directly from the browser via the anon key — anyone who found the
 * admin bundle could rewrite anyone else's permissions.
 */
import { NextResponse } from 'next/server';
import { sbServer } from '@/lib/supabaseServer';
import { requireRole, ADMIN_ROLES } from '@/lib/apiAuth';

export const dynamic = 'force-dynamic';

export async function GET(
  _req: Request,
  ctx: { params: Promise<{ userId: string }> }
) {
  const r = await requireRole(ADMIN_ROLES);
  if ('response' in r) return r.response;

  const { userId } = await ctx.params;
  if (!userId) {
    return NextResponse.json({ error: 'userId required' }, { status: 400 });
  }

  const supabase = sbServer();
  const { data, error } = await supabase
    .from('user_permissions')
    .select('menu_item, permission')
    .eq('user_id', userId);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ items: data ?? [] });
}

interface PutItem {
  menuItem: string;
  permission: 'allow' | 'deny';
}
interface PutBody {
  items?: PutItem[];
}

export async function PUT(
  req: Request,
  ctx: { params: Promise<{ userId: string }> }
) {
  const r = await requireRole(ADMIN_ROLES);
  if ('response' in r) return r.response;

  const { userId } = await ctx.params;
  if (!userId) {
    return NextResponse.json({ error: 'userId required' }, { status: 400 });
  }

  const body = (await req.json().catch(() => null)) as PutBody | null;
  const items = body?.items ?? [];
  if (!Array.isArray(items)) {
    return NextResponse.json({ error: 'items must be an array' }, { status: 400 });
  }

  // Validate shape and reject anything not allow/deny. 'default' means
  // "no row" — callers should strip those before sending.
  const clean: { user_id: string; menu_item: string; permission: string }[] = [];
  for (const it of items) {
    if (!it || typeof it !== 'object') continue;
    const mi = String(it.menuItem || '').trim();
    const perm = String(it.permission || '').trim();
    if (!mi) continue;
    if (perm !== 'allow' && perm !== 'deny') continue;
    clean.push({ user_id: userId, menu_item: mi, permission: perm });
  }

  const supabase = sbServer();
  // Delete all existing rows for this user, then insert the new set.
  // If the insert fails we're left with a clean slate — safer than
  // leaving a half-updated row map.
  const { error: delErr } = await supabase
    .from('user_permissions')
    .delete()
    .eq('user_id', userId);
  if (delErr) return NextResponse.json({ error: delErr.message }, { status: 500 });

  if (clean.length > 0) {
    const { error: insErr } = await supabase
      .from('user_permissions')
      .insert(clean);
    if (insErr) return NextResponse.json({ error: insErr.message }, { status: 500 });
  }

  return NextResponse.json({ ok: true, count: clean.length });
}
