-- 47-rls-strict.sql
--
-- Pattern-C Phase 5 (2026-12-17).
--
-- Flip every table in the public schema from `USING (true)` (permissive)
-- to deny-all. Every browser database call now routes through
-- `/api/db/[table]` (authenticated, service-role) and the service role
-- key bypasses RLS entirely, so dropping the permissive policies does
-- NOT break the app — it just slams the door on the anon-key path.
--
-- Also enables RLS on `account_budgets`, which until now had RLS OFF.
--
-- Effect of this migration in plain English:
--   - If anyone ever gets hold of the Supabase anon key and tries to
--     query these tables directly, every query returns zero rows.
--   - The CRM continues to function because all legitimate DB access
--     is now server-side via the service role key.
--
-- Safety: policies can be re-created later (e.g. a granular `anon` or
-- `authenticated` policy on commodity_prices if we ever want public
-- market data) — this migration is non-destructive to rows, only to
-- the policy objects.

BEGIN;

-- 1) Turn RLS ON everywhere (no-op where it's already on). The one
--    outlier is `account_budgets`, which had RLS OFF entirely.
ALTER TABLE public.account_budgets ENABLE ROW LEVEL SECURITY;

-- 2) Drop every existing policy in the public schema. Generated from
--    `pg_policies` on the live DB as of 2026-12-17 — pre-audited list
--    rather than a loop so this file is readable and reviewable.
DROP POLICY IF EXISTS "Allow all"                               ON public.accounts;
DROP POLICY IF EXISTS "Allow all"                               ON public.activities;
DROP POLICY IF EXISTS "activity_attachments_all"                ON public.activity_attachments;
DROP POLICY IF EXISTS "Allow all"                               ON public.budget_teams;
DROP POLICY IF EXISTS "comments_all"                            ON public.comments;
DROP POLICY IF EXISTS "commodity_prices_read"                   ON public.commodity_prices;
DROP POLICY IF EXISTS "Allow all"                               ON public.contacts;
DROP POLICY IF EXISTS "directory_all"                           ON public.directory_entries;
DROP POLICY IF EXISTS "industry_news_read"                      ON public.industry_news;
DROP POLICY IF EXISTS "inv_forecasts_all"                       ON public.inventory_forecasts;
DROP POLICY IF EXISTS "inv_locations_all"                       ON public.inventory_locations;
DROP POLICY IF EXISTS "inv_products_all"                        ON public.inventory_products;
DROP POLICY IF EXISTS "inv_stock_lots_all"                      ON public.inventory_stock_lots;
DROP POLICY IF EXISTS "Allow all"                               ON public.opportunities;
DROP POLICY IF EXISTS "product_library_files_all"               ON public.product_library_files;
DROP POLICY IF EXISTS "product_library_folder_approvers_all"    ON public.product_library_folder_approvers;
DROP POLICY IF EXISTS "product_library_folders_all"             ON public.product_library_folders;
DROP POLICY IF EXISTS "product_library_links_all"               ON public.product_library_links;
DROP POLICY IF EXISTS "product_library_products_all"            ON public.product_library_products;
DROP POLICY IF EXISTS "Allow all"                               ON public.rnd_budgets;
DROP POLICY IF EXISTS "Allow all"                               ON public.rnd_expenses;
DROP POLICY IF EXISTS "Allow all"                               ON public.sale_records;
DROP POLICY IF EXISTS "Allow all"                               ON public.sales_budgets;
DROP POLICY IF EXISTS "Allow all"                               ON public.tasks;
DROP POLICY IF EXISTS "trial_files_all"                         ON public.trial_files;
DROP POLICY IF EXISTS "trial_report_recipients_all"             ON public.trial_report_recipients;
DROP POLICY IF EXISTS "trial_updates_all"                       ON public.trial_updates;
DROP POLICY IF EXISTS "trials_all"                              ON public.trials;
DROP POLICY IF EXISTS "Allow all"                               ON public.upload_history;
DROP POLICY IF EXISTS "Allow all"                               ON public.user_permissions;
DROP POLICY IF EXISTS "user_weekly_momentum_read"               ON public.user_weekly_momentum;
DROP POLICY IF EXISTS "Allow all"                               ON public.users;

-- 3) Verify: every table in public now has RLS ON and zero policies.
--    The following query will return any violators (should be empty).
--
-- SELECT c.relname, c.relrowsecurity,
--        (SELECT count(*) FROM pg_policies p WHERE p.schemaname='public' AND p.tablename=c.relname) AS policy_count
-- FROM pg_class c
-- WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r'
--   AND (c.relrowsecurity = false OR
--        (SELECT count(*) FROM pg_policies p WHERE p.schemaname='public' AND p.tablename=c.relname) > 0)
-- ORDER BY c.relname;

COMMIT;
