/**
 * /api/trials
 *   GET  — list all trials (any authenticated user)
 *   POST — upsert a trial (any authenticated user)
 *
 * Pattern-C refactor sibling of lib/trials.ts.
 */
import { NextResponse } from 'next/server';
import { sbServer } from '@/lib/supabaseServer';
import { requireUser } from '@/lib/apiAuth';

export const dynamic = 'force-dynamic';

export async function GET() {
  const r = await requireUser();
  if ('response' in r) return r.response;

  const supabase = sbServer();
  const { data, error } = await supabase.from('trials').select('*').order('name');
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ items: data ?? [] });
}

interface UpsertBody {
  id?: string;
  name?: string;
  animalGroup?: string;
  phase?: string;
  finishedAt?: string | null;
  projectedStartDate?: string | null;
  projectedEndDate?: string | null;
  createdBy?: string | null;
}

export async function POST(req: Request) {
  const r = await requireUser();
  if ('response' in r) return r.response;

  const body = (await req.json().catch(() => null)) as UpsertBody | null;
  if (!body?.name?.trim() || !body?.animalGroup || !body?.phase) {
    return NextResponse.json(
      { error: 'name, animalGroup, phase are required' },
      { status: 400 }
    );
  }

  const payload: Record<string, unknown> = {
    name: body.name.trim(),
    animal_group: body.animalGroup,
    phase: body.phase,
    finished_at: body.finishedAt ?? null,
    projected_start_date: body.projectedStartDate ?? null,
    projected_end_date: body.projectedEndDate ?? null,
    updated_at: new Date().toISOString(),
  };
  if (body.id) payload.id = body.id;
  // Stamp created_by server-side from the session rather than trusting
  // whatever the browser sent, but only on fresh inserts.
  if (!body.id) payload.created_by = r.user.id;

  const supabase = sbServer();
  const { data, error } = await supabase
    .from('trials')
    .upsert(payload)
    .select('*')
    .single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ item: data });
}
