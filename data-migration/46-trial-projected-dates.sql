-- ============================================================
-- Trial Timeline view (requested by Patty on 2026-12-14).
--
-- Marketing needs to see upcoming + in-flight trials on a Gantt-
-- style calendar so they can line up materials in advance instead
-- of reacting after a trial has already started.
--
-- Semantics:
--   · A trial is shown on /trials → Timeline tab only when BOTH
--     projected_start_date AND projected_end_date are populated.
--     This makes "contracted" vs "just an idea" explicit without
--     adding another boolean.
--   · Weekly History and the Tracker tab still show every trial
--     regardless of these fields — so nothing is hidden from R&D.
-- ============================================================
ALTER TABLE trials
  ADD COLUMN IF NOT EXISTS projected_start_date date,
  ADD COLUMN IF NOT EXISTS projected_end_date   date;

CREATE INDEX IF NOT EXISTS idx_trials_projected
  ON trials (projected_start_date, projected_end_date)
  WHERE projected_start_date IS NOT NULL AND projected_end_date IS NOT NULL;

COMMENT ON COLUMN trials.projected_start_date IS
  'Contracted / expected start date. Populate only after contract is signed. Trial Timeline view filters on this + projected_end_date.';
COMMENT ON COLUMN trials.projected_end_date IS
  'Expected wrap-up date. Populate with the projected finish once the trial start date is known.';
