import { useEffect, useRef } from 'react';
import { cx } from '../../sdk/ui/cx';

/** The square that says the stream is live. It beats once on each new event and turns amber when paused. */
export function LiveDot({ on, beat }: { on: boolean; beat?: string | number | null }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || beat == null) return;
    el.removeAttribute('data-beat');
    void el.offsetWidth;
    el.setAttribute('data-beat', '');
  }, [beat]);
  return <span ref={ref} className={cx('livedot', !on && 'off')} aria-hidden="true" onAnimationEnd={(e) => e.currentTarget.removeAttribute('data-beat')} />;
}
