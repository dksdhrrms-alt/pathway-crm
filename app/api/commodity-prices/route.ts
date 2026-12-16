/**
 * GET /api/commodity-prices
 *
 * Returns commodity_prices rows for the last N days (default 400 — covers
 * YoY comparisons on the home-page TodayMarketCard widget with a buffer
 * for weekends, holidays and USDA weekly cadence).
 *
 * Query params:
 *   days        — how many days back to include (1-800, default 400)
 *   commodity   — optional filter to a single commodity_key
 *
 * This route exists so the browser does NOT hold a Supabase anon key.
 * Only an authenticated CRM user may call it; the server uses the
 * service role key and never leaks it. Part of the Pattern-C refactor.
 */
import { NextResponse } from 'next/server';
import { sbServer } from '@/lib/supabaseServer';
import { requireUser } from '@/lib/apiAuth';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const r = await requireUser();
  if ('response' in r) return r.response;

  const url = new URL(req.url);
  const daysRaw = Number(url.searchParams.get('days') ?? '400');
  const days = Math.max(1, Math.min(800, Number.isFinite(daysRaw) ? daysRaw : 400));
  const commodity = url.searchParams.get('commodity')?.trim() || null;

  const since = new Date(Date.now() - days * 86400000)
    .toISOString()
    .split('T')[0];

  const supabase = sbServer();
  let q = supabase
    .from('commodity_prices')
    .select('commodity_key, date, price, unit, source')
    .gte('date', since)
    .order('date', { ascending: false });

  if (commodity) q = q.eq('commodity_key', commodity);

  const { data, error } = await q;
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ items: data ?? [] });
}
