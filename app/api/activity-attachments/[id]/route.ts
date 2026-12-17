/**
 * DELETE /api/activity-attachments/[id]
 *
 * Deletes the row then the storage object (best-effort).
 */
import { NextResponse } from 'next/server';
import { sbServer } from '@/lib/supabaseServer';
import { requireUser } from '@/lib/apiAuth';

export const dynamic = 'force-dynamic';
const BUCKET = 'activity-attachments';

export async function DELETE(
  _req: Request,
  ctx: { params: Promise<{ id: string }> }
) {
  const r = await requireUser();
  if ('response' in r) return r.response;
  const { id } = await ctx.params;
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });

  const supabase = sbServer();
  const { data: row, error: readErr } = await supabase
    .from('activity_attachments').select('storage_path').eq('id', id).single();
  if (readErr) return NextResponse.json({ error: readErr.message }, { status: 500 });

  const { error: delErr } = await supabase
    .from('activity_attachments').delete().eq('id', id);
  if (delErr) return NextResponse.json({ error: delErr.message }, { status: 500 });

  const path = (row as { storage_path: string | null })?.storage_path;
  if (path) {
    try { await supabase.storage.from(BUCKET).remove([path]); }
    catch (e) { console.error('[activity-attachments] storage remove failed:', e); }
  }
  return NextResponse.json({ ok: true });
}
