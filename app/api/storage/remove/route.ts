/**
 * POST /api/storage/remove
 *
 * Remove one or more objects from a bucket.
 * Body (JSON): { bucket, paths: string[] }
 * Returns: { ok, removed }
 */
import { NextResponse } from 'next/server';
import { sbServer } from '@/lib/supabaseServer';
import { requireUser } from '@/lib/apiAuth';

export const dynamic = 'force-dynamic';

const BUCKET_ALLOWLIST = new Set<string>([
  'product-thumbnails',
  'product-files',
]);

export async function POST(req: Request) {
  const r = await requireUser();
  if ('response' in r) return r.response;

  const body = (await req.json().catch(() => null)) as
    | { bucket?: string; paths?: string[] }
    | null;
  const bucket = body?.bucket;
  const paths = body?.paths;
  if (!bucket || !Array.isArray(paths) || paths.length === 0) {
    return NextResponse.json({ error: 'bucket and non-empty paths required' }, { status: 400 });
  }
  if (!BUCKET_ALLOWLIST.has(bucket)) {
    return NextResponse.json({ error: `bucket '${bucket}' not allowed` }, { status: 403 });
  }

  const supabase = sbServer();
  const { error } = await supabase.storage.from(bucket).remove(paths);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, removed: paths.length });
}
