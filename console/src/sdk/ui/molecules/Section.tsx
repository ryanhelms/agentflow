import type { ReactNode } from 'react';
import { Eyebrow } from '@agentflow/design-components/atoms';

/** A titled block inside a panel. The title is an eyebrow: regular weight, sentence case. */
export function Section({ title, right, children, className }: { title?: ReactNode; right?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={className ? 'sec ' + className : 'sec'}>
      {title || right ? (
        <h3>
          {title ? <Eyebrow>{title}</Eyebrow> : null}
          {right ? <span className="r">{right}</span> : null}
        </h3>
      ) : null}
      {children}
    </section>
  );
}
