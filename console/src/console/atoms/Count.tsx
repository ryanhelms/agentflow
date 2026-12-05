import { cx } from '../../sdk/ui/cx';

/** A number that bumps when it changes. Keyed on the value so the animation runs again. */
export function Count({ n, className }: { n: number; className?: string }) {
  if (!n) return null;
  return <span key={n} className={cx('count', className)}>{n}</span>;
}
