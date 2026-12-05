import { createElement, useEffect, useRef, useState, type ReactNode } from 'react';
import { cx } from '../../sdk/ui/cx';

/**
 * One value that may change live. With `flash`, a value that differs from the one on screen is
 * marked for two seconds; `onChange` then reports it so the caller can announce it. The first
 * value and a change without `flash` are shown quietly.
 */
export function LiveFact({ as = 'span', value, flash, className, children, onChange, ...rest }: {
  as?: 'span' | 'dd' | 'code';
  value: string;
  flash: boolean;
  className?: string;
  children?: ReactNode;
  onChange?(): void;
} & Record<string, unknown>) {
  const shown = useRef<string | undefined>(undefined);
  const [marked, setMarked] = useState(0);
  const changed = shown.current !== undefined && shown.current !== value;
  const hot = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => {
    const previous = shown.current;
    shown.current = value;
    if (!flash || previous === undefined || previous === value) return;
    // the ref keeps the mark through a render that comes before the state update lands
    hot.current = true;
    setMarked((n) => n + 1);
    onChange?.();
    clearTimeout(timer.current);
    timer.current = setTimeout(() => { hot.current = false; setMarked(0); }, 2000);
  }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => clearTimeout(timer.current), []);
  // the key restarts the highlight when a value changes twice in a row
  return createElement(as, { ...rest, key: marked, className: cx(className, (hot.current || marked > 0 || (changed && flash)) && 'live-changed') }, children ?? value);
}
