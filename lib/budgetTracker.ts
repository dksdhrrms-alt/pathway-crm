/**
 * Budget Tracker — shared data layer for R&D and Marketing trackers.
 *
 * Both trackers paint the same "4 teams × 12 months" grid of (planned
 * amount, actual spent) cells, differing only by `scope`. The data
 * lives in two tables:
 *
 *   budget_plans   — one row per (scope, team, year, month).
 *                    planned_amount = how much the team expects to spend
 *                    in that month. Inline-edited from the grid.
 *
 *   rnd_expenses   — one row per expense.
 *                    scope='rnd' | 'marketing' separates the two trackers.
 *                    (Table retained its original name to avoid a
 *                    column-wide rename; both scopes write here.)
 *
 * Everything routes through /api/db/* (service role, session-gated) —
 * this file is browser-safe.
 */

export type BudgetScope = 'rnd' | 'marketing';

/** All possible budget teams — mirror of the CRM's existing taxonomy
 *  (Trial animalGroup / users.team). Hardcoded on purpose so admins
 *  don't have to maintain a parallel list.
 *
 *  'other' is the R&D-only catch-all for New Product Development spend
 *  that doesn't cleanly map to a species team. Marketing hides it. */
const ALL_BUDGET_TEAMS = [
  { id: 'poultry',   label: 'Poultry',        scopes: ['rnd', 'marketing'] as const },
  { id: 'swine',     label: 'Swine',          scopes: ['rnd', 'marketing'] as const },
  { id: 'ruminants', label: 'Ruminants',      scopes: ['rnd', 'marketing'] as const },
  { id: 'latam',     label: 'LATAM',          scopes: ['rnd', 'marketing'] as const },
  { id: 'other',     label: 'Other (NPD)',    scopes: ['rnd'] as const },
] as const;

export type TeamId = typeof ALL_BUDGET_TEAMS[number]['id'];

/** Teams a given scope renders, in display order. */
export function teamsForScope(scope: BudgetScope): { id: TeamId; label: string }[] {
  return ALL_BUDGET_TEAMS
    .filter((t) => (t.scopes as readonly string[]).includes(scope))
    .map(({ id, label }) => ({ id, label }));
}

/** Legacy export — defaults to the R&D list (superset). Prefer
 *  teamsForScope(scope) in new call sites. */
export const BUDGET_TEAMS = teamsForScope('rnd');

export interface BudgetPlan {
  id: string;
  scope: BudgetScope;
  team: TeamId;
  year: number;
  month: number;            // 1-12
  plannedAmount: number;
  notes: string | null;
  updatedAt: string;
}

export interface BudgetExpense {
  id: string;
  scope: BudgetScope;
  team: TeamId;
  year: number;
  month: number;
  name: string;
  description: string | null;
  amount: number;
  ownerId: string | null;
  createdAt: string;
  archivedAt: string | null;
  category: string | null;  // legacy 'rnd' | 'event' flag — kept for display only
}

type PlanRow = {
  id: string; scope: BudgetScope; team: TeamId; year: number; month: number;
  planned_amount: number | string; notes: string | null; updated_at: string;
};
type ExpenseRow = {
  id: string; scope: BudgetScope; team: TeamId; year: number; month: number;
  name: string; description: string | null;
  amount: number | string; owner_id: string | null;
  created_at: string; archived_at: string | null;
  category: string | null;
};

function asPlan(r: PlanRow): BudgetPlan {
  return {
    id: r.id, scope: r.scope, team: r.team, year: r.year, month: r.month,
    plannedAmount: Number(r.planned_amount) || 0,
    notes: r.notes, updatedAt: r.updated_at,
  };
}
function asExpense(r: ExpenseRow): BudgetExpense {
  return {
    id: r.id, scope: r.scope, team: r.team, year: r.year, month: r.month,
    name: r.name, description: r.description,
    amount: Number(r.amount) || 0,
    ownerId: r.owner_id,
    createdAt: r.created_at, archivedAt: r.archived_at,
    category: r.category,
  };
}

