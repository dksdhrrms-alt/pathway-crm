/**
 * /api/trials/[id]
 *   PATCH  — finish (`{ action: 'finish' }`) or reopen (`{ action: 'reopen' }`)
 *            a trial. Kept distinct from the generic upsert so the UI
 *            can hit a single, intention-revealing endpoint.
 *   DELETE — hard delete; `trial_updates` cascades via FK.
 *
 * Any authenticated user may call these — role-level enforcement is
 * via the menu gate (same as the earlier browser-side behavior).
 */
import { NextResponse } from 'next/server';
import { sbServer } from '@/lib/supabaseServer';
import { requireUser } from '@/lib/apiAuth';

export const dynamic = 'force-dynamic';

export async function PATCH(
  req: Request,
  ctx: { params: Promise<{ id: string }> }
) {
  const r = await requireUser();
  if ('response' in r) return r.response;

  const { id } = await ctx.params;
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });

  const body = (await req.json().catch(() => null)) as { action?: string } | null;
  if (body?.action !== 'finish' && body?.action !== 'reopen') {
    return NextResponse.json(
      { error: "action must be 'finish' or 'reopen'" },
      { status: 400 }
    );
  }

  const supabase = sbServer();
  const now = new Date().toISOString();
  const { error } = await supabase
    .from('trials')
    .update({
      finished_at: body.action === 'finish' ? now : null,
      updated_at: now,
    })
    .eq('id', id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}

export async function DELETE(
  _req: Request,
  ctx: { params: Promise<{ id: string }> }
) {
  const r = await requireUser();
  if ('response' in r) return r.response;

  const { id } = await ctx.params;
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });

  const supabase = sbServer();
  const { error } = await supabase.from('trials').delete().eq('id', id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
