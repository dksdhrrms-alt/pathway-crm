/**
 * /api/trial-files
 *
 *   GET  — list files for one trial.
 *     ?trialId=<uuid>            required
 *     ?includeHistory=1          include older versions (default: head only)
 *
 *   POST — upload a new file (or new version of an existing label) and
 *          insert its metadata row.
 *          Content-Type: multipart/form-data
 *          Fields:  trialId, label, file, filename, mimeType?
 *
 * Pattern-C refactor for lib/trialFiles.ts. The service role key is used
 * on the server for both the metadata insert and the Storage upload so
 * the browser never needs direct Supabase/Storage access.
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

export async function GET(req: Request) {
  const r = await requireUser();
  if ('response' in r) return r.response;

  const url = new URL(req.url);
  const trialId = url.searchParams.get('trialId');
  const includeHistory = url.searchParams.get('includeHistory') === '1';
  if (!trialId) return NextResponse.json({ error: 'trialId required' }, { status: 400 });

  const supabase = sbServer();
  const { data, error } = await supabase
    .from('trial_files').select('*')
    .eq('trial_id', trialId)
    .order('uploaded_at', { ascending: false });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const rows = (data ?? []) as FileRow[];
  if (includeHistory) return NextResponse.json({ items: rows });

  // Head = row whose id is not referenced by any sibling's parent_file_id.
  const referenced = new Set(rows.map((r) => r.parent_file_id).filter(Boolean) as string[]);
  const heads = rows.filter((r) => !referenced.has(r.id));
  return NextResponse.json({ items: heads });
}

export async function POST(req: Request) {
  const r = await requireUser();
  if ('response' in r) return r.response;

  const form = await req.formData().catch(() => null);
  if (!form) return NextResponse.json({ error: 'multipart body required' }, { status: 400 });

  const trialId = String(form.get('trialId') || '').trim();
  const label = String(form.get('label') || '').trim();
  const filename = String(form.get('filename') || '').trim();
  const mimeType = (form.get('mimeType') ? String(form.get('mimeType')) : null) || null;
  const file = form.get('file');

  if (!trialId || !label || !filename || !(file instanceof Blob)) {
    return NextResponse.json(
      { error: 'trialId, label, filename and file are required' },
      { status: 400 }
    );
  }

  const supabase = sbServer();

  // Resolve the current head for (trial_id, label) so a repeat upload
  // of the same label becomes a new version instead of a duplicate.
  const { data: siblingsData, error: sibErr } = await supabase
    .from('trial_files').select('*')
    .eq('trial_id', trialId)
    .eq('label', label);
  if (sibErr) return NextResponse.json({ error: sibErr.message }, { status: 500 });
  const siblings = (siblingsData ?? []) as FileRow[];
  const referenced = new Set(siblings.map((s) => s.parent_file_id).filter(Boolean) as string[]);
  const head = siblings.find((s) => !referenced.has(s.id)) ?? null;

  // Storage path — timestamp prefix so collisions never clobber.
  const safeName = filename.replace(/[^\w.\-]/g, '_');
  const path = `${trialId}/${Date.now()}_${safeName}`;

  const { error: upErr } = await supabase.storage
    .from(BUCKET)
    .upload(path, file, {
      contentType: mimeType ?? undefined,
      cacheControl: '3600',
      upsert: false,
    });
  if (upErr) return NextResponse.json({ error: upErr.message }, { status: 500 });

  const { data: pub } = supabase.storage.from(BUCKET).getPublicUrl(path);

  const payload: Record<string, unknown> = {
    trial_id: trialId,
    parent_file_id: head?.id ?? null,
    version: head ? head.version + 1 : 1,
    label,
    url: pub.publicUrl,
    storage_path: path,
    file_size: file.size,
    mime_type: mimeType,
    uploaded_by: r.user.id,
  };

  const { data, error } = await supabase
    .from('trial_files').insert(payload).select('*').single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ item: data });
}
