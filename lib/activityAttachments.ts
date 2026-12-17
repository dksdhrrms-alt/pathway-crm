/**
 * Activity attachments — browser-side wrapper over
 * /api/activity-attachments. Pattern-C refactor (2026-12-17).
 * Public export shape unchanged.
 */

export interface ActivityAttachment {
  id: string;
  activityId: string;
  filename: string;
  url: string;
  sizeBytes: number;
  contentType: string | null;
  storagePath: string | null;
  uploadedBy: string | null;
  createdAt: string;
}

type Row = {
  id: string;
  activity_id: string;
  filename: string;
  url: string;
  size_bytes: number | string;
  content_type: string | null;
  storage_path: string | null;
  uploaded_by: string | null;
  created_at: string;
};

function asRow(r: Row): ActivityAttachment {
  return {
    id: r.id,
    activityId: r.activity_id,
    filename: r.filename,
    url: r.url,
    sizeBytes: Number(r.size_bytes) || 0,
    contentType: r.content_type,
    storagePath: r.storage_path,
    uploadedBy: r.uploaded_by,
    createdAt: r.created_at,
  };
}

async function asError(res: Response): Promise<Error> {
  const p = (await res.json().catch(() => null)) as { error?: string } | null;
  return new Error(p?.error || `request failed (${res.status})`);
}

/** Format bytes as a short human-readable string (12 KB / 3.4 MB). */
export function fmtBytes(n: number): string {
  if (!n || n < 1024) return `${n || 0} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

export async function listActivityAttachments(activityId: string): Promise<ActivityAttachment[]> {
  if (!activityId) return [];
  const res = await fetch(
    `/api/activity-attachments?activityId=${encodeURIComponent(activityId)}`,
    { cache: 'no-store' },
  );
  if (!res.ok) throw await asError(res);
  const payload = (await res.json()) as { items?: Row[] };
  return (payload.items ?? []).map(asRow);
}

export async function listAttachmentsFor(activityIds: string[]): Promise<Map<string, ActivityAttachment[]>> {
  const map = new Map<string, ActivityAttachment[]>();
  if (activityIds.length === 0) return map;
  const res = await fetch(
    `/api/activity-attachments?activityIds=${encodeURIComponent(activityIds.join(','))}`,
    { cache: 'no-store' },
  );
  if (!res.ok) throw await asError(res);
  const payload = (await res.json()) as { items?: Row[] };
  for (const r of payload.items ?? []) {
    const a = asRow(r);
    const arr = map.get(a.activityId) || [];
    arr.push(a);
    map.set(a.activityId, arr);
  }
  return map;
}

export async function uploadActivityAttachment(
  file: File,
  activityId: string,
  _opts: { uploadedBy?: string } = {},
): Promise<ActivityAttachment> {
  const form = new FormData();
  form.append('activityId', activityId);
  form.append('file', file, file.name);
  // uploadedBy is now stamped server-side from the NextAuth session —
  // the optional input is kept for signature compatibility but ignored.
  const res = await fetch('/api/activity-attachments', { method: 'POST', body: form });
  if (!res.ok) throw await asError(res);
  const payload = (await res.json()) as { item?: Row };
  if (!payload.item) throw new Error('empty response from /api/activity-attachments');
  return asRow(payload.item);
}

export async function deleteActivityAttachment(a: ActivityAttachment): Promise<void> {
  const res = await fetch(`/api/activity-attachments/${encodeURIComponent(a.id)}`, {
    method: 'DELETE',
  });
  if (!res.ok) throw await asError(res);
}
