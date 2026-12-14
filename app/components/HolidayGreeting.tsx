'use client';

/**
 * Dashboard-only holiday banner. Renders nothing outside the
 * Dec 1 → Jan 7 window; renders nothing after the user clicks the
 * subtle "×" to opt out (device-scoped via localStorage).
 *
 * Also acts as the opt-IN surface: when the user has previously
 * opted out, a tiny "Turn holiday theme on" link appears in-place
 * so they don't have to dig through settings to get it back.
 */

import { useEffect, useState } from 'react';
import { X, Snowflake } from 'lucide-react';
import {
  isHolidaySeason, holidayDecorEnabled, setHolidayDecorEnabled,
  holidayGreeting,
} from '@/lib/holiday';

export default function HolidayGreeting({ firstName }: { firstName?: string | null }) {
  // Hydration-safe — compute visibility only after mount.
  const [state, setState] = useState<'hidden' | 'banner' | 'opted-out'>('hidden');

  useEffect(() => {
    const refresh = () => {
      if (!isHolidaySeason()) { setState('hidden'); return; }
      setState(holidayDecorEnabled() ? 'banner' : 'opted-out');
    };
    refresh();
    window.addEventListener('holiday-decor-changed', refresh);
    return () => window.removeEventListener('holiday-decor-changed', refresh);
  }, []);

  if (state === 'hidden') return null;

  if (state === 'opted-out') {
    return (
      <div className="mt-6 -mb-3 text-xs text-muted-fg">
        Holiday theme is off for this device.{' '}
        <button
          onClick={() => setHolidayDecorEnabled(true)}
          className="underline hover:no-underline text-brand"
        >
          Turn it back on
        </button>
      </div>
    );
  }

  const text = holidayGreeting(firstName);

  return (
    <div className="mt-6 rounded-xl relative overflow-hidden border border-emerald-200 dark:border-emerald-900/50"
      style={{
        // Subtle green→red gradient — reads as "evergreen with warm
        // accent" at a glance without being gaudy. Works in both
        // themes because the overlay card sits on top of the body bg.
        background:
          'linear-gradient(135deg, rgba(26,71,49,0.08) 0%, rgba(26,71,49,0.02) 55%, rgba(200,50,60,0.08) 100%)',
      }}>
      <div className="px-4 py-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <Snowflake className="w-5 h-5 text-brand shrink-0" />
          <div className="min-w-0">
            <div className="text-sm font-semibold text-foreground truncate">{text}</div>
            <div className="text-[11px] text-muted-fg">
              Seasonal theme runs through Jan 7.
            </div>
          </div>
        </div>
        <button
          onClick={() => setHolidayDecorEnabled(false)}
          className="shrink-0 p-1 rounded-md text-muted-fg hover:text-foreground hover:bg-black/5 dark:hover:bg-white/5"
          title="Hide holiday theme on this device"
          aria-label="Hide holiday theme"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
