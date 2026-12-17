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

/** Four canonical teams — mirror of the CRM's existing taxonomy
 *  (Trial animalGroup / users.team). Hardcoded on purpose so admins
 *  don't have to maintain a parallel list. */
export const BUDGET_TEAMS = [
  { id: 'poultry',   label: 'Poultry' },
  { id: 'swine',     label: 'Swine' },
  { id: 'ruminants', label: 'Ruminants' },
  { id: 'latam',     label: 'LATAM' },
] as const;

export type TeamId = typeof BUDGET_TEAMS[number]['id'];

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

/** Upsert the planned amount for one (scope, team, year, month) cell.
 *  Inline grid edit calls this on blur. */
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

export interface CellSummary {
  planned: number;
  spent: number;
  over: boolean;    // spent > planned
  pctOfPlan: number; // 0..1+
}

/** Build a quick lookup from `(team,month)` → cell summary. */
export function buildGrid(
  plans: BudgetPlan[], expenses: BudgetExpense[],
): Map<string, CellSummary> {
  const grid = new Map<string, CellSummary>();
  for (const p of plans) {
    const key = `${p.team}:${p.month}`;
    grid.set(key, { planned: p.plannedAmount, spent: 0, over: false, pctOfPlan: 0 });
  }
  for (const e of expenses) {
    const key = `${e.team}:${e.month}`;
    const cur = grid.get(key) ?? { planned: 0, spent: 0, over: false, pctOfPlan: 0 };
    cur.spent += e.amount;
    grid.set(key, cur);
  }
  // Second pass: compute over / pctOfPlan after all spent is summed.
  for (const [k, v] of grid) {
    v.over = v.planned > 0 && v.spent > v.planned;
    v.pctOfPlan = v.planned > 0 ? v.spent / v.planned : (v.spent > 0 ? 1 : 0);
    grid.set(k, v);
  }
  return grid;
}

export function summarize(plans: BudgetPlan[], expenses: BudgetExpense[]) {
  const annualPlanned = plans.reduce((s, p) => s + p.plannedAmount, 0);
  const ytdSpent = expenses.reduce((s, e) => s + e.amount, 0);
  const remaining = annualPlanned - ytdSpent;
  return { annualPlanned, ytdSpent, remaining };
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
