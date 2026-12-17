/**
 * /api/trial-files/[id]
 *
 *   GET    — return the full version chain for this file (oldest → newest).
 *            Use when the UI wants to show history for one head row.
 *
 *   DELETE — delete this file row and its storage object, plus child
 *            version storage objects (the child rows cascade via FK).
 */
import { NextResponse } from 'next/server';
import { sbServer } from '@/lib/supabaseServer';
import { requireUser } from '@/lib/apiAuth';

export const dynamic = 'force-dynamic';

const BUCKET = 'trial-files';

interface FileRow {
  id: string; trial_id: string; parent_file_id: string | null; version: number;
  label: string; url: string; storage_path: string | null;
  file_size: number | null; mime_type: string | null;
  uploaded_by: string | null; uploaded_at: string;
}

export async function GET(
  _req: Request,
  ctx: { params: Promise<{ id: string }> }
) {
  const r = await requireUser();
  if ('response' in r) return r.response;
  const { id } = await ctx.params;
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });

  const supabase = sbServer();
  const { data: headData, error: headErr } = await supabase
    .from('trial_files').select('*').eq('id', id).single();
  if (headErr) return NextResponse.json({ error: headErr.message }, { status: 500 });

  const chain: FileRow[] = [headData as FileRow];
  let cursor: string | null = (headData as FileRow).parent_file_id;
  while (cursor) {
    const { data: p, error: pErr } = await supabase
      .from('trial_files').select('*').eq('id', cursor).maybeSingle();
    if (pErr) return NextResponse.json({ error: pErr.message }, { status: 500 });
    if (!p) break;
    chain.push(p as FileRow);
    cursor = (p as FileRow).parent_file_id;
  }
  return NextResponse.json({ items: chain.reverse() });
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
  const { data: head, error: headErr } = await supabase
    .from('trial_files').select('storage_path').eq('id', id).single();
  if (headErr) return NextResponse.json({ error: headErr.message }, { status: 500 });

  const { data: children, error: childErr } = await supabase
    .from('trial_files').select('storage_path').eq('parent_file_id', id);
  if (childErr) return NextResponse.json({ error: childErr.message }, { status: 500 });

  const paths = [
    (head as { storage_path: string | null }).storage_path,
    ...((children ?? []) as { storage_path: string | null }[]).map((r) => r.storage_path),
  ].filter((p): p is string => !!p);
  if (paths.length) {
    const { error: rmErr } = await supabase.storage.from(BUCKET).remove(paths);
    // Don't 500 the whole request if storage cleanup fails — the DB
    // row delete below is the user-visible action and recovery of an
    // orphan object is trivial. Log instead.
    if (rmErr) console.error('[trial-files] storage remove failed:', rmErr.message);
  }

  const { error: delErr } = await supabase
    .from('trial_files').delete().eq('id', id);
  if (delErr) return NextResponse.json({ error: delErr.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
