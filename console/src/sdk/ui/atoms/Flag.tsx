import type { ReactNode } from 'react';
import { Pill, Tag } from '@agentflow/design-components/atoms';

export type FlagTone = 'ok' | 'warn' | 'bad' | 'info' | 'neutral';

/**
 * A short label on a row. A state (warning, problem, live) is a Pill, which carries a tone and
 * never colour alone; a plain fact (a file, a kind, a count) is a Tag.
 */
export function Flag({ tone = 'neutral', dot, title, children }: { tone?: FlagTone; dot?: boolean; title?: string; children: ReactNode }) {
  if (tone === 'neutral') return <Tag title={title}>{children}</Tag>;
  return <Pill tone={tone} dot={dot} title={title}>{children}</Pill>;
}
