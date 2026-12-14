'use client';

/**
 * HolidayFavicon — swaps the browser tab favicon to a snowflake on
 * brand-green during the holiday window (Dec 1 → Jan 7). Restores
 * the default `app/favicon.ico` on unmount or when the user opts
 * out of holiday decor.
 *
 * Why not just serve the holiday favicon directly from
 * `app/favicon.ico` for the month? Next.js serves `app/favicon.ico`
 * from the server with heavy cache headers, and swapping it on
 * Dec 1 / Jan 8 would require a deploy + a hard cache flush. This
 * client-side swap uses a dynamic `<link rel="icon">` element so
 * the change is instantaneous and automatic.
 */

import { useEffect } from 'react';
import { holidayDecorEnabled } from '@/lib/holiday';

const HOLIDAY_HREF = '/favicon-holiday.svg';
const LINK_ID = 'holiday-favicon';

export default function HolidayFavicon() {
  useEffect(() => {
    function apply() {
      const want = holidayDecorEnabled();
      const existing = document.getElementById(LINK_ID) as HTMLLinkElement | null;
      if (want && !existing) {
        const link = document.createElement('link');
        link.id = LINK_ID;
        link.rel = 'icon';
        link.type = 'image/svg+xml';
        link.href = HOLIDAY_HREF;
        // Append AFTER the existing favicon so most browsers pick
        // the SVG as the highest-priority icon for the tab.
        document.head.appendChild(link);
      } else if (!want && existing) {
        existing.remove();
      }
    }
    apply();
    window.addEventListener('holiday-decor-changed', apply);
    return () => {
      window.removeEventListener('holiday-decor-changed', apply);
      document.getElementById(LINK_ID)?.remove();
    };
  }, []);

  return null;
}
