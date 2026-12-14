'use client';

/**
 * Tiny santa-hat SVG that overlays the top-left corner of the
 * Pathway logo in the sidebar during the holiday window.
 *
 * Self-gated:
 *   · Only renders Dec 1 → Jan 7
 *   · Hidden when the user opted out of holiday decor
 *   · Hidden for `prefers-reduced-motion` users (consistency —
 *     they get nothing festive anywhere else either)
 *
 * The SVG is inline (no asset fetch) and sits in a 36×36 box over
 * the top-left corner of the 48px-tall logo. Slight rotation adds
 * a rakish tilt without going cartoonish.
 */

import { useEffect, useState } from 'react';
import { holidayDecorEnabled } from '@/lib/holiday';

export default function SantaHat() {
  const [on, setOn] = useState(false);

  useEffect(() => {
    const refresh = () => {
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      setOn(!reduced && holidayDecorEnabled());
    };
    refresh();
    window.addEventListener('holiday-decor-changed', refresh);
    return () => window.removeEventListener('holiday-decor-changed', refresh);
  }, []);

  if (!on) return null;

  return (
    <svg
      viewBox="0 0 64 64"
      aria-hidden="true"
      className="absolute pointer-events-none select-none"
      style={{
        // Sized for the standalone "p" mark (approx 25×48 at the
        // sidebar's h-12 setting). A 22×22 hat tilted left covers
        // the small person figure at the top of the mark without
        // swallowing the whole glyph.
        width: 22,
        height: 22,
        top: -9,
        left: -5,
        transform: 'rotate(-20deg)',
        transformOrigin: '70% 90%',
        filter: 'drop-shadow(0 1px 1px rgba(0,0,0,0.3))',
      }}
    >
      {/* Red cone */}
      <path
        d="M14 46 Q 30 10 48 44 Z"
        fill="#c8323c"
      />
      {/* White fur trim at base */}
      <ellipse cx="31" cy="46" rx="22" ry="5" fill="#ffffff" />
      {/* White fluffy pom-pom at tip */}
      <circle cx="46" cy="14" r="6" fill="#ffffff" />
    </svg>
  );
}
