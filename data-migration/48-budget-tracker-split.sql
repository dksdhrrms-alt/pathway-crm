-- 48 — Split Budget Tracker into R&D + Marketing with monthly planning.
-- Applied to production 2026-12-17 via Supabase MCP.
--
-- New `budget_plans` holds the per-(scope, team, year, month) planned
-- amount so the UI can show a monthly target per cell rather than
-- always `annual / 12`. The existing rnd_budgets table is left intact
-- (annual rollup, legacy) but the UI drives off budget_plans going
-- forward.
--
-- rnd_expenses gets a `scope` column so one table serves both trackers;
-- all existing rows default to 'rnd' (accurate — Marketing Budget
-- Tracker is new).

CREATE TABLE IF NOT EXISTS public.budget_plans (
  id              TEXT PRIMARY KEY DEFAULT ('bp-' || gen_random_uuid()::text),
  scope           TEXT NOT NULL CHECK (scope IN ('rnd', 'marketing')),
  team            TEXT NOT NULL,
  year            INTEGER NOT NULL,
  month           INTEGER NOT NULL CHECK (month BETWEEN 1 AND 12),
  planned_amount  NUMERIC(14, 2) NOT NULL DEFAULT 0,
  notes           TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (scope, team, year, month)
);

CREATE INDEX IF NOT EXISTS budget_plans_scope_year_idx
  ON public.budget_plans (scope, year);

ALTER TABLE public.budget_plans ENABLE ROW LEVEL SECURITY;
-- No policies — only the server's service-role key reaches this.

ALTER TABLE public.rnd_expenses
  ADD COLUMN IF NOT EXISTS scope TEXT NOT NULL DEFAULT 'rnd'
  CHECK (scope IN ('rnd', 'marketing'));

CREATE INDEX IF NOT EXISTS rnd_expenses_scope_year_month_idx
  ON public.rnd_expenses (scope, year, month);
