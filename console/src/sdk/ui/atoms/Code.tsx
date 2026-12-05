import type { ReactNode } from 'react';

/** A command, a path or a value shown exactly as it is typed. */
export function Code({ children, block }: { children: ReactNode; block?: boolean }) {
  return block ? <pre className="af-code">{children}</pre> : <code className="af-codei">{children}</code>;
}
