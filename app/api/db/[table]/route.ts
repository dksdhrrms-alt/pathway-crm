/**
 * Generic DB proxy — /api/db/[table]
 *
 * One endpoint for all the plain CRUD that lib/db.ts, lib/comments.ts,
 * lib/productLinks.ts and lib/budgetStore.ts used to run straight from
 * the browser against Supabase. Pattern-C refactor (2026-12-17).
 *
 * Request body:
 *   {
 *     action:    'select' | 'insert' | 'upsert' | 'update' | 'delete',
 *     columns?:  string                            — select  (default '*')
 *     filters?:  { col, op, val }[]                — select / update / delete
 *                 ops: eq, neq, in, is, gt, gte, lt, lte, like
 *     order?:    { col, ascending? }[]             — select
 *     range?:    [start, end]                      — select
 *     row?:      Record<string,unknown>            — insert / upsert
 *     rows?:     Record<string,unknown>[]          — insert / upsert (bulk)
 *     patch?:    Record<string,unknown>            — update
 *     onConflict?: string                          — upsert
 *     returning?: boolean                          — insert/upsert/update (default: true)
 *     single?:    boolean                          — insert/upsert — .single()
 *   }
 *
 * Security:
 *   - Caller must be signed in (NextAuth session). No role gating here
 *     beyond that; we preserve the previous behavior where the browser
 *     could already do any of these operations via the anon key with
 *     permissive RLS. A later pass can tighten per-table / per-action.
 *   - The `table` param MUST appear in TABLE_ALLOWLIST or the request
 *     is refused — prevents attackers from varying the URL to reach
 *     tables that weren't exposed to the browser before (e.g. `secrets`
 *     if such a table ever gets added).
 *   - For the `users` table the server scrubs `password` and
 *     `password_hash` from the response so a wide select on that table
 *     can never return the credential hash.
 */

import { NextResponse } from 'next/server';
import { sbServer } from '@/lib/supabaseServer';
import { requireUser } from '@/lib/apiAuth';

export const dynamic = 'force-dynamic';

const TABLE_ALLOWLIST = new Set<string>([
  'users',
  'accounts',
  'contacts',
  'opportunities',
  'tasks',
  'activities',
  'sale_records',
  'upload_history',
  'sales_budgets',
  'account_budgets',
  'rnd_budgets',
  'rnd_expenses',
  'budget_teams',
  'budget_plans',
  'projects',
  'comments',
  'product_library_links',
  'product_library_products',
  'product_library_files',
  'product_library_folders',
  'product_library_folder_approvers',
]);

// Columns we always strip from a `users` response. Even if a caller asks
// for '*', the server removes these before returning so the credential
// hash cannot be scraped via this endpoint.
const USERS_STRIP = new Set<string>(['password', 'password_hash']);

interface Filter { col: string; op: string; val: unknown }
interface Order { col: string; ascending?: boolean }

interface Body {
  action?: string;
  columns?: string;
  filters?: Filter[];
  order?: Order[];
  range?: [number, number];
  row?: Record<string, unknown>;
  rows?: Record<string, unknown>[];
  patch?: Record<string, unknown>;
  onConflict?: string;
  returning?: boolean;
  single?: boolean;
}

function scrubUsers(rows: unknown): unknown {
  if (!Array.isArray(rows)) {
    if (rows && typeof rows === 'object') {
      const r = { ...(rows as Record<string, unknown>) };
      for (const k of Array.from(USERS_STRIP)) delete r[k];
      return r;
    }
    return rows;
  }
  return rows.map((row) => {
    if (row && typeof row === 'object') {
      const r = { ...(row as Record<string, unknown>) };
      for (const k of Array.from(USERS_STRIP)) delete r[k];
      return r;
    }
    return row;
  });
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function applyFilters(q: any, filters?: Filter[]): any {
  if (!filters?.length) return q;
  for (const f of filters) {
    if (!f?.col || !f?.op) continue;
    switch (f.op) {
      case 'eq':  q = q.eq(f.col, f.val); break;
      case 'neq': q = q.neq(f.col, f.val); break;
      case 'in':  q = q.in(f.col, f.val as unknown[]); break;
      case 'is':  q = q.is(f.col, f.val as null | boolean); break;
      case 'gt':  q = q.gt(f.col, f.val); break;
      case 'gte': q = q.gte(f.col, f.val); break;
      case 'lt':  q = q.lt(f.col, f.val); break;
      case 'lte': q = q.lte(f.col, f.val); break;
      case 'like': q = q.like(f.col, String(f.val)); break;
      default: /* unknown op ignored */ break;
    }
  }
  return q;
}

export async function POST(
  req: Request,
  ctx: { params: Promise<{ table: string }> }
) {
  const r = await requireUser();
  if ('response' in r) return r.response;

  const { table } = await ctx.params;
  if (!TABLE_ALLOWLIST.has(table)) {
    return NextResponse.json({ error: `table '${table}' not allowed` }, { status: 404 });
  }

  const body = (await req.json().catch(() => null)) as Body | null;
  const action = body?.action;
  if (!body || !action) {
    return NextResponse.json({ error: 'body with action required' }, { status: 400 });
  }

  const supabase = sbServer();
  const isUsers = table === 'users';

  try {
    if (action === 'select') {
      let q = supabase.from(table).select(body.columns || '*');
      q = applyFilters(q, body.filters);
      if (body.order?.length) {
        for (const o of body.order) {
          q = q.order(o.col, { ascending: o.ascending !== false });
        }
      }
      if (body.range && Array.isArray(body.range)) {
        q = q.range(body.range[0], body.range[1]);
      }
      const { data, error } = await q;
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      return NextResponse.json({ items: isUsers ? scrubUsers(data) : data });
    }

    if (action === 'insert') {
      const payload = body.rows ?? body.row;
      if (payload == null) {
        return NextResponse.json({ error: 'row or rows required' }, { status: 400 });
      }
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let q: any = supabase.from(table).insert(payload as Record<string, unknown>);
      if (body.returning !== false) q = q.select();
      if (body.single) q = q.single();
      const { data, error } = await q;
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      return NextResponse.json({ item: isUsers ? scrubUsers(data) : data });
    }

    if (action === 'upsert') {
      const payload = body.rows ?? body.row;
      if (payload == null) {
        return NextResponse.json({ error: 'row or rows required' }, { status: 400 });
      }
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let q: any = supabase
        .from(table)
        .upsert(payload as Record<string, unknown>, body.onConflict ? { onConflict: body.onConflict } : undefined);
      if (body.returning !== false) q = q.select();
      if (body.single) q = q.single();
      const { data, error } = await q;
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      return NextResponse.json({ item: isUsers ? scrubUsers(data) : data });
    }

    if (action === 'update') {
      if (!body.patch) return NextResponse.json({ error: 'patch required' }, { status: 400 });
      if (!body.filters?.length) {
        // Guard-rail: refuse unbounded updates. Caller must filter.
        return NextResponse.json({ error: 'filters required for update' }, { status: 400 });
      }
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let q: any = supabase.from(table).update(body.patch);
      q = applyFilters(q, body.filters);
      if (body.returning !== false) q = q.select();
      const { data, error } = await q;
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      return NextResponse.json({ item: isUsers ? scrubUsers(data) : data });
    }

    if (action === 'delete') {
      if (!body.filters?.length) {
        return NextResponse.json({ error: 'filters required for delete' }, { status: 400 });
      }
      let q = supabase.from(table).delete();
      q = applyFilters(q, body.filters);
      const { error } = await q;
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: `unknown action '${action}'` }, { status: 400 });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : String(e) },
      { status: 500 }
    );
  }
}
