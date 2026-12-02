import { useEffect, useState } from 'react';

const mq = (q: string) => (typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(q) : null);

/** Reactive media query. */
export function useMedia(query: string): boolean {
  const [hit, setHit] = useState(() => !!mq(query)?.matches);
  useEffect(() => {
    const m = mq(query); if (!m) return;
    const f = () => setHit(m.matches);
    f();
    m.addEventListener('change', f);
    return () => m.removeEventListener('change', f);
  }, [query]);
  return hit;
}

/** Phone-sized screen (bottom navigation, sheets, compact bars). */
export const usePhone = () => useMedia('(max-width: 639px)');
/** Narrow screen where side panels overlay the content (phones and portrait tablets). */
export const useNarrow = () => useMedia('(max-width: 899px)');
/** Primary input is a finger: larger targets, long-press menus, no hover. */
export const useCoarse = () => useMedia('(pointer: coarse)');

export const isCoarse = () => !!mq('(pointer: coarse)')?.matches;

/** Short haptic tick on devices that support it. */
export function haptic(ms = 12) {
  try { if (typeof navigator !== 'undefined' && 'vibrate' in navigator) navigator.vibrate(ms); } catch { /* not supported */ }
}
