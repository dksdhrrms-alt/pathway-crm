/**
 * /marketing-budget — Marketing Budget Tracker.
 *
 * Twin page to /rnd-budget. The shared <BudgetTrackerView> component
 * handles all of the grid + modal + summary logic; this page only
 * picks the `scope` and title.
 */
'use client';

import BudgetTrackerView from '@/app/components/BudgetTrackerView';

export default function MarketingBudgetPage() {
  return (
    <BudgetTrackerView
      scope="marketing"
      title="Marketing Budget Tracker"
      subtitle="Plan monthly marketing spend per team and track actuals. Click a cell to set its monthly budget."
    />
  );
}
