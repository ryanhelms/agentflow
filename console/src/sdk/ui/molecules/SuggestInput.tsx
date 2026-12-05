import { useRef, useState } from 'react';
import { Input } from '@agentflow/design-components/atoms';
import { cx } from '../cx';
import { Menu } from './Menu';

export type Suggestion = string | { label: string; detail?: string; note?: string };
const labelOf = (s: Suggestion) => (typeof s === 'string' ? s : s.label);

/**
 * Free text with a list of known values. Focus shows every value; typing narrows the list.
 * The person can always type something that is not in the list.
 */
export function SuggestInput({ value, onChange, onPick, suggestions, label, placeholder, disabled, invalid, clearOnPick, id }: {
  value: string;
  onChange: (v: string) => void;
  /** Called with the picked label. Default: `onChange`. */
  onPick?: (label: string) => void;
  suggestions?: () => Suggestion[];
  label: string;
  placeholder?: string;
  disabled?: boolean;
  invalid?: boolean;
  /** Empty the field after a pick (a field that adds things). */
  clearOnPick?: boolean;
  id?: string;
}) {
  const wrap = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState(false);
  const q = value.trim().toLowerCase();
  const all = open && suggestions ? suggestions() : [];
  const list = all.filter((s) => {
    const l = labelOf(s);
    const text = typeof s === 'string' ? l : `${l} ${s.detail || ''}`;
    return (clearOnPick || l !== value) && (!typed || text.toLowerCase().includes(q));
  });
  const pick = (l: string) => {
    if (clearOnPick) { onChange(''); (wrap.current?.querySelector('input') as HTMLInputElement | null)?.blur(); }
    (onPick || onChange)(l);
    setOpen(false);
  };
  return (
    <span ref={wrap} className="af-anchor af-block">
      <Input id={id} mono className={cx('inp', invalid && 'is-invalid')} aria-label={label} placeholder={placeholder} disabled={disabled} value={value} spellCheck={false} autoComplete="off"
        onFocus={() => { setTyped(false); setOpen(true); }}
        onBlur={() => setOpen(false)}
        onChange={(e) => { setTyped(true); setOpen(true); onChange(e.target.value); }} />
      {open && list.length > 0 ? (
        <Menu anchor={wrap.current} match label={label} onClose={() => setOpen(false)}
          items={list.map((s) => (typeof s === 'string' ? { label: s, run: () => pick(s) } : { label: s.label, detail: s.detail, note: s.note, run: () => pick(s.label) }))} />
      ) : null}
    </span>
  );
}
