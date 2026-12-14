'use client';

/**
 * Global holiday decoration — mounted once at the root (LayoutShell).
 * Renders nothing outside the Dec 1 → Jan 7 window, nothing when the
 * user has opted out, and nothing when `prefers-reduced-motion` is
 * set (accessibility).
 *
 * Pure CSS snowfall — no requestAnimationFrame, no per-flake React
 * state — so the DOM has ~24 tiny absolutely-positioned divs and
 * the GPU does all the work. Zero measurable CPU on idle.
 *
 * Positioned under z-10 so modals, the Ask CRM rail, the FAB
 * cluster, and any dropdowns stay on top. `pointer-events: none`
 * so clicks pass straight through.
 */

import { useEffect, useState } from 'react';
import { holidayDecorEnabled } from '@/lib/holiday';

const FLAKES = Array.from({ length: 24 }, (_, i) => i);

export default function HolidayDecor() {
  const [on, setOn] = useState(false);

  useEffect(() => {
    // Hydration-safe: compute AFTER mount so SSR output and first
    // client render match. Also subscribe to user opt-in/opt-out
    // toggles from the Profile menu.
    const refresh = () => {
      const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      setOn(!reducedMotion && holidayDecorEnabled());
    };
    refresh();
    window.addEventListener('holiday-decor-changed', refresh);
    const mql = window.matchMedia('(prefers-reduced-motion: reduce)');
    mql.addEventListener?.('change', refresh);
    return () => {
      window.removeEventListener('holiday-decor-changed', refresh);
      mql.removeEventListener?.('change', refresh);
    };
  }, []);

  if (!on) return null;

  return (
    <>
      <style>{`
        @keyframes holiday-fall {
          0%   { transform: translate3d(0, -10vh, 0) rotate(0deg);   opacity: 0; }
          10%  { opacity: 0.8; }
          100% { transform: translate3d(var(--drift, 20px), 110vh, 0) rotate(360deg); opacity: 0; }
        }
        .holiday-flake {
          position: fixed;
          top: 0;
          color: #ffffff;
          pointer-events: none;
          user-select: none;
          will-change: transform, opacity;
          text-shadow: 0 0 6px rgba(255,255,255,0.4);
          animation-name: holiday-fall;
          animation-timing-function: linear;
          animation-iteration-count: infinite;
          z-index: 10;
        }
        @media (prefers-reduced-motion: reduce) {
          .holiday-flake { display: none !important; }
        }
      `}</style>

      <div aria-hidden="true">
        {FLAKES.map((i) => {
          // Deterministic spread so re-mounts don't jitter.
          const left = (i * 41) % 100;
          const size = 10 + ((i * 7) % 14);        // 10-23 px
          const duration = 10 + ((i * 3) % 12);    // 10-21 s
          const delay = -((i * 1.3) % 10);         // negative → start mid-cycle
          const drift = ((i * 13) % 40) - 20;      // -20 ~ +19 px horizontal drift
          const char = (i % 3 === 0) ? '❄' : (i % 3 === 1) ? '❅' : '❆';
          return (
            <span
              key={i}
              className="holiday-flake"
              style={{
                left: `${left}vw`,
                fontSize: `${size}px`,
                animationDuration: `${duration}s`,
                animationDelay: `${delay}s`,
                // Custom property consumed by the keyframes.
                ['--drift' as string]: `${drift}px`,
              }}
            >
              {char}
            </span>
          );
        })}
      </div>
    </>
  );
}
