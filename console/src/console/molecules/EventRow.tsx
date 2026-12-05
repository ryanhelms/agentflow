import type { AfEvent } from '../../sdk/core';
import { cx } from '../../sdk/ui/cx';

const time = (iso: string) => { const d = new Date(iso); return isNaN(+d) ? '' : d.toTimeString().slice(0, 8); };
export const eventText = (e: AfEvent): string => {
  const p = e.payload as Record<string, unknown>;
  if (typeof p.text === 'string' && p.text) return p.text;
  const keys = Object.keys(p).filter((k) => p[k] !== '' && p[k] != null).slice(0, 3);
  return keys.map((k) => `${k} ${typeof p[k] === 'object' ? JSON.stringify(p[k]) : String(p[k])}`).join(', ');
};

/** One event as the stream delivered it: position in the store, time, type, who sent it, what it says. */
export function EventRow({ e, fresh, onOpen }: { e: AfEvent; fresh?: boolean; onOpen?: () => void }) {
  return (
    <button type="button" className={cx('evr', fresh && 'new', e.source === 'daemon' ? 'dl' : 'cf')} onClick={onOpen} data-tip="Show the envelope">
      <span className="sq">{e.seq ? 'e-' + e.seq : 'live'}</span>
      <span className="tm">{time(e.time)}</span>
      <span className="ty">{e.type}</span>
      <span className="tx">{eventText(e)}</span>
      <span className="src">{e.source}</span>
    </button>
  );
}
