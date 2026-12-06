import type { KeyboardEvent } from 'react';
import { cx } from '../cx';

export interface TabItem {
  id: string;
  label: string;
  count?: number | string;
  /** hot: something new to look at. bad: something blocks. */
  tone?: 'hot' | 'bad';
}

const NEXT = { horizontal: 'ArrowRight', vertical: 'ArrowDown' } as const;
const PREV = { horizontal: 'ArrowLeft', vertical: 'ArrowUp' } as const;

/**
 * Tabs of a dock. Same classes as the design system's Tabs. The console needs each tab to carry its
 * id (for the command palette, saved layouts and tests) and a count that bumps when it changes,
 * which the design system's Tabs component does not offer.
 *
 * One tab stop (roving tab index, on the selected tab or on `current` when none is selected). The
 * arrow keys along the bar, Home and End move the focus; Enter or Space acts on a tab (manual
 * activation, because a dock's tab opens or closes its panel). `value` may be null: a collapsed
 * dock has no selected tab.
 */
export function TabBar({ id, items, value, onChange, label, orientation = 'horizontal', current, controls, tabId, className }: {
  id?: string;
  items: TabItem[];
  value: string | null;
  onChange: (id: string) => void;
  label: string;
  orientation?: 'horizontal' | 'vertical';
  /** The tab that keeps the tab stop when none is selected. */
  current?: string;
  /** The id of the panel the selected tab shows. */
  controls?: string;
  /** The element id of each tab, so its panel can be labelled by it. */
  tabId?: (id: string) => string;
  className?: string;
}) {
  const stop = value ?? current ?? items[0]?.id;
  const keys = (e: KeyboardEvent<HTMLDivElement>) => {
    const tabs = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
    const at = tabs.indexOf(document.activeElement as HTMLButtonElement);
    if (at < 0 || !tabs.length) return;
    let to = -1;
    if (e.key === NEXT[orientation]) to = (at + 1) % tabs.length;
    else if (e.key === PREV[orientation]) to = (at - 1 + tabs.length) % tabs.length;
    else if (e.key === 'Home') to = 0;
    else if (e.key === 'End') to = tabs.length - 1;
    if (to < 0) return;
    e.preventDefault();
    const t = tabs[to];
    t?.focus();
    t?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  };
  return (
    <div id={id} className={cx('tabs af-tabs', className)} role="tablist" aria-label={label} aria-orientation={orientation} onKeyDown={keys}>
      {items.map((t) => (
        <button key={t.id} type="button" role="tab" id={tabId?.(t.id)} data-id={t.id} aria-selected={t.id === value} aria-controls={t.id === value ? controls : undefined}
          tabIndex={t.id === stop ? 0 : -1} className={cx('tab', t.id === value && 'is-active')} onClick={() => onChange(t.id)}>
          <span className="tab-label">{t.label}</span>
          {t.count != null && t.count !== 0 && t.count !== '' ? <span key={String(t.count)} className={cx('tab-count n', t.tone === 'hot' && 'hot', t.tone === 'bad' && 'badn')}>{t.count}</span> : null}
        </button>
      ))}
    </div>
  );
}
