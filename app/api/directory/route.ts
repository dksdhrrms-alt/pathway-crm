/**
 * /api/directory
 *
 *   GET  — any authenticated user: list directory_entries.
 *          `?includeInactive=1` returns soft-deleted entries too
 *          (admins toggle this from /directory).
 *
 *   POST — admin tier only (admin / ceo / administrative_manager):
 *          upsert a directory entry. When the body carries `id` it
 *          updates that row; otherwise it inserts a new one.
 *
 * Pattern-C refactor: previously this ran straight from the browser via
 * the Supabase anon key in lib/directory.ts. That code now fetches
 * against this route, so the anon key never has to know about this
 * table (and the service role key stays server-only here).
 */
import { NextResponse } from 'next/server';
import { sbServer } from '@/lib/supabaseServer';
import { requireUser, requireRole, ADMIN_ROLES } from '@/lib/apiAuth';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const r = await requireUser();
  if ('response' in r) return r.response;

  const url = new URL(req.url);
  const includeInactive = url.searchParams.get('includeInactive') === '1';

  const supabase = sbServer();
  let q = supabase.from('directory_entries').select('*').order('last_name');
  if (!includeInactive) q = q.eq('active', true);
  const { data, error } = await q;
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ items: data ?? [] });
}

interface UpsertBody {
  id?: string;
  firstName?: string;
  lastName?: string;
  title?: string | null;
  email?: string | null;
  phone?: string | null;
  birthMonth?: number | null;
  birthDay?: number | null;
  active?: boolean;
}

export async function POST(req: Request) {
  const r = await requireRole(ADMIN_ROLES);
  if ('response' in r) return r.response;

  const body = (await req.json().catch(() => null)) as UpsertBody | null;
  if (!body?.firstName?.trim() || !body?.lastName?.trim()) {
    return NextResponse.json(
      { error: 'firstName and lastName are required' },
      { status: 400 }
    );
  }

  const payload: Record<string, unknown> = {
    first_name: body.firstName.trim(),
    last_name: body.lastName.trim(),
    title: body.title?.trim() || null,
    email: body.email?.trim().toLowerCase() || null,
    phone: body.phone?.trim() || null,
    birth_month: body.birthMonth ?? null,
    birth_day: body.birthDay ?? null,
    active: body.active ?? true,
    updated_at: new Date().toISOString(),
  };
  if (body.id) payload.id = body.id;

  const supabase = sbServer();
  const { data, error } = await supabase
    .from('directory_entries')
    .upsert(payload)
    .select('*')
    .single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ item: data });
}
