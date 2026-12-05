import { Select } from '@agentflow/design-components/atoms';
import { cx } from '../cx';

export interface Option {
  v: string;
  l: string;
}

export const toOptions = (list: ReadonlyArray<string | Option>): Option[] => list.map((o) => (typeof o === 'string' ? { v: o, l: o } : o));

/**
 * A closed list. A saved value that the list no longer offers stays visible, marked
 * "(not valid here)", so nothing is silently replaced.
 */
export function OptionSelect({ value, options, onChange, label, disabled, fit, small, id, className }: {
  value: string | undefined | null;
  options: ReadonlyArray<string | Option>;
  onChange: (v: string) => void;
  label: string;
  disabled?: boolean;
  fit?: boolean;
  small?: boolean;
  id?: string;
  className?: string;
}) {
  const list = toOptions(options);
  if (value != null && value !== '' && !list.some((o) => o.v === value)) list.unshift({ v: value, l: value + ' (not valid here)' });
  return (
    <Select id={id} className={cx('af-select', small && 'af-select-sm', className)} aria-label={label} value={value ?? ''} disabled={disabled} fit={fit} onChange={(e) => onChange(e.target.value)}>
      {list.map((o) => <option key={o.v} value={o.v}>{o.l}</option>)}
    </Select>
  );
}
