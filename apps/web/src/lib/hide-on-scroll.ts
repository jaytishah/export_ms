'use client';
import { useEffect, useState } from 'react';

/** Hide after a clear scroll down, show after a clear scroll up; always shown near the top. Moves under 8px keep the state. */
export function nextHidden(prevY: number, y: number, hidden: boolean, revealZone: number): boolean {
  if (y <= revealZone) return false;
  if (y - prevY > 8) return true;
  if (prevY - y > 8) return false;
  return hidden;
}

/** True while the phone header should slide away. CSS keeps it pinned on wide screens, with focus inside, or under reduced motion. */
export function useHideOnScroll(revealZone = 140): boolean {
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    let prevY = window.scrollY;
    let frame = 0;
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const y = window.scrollY;
        const from = prevY; // React may run the updater later, after prevY has moved on
        setHidden((h) => nextHidden(from, y, h, revealZone));
        // Only move the reference point on a clear move, so slow scrolling still adds up past the 8px threshold.
        if (Math.abs(y - prevY) > 8 || y <= revealZone) prevY = y;
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => { window.removeEventListener('scroll', onScroll); cancelAnimationFrame(frame); };
  }, [revealZone]);
  return hidden;
}
