/**
 * Holiday season detector + per-user opt-out.
 *
 * Active window: **Dec 1 → Jan 7** (covers Western + Orthodox
 * Christmas, New Year, Three Kings). Automatically turns off after
 * that — no ops needed to "take down the tree".
 *
 * Scope:
 *   · Snowfall overlay (CSS-only, `prefers-reduced-motion` aware)
 *   · "Happy Holidays, <name>" greeting on Dashboard
 *   · Small snowflake accent next to the Pathway logo
 *
 * Opt-out: localStorage key `holiday-decor-off`. One click in the
 * toggle (added to Profile menu / footer) and the decor disappears
 * for that device only — never written back to the server.
 */

const OPT_OUT_KEY = 'holiday-decor-off';

/** Dec 1 → Jan 7 inclusive. Date is interpreted in the browser's
 *  local timezone, which is what users feel. */
export function isHolidaySeason(now: Date = new Date()): boolean {
  const m = now.getMonth(); // 0-11
  const d = now.getDate();
  if (m === 11) return true;          // Dec 1-31
  if (m === 0 && d <= 7) return true; // Jan 1-7
  return false;
}

/** Client-only. Returns false during SSR to keep hydration stable. */
export function holidayDecorEnabled(now: Date = new Date()): boolean {
  if (typeof window === 'undefined') return false;
  if (!isHolidaySeason(now)) return false;
  try {
    return window.localStorage.getItem(OPT_OUT_KEY) !== '1';
  } catch { return true; }
}

export function setHolidayDecorEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    if (enabled) window.localStorage.removeItem(OPT_OUT_KEY);
    else window.localStorage.setItem(OPT_OUT_KEY, '1');
    // Broadcast so any mounted decor components can react without reload.
    window.dispatchEvent(new CustomEvent('holiday-decor-changed'));
  } catch { /* storage unavailable — non-fatal */ }
}

/** Short greeting string for the dashboard banner. Rotates by day
 *  so the same user sees a tiny bit of variety across the window. */
export function holidayGreeting(firstName?: string | null, now: Date = new Date()): string {
  const name = firstName && firstName.trim() ? firstName.trim() : 'team';
  // Deterministic by day — same greeting all day for everyone.
  const seed = (now.getMonth() * 31 + now.getDate()) % 4;
  const lines = [
    `🎄 Happy holidays, ${name}!`,
    `❄️ Season's greetings, ${name} — hope your week is cozy.`,
    `🎁 Wishing you a wonderful holiday, ${name}.`,
    `⭐ Warmest wishes this season, ${name}.`,
  ];
  return lines[seed];
}
