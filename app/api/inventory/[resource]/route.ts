/**
 * /api/inventory/[resource]
 *
 *   GET  — list all rows for a resource (any authenticated user)
 *   POST — upsert a row (any authenticated user)
 *
 * resource ∈ products | locations | stock-lots | forecasts
 *
 * Pattern-C refactor: lib/inventory.ts used to hit these four tables
 * from the browser via the Supabase anon key. It now goes through this
 * route, which runs server-side with the service role key. Admin-tier
 * enforcement is still the menu-level gate (useMenuAccess for 'inventory');
 * this route only verifies the caller is signed in. A later pass can
 * tighten the write methods to specific roles.
 */
import { NextResponse } from 'next/server';
import { sbServer } from '@/lib/supabaseServer';
import { requireUser } from '@/lib/apiAuth';

export const dynamic = 'force-dynamic';

const TABLES = {
  'products':   { table: 'inventory_products',   order: ['display_order', 'name'] },
  'locations':  { table: 'inventory_locations',  order: ['display_order', 'code'] },
  'stock-lots': { table: 'inventory_stock_lots', order: ['-created_at'] },
  'forecasts':  { table: 'inventory_forecasts',  order: ['month'] },
} as const;
type Resource = keyof typeof TABLES;

function resolve(resource: string): typeof TABLES[Resource] | null {
  return (TABLES as Record<string, typeof TABLES[Resource]>)[resource] ?? null;
}

export async function GET(
  _req: Request,
  ctx: { params: Promise<{ resource: string }> }
) {
  const r = await requireUser();
  if ('response' in r) return r.response;
  const { resource } = await ctx.params;
  const cfg = resolve(resource);
  if (!cfg) return NextResponse.json({ error: 'unknown resource' }, { status: 404 });

  const supabase = sbServer();
  let q = supabase.from(cfg.table).select('*');
  for (const col of cfg.order) {
    if (col.startsWith('-')) {
      q = q.order(col.slice(1), { ascending: false });
    } else {
      q = q.order(col);
    }
  }
  const { data, error } = await q;
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ items: data ?? [] });
}

export async function POST(
  req: Request,
  ctx: { params: Promise<{ resource: string }> }
) {
  const r = await requireUser();
  if ('response' in r) return r.response;
  const { resource } = await ctx.params;
  const cfg = resolve(resource);
  if (!cfg) return NextResponse.json({ error: 'unknown resource' }, { status: 404 });

  const payload = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!payload || typeof payload !== 'object') {
    return NextResponse.json({ error: 'body required' }, { status: 400 });
  }

  // Stamp updated_at server-side so clients can't forge it.
  payload.updated_at = new Date().toISOString();

  const supabase = sbServer();
  const { data, error } = await supabase
    .from(cfg.table)
    .upsert(payload)
    .select('*')
    .single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ item: data });
}
