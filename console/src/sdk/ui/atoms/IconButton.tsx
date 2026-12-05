import type { ButtonHTMLAttributes } from 'react';
import { Button } from '@agentflow/design-components/atoms';
import { cx } from '../cx';
import { Glyph, type GlyphName } from './Glyph';

export interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  icon: GlyphName;
  /** The accessible name, and the tooltip unless `tip` says otherwise. */
  label: string;
  /** Tooltip text. `false` shows none. */
  tip?: string | false;
  /** The keyboard shortcut shown in the tooltip. */
  hotkey?: string;
  pressed?: boolean;
  small?: boolean;
}

/** A button that is only an icon. It always has a name and a tooltip, so it saves space without hiding meaning. */
export function IconButton({ icon, label, tip, hotkey, pressed, small, className, ...rest }: IconButtonProps) {
  return (
    <Button
      variant="ghost"
      size="sm"
      className={cx('btn-icon ib', small && 'ib-sm', className)}
      aria-label={label}
      aria-pressed={pressed == null ? undefined : pressed}
      data-tip={tip === false ? undefined : tip || label}
      data-key={hotkey}
      {...rest}
    >
      <Glyph name={icon} size={small ? 13 : 16} />
    </Button>
  );
}
