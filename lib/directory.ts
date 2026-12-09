/**
 * Directory — thin CRUD wrapper for the `directory_entries` table
 * (data-migration/45-directory.sql).
 *
 * The data model is tiny on purpose: name + title + email + phone +
 * birthday (month/day only). Year is excluded — the Daily Birthday
 * cron only needs month+day, and leaving out the year avoids
 * leaking age.
 *
 * `active` is a soft-delete flag so historical birthday emails /
 * audit logs can still tie back to the person. The UI exposes a
 * hard delete too for correcting typos.
 */

import { createClient } from '@supabase/supabase-js';

function sb() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
  return createClient(url, key, { auth: { persistSession: false } });
}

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

export async function listDirectory(opts: { includeInactive?: boolean } = {}): Promise<DirectoryEntry[]> {
  let q = sb().from('directory_entries').select('*').order('last_name');
  if (!opts.includeInactive) q = q.eq('active', true);
  const { data, error } = await q;
  if (error) throw error;
  return (data as Row[]).map(asEntry);
}

export async function upsertDirectoryEntry(
  input: Partial<DirectoryEntry> & { firstName: string; lastName: string },
): Promise<DirectoryEntry> {
  const payload: Record<string, unknown> = {
    first_name: input.firstName.trim(),
    last_name: input.lastName.trim(),
    title: input.title?.trim() || null,
    email: input.email?.trim().toLowerCase() || null,
    phone: input.phone?.trim() || null,
    birth_month: input.birthMonth ?? null,
    birth_day: input.birthDay ?? null,
    active: input.active ?? true,
    updated_at: new Date().toISOString(),
  };
  if (input.id) payload.id = input.id;
  const { data, error } = await sb()
    .from('directory_entries').upsert(payload).select('*').single();
  if (error) throw error;
  return asEntry(data as Row);
}

/** Soft delete — flips `active` to false. Preferred over hard
 *  delete for "person left the company" so history is intact. */
export async function deactivateDirectoryEntry(id: string): Promise<void> {
  const { error } = await sb()
    .from('directory_entries')
    .update({ active: false, updated_at: new Date().toISOString() })
    .eq('id', id);
  if (error) throw error;
}

/** Hard delete — row disappears. Use only for typos / duplicates. */
export async function deleteDirectoryEntry(id: string): Promise<void> {
  const { error } = await sb().from('directory_entries').delete().eq('id', id);
  if (error) throw error;
}

// ── Birthday helpers ──────────────────────────────────────────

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
