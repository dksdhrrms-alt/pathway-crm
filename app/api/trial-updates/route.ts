/**
 * /api/trial-updates
 *   GET — list trial_updates.
 *     ?week=YYYY-MM-DD    — filter to a reporting week (Weekly Report view)
 *     ?trialId=<uuid>     — filter to one trial (Weekly History view)
 *     (no filter)         — all rows, newest week first
 *   POST — upsert one trial_update row (onConflict: trial_id,week_ending)
 */
import { NextResponse } from 'next/server';
import { sbServer } from '@/lib/supabaseServer';
import { requireUser } from '@/lib/apiAuth';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const r = await requireUser();
  if ('response' in r) return r.response;

  const url = new URL(req.url);
  const week = url.searchParams.get('week');
  const trialId = url.searchParams.get('trialId');

  const supabase = sbServer();
  let q = supabase.from('trial_updates').select('*');
  if (week) q = q.eq('week_ending', week);
  if (trialId) q = q.eq('trial_id', trialId);
  q = q.order('week_ending', { ascending: false });

  const { data, error } = await q;
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ items: data ?? [] });
}

interface UpsertBody {
  id?: string;
  trialId?: string;
  weekEnding?: string;
  dueDate?: string | null;
  stage?: string;
  health?: string;
  owner?: string | null;
  whatHappened?: string | null;
  nextStep?: string | null;
  createdBy?: string | null;
}

export async function POST(req: Request) {
  const r = await requireUser();
  if ('response' in r) return r.response;

  const body = (await req.json().catch(() => null)) as UpsertBody | null;
  if (!body?.trialId || !body?.weekEnding || !body?.stage || !body?.health) {
    return NextResponse.json(
      { error: 'trialId, weekEnding, stage, health are required' },
      { status: 400 }
    );
  }

  const payload: Record<string, unknown> = {
    trial_id: body.trialId,
    week_ending: body.weekEnding,
    due_date: body.dueDate ?? null,
    stage: body.stage,
    health: body.health,
    owner: body.owner ?? null,
    what_happened: body.whatHappened ?? null,
    next_step: body.nextStep ?? null,
    updated_at: new Date().toISOString(),
  };
  if (body.id) payload.id = body.id;
  if (!body.id) payload.created_by = r.user.id;

  const supabase = sbServer();
  const { data, error } = await supabase
    .from('trial_updates')
    .upsert(payload, { onConflict: 'trial_id,week_ending' })
    .select('*')
    .single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ item: data });
}
