import type { ReactNode } from 'react';
import { Glyph, type GlyphName } from '../../sdk/ui/atoms';
import { cx } from '../../sdk/ui/cx';

/** A short note in a panel. The glyph says what kind it is, so the tone is never colour alone. */
export function Note({ tone, icon, children }: { tone?: 'info' | 'warn' | 'bad' | 'ok'; icon?: GlyphName; children: ReactNode }) {
  const g: GlyphName = icon || (tone === 'warn' ? 'warn' : tone === 'bad' ? 'bad' : tone === 'ok' ? 'check' : 'info');
  return (
    <div className={cx('note', tone)} role={tone === 'bad' ? 'alert' : undefined}>
      <Glyph name={g} size={14} />
      <span>{children}</span>
    </div>
  );
}
