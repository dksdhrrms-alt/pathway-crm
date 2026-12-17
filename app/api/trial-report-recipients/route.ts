/**
 * /api/trial-report-recipients
 *
 *   GET  — list recipients (any authenticated user; the Admin UI is
 *          the only consumer today).
 *   POST — upsert by email. Body: { email, label?, teams? }
 *          teams defaults to ['monogastrics', 'ruminants', 'latam'].
 */
import { NextResponse } from 'next/server';
import { sbServer } from '@/lib/supabaseServer';
import { requireUser } from '@/lib/apiAuth';

export const dynamic = 'force-dynamic';

export async function GET() {
  const r = await requireUser();
  if ('response' in r) return r.response;

  const supabase = sbServer();
  const { data, error } = await supabase
    .from('trial_report_recipients').select('*').order('email');
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ items: data ?? [] });
}

export async function POST(req: Request) {
  const r = await requireUser();
  if ('response' in r) return r.response;

  const body = (await req.json().catch(() => null)) as
    | { email?: string; label?: string | null; teams?: string[] }
    | null;
  if (!body?.email?.trim()) {
    return NextResponse.json({ error: 'email required' }, { status: 400 });
  }
  const payload = {
    email: body.email.trim().toLowerCase(),
    label: body.label ?? null,
    teams: body.teams ?? ['monogastrics', 'ruminants', 'latam'],
  };

  const supabase = sbServer();
  const { error } = await supabase
    .from('trial_report_recipients').upsert(payload, { onConflict: 'email' });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
