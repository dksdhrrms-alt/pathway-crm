/**
 * DELETE /api/inventory/[resource]/[id]
 *
 * Removes one row from the resource's underlying table. Any authenticated
 * user may call it — same policy as the list/upsert handlers.
 * resource ∈ products | locations | stock-lots | forecasts
 */
import { NextResponse } from 'next/server';
import { sbServer } from '@/lib/supabaseServer';
import { requireUser } from '@/lib/apiAuth';

export const dynamic = 'force-dynamic';

const TABLE_FOR: Record<string, string> = {
  'products':   'inventory_products',
  'locations':  'inventory_locations',
  'stock-lots': 'inventory_stock_lots',
  'forecasts':  'inventory_forecasts',
};

export async function DELETE(
  _req: Request,
  ctx: { params: Promise<{ resource: string; id: string }> }
) {
  const r = await requireUser();
  if ('response' in r) return r.response;

  const { resource, id } = await ctx.params;
  const table = TABLE_FOR[resource];
  if (!table) return NextResponse.json({ error: 'unknown resource' }, { status: 404 });
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });

  const supabase = sbServer();
  const { error } = await supabase.from(table).delete().eq('id', id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
