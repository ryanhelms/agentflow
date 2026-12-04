import type { ReactNode } from 'react';

export interface RadioOption {
  v: string;
  l: string;
  /** A flag at the right edge, such as "Plugin". */
  tag?: ReactNode;
}

/** One choice from a short list where every option should stay visible, such as the provider of a role. */
export function RadioList({ label, value, options, onChange, disabled }: { label: string; value: string; options: RadioOption[]; onChange: (v: string) => void; disabled?: boolean }) {
  return (
    <div className="radio" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.v} type="button" role="radio" aria-checked={o.v === value} disabled={disabled} onClick={() => { if (o.v !== value) onChange(o.v); }}>
          <span className="grow">{o.l}</span>
          {o.tag}
        </button>
      ))}
    </div>
  );
}
