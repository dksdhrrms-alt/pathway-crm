/**
 * DELETE /api/trial-report-recipients/[email]
 *
 * email is URL-encoded. The handler trim+lowercases before deletion
 * so 'Foo@Bar.com' and 'foo@bar.com' are treated the same way as the
 * original lib/trialFiles.ts behavior.
 */
import { NextResponse } from 'next/server';
import { sbServer } from '@/lib/supabaseServer';
import { requireUser } from '@/lib/apiAuth';

export const dynamic = 'force-dynamic';

export async function DELETE(
  _req: Request,
  ctx: { params: Promise<{ email: string }> }
) {
  const r = await requireUser();
  if ('response' in r) return r.response;
  const { email } = await ctx.params;
  if (!email) return NextResponse.json({ error: 'email required' }, { status: 400 });

  const key = decodeURIComponent(email).trim().toLowerCase();
  const supabase = sbServer();
  const { error } = await supabase
    .from('trial_report_recipients').delete().eq('email', key);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
