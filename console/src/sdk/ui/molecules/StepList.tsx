import { cx } from '../cx';
import { Glyph } from '../atoms/Glyph';
import { Spinner } from '../atoms/Spinner';

export interface StepRow {
  text: string;
  state: 'todo' | 'on' | 'done';
  /** The event that reported this step, shown at the right edge. */
  ref?: string;
}

/** Progress of a run, one line per step. Each finished step shows the event that reported it. */
export function StepList({ steps }: { steps: StepRow[] }) {
  return (
    <div className="steps" role="list">
      {steps.map((s, i) => (
        <div key={i} role="listitem" className={cx(s.state === 'on' && 'on', s.state === 'done' && 'done')}>
          <span className="st">{s.state === 'done' ? <Glyph name="check" size={12} /> : s.state === 'on' ? <Spinner /> : <i />}</span>
          <span>{s.text}</span>
          {s.ref ? <span className="eid">{s.ref}</span> : null}
        </div>
      ))}
    </div>
  );
}
