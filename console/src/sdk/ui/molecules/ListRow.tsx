import type { ReactNode } from 'react';
import { cx } from '../cx';

/** One line of a dense list: a lead (flag or time), the text, then its actions. */
export function ListRow({ lead, children, actions, fresh, onClick, className }: { lead?: ReactNode; children: ReactNode; actions?: ReactNode; fresh?: boolean; onClick?: () => void; className?: string }) {
  return (
    <div className={cx('rw', fresh && 'new', onClick && 'is-link', className)} onClick={onClick}>
      <span className="ld">{lead}</span>
      <span className="p">{children}</span>
      <span className="acts">{actions}</span>
    </div>
  );
}

/** A sticky heading over a group of rows. */
export function ListHead({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="gh2">
      <span>{children}</span>
      {right ? <span className="r">{right}</span> : null}
    </div>
  );
}
