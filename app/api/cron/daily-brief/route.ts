/**
 * GET /api/cron/daily-brief
 *
 * Weekday "morning brief" email. For every user who opted in
 * (users.daily_email = true, active, with an email), sends a
 * personalized email containing:
 *   1. My Focus       — overdue / due-today open tasks
 *   2. My Tasks       — upcoming open tasks
 *   3. My Open Deals  — pipeline snapshot (top 5 by amount)
 *
 * Mirrors the BioMatrix daily-brief route but wired to Resend (which
 * is already the outbound email provider for /api/send-email in this
 * project) instead of nodemailer/Gmail. Uses the same env conventions
 * as send-email so no extra secrets are required beyond RESEND_API_KEY
 * and RESEND_OUTBOUND_FROM_OVERRIDE (falls back to a sane default).
 *
 * Auth: Authorization: Bearer ${CRON_SECRET} (Vercel Cron sends it).
 * Schedule (vercel.json): `0 13 * * 1-5` = 13:00 UTC Mon–Fri (weekdays)
 *   = 8am US Central during CDT (summer) / 7am during CST (winter).
 *   Vercel cron is UTC and does not follow DST. Switch to `0 12 * * *`
 *   if you need 7am year-round.
 */
import { createClient } from '@supabase/supabase-js';
import { NextRequest } from 'next/server';
import { COMMODITIES, fmtPrice, pctDelta } from '@/lib/commodities';
import { computePace, fmtRate, trendGlyph } from '@/lib/prospectingPace';
import type { Activity } from '@/lib/data';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 60;

const APP_URL = process.env.NEXT_PUBLIC_APP_URL || 'https://pathway-crm.vercel.app';

function esc(s: unknown): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
function fmtDue(d: string, today: string): string {
  if (!d) return '';
  if (d < today) return `⚠️ Overdue (${d})`;
  if (d === today) return 'Due today';
  return `Due ${d}`;
}
function fmtCurrency(n: number): string {
  if (!n && n !== 0) return '';
  if (Math.abs(n) >= 1_000_000) return `$${(n / 1_000_000).toFixed(1)}M`;
  if (Math.abs(n) >= 1_000) return `$${(n / 1_000).toFixed(0)}K`;
  return `$${n.toLocaleString()}`;
}

interface EmailTask { subject?: string; due_date?: string; account?: string }
interface EmailOpp { name?: string; stage?: string; amount?: number; account?: string; close_date?: string }

