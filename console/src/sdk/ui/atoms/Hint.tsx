import type { ReactNode } from 'react';

/** One or two plain sentences where a list is empty: what would appear here, and what to do next. */
export function Hint({ children }: { children: ReactNode }) {
  return <p className="af-hint">{children}</p>;
}
