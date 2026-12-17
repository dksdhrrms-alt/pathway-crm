import { NextResponse } from 'next/server';
// Pattern-C refactor: switched from browser anon-key client to the
// server-only service-role client. This route is admin-only and needs
// to read + write password hashes, which the /api/db proxy scrubs.
import { sbServer } from '@/lib/supabaseServer';
import { hashPassword } from '@/lib/auth-utils';
import { requireAdmin } from '@/lib/api-auth';

export const dynamic = 'force-dynamic';

export async function POST() {
  const { error: authErr } = await requireAdmin();
  if (authErr) return authErr;

  const sb = sbServer();
  const { data: users, error } = await sb.from('users').select('id, password');
  if (error || !users) {
    return NextResponse.json({ error: 'Failed to fetch users' }, { status: 500 });
  }

  let migrated = 0;
  let skipped = 0;

  for (const user of users) {
    if (user.password?.startsWith('$2b$') || user.password?.startsWith('$2a$')) {
      skipped++;
      continue;
    }
    const hashed = await hashPassword(user.password || 'changeme123');
    await sb.from('users').update({ password: hashed }).eq('id', user.id);
    migrated++;
  }

  return NextResponse.json({ success: true, migrated, skipped, message: `${migrated} passwords hashed, ${skipped} already secure` });
}