async function apiError(res: Response): Promise<Error> {
  const p = (await res.json().catch(() => null)) as { error?: string } | null;
  return new Error(p?.error || `request failed (${res.status})`);
}

// ─── budget_plans ─────────────────────────────────────────────

export async function listPlans(scope: BudgetScope, year: number): Promise<BudgetPlan[]> {
  const res = await fetch('/api/db/budget_plans', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action: 'select',
      filters: [
        { col: 'scope', op: 'eq', val: scope },
        { col: 'year', op: 'eq', val: year },
      ],
    }),
  });
  if (!res.ok) throw await apiError(res);
  const payload = (await res.json()) as { items?: PlanRow[] };
  return (payload.items ?? []).map(asPlan);
}

/** Upsert the ANNUAL plan for one (scope, team, year). We re-use the
 *  existing budget_plans table with the convention `month = 0` meaning
 *  "annual rollup", which keeps the row model and unique constraint
 *  (scope, team, year, month) intact without a schema migration. */
export async function upsertAnnualPlan(input: {
  scope: BudgetScope; team: TeamId; year: number; plannedAmount: number;
}): Promise<void> {
  const row = {
    scope: input.scope,
    team: input.team,
    year: input.year,
    month: 0,                // 0 = annual
    planned_amount: input.plannedAmount,
    updated_at: new Date().toISOString(),
  };
  const res = await fetch('/api/db/budget_plans', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action: 'upsert', row,
      onConflict: 'scope,team,year,month',
      returning: false,
    }),
  });
  if (!res.ok) throw await apiError(res);
}

/** @deprecated — kept as a thin alias so the old per-month inline edit
 *  path doesn't break if anything still calls it. Any month value is
 *  accepted but only (month === 0) rows are read by the new UI. */
export async function upsertPlan(input: {
  scope: BudgetScope; team: TeamId; year: number; month: number;
  plannedAmount: number;
}): Promise<void> {
  const row = {
    scope: input.scope,
    team: input.team,
    year: input.year,
    month: input.month,
    planned_amount: input.plannedAmount,
    updated_at: new Date().toISOString(),
  };
  const res = await fetch('/api/db/budget_plans', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action: 'upsert', row,
      onConflict: 'scope,team,year,month',
      returning: false,
    }),
  });
  if (!res.ok) throw await apiError(res);
}

// ─── rnd_expenses (shared by both scopes) ────────────────────

export async function listExpenses(scope: BudgetScope, year: number): Promise<BudgetExpense[]> {
  const res = await fetch('/api/db/rnd_expenses', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action: 'select',
      filters: [
        { col: 'scope', op: 'eq', val: scope },
        { col: 'year', op: 'eq', val: year },
        { col: 'archived_at', op: 'is', val: null },
      ],
      order: [{ col: 'month', ascending: true }, { col: 'created_at', ascending: false }],
    }),
  });
  if (!res.ok) throw await apiError(res);
  const payload = (await res.json()) as { items?: ExpenseRow[] };
  return (payload.items ?? []).map(asExpense);
}

export async function createExpense(input: {
  scope: BudgetScope;
  team: TeamId;
  year: number;
  month: number;
  name: string;
  description?: string | null;
  amount: number;
  ownerId?: string | null;
  category?: string | null;  // 'rnd' | 'event' legacy
}): Promise<BudgetExpense> {
  const row = {
    scope: input.scope,
    team: input.team,
    year: input.year,
    month: input.month,
    name: input.name.trim(),
    description: input.description?.trim() || null,
    amount: input.amount,
    owner_id: input.ownerId || null,
    category: input.category || input.scope,
  };
  const res = await fetch('/api/db/rnd_expenses', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'insert', row, single: true }),
  });
  if (!res.ok) throw await apiError(res);
  const payload = (await res.json()) as { item?: ExpenseRow };
  if (!payload.item) throw new Error('empty response from /api/db/rnd_expenses');
  return asExpense(payload.item);
}

