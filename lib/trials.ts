/**
 * Trial Tracker — browser-side wrapper over /api/trials and
 * /api/trial-updates. Pattern-C refactor (2026-12-17): used to talk to
 * Supabase directly from the browser via the anon key. The export
 * surface is unchanged so app/trials/page.tsx needs no edits.
 *
 * Server-side callers (crons, AI routes, generate-weekly-report) go to
 * Supabase directly with the service role key and do NOT use this file.
 */

// ── Types ─────────────────────────────────────────────────────

/** Top-level animal grouping — chosen to match both the external
 *  tracker and the Weekly Report sections (Monogastric/Ruminants/LATAM). */
export type AnimalGroup = 'Poultry' | 'Swine' | 'Poultry/Swine' | 'Ruminants' | 'LATAM' | 'Common';

/** Weekly update stage. Order matters — rendering code sorts by
 *  this enum to show in-progress trials ahead of on-hold ones. */
export type TrialStage =
  | 'Protocol / Pre-start'
  | 'Active Trial'
  | 'Analysis / Reporting'
  | 'On Hold'
  | 'Complete';

export const TRIAL_STAGES: TrialStage[] = [
  'Protocol / Pre-start', 'Active Trial', 'Analysis / Reporting', 'On Hold', 'Complete',
];

/** Green = healthy, Amber = watch, Red = at-risk. Mirrors the
 *  Health signal on the external tracker. */
export type TrialHealth = 'Green' | 'Amber' | 'Red';
export const TRIAL_HEALTHS: TrialHealth[] = ['Green', 'Amber', 'Red'];

/** Phase options per animal group. */
export const PHASES_BY_GROUP: Record<AnimalGroup, string[]> = {
  Poultry:         ['Broiler', 'Layer', 'Turkey', 'Other Poultry'],
  Swine:           ['Nursery', 'Grower', 'Finisher', 'Wean-to-Finish', 'Gestation', 'Lactation', 'Other Swine'],
  'Poultry/Swine': ['Mixed Poultry/Swine'],
  Ruminants:       ['Dairy', 'Beef', 'Calf', 'Other Ruminants'],
  LATAM:           ['Monogastric (LATAM)', 'Ruminants (LATAM)', 'Other LATAM'],
  Common:          ['Stage 1', 'Stage 2', 'Stage 3', 'Stage 4', 'Stage 5', 'Completed', 'Other R&D'],
};

export interface Trial {
  id: string;
  name: string;
  animalGroup: AnimalGroup;
  phase: string;
  finishedAt: string | null;
  projectedStartDate: string | null;
  projectedEndDate: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TrialUpdate {
  id: string;
  trialId: string;
  weekEnding: string;
  dueDate: string | null;
  stage: TrialStage;
  health: TrialHealth;
  owner: string | null;
  whatHappened: string | null;
  nextStep: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

// ── Row shapes ────────────────────────────────────────────────

type TrialRow = {
  id: string; name: string; animal_group: AnimalGroup; phase: string;
  finished_at: string | null;
  projected_start_date: string | null;
  projected_end_date: string | null;
  created_by: string | null;
  created_at: string; updated_at: string;
};
type UpdateRow = {
  id: string; trial_id: string; week_ending: string; due_date: string | null;
  stage: TrialStage; health: TrialHealth; owner: string | null;
  what_happened: string | null; next_step: string | null;
  created_by: string | null; created_at: string; updated_at: string;
};

function asTrial(r: TrialRow): Trial {
  return {
    id: r.id, name: r.name, animalGroup: r.animal_group, phase: r.phase,
    finishedAt: r.finished_at,
    projectedStartDate: r.projected_start_date,
    projectedEndDate: r.projected_end_date,
    createdBy: r.created_by,
    createdAt: r.created_at, updatedAt: r.updated_at,
  };
}

function asUpdate(r: UpdateRow): TrialUpdate {
  return {
    id: r.id, trialId: r.trial_id, weekEnding: r.week_ending, dueDate: r.due_date,
    stage: r.stage, health: r.health, owner: r.owner,
    whatHappened: r.what_happened, nextStep: r.next_step,
    createdBy: r.created_by, createdAt: r.created_at, updatedAt: r.updated_at,
  };
}

async function asError(res: Response): Promise<Error> {
  const payload = (await res.json().catch(() => null)) as { error?: string } | null;
  return new Error(payload?.error || `request failed (${res.status})`);
}

// ── Trials ───────────────────────────────────────────────────

export async function listTrials(): Promise<Trial[]> {
  const res = await fetch('/api/trials', { cache: 'no-store' });
  if (!res.ok) throw await asError(res);
  const payload = (await res.json()) as { items?: TrialRow[] };
  return (payload.items ?? []).map(asTrial);
}

export async function upsertTrial(
  input: Partial<Trial> & { name: string; animalGroup: AnimalGroup; phase: string },
): Promise<Trial> {
  const res = await fetch('/api/trials', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      id: input.id,
      name: input.name,
      animalGroup: input.animalGroup,
      phase: input.phase,
      finishedAt: input.finishedAt ?? null,
      projectedStartDate: input.projectedStartDate ?? null,
      projectedEndDate: input.projectedEndDate ?? null,
    }),
  });
  if (!res.ok) throw await asError(res);
  const payload = (await res.json()) as { item?: TrialRow };
  if (!payload.item) throw new Error('empty response from /api/trials');
  return asTrial(payload.item);
}

