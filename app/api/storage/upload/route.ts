/**
 * POST /api/storage/upload   (multipart/form-data)
 *
 * General-purpose Supabase Storage upload proxy.
 * Fields:
 *   bucket   required  — must be in BUCKET_ALLOWLIST
 *   path     required  — storage key (e.g. 'thumbnails/abc.png')
 *   file     required  — the blob to upload
 *   upsert?  optional  — '1' to overwrite
 *
 * Returns: { path, url }  (`url` = public URL of the stored object)
 *
 * The caller must already be signed in. Bucket allowlist prevents
 * someone from varying the field to reach other buckets.
 */
import { NextResponse } from 'next/server';
import { sbServer } from '@/lib/supabaseServer';
import { requireUser } from '@/lib/apiAuth';

export const dynamic = 'force-dynamic';

const BUCKET_ALLOWLIST = new Set<string>([
  'product-thumbnails',
  'product-files',
  // trial-files + activity-attachments are reached via their own
  // dedicated routes (/api/trial-files, /api/activity-attachments);
  // listed here only if we later decide to funnel everything through
  // this generic endpoint.
]);

export async function POST(req: Request) {
  const r = await requireUser();
  if ('response' in r) return r.response;

  const form = await req.formData().catch(() => null);
  if (!form) return NextResponse.json({ error: 'multipart body required' }, { status: 400 });

  const bucket = String(form.get('bucket') || '').trim();
  const path = String(form.get('path') || '').trim();
  const upsert = String(form.get('upsert') || '') === '1';
  const file = form.get('file');

  if (!bucket || !path || !(file instanceof Blob)) {
    return NextResponse.json({ error: 'bucket, path, file required' }, { status: 400 });
  }
  if (!BUCKET_ALLOWLIST.has(bucket)) {
    return NextResponse.json({ error: `bucket '${bucket}' not allowed` }, { status: 403 });
  }

  const contentType =
    (file instanceof File && file.type) || 'application/octet-stream';

  const supabase = sbServer();
  const up = await supabase.storage.from(bucket).upload(path, file, {
    contentType,
    cacheControl: '3600',
    upsert,
  });
  if (up.error) return NextResponse.json({ error: up.error.message }, { status: 500 });

  const { data: pub } = supabase.storage.from(bucket).getPublicUrl(path);
  return NextResponse.json({ path, url: pub.publicUrl });
}
