/**
 * /api/activity-attachments
 *
 *   GET  — list attachments.
 *     ?activityId=<uuid>       single activity
 *     ?activityIds=a,b,c       bulk (timeline / list views)
 *
 *   POST — multipart upload. Fields: file, activityId, uploadedBy?
 *          Server uploads to the `activity-attachments` bucket with the
 *          service role key and inserts the metadata row.
 *
 * Pattern-C refactor sibling of lib/activityAttachments.ts.
 */
import { NextResponse } from 'next/server';
import { sbServer } from '@/lib/supabaseServer';
import { requireUser } from '@/lib/apiAuth';

export const dynamic = 'force-dynamic';
const BUCKET = 'activity-attachments';

export async function GET(req: Request) {
  const r = await requireUser();
  if ('response' in r) return r.response;

  const url = new URL(req.url);
  const single = url.searchParams.get('activityId');
  const bulk = url.searchParams.get('activityIds');

  const supabase = sbServer();
  let q = supabase.from('activity_attachments').select('*').order('created_at');
  if (bulk) {
    const ids = bulk.split(',').map((s) => s.trim()).filter(Boolean);
    if (ids.length === 0) return NextResponse.json({ items: [] });
    q = q.in('activity_id', ids);
  } else if (single) {
    q = q.eq('activity_id', single);
  } else {
    return NextResponse.json({ error: 'activityId or activityIds required' }, { status: 400 });
  }
  const { data, error } = await q;
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ items: data ?? [] });
}

export async function POST(req: Request) {
  const r = await requireUser();
  if ('response' in r) return r.response;

  const form = await req.formData().catch(() => null);
  if (!form) return NextResponse.json({ error: 'multipart body required' }, { status: 400 });

  const activityId = String(form.get('activityId') || '').trim();
  const file = form.get('file');
  if (!activityId || !(file instanceof File)) {
    return NextResponse.json({ error: 'activityId and file are required' }, { status: 400 });
  }

  const supabase = sbServer();
  const safeName = file.name.replace(/[^a-zA-Z0-9.\-_]/g, '_');
  const path = `${activityId}/${Date.now()}-${safeName}`;

  const up = await supabase.storage.from(BUCKET).upload(path, file, {
    contentType: file.type || 'application/octet-stream',
    cacheControl: '3600',
    upsert: false,
  });
  if (up.error) return NextResponse.json({ error: up.error.message }, { status: 500 });

  const { data: pub } = supabase.storage.from(BUCKET).getPublicUrl(path);
  const payload = {
    activity_id: activityId,
    filename: file.name,
    url: pub.publicUrl,
    size_bytes: file.size,
    content_type: file.type || null,
    storage_path: path,
    uploaded_by: r.user.id,
  };
  const { data, error } = await supabase
    .from('activity_attachments')
    .insert(payload)
    .select('*')
    .single();
  if (error) {
    // Rollback the orphan storage object best-effort.
    try { await supabase.storage.from(BUCKET).remove([path]); } catch { /* ignore */ }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ item: data });
}
