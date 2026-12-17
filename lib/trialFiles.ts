/**
 * Trial Materials — browser-side wrapper over /api/trial-files and
 * /api/trial-report-recipients.
 *
 * Pattern-C refactor (2026-12-17): used to upload / query / delete
 * directly against Supabase + Storage from the browser via the anon
 * key. All reads, writes AND the file upload itself now go through
 * authenticated API routes using the service role key server-side.
 */

import type { AppUser, TrialAccessTeam } from './users';
import type { AnimalGroup, Trial } from './trials';

// ── animal_group → access bucket ──────────────────────────────

/** Six animal_group values → four access buckets. Single source of truth. */
export function animalGroupToAccessTeam(g: AnimalGroup): TrialAccessTeam {
  if (g === 'Ruminants') return 'ruminants';
  if (g === 'LATAM')     return 'latam';
  if (g === 'Common')    return 'common';
  return 'monogastrics'; // Poultry, Swine, Poultry/Swine
}

/** Inverse — used when filtering trial list to one bucket. */
export function accessTeamToAnimalGroups(t: TrialAccessTeam): AnimalGroup[] {
  if (t === 'ruminants')   return ['Ruminants'];
  if (t === 'latam')       return ['LATAM'];
  if (t === 'common')      return ['Common'];
  return ['Poultry', 'Swine', 'Poultry/Swine'];
}

// ── Permission check ─────────────────────────────────────────

const ADMIN_TIER = new Set(['admin', 'ceo', 'coo', 'administrative_manager']);

function directorBucketsFor(user: AppUser): TrialAccessTeam[] {
  if (user.role !== 'sales_director') return [];
  if (user.team === 'monogastrics' || user.team === 'swine') return ['monogastrics'];
  if (user.team === 'ruminants') return ['ruminants'];
  if (user.team === 'latam')     return ['latam'];
  return [];
}

export function canAccessTrialFiles(user: AppUser | null | undefined, trial: Pick<Trial, 'animalGroup'>): boolean {
  if (!user) return false;
  if (ADMIN_TIER.has(user.role)) return true;
  const grants = user.trialAccessTeams ?? [];
  const bucket = animalGroupToAccessTeam(trial.animalGroup);
  if (directorBucketsFor(user).includes(bucket)) return true;
  return grants.includes(bucket);
}

export function accessibleBucketsFor(user: AppUser | null | undefined): TrialAccessTeam[] {
  if (!user) return [];
  if (ADMIN_TIER.has(user.role)) return ['monogastrics', 'ruminants', 'latam', 'common'];
  const dir = directorBucketsFor(user);
  const explicit = user.trialAccessTeams ?? [];
  return Array.from(new Set([...dir, ...explicit])) as TrialAccessTeam[];
}

// ── Types + row shapes ───────────────────────────────────────

export interface TrialFile {
  id: string;
  trialId: string;
  parentFileId: string | null;
  version: number;
  label: string;
  url: string;
  storagePath: string | null;
  fileSize: number | null;
  mimeType: string | null;
  uploadedBy: string | null;
  uploadedAt: string;
}

type FileRow = {
  id: string; trial_id: string; parent_file_id: string | null; version: number;
  label: string; url: string; storage_path: string | null;
  file_size: number | null; mime_type: string | null;
  uploaded_by: string | null; uploaded_at: string;
};

function asFile(r: FileRow): TrialFile {
  return {
    id: r.id, trialId: r.trial_id, parentFileId: r.parent_file_id, version: r.version,
    label: r.label, url: r.url, storagePath: r.storage_path,
    fileSize: r.file_size, mimeType: r.mime_type,
    uploadedBy: r.uploaded_by, uploadedAt: r.uploaded_at,
  };
}

async function asError(res: Response): Promise<Error> {
  const payload = (await res.json().catch(() => null)) as { error?: string } | null;
  return new Error(payload?.error || `request failed (${res.status})`);
}

// ── CRUD ─────────────────────────────────────────────────────

export async function listFilesForTrial(
  trialId: string, opts: { includeHistory?: boolean } = {},
): Promise<TrialFile[]> {
  const qs = new URLSearchParams({ trialId });
  if (opts.includeHistory) qs.set('includeHistory', '1');
  const res = await fetch(`/api/trial-files?${qs}`, { cache: 'no-store' });
  if (!res.ok) throw await asError(res);
  const payload = (await res.json()) as { items?: FileRow[] };
  return (payload.items ?? []).map(asFile);
}

export async function listVersionChain(fileId: string): Promise<TrialFile[]> {
  const res = await fetch(`/api/trial-files/${encodeURIComponent(fileId)}`, { cache: 'no-store' });
  if (!res.ok) throw await asError(res);
  const payload = (await res.json()) as { items?: FileRow[] };
  return (payload.items ?? []).map(asFile);
}

/** Upload a new file (or new version of an existing one) via multipart
 *  form data to the server. The server does the Storage upload and the
 *  metadata insert with the service role key. */
export async function uploadTrialFile(input: {
  trialId: string;
  label: string;
  file: File | Blob;
  filename: string;
  mimeType?: string;
  uploadedBy?: string | null;
}): Promise<TrialFile> {
  const form = new FormData();
  form.append('trialId', input.trialId);
  form.append('label', input.label);
  form.append('filename', input.filename);
  if (input.mimeType) form.append('mimeType', input.mimeType);
  form.append('file', input.file, input.filename);

  const res = await fetch('/api/trial-files', { method: 'POST', body: form });
  if (!res.ok) throw await asError(res);
  const payload = (await res.json()) as { item?: FileRow };
  if (!payload.item) throw new Error('empty response from /api/trial-files');
  return asFile(payload.item);
}

export async function deleteTrialFile(id: string): Promise<void> {
  const res = await fetch(`/api/trial-files/${encodeURIComponent(id)}`, { method: 'DELETE' });
  if (!res.ok) throw await asError(res);
}

// ── Weekly Trial Report recipients ───────────────────────────

export interface TrialReportRecipient {
  email: string;
  label: string | null;
  teams: TrialAccessTeam[];
  createdAt: string;
}
type RecipRow = { email: string; label: string | null; teams: TrialAccessTeam[]; created_at: string };

export async function listReportRecipients(): Promise<TrialReportRecipient[]> {
  const res = await fetch('/api/trial-report-recipients', { cache: 'no-store' });
  if (!res.ok) throw await asError(res);
  const payload = (await res.json()) as { items?: RecipRow[] };
  return (payload.items ?? []).map((r) => ({
    email: r.email, label: r.label,
    teams: Array.isArray(r.teams) ? r.teams : ['monogastrics','ruminants','latam'],
    createdAt: r.created_at,
  }));
}

export async function upsertReportRecipient(r: {
  email: string; label?: string | null; teams?: TrialAccessTeam[];
}): Promise<void> {
  const res = await fetch('/api/trial-report-recipients', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(r),
  });
  if (!res.ok) throw await asError(res);
}

export async function deleteReportRecipient(email: string): Promise<void> {
  const res = await fetch(
    `/api/trial-report-recipients/${encodeURIComponent(email.trim().toLowerCase())}`,
    { method: 'DELETE' }
  );
  if (!res.ok) throw await asError(res);
}

// ── Formatting helpers ───────────────────────────────────────

export function formatFileSize(bytes: number | null): string {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** Maximum uploadable size per file, in bytes. 50 MB mirrors the
 *  Admin-Marketing product-files limit. */
export const TRIAL_FILE_MAX_BYTES = 50 * 1024 * 1024;