export async function deleteExpense(id: string): Promise<void> {
  // Soft delete — matches the existing dbDeleteRndExpense pattern.
  const res = await fetch('/api/db/rnd_expenses', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action: 'update',
      patch: { archived_at: new Date().toISOString() },
      filters: [{ col: 'id', op: 'eq', val: id }],
      returning: false,
    }),
  });
  if (!res.ok) throw await apiError(res);
}

// ─── Derived helpers ─────────────────────────────────────────

/** Per-team summary: one annual budget + monthly spend buckets +
 *  cumulative YTD. The UI's grid row renders straight from this. */
export interface TeamSummary {
  team: TeamId;
  annual: number;                 // annual plan (0 when unset)
  monthly: number[];              // 12 entries, spend per month (index 0 = Jan)
  cumulative: number[];           // 12 entries, YTD at end of each month
  ytdSpent: number;               // total spent in year (= cumulative[11])
  pctOfAnnual: number;            // ytdSpent / annual, 0 when annual=0
  monthlyFairShare: number;       // annual / 12 — threshold for red fill
}

/** Build one TeamSummary per team the given scope renders. */
export function buildTeamSummaries(
  plans: BudgetPlan[], expenses: BudgetExpense[],
  scope: BudgetScope = 'rnd',
): TeamSummary[] {
  // Annual plan lookup — month = 0 is the convention for "annual".
  // Fall back to the sum of month-level rows if a scope has legacy
  // monthly-only data from before the redesign.
  const annualByTeam = new Map<TeamId, number>();
  const monthlySumByTeam = new Map<TeamId, number>();
  for (const p of plans) {
    if (p.month === 0) {
      annualByTeam.set(p.team, p.plannedAmount);
    } else {
      monthlySumByTeam.set(p.team, (monthlySumByTeam.get(p.team) ?? 0) + p.plannedAmount);
    }
  }
  return teamsForScope(scope).map(({ id: team }) => {
    const monthly = Array(12).fill(0) as number[];
    for (const e of expenses) {
      if (e.team === team && e.month >= 1 && e.month <= 12) {
        monthly[e.month - 1] += e.amount;
      }
    }
    const cumulative = monthly.reduce<number[]>((acc, v) => {
      acc.push((acc.length ? acc[acc.length - 1] : 0) + v);
      return acc;
    }, []);
    const annual = annualByTeam.get(team) ?? monthlySumByTeam.get(team) ?? 0;
    const ytdSpent = cumulative[11] ?? 0;
    return {
      team,
      annual,
      monthly, cumulative,
      ytdSpent,
      pctOfAnnual: annual > 0 ? ytdSpent / annual : 0,
      monthlyFairShare: annual > 0 ? annual / 12 : 0,
    };
  });
}

export function summarize(
  plans: BudgetPlan[], expenses: BudgetExpense[],
  scope: BudgetScope = 'rnd',
) {
  const summaries = buildTeamSummaries(plans, expenses, scope);
  const annualPlanned = summaries.reduce((s, t) => s + t.annual, 0);
  const ytdSpent = summaries.reduce((s, t) => s + t.ytdSpent, 0);
  const remaining = annualPlanned - ytdSpent;
  return { annualPlanned, ytdSpent, remaining, summaries };
}

export function fmtMoney(n: number): string {
  if (!Number.isFinite(n)) return '$0';
  if (Math.abs(n) >= 1_000_000) return `$${(n / 1_000_000).toFixed(1)}M`;
  if (Math.abs(n) >= 1_000)     return `$${Math.round(n / 1_000)}K`;
  return `$${Math.round(n).toLocaleString()}`;
}

export const MONTHS_SHORT = ['J','F','M','A','M','J','J','A','S','O','N','D'];
export const MONTHS_LONG = [
  'January','February','March','April','May','June',
  'July','August','September','October','November','December',
];
