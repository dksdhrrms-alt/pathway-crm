/**
 * Daily Birthday cron — fires once a day at 08:00 US Central
 * (14:00 UTC CST / 13:00 UTC CDT; we schedule the UTC hour in
 * vercel.json). For every active directory_entries row whose
 * (birth_month, birth_day) matches today, sends a single email
 * to every OTHER active entry with an email address, asking
 * them to wish the birthday person well.
 *
 * Why the "other active entries" split:
 *   · we never spam the birthday person with "wish yourself"
 *   · people with no email on file are quietly skipped (both
 *     sender-list-wise and candidate-wise)
 *   · inactive (left the company) entries never get or send emails
 *
 * Auth: Authorization: Bearer ${CRON_SECRET}, same pattern as the
 * other crons. Vercel Cron sends this header automatically for
 * schedules registered in vercel.json.
 *
 * HARD-CODED hex colors in this file: the Resend HTML template
 * cannot use CSS custom properties. The sed-based token sweep
 * must skip this file.
 */

import { NextRequest } from 'next/server';
import { createClient } from '@supabase/supabase-js';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

interface DirectoryRow {
  id: string;
  first_name: string;
  last_name: string;
  email: string | null;
  birth_month: number | null;
  birth_day: number | null;
}

export async function GET(request: NextRequest) {
  const authHeader = request.headers.get('authorization');
  if (authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return Response.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey || apiKey.includes('placeholder')) {
    return Response.json({ sent: 0, skipped: 'no RESEND_API_KEY configured' });
  }
  const from = process.env.RESEND_OUTBOUND_FROM_OVERRIDE
    || process.env.EMAIL_FROM
    || 'Pathway CRM <notifications@pathway-intermediates.com>';

  const sbUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  const sbKey = process.env.SUPABASE_SERVICE_ROLE_KEY
    || process.env.SUPABASE_ANON_KEY
    || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
  if (!sbUrl || !sbKey) return Response.json({ error: 'No Supabase config' }, { status: 500 });
  const sb = createClient(sbUrl, sbKey);

  // Use US Central date as the reference so the "8 AM Central"
  // schedule maps to the local calendar day rather than UTC's.
  // en-US + America/Chicago gives "MM/DD/YYYY"; we only need the
  // month and day.
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Chicago', month: 'numeric', day: 'numeric',
  }).formatToParts(new Date());
  const month = Number(parts.find((p) => p.type === 'month')?.value || 0);
  const day = Number(parts.find((p) => p.type === 'day')?.value || 0);
  if (!month || !day) return Response.json({ error: 'date parse failed' }, { status: 500 });

  // All active entries once — we partition into birthday candidates
  // and the recipient pool in-memory.
  const { data, error } = await sb.from('directory_entries')
    .select('id, first_name, last_name, email, birth_month, birth_day')
    .eq('active', true);
  if (error) return Response.json({ error: error.message }, { status: 500 });

  const rows = (data ?? []) as DirectoryRow[];
  const todaysBirthdays = rows.filter((r) => r.birth_month === month && r.birth_day === day);
  if (todaysBirthdays.length === 0) {
    return Response.json({ sent: 0, month, day, reason: 'nobody has a birthday today' });
  }

  const results: Array<{ birthdayPerson: string; sentTo: number; errors: string[] }> = [];

  for (const person of todaysBirthdays) {
    // Recipients = all active people with email, minus the birthday
    // person themselves. (People with no email on file are skipped;
    // we don't enqueue silent failures.)
    const recipients = rows
      .filter((r) => r.id !== person.id)
      .map((r) => r.email)
      .filter((e): e is string => !!e && e.trim() !== '');
    if (recipients.length === 0) {
      results.push({ birthdayPerson: `${person.first_name} ${person.last_name}`, sentTo: 0, errors: ['no recipients'] });
      continue;
    }

    const html = buildEmailHtml({
      firstName: person.first_name,
      lastName: person.last_name,
      email: person.email,
    });
    const subject = `🎂 It's ${person.first_name} ${person.last_name}'s birthday today — send them a note!`;

    const errors: string[] = [];
    let sent = 0;
    for (const to of recipients) {
      try {
        await sendWithRetry({ apiKey, from, to, subject, html });
        sent++;
      } catch (e) {
        errors.push(`${to}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    results.push({ birthdayPerson: `${person.first_name} ${person.last_name}`, sentTo: sent, errors });
  }

  return Response.json({ month, day, results });
}

function buildEmailHtml(opts: { firstName: string; lastName: string; email: string | null }): string {
  const brand = '#1a4731';
  const safeFirst = esc(opts.firstName);
  const safeLast = esc(opts.lastName);
  const safeEmail = opts.email ? esc(opts.email) : null;

  return `<!doctype html><html><body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#f4f5f7;margin:0;padding:24px 0;">
<div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:12px;padding:32px 28px;box-shadow:0 1px 2px rgba(0,0,0,0.06);text-align:center;">
  <div style="font-size:56px;line-height:1;margin-bottom:8px;">🎂</div>
  <h1 style="font-size:22px;color:${brand};margin:0 0 6px;">It's <strong>${safeFirst} ${safeLast}</strong>'s birthday!</h1>
  <p style="font-size:14px;color:#6b7280;margin:0 0 20px;">Take a minute today to send them a note or a quick message.</p>

  ${safeEmail ? `
    <a href="mailto:${safeEmail}?subject=Happy%20Birthday%2C%20${encodeURIComponent(opts.firstName)}%21"
       style="display:inline-block;background:${brand};color:#ffffff;text-decoration:none;padding:12px 24px;border-radius:8px;font-weight:600;font-size:14px;">
      ✉️ Send ${safeFirst} a birthday note
    </a>
    <p style="font-size:12px;color:#9ca3af;margin:12px 0 0;">${safeEmail}</p>
  ` : ''}

  <p style="font-size:11px;color:#9ca3af;margin:28px 0 0;line-height:1.6;">
    Automated from the Pathway CRM Directory.<br/>
    Admin can edit birthdays and inactive-flag people from the Directory page.
  </p>
</div></body></html>`;
}

function esc(s: string): string {
  return String(s).replace(/[&<>"]/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
}

async function sendWithRetry(opts: {
  apiKey: string; from: string; to: string; subject: string; html: string;
}): Promise<void> {
  const body = JSON.stringify({
    from: opts.from,
    to: [opts.to],
    subject: opts.subject,
    html: opts.html,
    tags: [{ name: 'app', value: 'crm' }, { name: 'kind', value: 'birthday' }],
  });
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${opts.apiKey}` };

  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await fetch('https://api.resend.com/emails', { method: 'POST', headers, body });
    if (res.ok) return;
    if (res.status === 429 && attempt === 0) {
      const retryAfter = Number(res.headers.get('retry-after')) || 0;
      await new Promise((r) => setTimeout(r, Math.max(1500, retryAfter * 1000)));
      continue;
    }
    const data = await res.json().catch(() => ({}));
    throw new Error((data as { message?: string }).message || `Resend ${res.status}`);
  }
  throw new Error('Resend 429 after retry');
}
