import { useEffect, useRef, useState } from 'react';
import { Input } from '@agentflow/design-components/atoms';
import { Glyph } from './Glyph';

/** A whole number with a floor and a ceiling. Typing, the arrow keys and the two buttons all stay inside the limits. */
export function NumberStepper({ value, onChange, label, min, max, disabled, invalid }: {
  value: number | undefined | null;
  onChange: (n: number) => void;
  label: string;
  min?: number;
  max?: number;
  disabled?: boolean;
  invalid?: boolean;
}) {
  const show = (v: number | undefined | null) => (v == null ? '' : String(v));
  const [text, setText] = useState(show(value));
  const focused = useRef(false);
  useEffect(() => { if (!focused.current) setText(show(value)); }, [value]);
  const clamp = (n: number) => Math.max(min ?? -1e9, Math.min(max ?? 1e9, n));
  const num = (s: string) => { const n = parseInt(s, 10); return Number.isNaN(n) ? null : n; };
  const put = (n: number) => { const c = clamp(n); setText(String(c)); if (c !== value) onChange(c); };
  const step = (d: number) => put((num(text) ?? value ?? 0) + d);
  return (
    <div className="stp">
      <Input
        mono
        className={invalid ? 'inp is-invalid' : 'inp'}
        inputMode="numeric"
        aria-label={label}
        disabled={disabled}
        value={text}
        onFocus={() => { focused.current = true; }}
        onBlur={() => { focused.current = false; const n = num(text); if (n == null) setText(show(value)); else put(n); }}
        onChange={(e) => { const s = e.target.value; setText(s); const n = num(s); if (n != null && n === clamp(n) && n !== value) onChange(n); }}
        onKeyDown={(e) => { if (e.key === 'ArrowUp') { e.preventDefault(); step(1); } else if (e.key === 'ArrowDown') { e.preventDefault(); step(-1); } }}
      />
      <button type="button" aria-label={'Decrease ' + label} disabled={disabled} onClick={() => step(-1)}><Glyph name="minus" size={12} /></button>
      <button type="button" aria-label={'Increase ' + label} disabled={disabled} onClick={() => step(1)}><Glyph name="plus" size={12} /></button>
    </div>
  );
}