export async function finishTrial(id: string): Promise<void> {
  const res = await fetch(`/api/trials/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'finish' }),
  });
  if (!res.ok) throw await asError(res);
}

export async function reopenTrial(id: string): Promise<void> {
  const res = await fetch(`/api/trials/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'reopen' }),
  });
  if (!res.ok) throw await asError(res);
}

export async function deleteTrial(id: string): Promise<void> {
  const res = await fetch(`/api/trials/${encodeURIComponent(id)}`, { method: 'DELETE' });
  if (!res.ok) throw await asError(res);
}

// ── Updates ──────────────────────────────────────────────────

export async function listUpdates(): Promise<TrialUpdate[]> {
  const res = await fetch('/api/trial-updates', { cache: 'no-store' });
  if (!res.ok) throw await asError(res);
  const payload = (await res.json()) as { items?: UpdateRow[] };
  return (payload.items ?? []).map(asUpdate);
}

export async function upsertUpdate(
  input: Partial<TrialUpdate> & {
    trialId: string; weekEnding: string; stage: TrialStage; health: TrialHealth;
  },
): Promise<TrialUpdate> {
  const res = await fetch('/api/trial-updates', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      id: input.id,
      trialId: input.trialId,
      weekEnding: input.weekEnding,
      dueDate: input.dueDate ?? null,
      stage: input.stage,
      health: input.health,
      owner: input.owner ?? null,
      whatHappened: input.whatHappened ?? null,
      nextStep: input.nextStep ?? null,
    }),
  });
  if (!res.ok) throw await asError(res);
  const payload = (await res.json()) as { item?: UpdateRow };
  if (!payload.item) throw new Error('empty response from /api/trial-updates');
  return asUpdate(payload.item);
}

export async function deleteUpdate(id: string): Promise<void> {
  const res = await fetch(`/api/trial-updates/${encodeURIComponent(id)}`, { method: 'DELETE' });
  if (!res.ok) throw await asError(res);
}

/** Weekly Report use-case — all updates for one week-ending date,
 *  joined to their trial. Finished trials are excluded by default. */
export async function listUpdatesForWeek(
  weekEnding: string, opts: { includeFinished?: boolean } = {},
): Promise<{ trial: Trial; update: TrialUpdate }[]> {
  const [trialsRes, updatesRes] = await Promise.all([
    fetch('/api/trials', { cache: 'no-store' }),
    fetch(`/api/trial-updates?week=${encodeURIComponent(weekEnding)}`, { cache: 'no-store' }),
  ]);
  if (!trialsRes.ok) throw await asError(trialsRes);
  if (!updatesRes.ok) throw await asError(updatesRes);
  const trialsPayload = (await trialsRes.json()) as { items?: TrialRow[] };
  const updatesPayload = (await updatesRes.json()) as { items?: UpdateRow[] };
  const trialById = new Map((trialsPayload.items ?? []).map((r) => [r.id, asTrial(r)]));
  const out: { trial: Trial; update: TrialUpdate }[] = [];
  for (const u of updatesPayload.items ?? []) {
    const trial = trialById.get(u.trial_id);
    if (!trial) continue;
    if (!opts.includeFinished && trial.finishedAt) continue;
    out.push({ trial, update: asUpdate(u) });
  }
  return out;
}

/** All updates for one trial, newest first. Used by Weekly History. */
export async function listUpdatesForTrial(trialId: string): Promise<TrialUpdate[]> {
  const res = await fetch(`/api/trial-updates?trialId=${encodeURIComponent(trialId)}`, { cache: 'no-store' });
  if (!res.ok) throw await asError(res);
  const payload = (await res.json()) as { items?: UpdateRow[] };
  return (payload.items ?? []).map(asUpdate);
}

// ── Date helpers (pure, no network) ──────────────────────────

/** The external tracker treats the week-ending date as a Wednesday. */
export function wednesdayOf(d: Date = new Date()): string {
  const day = d.getDay();
  const offset = 3 - day;
  const w = new Date(d);
  w.setDate(w.getDate() + offset);
  const y = w.getFullYear();
  const m = String(w.getMonth() + 1).padStart(2, '0');
  const dd = String(w.getDate()).padStart(2, '0');
  return `${y}-${m}-${dd}`;
}

/** List of recent week-ending Wednesdays (newest first). */
export function recentWeekEndings(count = 12): string[] {
  const out: string[] = [];
  const base = new Date();
  for (let i = 0; i < count; i++) {
    const d = new Date(base);
    d.setDate(d.getDate() - 7 * i);
    out.push(wednesdayOf(d));
  }
  return Array.from(new Set(out)).sort((a, b) => b.localeCompare(a));
}

/** Format a YYYY-MM-DD as "Oct 7, 2026" for display. */
export function formatWeekEnding(iso: string): string {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  return dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}