function buildHtml(
  name: string,
  focus: EmailTask[],
  tasks: EmailTask[],
  opps: EmailOpp[],
  paceHtml: string,
  pipelineHtml: string,
  marketHtml: string,
  newsHtml: string,
  today: string,
): string {
  // Pathway's brand green. HARD-CODED hex on purpose — this string
  // ends up as an inline style attribute in email HTML, and Gmail /
  // Outlook / Apple Mail do NOT support CSS custom properties
  // (var(--brand) renders as literal invalid CSS and gets dropped).
  // The sed-based token sweep must skip this file; do not change
  // this back to a token.
  const accent = '#1a4731';
  const taskItem = (t: EmailTask) =>
    `<tr><td style="padding:6px 0;border-bottom:1px solid #eee;">
        <div style="font-size:14px;color:#111;font-weight:600;">${esc(t.subject) || '(no subject)'}</div>
        <div style="font-size:12px;color:#6b7280;">${esc(t.account || '')}${t.account ? ' · ' : ''}${esc(fmtDue(t.due_date || '', today))}</div>
     </td></tr>`;
  const oppItem = (o: EmailOpp) =>
    `<tr><td style="padding:6px 0;border-bottom:1px solid #eee;">
        <div style="font-size:14px;color:#111;font-weight:600;">${esc(o.name) || '(no name)'} <span style="color:${accent};font-weight:700;">${esc(fmtCurrency(Number(o.amount) || 0))}</span></div>
        <div style="font-size:12px;color:#6b7280;">${esc(o.account || '')}${o.account && o.stage ? ' · ' : ''}${esc(o.stage || '')}${o.close_date ? ' · Close ' + esc(o.close_date) : ''}</div>
     </td></tr>`;

  const focusHtml = focus.length
    ? `<table width="100%" cellpadding="0" cellspacing="0">${focus.map(taskItem).join('')}</table>`
    : `<p style="font-size:14px;color:#0f6e56;margin:4px 0;">All caught up 🎉 Nothing overdue or due today.</p>`;
  const tasksHtml = tasks.length
    ? `<table width="100%" cellpadding="0" cellspacing="0">${tasks.map(taskItem).join('')}</table>`
    : `<p style="font-size:14px;color:#6b7280;margin:4px 0;">No upcoming tasks.</p>`;
  const oppsHtml = opps.length
    ? `<table width="100%" cellpadding="0" cellspacing="0">${opps.map(oppItem).join('')}</table>`
    : `<p style="font-size:14px;color:#6b7280;margin:4px 0;">No open opportunities right now.</p>`;

  const section = (title: string, body: string) =>
    `<div style="margin:0 0 22px 0;">
       <div style="font-size:13px;font-weight:700;text-transform:uppercase;letter-spacing:.5px;color:${accent};margin:0 0 8px 0;">${title}</div>
       ${body}
     </div>`;

  return `<!DOCTYPE html><html><body style="margin:0;background:#f5f5f7;font-family:Helvetica,Arial,sans-serif;">
    <div style="max-width:600px;margin:0 auto;padding:20px;">
      <div style="background:#ffffff;border-radius:14px;padding:24px;">
        <div style="border-bottom:2px solid ${accent};padding-bottom:12px;margin-bottom:20px;">
          <div style="font-size:20px;font-weight:800;color:${accent};">Pathway Intermediates Americas</div>
          <div style="font-size:15px;color:#111;margin-top:2px;">Good morning, ${esc(name)}.</div>
          <div style="font-size:12px;color:#9ca3af;">${esc(today)} · your daily brief</div>
        </div>
        ${section('My Focus', focusHtml)}
        ${section('My Tasks', tasksHtml)}
        ${section('My Open Deals', oppsHtml)}
        ${section('Prospecting Pace', paceHtml)}
        ${section('Pipeline & YTD', pipelineHtml)}
        ${section("Today's Feed Market", marketHtml)}
        ${section('Industry News', newsHtml)}
        <div style="text-align:center;margin-top:8px;">
          <a href="${APP_URL}" style="display:inline-block;background:${accent};color:#fff;text-decoration:none;font-size:13px;font-weight:600;padding:10px 18px;border-radius:8px;">Open in CRM</a>
        </div>
      </div>
      <p style="font-size:11px;color:#9ca3af;text-align:center;margin:14px 0 0;">
        You're receiving this because the daily brief is enabled for your account.
        Turn it off any time in your Profile.
      </p>
    </div></body></html>`;
}

