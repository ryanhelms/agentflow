import { useEffect, type RefObject } from 'react';

/**
 * Plays a one-shot CSS animation again each time `n` changes. It sets an attribute, not a class:
 * React rewrites the class list when a prop changes, and that would cut the animation short.
 * The attribute is taken off when the animation ends, so showing a hidden view does not replay it.
 */
export function useRetrigger(ref: RefObject<HTMLElement>, attr: string, n: number | undefined): void {
  useEffect(() => {
    const el = ref.current;
    if (!n || !el) return;
    el.removeAttribute(attr);
    void el.offsetWidth;
    el.setAttribute(attr, '');
    const done = (e: AnimationEvent) => { if (e.target === el) el.removeAttribute(attr); };
    el.addEventListener('animationend', done);
    return () => el.removeEventListener('animationend', done);
  }, [ref, attr, n]);
}

export const reducedMotion = (): boolean => {
  try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; }
};
