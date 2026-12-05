import { Segmented } from '@agentflow/design-components/molecules';

/** Two to five views of the same thing. A named group around the design system's Segmented control. */
export function SegSwitch<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string; title?: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="segc" role="group" aria-label={label}>
      <Segmented options={options} value={value} onChange={onChange} />
    </div>
  );
}