export async function GET(request: NextRequest) {
  const authHeader = request.headers.get('authorization');
  if (authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return Response.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const apiKey = process.env.RESEND_API_KEY;
  const isPlaceholder = !apiKey || apiKey.includes('placeholder');
  if (isPlaceholder) {
    return Response.json({ sent: 0, skipped: 'no RESEND_API_KEY configured' });
  }
  // Resend requires a verified sender. We prefer the outbound-from
  // override that /api/send-email already uses so operators only need
  // to set one env var; otherwise fall back to a project default that
  // must exist on Resend.
  const from = process.env.RESEND_OUTBOUND_FROM_OVERRIDE
    || process.env.EMAIL_FROM
    || 'Pathway CRM <notifications@pathway-intermediates.com>';

  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
    || process.env.SUPABASE_ANON_KEY
    || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    || '';
  if (!url || !key) return Response.json({ error: 'No Supabase config' }, { status: 500 });
  const sb = createClient(url, key);

  const today = new Date().toISOString().split('T')[0];

  // ── Shared: commodity market ──
  // Latest close per commodity + day-over-day % delta. Shared across
  // all recipients (same market data).
  const since = new Date(Date.now() - 20 * 86400000).toISOString().split('T')[0];
  const { data: prices } = await sb.from('commodity_prices')
    .select('commodity_key, date, price, unit').gte('date', since).order('date', { ascending: false });
  const byKey = new Map<string, { date: string; price: number; unit: string }[]>();
  for (const r of prices || []) {
    const arr = byKey.get(r.commodity_key) || [];
    arr.push({ date: r.date, price: Number(r.price), unit: r.unit });
    byKey.set(r.commodity_key, arr);
  }
  const marketRows = COMMODITIES.map((cfg) => {
    const rows = byKey.get(cfg.key) || [];
    const latest = rows[0];
    if (!latest) return '';
    const prev = rows[1];
    const pct = prev ? pctDelta(latest.price, prev.price) : null;
    const unitShort = cfg.unit.replace('USD/', '').replace('cents/', '¢/');
    const chg = pct == null ? '' : `<span style="color:${pct > 0 ? '#dc2626' : pct < 0 ? '#0f6e56' : '#6b7280'};font-size:12px;">${pct > 0 ? '▲' : pct < 0 ? '▼' : ''} ${Math.abs(pct).toFixed(1)}%</span>`;
    return `<tr>
      <td style="padding:4px 0;font-size:13px;color:#111;">${esc(cfg.label)}</td>
      <td style="padding:4px 0;font-size:13px;color:#111;text-align:right;font-weight:600;">${fmtPrice(latest.price, cfg.unit)} <span style="color:#9ca3af;font-size:11px;">${esc(unitShort)}</span></td>
      <td style="padding:4px 0;text-align:right;">${chg}</td>
    </tr>`;
  }).filter(Boolean).join('');
  const marketHtml = marketRows
    ? `<table width="100%" cellpadding="0" cellspacing="0">${marketRows}</table>`
    : `<p style="font-size:13px;color:#6b7280;">No market data yet.</p>`;

  // ── Shared: industry news ──
  // Take today's top curated picks (whatever the latest surface_date
  // batch was). Same list for every recipient.
  const { data: news } = await sb.from('industry_news')
    .select('title, summary, source_url, source_name, category, surface_date')
    .order('surface_date', { ascending: false }).limit(10);
  const latestNewsDate = news?.[0]?.surface_date;
  const newsPicks = (news || []).filter((n) => n.surface_date === latestNewsDate).slice(0, 3);
  const newsHtml = newsPicks.length
    ? newsPicks.map((n) => `<div style="margin-bottom:12px;">
        <a href="${esc(n.source_url)}" style="font-size:14px;font-weight:600;color:#1a4731;text-decoration:none;">${esc(n.title)}</a>
        <div style="font-size:12px;color:#4b5563;margin-top:2px;">${esc(n.summary)}</div>
        <div style="font-size:11px;color:#9ca3af;margin-top:2px;">${esc(n.source_name)}${n.category ? ' · ' + esc(n.category) : ''}</div>
      </div>`).join('')
    : `<p style="font-size:13px;color:#6b7280;">No news today.</p>`;

  // ── Recipients ──
  const { data: recipients } = await sb.from('users')
    .select('id, name, email, daily_email, status')
    .eq('daily_email', true).eq('status', 'active');
  const list = (recipients || []).filter((u) => u.email && String(u.email).includes('@'));
  if (list.length === 0) return Response.json({ sent: 0, note: 'no opted-in recipients' });

  // ── Tasks (all open, we filter per owner below) ──
  const { data: tasks } = await sb.from('tasks')
    .select('subject, due_date, status, owner_id, related_account_id').neq('status', 'Completed');
  const { data: accounts } = await sb.from('accounts').select('id, name');
  const acctName = new Map((accounts || []).map((a) => [a.id, a.name]));
  const openByOwner = new Map<string, EmailTask[]>();
  for (const t of tasks || []) {
    const arr = openByOwner.get(t.owner_id) || [];
    arr.push({
      subject: t.subject,
      due_date: t.due_date,
      account: t.related_account_id ? acctName.get(t.related_account_id) : '',
    });
    openByOwner.set(t.owner_id, arr);
  }

  // ── Activities (raw list, we compute the pace per owner below) ──
  // Pull the last ~35 days so the 30-day window has full coverage and
  // we still leave slack for TZ / weekend edges.
  const paceSince = new Date(Date.now() - 35 * 86400000).toISOString().split('T')[0];
  const { data: activityRows } = await sb.from('activities')
    .select('id, type, owner_id, date').gte('date', paceSince);
  const activitiesForPace: Activity[] = (activityRows || []).map((a) => ({
    id: a.id, type: a.type, subject: '', description: '',
    date: a.date, ownerId: a.owner_id, accountId: '',
  }));

  // ── Opportunities (open by owner) ──
  // "Open" = anything not Closed Won / Closed Lost. Pipeline-only so
  // the brief celebrates what's in flight, not what's already done.
  const { data: opps } = await sb.from('opportunities')
    .select('name, stage, amount, close_date, owner_id, account_id')
    .not('stage', 'in', '("Won","Stalled or Lost")');
  const oppsByOwner = new Map<string, EmailOpp[]>();
  // Per-stage bucketed counts + amounts, for the "Pipeline & YTD"
  // section. Same canonical groups as the dashboard card.
  const stageBucketsByOwner = new Map<string, Record<string, { count: number; amount: number }>>();
  const STAGE_GROUPS: { label: string; stages: string[] }[] = [
    { label: 'Prospect',           stages: ['Prospect', 'Prospecting'] },
    { label: 'Qualified',          stages: ['Qualified', 'Qualification'] },
    { label: 'Trial Started',      stages: ['Trial Started'] },
    { label: 'Trial Ended',        stages: ['Trial Ended', 'Proposal'] },
    { label: 'Results Successful', stages: ['Results Successful', 'Negotiation'] },
  ];
  function groupFor(stage: string): string | null {
    for (const g of STAGE_GROUPS) if (g.stages.includes(stage)) return g.label;
    return null;
  }
  for (const o of opps || []) {
    const arr = oppsByOwner.get(o.owner_id) || [];
    arr.push({
      name: o.name,
      stage: o.stage,
      amount: Number(o.amount) || 0,
      close_date: o.close_date,
      account: o.account_id ? acctName.get(o.account_id) : '',
    });
    oppsByOwner.set(o.owner_id, arr);

    const g = groupFor(o.stage);
    if (!g) continue;
    const buckets = stageBucketsByOwner.get(o.owner_id) || {};
    const cur = buckets[g] || { count: 0, amount: 0 };
    cur.count += 1;
    cur.amount += Number(o.amount) || 0;
    buckets[g] = cur;
    stageBucketsByOwner.set(o.owner_id, buckets);
  }

  // ── YTD actual sales from sale_records (invoiced, not Closed Won) ──
  // sale_records.owner_name is a plain text column (no owner_id link),
  // so we bucket by normalized name and match to each recipient's
  // name at send time. sale_records.date is TEXT (YYYY-MM-DD) which
  // sorts lexicographically, so a string gte works.
  const yearStart = `${new Date().getFullYear()}-01-01`;
  // Fetch in pages — the weekly report already does this because the
  // table can hit ~3k rows. Two ranges cover the common case; the
  // gte year filter cuts a lot down.
  const [sr1, sr2] = await Promise.all([
    sb.from('sale_records').select('owner_name, amount, date').gte('date', yearStart).range(0, 1499),
    sb.from('sale_records').select('owner_name, amount, date').gte('date', yearStart).range(1500, 2999),
  ]);
  const ytdRecords = [...(sr1.data || []), ...(sr2.data || [])];
  const ytdByName = new Map<string, { amount: number; count: number }>();
  for (const r of ytdRecords) {
    const key = ((r as { owner_name?: string | null }).owner_name || '').trim().toLowerCase();
    if (!key) continue;
    const cur = ytdByName.get(key) || { amount: 0, count: 0 };
    cur.amount += Number((r as { amount?: number | null }).amount) || 0;
    cur.count += 1;
    ytdByName.set(key, cur);
  }

  // ── Send ──
  let sent = 0;
  const errors: string[] = [];
  for (const u of list) {
    const mine = (openByOwner.get(u.id) || []).sort((a, b) =>
      (a.due_date || '9999').localeCompare(b.due_date || '9999'));
    const focus = mine.filter((t) => t.due_date && t.due_date <= today).slice(0, 6);
    const upcoming = mine.filter((t) => !t.due_date || t.due_date > today).slice(0, 8);
    const myOpps = (oppsByOwner.get(u.id) || [])
      .sort((a, b) => (b.amount || 0) - (a.amount || 0))
      .slice(0, 5);

    // Prospecting pace table (per-user). Same math as the dashboard
    // card so a rep sees the same numbers in email and in the app.
    const paceRows = computePace(activitiesForPace, u.id);
    const paceRowsHtml = paceRows.map((r) => {
      const color = r.trend === 'up' ? '#0f6e56' : r.trend === 'down' ? '#dc2626' : '#6b7280';
      return `<tr>
        <td style="padding:4px 0;font-size:13px;color:#111;">${esc(r.type)}s</td>
        <td style="padding:4px 8px;font-size:13px;color:#111;text-align:right;font-weight:600;">${esc(fmtRate(r.week1))} <span style="color:#9ca3af;font-size:11px;">/wk</span></td>
        <td style="padding:4px 8px;font-size:13px;color:#374151;text-align:right;">${esc(fmtRate(r.week2))} <span style="color:#9ca3af;font-size:11px;">/wk</span></td>
        <td style="padding:4px 8px;font-size:13px;color:#374151;text-align:right;">${esc(fmtRate(r.week4))} <span style="color:#9ca3af;font-size:11px;">/wk</span></td>
        <td style="padding:4px 0;text-align:center;font-size:14px;font-weight:700;color:${color};">${trendGlyph(r.trend)}</td>
      </tr>`;
    }).join('');
    const paceHtml = `
      <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">
        <thead>
          <tr>
            <th style="text-align:left;padding:4px 0;font-size:10px;text-transform:uppercase;color:#9ca3af;font-weight:600;letter-spacing:.5px;">Activity</th>
            <th style="text-align:right;padding:4px 8px;font-size:10px;text-transform:uppercase;color:#9ca3af;font-weight:600;letter-spacing:.5px;">This week</th>
            <th style="text-align:right;padding:4px 8px;font-size:10px;text-transform:uppercase;color:#9ca3af;font-weight:600;letter-spacing:.5px;">2-wk avg</th>
            <th style="text-align:right;padding:4px 8px;font-size:10px;text-transform:uppercase;color:#9ca3af;font-weight:600;letter-spacing:.5px;">4-wk avg</th>
            <th style="text-align:center;padding:4px 0;font-size:10px;text-transform:uppercase;color:#9ca3af;font-weight:600;letter-spacing:.5px;">Trend</th>
          </tr>
        </thead>
        <tbody>${paceRowsHtml}</tbody>
      </table>
      <p style="font-size:11px;color:#6b7280;margin:8px 0 0;">Events per business week (M-F). If all three columns trend the same way, that&apos;s your signal.</p>
    `;

    // Pipeline breakdown + YTD closed sales for the recipient.
    const buckets = stageBucketsByOwner.get(u.id) || {};
    const totalOpenCount = STAGE_GROUPS.reduce((s, g) => s + (buckets[g.label]?.count || 0), 0);
    const totalOpenAmount = STAGE_GROUPS.reduce((s, g) => s + (buckets[g.label]?.amount || 0), 0);
    const nameKey = (u.name || '').trim().toLowerCase();
    const ytd = ytdByName.get(nameKey) || { amount: 0, count: 0 };
    const stageRowsHtml = STAGE_GROUPS.map((g) => {
      const b = buckets[g.label] || { count: 0, amount: 0 };
      const dim = b.count === 0 ? 'color:#9ca3af;' : 'color:#111;';
      return `<tr>
        <td style="padding:4px 0;font-size:13px;${dim}">${esc(g.label)}</td>
        <td style="padding:4px 8px;font-size:13px;text-align:right;font-weight:600;${dim}">${b.count}</td>
        <td style="padding:4px 0;font-size:13px;text-align:right;${dim}">${esc(fmtCurrency(b.amount))}</td>
      </tr>`;
    }).join('');
    const pipelineHtml = `
      <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">
        <thead>
          <tr>
            <th style="text-align:left;padding:4px 0;font-size:10px;text-transform:uppercase;color:#9ca3af;font-weight:600;letter-spacing:.5px;">Stage</th>
            <th style="text-align:right;padding:4px 8px;font-size:10px;text-transform:uppercase;color:#9ca3af;font-weight:600;letter-spacing:.5px;">Deals</th>
            <th style="text-align:right;padding:4px 0;font-size:10px;text-transform:uppercase;color:#9ca3af;font-weight:600;letter-spacing:.5px;">Value</th>
          </tr>
        </thead>
        <tbody>
          ${stageRowsHtml}
          <tr style="border-top:1px solid #e5e7eb;">
            <td style="padding:6px 0 2px;font-size:13px;font-weight:700;color:#111;">Total Open</td>
            <td style="padding:6px 8px 2px;font-size:13px;font-weight:700;color:#111;text-align:right;">${totalOpenCount}</td>
            <td style="padding:6px 0 2px;font-size:13px;font-weight:700;color:#111;text-align:right;">${esc(fmtCurrency(totalOpenAmount))}</td>
          </tr>
          <tr>
            <td style="padding:2px 0 4px;font-size:13px;font-weight:700;color:#0f6e56;">YTD Sales (${new Date().getFullYear()})</td>
            <td style="padding:2px 8px 4px;font-size:13px;font-weight:700;color:#0f6e56;text-align:right;">${ytd.count} sales records</td>
            <td style="padding:2px 0 4px;font-size:13px;font-weight:700;color:#0f6e56;text-align:right;">${esc(fmtCurrency(ytd.amount))}</td>
          </tr>
        </tbody>
      </table>
    `;

    const html = buildHtml(u.name || 'there', focus, upcoming, myOpps, paceHtml, pipelineHtml, marketHtml, newsHtml, today);
    try {
      // Resend's default rate limit is ~2 requests/second. In October
      // 2026 the user count crossed that threshold and the last 2 of
      // ~12 emails started getting 429'd — the people at the end of
      // the user list silently stopped receiving the daily brief.
      //
      // Fix: enforce ≥600ms between POSTs (safely under 2 req/s),
      // and if a 429 still slips through, retry once with exponential
      // backoff rather than giving up on that recipient.
      await sendWithRetry(apiKey, from, u.email, today, html);
      sent++;
    } catch (e) {
      errors.push(`${u.email}: ${e instanceof Error ? e.message : String(e)}`);
    }

    // Pace throttle: 600ms between calls (≈1.6 req/s). The function has
    // a generous timeout and already took 7.9s for the Supabase fetches,
    // so adding ~10-15s of pacing for 20-25 users stays well under the
    // 60s Fluid limit.
    if (list.indexOf(u) < list.length - 1) {
      await new Promise((r) => setTimeout(r, 600));
    }
  }

  return Response.json({ sent, recipients: list.length, errors: errors.slice(0, 10) });
}

/** POST one email, retrying once on 429 Too Many Requests with
 *  exponential backoff. Throws if the second attempt still fails. */
async function sendWithRetry(
  apiKey: string, from: string, toEmail: string, today: string, html: string,
): Promise<void> {
  const body = JSON.stringify({
    from,
    to: [toEmail],
    subject: `Your Pathway daily brief — ${today}`,
    html,
    tags: [
      { name: 'app', value: 'crm' },
      { name: 'kind', value: 'daily-brief' },
    ],
  });
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` };

  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await fetch('https://api.resend.com/emails', { method: 'POST', headers, body });
    if (res.ok) return;
    // 429 → back off and retry. Resend sometimes includes a
    // `retry-after` header in seconds; honor it when present.
    if (res.status === 429 && attempt === 0) {
      const retryAfter = Number(res.headers.get('retry-after')) || 0;
      const waitMs = Math.max(1500, retryAfter * 1000);
      await new Promise((r) => setTimeout(r, waitMs));
      continue;
    }
    const data = await res.json().catch(() => ({}));
    const msg = (data as { message?: string }).message || `Resend ${res.status}`;
    throw new Error(msg);
  }
  throw new Error('Resend 429 after retry');
}
