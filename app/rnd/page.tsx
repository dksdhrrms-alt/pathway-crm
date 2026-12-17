/**
 * /rnd — redirect to the new /rnd-budget page.
 *
 * The old combined "Budget Tracker" at /rnd was split into two
 * scoped pages on 2026-12-17: /rnd-budget and /marketing-budget.
 * Any existing bookmarks, email links or sidebar states that still
 * point at /rnd land here and bounce to the right place.
 */
import { redirect } from 'next/navigation';

export default function RndRedirect() {
  redirect('/rnd-budget');
}
