/**
 * /api/directory/[id]
 *
 *   PATCH  — admin-tier only: soft delete (sets active=false). Kept
 *            as PATCH so historical birthday emails / audit logs can
 *            still tie to the row later.
 *            Body: { active: boolean }   (only `active` is honored here;
 *            use POST /api/directory to change other fields.)
 *
 *   DELETE — admin-tier only: hard delete the row. Used for typos /
 *            duplicates. UI confirms the irreversibility.
 *
 * Pattern-C refactor sibling of /api/directory/route.ts.
 */
import { NextResponse } from 'next/server';
import { sbServer } from '@/lib/supabaseServer';
import { requireRole, ADMIN_ROLES } from '@/lib/apiAuth';

export const dynamic = 'force-dynamic';

export async function PATCH(
  req: Request,
  ctx: { params: Promise<{ id: string }> }
) {
  const r = await requireRole(ADMIN_ROLES);
  if ('response' in r) return r.response;

  const { id } = await ctx.params;
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });

  const body = (await req.json().catch(() => null)) as { active?: boolean } | null;
  if (body == null || typeof body.active !== 'boolean') {
    return NextResponse.json(
      { error: 'body must include { active: boolean }' },
      { status: 400 }
    );
  }

  const supabase = sbServer();
  const { error } = await supabase
    .from('directory_entries')
    .update({ active: body.active, updated_at: new Date().toISOString() })
    .eq('id', id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}

export async function DELETE(
  _req: Request,
  ctx: { params: Promise<{ id: string }> }
) {
  const r = await requireRole(ADMIN_ROLES);
  if ('response' in r) return r.response;

  const { id } = await ctx.params;
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });

  const supabase = sbServer();
  const { error } = await supabase
    .from('directory_entries')
    .delete()
    .eq('id', id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
