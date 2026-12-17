/**
 * Directory — client-side wrapper over /api/directory.
 *
 * Pattern-C refactor (2026-12-17): this module used to talk to Supabase
 * directly from the browser via the anon key. It now calls the
 * authenticated /api/directory routes, which run server-side with the
 * service role key and NextAuth session gating. The exported shape is
 * unchanged so the /directory page needs no edits beyond this file.
 *
 * Server-side callers (the birthday-wish cron) do NOT use this module
 * — they talk to Supabase directly with the service role key. Keep it
 * that way: this file is for the browser.
 */

export interface DirectoryEntry {
  id: string;
  firstName: string;
  lastName: string;
  title: string | null;
  email: string | null;
  phone: string | null;
  /** 1-12, null when unknown. */
  birthMonth: number | null;
  /** 1-31, null when unknown. */
  birthDay: number | null;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

type Row = {
  id: string; first_name: string; last_name: string;
  title: string | null; email: string | null; phone: string | null;
  birth_month: number | null; birth_day: number | null;
  active: boolean; created_at: string; updated_at: string;
};

function asEntry(r: Row): DirectoryEntry {
  return {
    id: r.id, firstName: r.first_name, lastName: r.last_name,
    title: r.title, email: r.email, phone: r.phone,
    birthMonth: r.birth_month, birthDay: r.birth_day,
    active: r.active, createdAt: r.created_at, updatedAt: r.updated_at,
  };
}

async function asError(res: Response): Promise<Error> {
  const payload = (await res.json().catch(() => null)) as { error?: string } | null;
  return new Error(payload?.error || `request failed (${res.status})`);
}

export async function listDirectory(
  opts: { includeInactive?: boolean } = {}
): Promise<DirectoryEntry[]> {
  const qs = opts.includeInactive ? '?includeInactive=1' : '';
  const res = await fetch(`/api/directory${qs}`, { cache: 'no-store' });
  if (!res.ok) throw await asError(res);
  const payload = (await res.json()) as { items?: Row[] };
  return (payload.items ?? []).map(asEntry);
}

export async function upsertDirectoryEntry(
  input: Partial<DirectoryEntry> & { firstName: string; lastName: string },
): Promise<DirectoryEntry> {
  const res = await fetch('/api/directory', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  if (!res.ok) throw await asError(res);
  const payload = (await res.json()) as { item?: Row };
  if (!payload.item) throw new Error('empty response from /api/directory');
  return asEntry(payload.item);
}

/** Soft delete — flips `active` to false. Preferred over hard
 *  delete for "person left the company" so history is intact. */
export async function deactivateDirectoryEntry(id: string): Promise<void> {
  const res = await fetch(`/api/directory/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ active: false }),
  });
  if (!res.ok) throw await asError(res);
}

/** Hard delete — row disappears. Use only for typos / duplicates. */
export async function deleteDirectoryEntry(id: string): Promise<void> {
  const res = await fetch(`/api/directory/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  if (!res.ok) throw await asError(res);
}

// ── Birthday helpers (pure functions, no network) ────────────

/** `null` when birthday is unset, otherwise "Mar 23" style. */
export function formatBirthday(month: number | null, day: number | null): string | null {
  if (!month || !day) return null;
  const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  return `${MONTHS[month - 1]} ${day}`;
}

/** Days until the person's next birthday from `today` (inclusive:
 *  birthday today → 0). Null when either field is missing. Leap-year
 *  birthdays (Feb 29) fall back to Mar 1 in non-leap years. */
export function daysUntilBirthday(
  month: number | null, day: number | null, today: Date = new Date(),
): number | null {
  if (!month || !day) return null;
  const y = today.getFullYear();
  let next = new Date(y, month - 1, day);
  if (isNaN(next.getTime())) next = new Date(y, month, 1); // Feb 29 in non-leap → Mar 1
  const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  if (next < startOfToday) {
    // Already passed this year — roll to next year.
    next = new Date(y + 1, month - 1, day);
    if (isNaN(next.getTime())) next = new Date(y + 1, month, 1);
  }
  const ms = next.getTime() - startOfToday.getTime();
  return Math.round(ms / 86400_000);
}
