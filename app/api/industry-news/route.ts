/**
 * GET /api/industry-news
 *
 * Returns the newest `industry_news` rows so the home dashboard widget
 * can render today's two picks (plus a fallback to yesterday if today's
 * cron hasn't published yet).
 *
 * Query params:
 *   limit — how many most-recent rows to return (1-20, default 4)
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
  const limitRaw = Number(url.searchParams.get('limit') ?? '4');
  const limit = Math.max(1, Math.min(20, Number.isFinite(limitRaw) ? limitRaw : 4));

  const supabase = sbServer();
  const { data, error } = await supabase
    .from('industry_news')
    .select('*')
    .order('surface_date', { ascending: false })
    .order('rank', { ascending: true })
    .limit(limit);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ items: data ?? [] });
}
