import { cx } from '../cx';

/**
 * On and off switch. It uses the design system's switch classes. The design system's Switch
 * component cannot take an accessible name without a visible label, and the console's dense rows
 * need exactly that, so this atom renders the same markup with `aria-label`.
 */
export function Toggle({ checked, onChange, label, disabled }: { checked: boolean; onChange: (on: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled} className={cx('switch sw', checked && 'is-on')} onClick={() => onChange(!checked)}>
      <i aria-hidden="true" />
    </button>
  );
}
