import type { YamlLine } from '../../sdk/config/yaml';
import { cx } from '../../sdk/ui/cx';

/** A YAML file as the draft would write it. Changed lines carry a bar in the margin. */
export function YamlView({ lines, label }: { lines: YamlLine[]; label?: string }) {
  return (
    <pre className="yaml" aria-label={label}>
      {lines.map((l, i) => {
        const trimmed = l.t.trim();
        const m = l.t.match(/^(\s*-?\s*)([^:#]+:)(.*)$/);
        return (
          <span key={i} className={cx('ln', l.ch && 'ch')}>
            {trimmed.startsWith('#') ? <span className="cm">{l.t}</span> : m ? <>{m[1]}<span className="yk">{m[2]}</span>{m[3]}</> : l.t}
            {'\n'}
          </span>
        );
      })}
    </pre>
  );
}
