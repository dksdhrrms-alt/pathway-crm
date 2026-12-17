/**
 * /rnd-budget — R&D Budget Tracker.
 *
 * Thin page wrapper around <BudgetTrackerView scope="rnd" />. All of the
 * UI, state and data wiring lives in the shared component so this page
 * and /marketing-budget stay in sync.
 */
'use client';

import BudgetTrackerView from '@/app/components/BudgetTrackerView';

export default function RndBudgetPage() {
  return (
    <BudgetTrackerView
      scope="rnd"
      title="R&D Budget Tracker"
      subtitle="Plan monthly budgets per team and track actual spend. Click a cell to set its monthly budget."
    />
  );
}
