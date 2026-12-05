import { fmt } from '../../sdk/config/model';
import type { Change } from '../../sdk/config/types';
import { Flag, IconButton } from '../../sdk/ui/atoms';
import { ListRow } from '../../sdk/ui/molecules';

function Values({ c }: { c: Change }) {
  const a = c.from as unknown, b = c.to as unknown;
  const simple = (x: unknown): x is string[] => Array.isArray(x) && (!x.length || typeof x[0] !== 'object');
  if (simple(a) && simple(b)) {
    const rem = a.filter((x) => !b.includes(x)), add = b.filter((x) => !a.includes(x));
    return (
      <>
        {rem.length ? <span className="del">{rem.join(', ')}</span> : null}{' '}
        {add.length ? <span className="add">{add.join(', ')}</span> : null}
        {!rem.length && !add.length ? <span className="su">order changed</span> : null}
      </>
    );
  }
  return (
    <>
      {a !== undefined && b !== 'added' ? <span className="del">{fmt(a)}</span> : null}{' '}
      {b !== undefined && a !== 'present' ? <span className="add">{fmt(b)}</span> : null}
    </>
  );
}

/** One change in the draft: what kind, the key, old and new value, then show and revert. */
export function ChangeRow({ c, onShow, onRevert, plain }: { c: Change; onShow?: () => void; onRevert?: () => void; plain?: boolean }) {
  const kind = c.loose ? 'Loosens' : c.from === undefined ? 'Added' : c.to === undefined ? 'Removed' : 'Changed';
  return (
    <ListRow
      className="chg"
      lead={<Flag tone={c.loose ? 'warn' : 'neutral'}>{kind}</Flag>}
      actions={plain ? null : (
        <>
          {onShow ? <IconButton small icon="right" label="Show in the editor" onClick={onShow} /> : null}
          {onRevert ? <IconButton small icon="revert" label="Revert this change" onClick={onRevert} /> : null}
        </>
      )}
    >
      <span className="k">{c.label}</span> <Values c={c} />
    </ListRow>
  );
}
